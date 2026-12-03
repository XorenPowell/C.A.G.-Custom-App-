-- =====================================================================
-- 079 — notifications: one inbox and one set of delivery choices for every role
--
-- Any part of the app can call notify(...). It writes the in-app notification
-- and queues a text and/or an email, following the person's own choices (or the
-- kind's defaults when they have made none). A small web route sends the queue.
--
-- Adds:
--   * notification_kinds: what can be sent, who it applies to, default channels
--   * notification_prefs: one person's choice per kind (missing row = defaults)
--   * notifications: the inbox, one row per person per notification
--   * notification_outbox: queued texts and emails (service role only)
--   * notify, notify_job_crew, notify_job_dispatcher (not callable from the app)
--   * send_alert / alert_local_admins now also write to the inbox ('staff_alert')
--   * mark_notification_read, mark_all_notifications_read, set_notification_pref,
--     my_notification_settings
--   * expire_all_offers() and two pg_cron jobs: 'expire-offers' and 'notify-flush'
--
-- Vault secrets the lead must create: notify_flush_url (the full URL of
-- /api/notify/flush) and notify_cron_secret (same value as NOTIFY_CRON_SECRET).
-- Requires 034, 074, 075, 077. Safe to re-run.
-- =====================================================================

-- ---------- kinds ---------------------------------------------------------------
create table if not exists notification_kinds (
  kind          text primary key,
  label         text not null,
  description   text,
  roles         text[] not null default '{}',
  default_in_app boolean not null default true,
  default_text   boolean not null default false,
  default_email  boolean not null default false,
  sort_order    integer not null default 0
);
comment on table notification_kinds is 'Everything the app can notify someone about. roles lists who it applies to.';
alter table notification_kinds enable row level security;
drop policy if exists notification_kinds_read on notification_kinds;
create policy notification_kinds_read on notification_kinds
  for select to authenticated using (true);

insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, sort_order) values
  ('job_changed',         'Job changed',          'Something on your job changed (date, time, address or details).', '{customer,worker,dispatcher,local_admin}', true, true,  true,  10),
  ('job_cancelled',       'Job cancelled',        'A job was cancelled.',                                           '{customer,worker,dispatcher,local_admin}', true, true,  true,  20),
  ('removed_from_job',    'Taken off a job',      'You were taken off a job.',                                       '{worker}',                                 true, true,  false, 30),
  ('time_reconfirm',      'Confirm the new time', 'The time changed and we need you to confirm it still works.',     '{customer,worker}',                        true, true,  true,  40),
  ('offer_new',           'New job offer',        'A job is offered to you.',                                        '{worker}',                                 true, true,  false, 50),
  ('quote_ready',         'Your quote is ready',  'Your quote is ready to look at.',                                 '{customer}',                               true, true,  true,  60),
  ('quote_change_request','Quote change request', 'A customer asked for a change to their quote.',                   '{dispatcher,local_admin}',                 true, false, false, 70),
  ('booked',              'Job booked',           'A job is booked.',                                                '{customer,worker,dispatcher,local_admin}', true, true,  true,  80),
  ('crew_on_the_way',     'Crew on the way',      'Your crew is on the way.',                                        '{customer}',                               true, true,  false, 90),
  ('job_completed',       'Job finished',         'A job is finished.',                                              '{customer,dispatcher,local_admin}',        true, false, true,  100),
  ('payment_due',         'Payment due',          'A payment is due.',                                               '{customer,worker}',                        true, true,  true,  110),
  ('agreement_needed',    'Agreement to sign',    'There is an agreement waiting for you to sign.',                  '{customer,worker}',                        true, true,  true,  120),
  ('support_reply',       'Reply from support',   'Someone answered your message.',                                  '{customer,worker,dispatcher,local_admin}', true, true,  true,  130),
  ('staff_alert',         'Dispatch alerts',      'Alerts about jobs that need a dispatcher.',                       '{dispatcher,local_admin}',                 true, false, false, 140)
on conflict (kind) do nothing;

-- ---------- one person's choices -----------------------------------------------
create table if not exists notification_prefs (
  profile_id uuid not null references profiles(id) on delete cascade,
  kind       text not null references notification_kinds(kind) on delete cascade,
  in_app     boolean not null default true,
  text       boolean not null default false,
  email      boolean not null default false,
  push       boolean not null default false,
  primary key (profile_id, kind)
);
comment on table notification_prefs is 'A person''s channel choices per kind. No row means the kind''s defaults apply.';
alter table notification_prefs enable row level security;
drop policy if exists notification_prefs_own on notification_prefs;
create policy notification_prefs_own on notification_prefs
  for all to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- ---------- the inbox ------------------------------------------------------------
create table if not exists notifications (
  id          uuid primary key default gen_random_uuid(),
  profile_id  uuid not null references profiles(id) on delete cascade,
  kind        text not null,
  title       text not null,
  body        text,
  job_id      uuid references jobs(id) on delete cascade,
  link        text,
  in_app      boolean not null default true,
  created_at  timestamptz not null default now(),
  read_at     timestamptz
);
comment on table notifications is 'One notification for one account. Unread until read_at is set.';
comment on column notifications.in_app is 'False when the person turned the inbox off for this kind; kept only so the text or email can still send.';
create index if not exists notifications_inbox_idx on notifications (profile_id, created_at desc);
create index if not exists notifications_unread_idx on notifications (profile_id) where read_at is null;
alter table notifications enable row level security;
drop policy if exists notifications_own_read on notifications;
create policy notifications_own_read on notifications
  for select to authenticated using (profile_id = auth.uid() and in_app);
drop policy if exists notifications_own_mark on notifications;
create policy notifications_own_mark on notifications
  for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
-- Only read_at may change from the app.
revoke update on notifications from authenticated;
grant update (read_at) on notifications to authenticated;

-- ---------- the send queue (service role only) -----------------------------------
create table if not exists notification_outbox (
  id              uuid primary key default gen_random_uuid(),
  notification_id uuid not null references notifications(id) on delete cascade,
  channel         text not null check (channel in ('text', 'email', 'push')),
  to_address      text,
  status          text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts        integer not null default 0,
  last_error      text,
  created_at      timestamptz not null default now(),
  sent_at         timestamptz
);
comment on table notification_outbox is 'Texts and emails waiting to go out. Sent by /api/notify/flush. No app access.';
create index if not exists notification_outbox_pending_idx on notification_outbox (created_at) where status = 'pending';
alter table notification_outbox enable row level security;
revoke all on notification_outbox from anon, authenticated;

-- ---------- notify ---------------------------------------------------------------
create or replace function notify(
  p_profile uuid, p_kind text, p_title text, p_body text,
  p_job uuid default null, p_link text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_k      notification_kinds%rowtype;
  v_pref   notification_prefs%rowtype;
  v_in_app boolean;
  v_text   boolean;
  v_email  boolean;
  v_phone  text;
  v_addr   text;
  v_id     uuid;
begin
  if p_profile is null then return null; end if;
  select * into v_k from notification_kinds where kind = p_kind;
  select * into v_pref from notification_prefs where profile_id = p_profile and kind = p_kind;
  if found then
    v_in_app := v_pref.in_app; v_text := v_pref.text; v_email := v_pref.email;
  else
    v_in_app := coalesce(v_k.default_in_app, true);
    v_text   := coalesce(v_k.default_text, false);
    v_email  := coalesce(v_k.default_email, false);
  end if;

  select nullif(btrim(p.phone), ''), coalesce(nullif(btrim(p.email), ''), nullif(btrim(u.email), ''))
    into v_phone, v_addr
    from profiles p left join auth.users u on u.id = p.id
   where p.id = p_profile and p.status = 'active';
  if not found then return null; end if;

  if v_phone is null then v_text := false; end if;
  if v_addr is null then v_email := false; end if;
  if not (v_in_app or v_text or v_email) then return null; end if;

  insert into notifications (profile_id, kind, title, body, job_id, link, in_app)
  values (p_profile, p_kind, p_title, p_body, p_job, p_link, v_in_app)
  returning id into v_id;

  if v_text then
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'text', v_phone);
  end if;
  if v_email then
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'email', v_addr);
  end if;
  return v_id;
end $$;
revoke execute on function notify(uuid, text, text, text, uuid, text) from public, anon, authenticated;

-- Every active worker account with a seat on the job. Crew members have no
-- login of their own: the crew's account (entities.profile_id) hears for them.
create or replace function notify_job_crew(p_job uuid, p_kind text, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_profile uuid;
begin
  for v_profile in
    select distinct e.profile_id
      from job_workers w
      join entities e on e.id = w.entity_id
      join profiles p on p.id = e.profile_id and p.status = 'active'
     where w.job_id = p_job and w.released_at is null and e.profile_id is not null
  loop
    perform notify(v_profile, p_kind, p_title, p_body, p_job, '/w/jobs/' || p_job);
  end loop;
end $$;
revoke execute on function notify_job_crew(uuid, text, text, text) from public, anon, authenticated;

create or replace function notify_job_dispatcher(p_job uuid, p_kind text, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_admin uuid;
begin
  select b.owner_id into v_owner
    from jobs j join dispatch_books b on b.id = j.book_id
   where j.id = p_job;
  if v_owner is not null then
    perform notify(v_owner, p_kind, p_title, p_body, p_job, '/jobs/' || p_job);
  else
    for v_admin in select id from profiles where role = 'local_admin' and status = 'active' loop
      perform notify(v_admin, p_kind, p_title, p_body, p_job, '/jobs/' || p_job);
    end loop;
  end if;
end $$;
revoke execute on function notify_job_dispatcher(uuid, text, text, text) from public, anon, authenticated;

-- ---------- staff alerts also reach the inbox -------------------------------------
create or replace function send_alert(p_profile uuid, p_kind text, p_title text, p_body text, p_job uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into alerts (profile_id, kind, title, body, job_id)
  values (p_profile, p_kind, p_title, p_body, p_job);
  perform notify(p_profile, 'staff_alert', p_title, p_body, p_job,
                 case when p_job is null then null else '/jobs/' || p_job end);
end $$;
revoke execute on function send_alert(uuid, text, text, text, uuid) from public, anon, authenticated;

create or replace function alert_local_admins(p_kind text, p_title text, p_body text, p_job uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_admin uuid;
begin
  for v_admin in select id from profiles where role = 'local_admin' and status = 'active' loop
    perform send_alert(v_admin, p_kind, p_title, p_body, p_job);
  end loop;
end $$;
revoke execute on function alert_local_admins(text, text, text, uuid) from public, anon, authenticated;

-- ---------- the person's own actions ---------------------------------------------
create or replace function mark_notification_read(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notifications set read_at = coalesce(read_at, now())
   where id = p_id and profile_id = auth.uid();
  if not found then
    raise exception 'That notification is not yours';
  end if;
end $$;
grant execute on function mark_notification_read(uuid) to authenticated;

create or replace function mark_all_notifications_read() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  update notifications set read_at = now() where profile_id = auth.uid() and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
grant execute on function mark_all_notifications_read() to authenticated;

create or replace function set_notification_pref(p_kind text, p_in_app boolean, p_text boolean, p_email boolean, p_push boolean)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from notification_kinds where kind = p_kind) then
    raise exception 'Unknown notification kind';
  end if;
  insert into notification_prefs (profile_id, kind, in_app, text, email, push)
  values (auth.uid(), p_kind, p_in_app, p_text, p_email, p_push)
  on conflict (profile_id, kind) do update
    set in_app = excluded.in_app, text = excluded.text, email = excluded.email, push = excluded.push;
end $$;
grant execute on function set_notification_pref(text, boolean, boolean, boolean, boolean) to authenticated;

create or replace function my_notification_settings()
returns table (kind text, label text, description text, in_app boolean, send_text boolean, send_email boolean, send_push boolean)
language sql stable security definer set search_path = public as $$
  select k.kind, k.label, k.description,
         coalesce(p.in_app, k.default_in_app),
         coalesce(p.text,   k.default_text),
         coalesce(p.email,  k.default_email),
         coalesce(p.push,   false)
    from notification_kinds k
    left join notification_prefs p on p.kind = k.kind and p.profile_id = auth.uid()
   where my_role() = any (k.roles)
   order by k.sort_order, k.label;
$$;
grant execute on function my_notification_settings() to authenticated;

-- ---------- background jobs ----------------------------------------------------------
-- Times out every offer whose clock ran out, for all jobs (the same logic a
-- worker's screen triggers, now on a timer).
create or replace function expire_all_offers() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_job uuid;
  v_count int := 0;
begin
  for v_job in
    select distinct job_id from job_offers where outcome = 'offered' and expires_at <= now()
  loop
    perform expire_offers(v_job);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke execute on function expire_all_offers() from public, anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Pings the web route that sends the queue. Does nothing without both secrets.
create or replace function notify_flush_ping() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_url    text;
  v_secret text;
begin
  -- Only wake the web route when something is waiting to be sent.
  if not exists (select 1 from notification_outbox where status = 'pending' and attempts < 3) then return; end if;
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'notify_flush_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'notify_cron_secret';
  if v_url is null or v_secret is null then return; end if;
  perform net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', v_secret),
    body := '{}'::jsonb);
end $$;
revoke execute on function notify_flush_ping() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname in ('expire-offers', 'notify-flush');
  perform cron.schedule('expire-offers', '* * * * *', 'select public.expire_all_offers()');
  perform cron.schedule('notify-flush', '* * * * *', 'select public.notify_flush_ping()');
end $$;
