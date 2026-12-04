-- =====================================================================
-- 091 — job alerts only reach active staff
--
-- notify_job_dispatcher (079) and alert_job_dispatcher (074) sent a job's
-- staff notices to whoever owns the job's dispatch book. A book can be
-- owned by an account whose role later changed (e.g. to worker), so a
-- staff notice reached a non-staff account. Now the owner hears only
-- while they are an active dispatcher or Local Admin; otherwise every
-- active Local Admin does. Otherwise unchanged.
-- Safe to re-run.
-- =====================================================================

create or replace function notify_job_dispatcher(p_job uuid, p_kind text, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
  v_admin uuid;
begin
  select b.owner_id into v_owner
    from jobs j
    join dispatch_books b on b.id = j.book_id
    join profiles p on p.id = b.owner_id and p.status = 'active' and p.role in ('dispatcher', 'local_admin')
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

create or replace function alert_job_dispatcher(p_job uuid, p_kind text, p_title text, p_body text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_owner uuid;
begin
  select b.owner_id into v_owner
    from jobs j
    join dispatch_books b on b.id = j.book_id
    join profiles p on p.id = b.owner_id and p.status = 'active' and p.role in ('dispatcher', 'local_admin')
   where j.id = p_job;
  if v_owner is not null then
    perform send_alert(v_owner, p_kind, p_title, p_body, p_job);
  else
    perform alert_local_admins(p_kind, p_title, p_body, p_job);
  end if;
end $$;
revoke execute on function alert_job_dispatcher(uuid, text, text, text) from public, anon, authenticated;
