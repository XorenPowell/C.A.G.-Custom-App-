-- =====================================================================
-- 074 — alerts for dispatchers and the Local Admin
--
-- One alerts table that any part of the app can write to, so every alert
-- reaches the right person the same way. An alert belongs to one account,
-- may point at a job, and stays unread until that person marks it read.
--
-- Adds:
--   * alerts, one row per person per alert
--   * send_alert(profile, kind, title, body, job): writes one alert.
--     Not callable from the app; other database functions call it.
--   * alert_job_dispatcher(job, ...): to the dispatcher whose book holds the
--     job, or every active Local Admin when the job is in no book.
--   * alert_local_admins(...): to every active Local Admin.
--   * mark_alert_read(alert) / mark_all_alerts_read(): the person clears them.
--   * The first alert: a request that lands in no dispatcher's book (no zone
--     matched) alerts the Local Admin.
-- Safe to re-run.
-- =====================================================================

create table if not exists alerts (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  job_id      uuid references jobs(id) on delete cascade,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
comment on table alerts is 'Alerts for one account (a dispatcher or the Local Admin). Unread until read_at is set.';
comment on column alerts.kind is 'What the alert is about, e.g. no_zone_match, worker_needs_time, offers_ran_out.';
comment on column alerts.job_id is 'The job the alert is about, if any. The alert links to it.';
comment on column alerts.read_at is 'When the person marked it read. Null means unread.';
create index if not exists alerts_unread_idx on alerts (profile_id, created_at desc) where read_at is null;

alter table alerts enable row level security;
-- Each account reads only its own alerts. Writes go through the functions below.
drop policy if exists alerts_own_read on alerts;
create policy alerts_own_read on alerts
  for select to authenticated using (profile_id = auth.uid());

create or replace function send_alert(p_profile uuid, p_kind text, p_title text, p_body text, p_job uuid)
returns void
language sql security definer set search_path = public as $$
  insert into alerts (profile_id, kind, title, body, job_id)
  values (p_profile, p_kind, p_title, p_body, p_job);
$$;
revoke execute on function send_alert(uuid, text, text, text, uuid) from public, anon, authenticated;

create or replace function alert_local_admins(p_kind text, p_title text, p_body text, p_job uuid)
returns void
language sql security definer set search_path = public as $$
  insert into alerts (profile_id, kind, title, body, job_id)
  select p.id, p_kind, p_title, p_body, p_job
    from profiles p
   where p.role = 'local_admin' and p.status = 'active';
$$;
revoke execute on function alert_local_admins(text, text, text, uuid) from public, anon, authenticated;

create or replace function alert_job_dispatcher(p_job uuid, p_kind text, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
begin
  select b.owner_id into v_owner
    from jobs j join dispatch_books b on b.id = j.book_id
   where j.id = p_job;
  if v_owner is not null then
    perform send_alert(v_owner, p_kind, p_title, p_body, p_job);
  else
    perform alert_local_admins(p_kind, p_title, p_body, p_job);
  end if;
end $$;
revoke execute on function alert_job_dispatcher(uuid, text, text, text) from public, anon, authenticated;

create or replace function mark_alert_read(p_alert uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update alerts set read_at = coalesce(read_at, now())
   where id = p_alert and profile_id = auth.uid();
  if not found then
    raise exception 'That alert is not yours';
  end if;
end $$;
grant execute on function mark_alert_read(uuid) to authenticated;

create or replace function mark_all_alerts_read() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  update alerts set read_at = now() where profile_id = auth.uid() and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
grant execute on function mark_all_alerts_read() to authenticated;

-- ---------- no zone matched: alert the Local Admin -----------------------------
create or replace function on_job_no_book() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.book_id is null and new.status = 'Pending review' then
    perform alert_local_admins(
      'no_zone_match',
      'New request with no dispatcher: ' || new.job_id,
      'No zone matched the address. Send it to a dispatcher.',
      new.id);
  end if;
  return new;
end $$;

drop trigger if exists jobs_alert_no_book on jobs;
create trigger jobs_alert_no_book after insert on jobs
  for each row execute function on_job_no_book();
