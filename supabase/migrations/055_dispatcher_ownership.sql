-- =====================================================================
-- 055 — dispatcher ownership (first slice)
-- Each dispatcher sees only the work they own:
--   * jobs and everything attached to a job   -> jobs.owner_dispatcher_id
--   * partnerships and contacts               -> owner_id (new)
--   * activities and campaign placements      -> the partnership or job they belong to
-- Local Admin still sees everything. The roster (entities and the rest of the
-- worker records) stays global and is NOT changed here. Records that already
-- exist are given to the contact@ account, which produced them.
-- Not in this slice (later): visit days and stops, face-to-face records, time
-- entries, card receipts, scheduled actions, and reports.
-- Safe to re-run.
-- =====================================================================

-- ---------- owner columns ---------------------------------------------
alter table partnerships add column if not exists owner_id uuid references profiles(id) on delete set null;
comment on column partnerships.owner_id is 'The dispatcher who owns this partnership. Only the owner (and a Local Admin) sees it.';

alter table contacts add column if not exists owner_id uuid references profiles(id) on delete set null;
comment on column contacts.owner_id is 'The dispatcher who owns this contact. Only the owner (and a Local Admin) sees it.';

-- ---------- new rows belong to whoever creates them -------------------
create or replace function set_record_owner() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'jobs' then
    if new.owner_dispatcher_id is null then new.owner_dispatcher_id := auth.uid(); end if;
  else
    if new.owner_id is null then new.owner_id := auth.uid(); end if;
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_set_owner on jobs;
create trigger jobs_set_owner before insert on jobs
  for each row execute function set_record_owner();

drop trigger if exists partnerships_set_owner on partnerships;
create trigger partnerships_set_owner before insert on partnerships
  for each row execute function set_record_owner();

drop trigger if exists contacts_set_owner on contacts;
create trigger contacts_set_owner before insert on contacts
  for each row execute function set_record_owner();

-- ---------- access helpers (security definer: no policy recursion) -----
create or replace function my_job_access(p_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_local_admin() or exists (
    select 1 from jobs j where j.id = p_job and j.owner_dispatcher_id = auth.uid()
  );
$$;
comment on function my_job_access(uuid) is 'True when the signed-in account is a Local Admin or owns this job.';

create or replace function my_partnership_access(p_partnership uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_local_admin() or exists (
    select 1 from partnerships p where p.id = p_partnership and p.owner_id = auth.uid()
  );
$$;
comment on function my_partnership_access(uuid) is 'True when the signed-in account is a Local Admin or owns this partnership.';

-- ---------- backfill: existing records go to contact@ ------------------
do $$
declare
  v_owner uuid := (select id from profiles where lower(email) = 'contact@callaguychicago.com');
begin
  if v_owner is null then
    raise notice 'No profile for contact@callaguychicago.com; nothing was assigned.';
    return;
  end if;
  update jobs set owner_dispatcher_id = v_owner where owner_dispatcher_id is null;
  update partnerships set owner_id = v_owner where owner_id is null;
  update contacts set owner_id = v_owner where owner_id is null;
end $$;

-- ---------- policies: jobs and everything on a job --------------------
drop policy if exists jobs_staff_all on jobs;
drop policy if exists jobs_authenticated_all on jobs;
drop policy if exists jobs_owner_all on jobs;
create policy jobs_owner_all on jobs
  for all to authenticated
  using (is_staff() and my_job_access(id))
  with check (is_staff() and my_job_access(id));

do $$
declare t text;
begin
  foreach t in array array[
    'job_stops','job_offers','job_workers','job_needs','job_pool','job_events',
    'job_costs','job_arrival_windows','job_photos','job_checklist_items',
    'job_signoffs','job_status_events','customer_payments'
  ] loop
    execute format('drop policy if exists %I on %I', t || '_staff_all', t);
    execute format('drop policy if exists %I on %I', t || '_authenticated_all', t);
    execute format('drop policy if exists %I on %I', t || '_owner_all', t);
    execute format(
      'create policy %I on %I for all to authenticated using (is_staff() and my_job_access(job_id)) with check (is_staff() and my_job_access(job_id))',
      t || '_owner_all', t);
  end loop;
end $$;

-- ---------- policies: partnerships, contacts, activity, placements -----
drop policy if exists partnerships_staff_all on partnerships;
drop policy if exists partnerships_authenticated_all on partnerships;
drop policy if exists partnerships_owner_all on partnerships;
create policy partnerships_owner_all on partnerships
  for all to authenticated
  using (is_staff() and my_partnership_access(id))
  with check (is_staff() and my_partnership_access(id));

drop policy if exists contacts_staff_all on contacts;
drop policy if exists contacts_authenticated_all on contacts;
drop policy if exists contacts_owner_all on contacts;
create policy contacts_owner_all on contacts
  for all to authenticated
  using (is_staff() and (is_local_admin() or owner_id = auth.uid()))
  with check (is_staff() and (is_local_admin() or owner_id = auth.uid()));

drop policy if exists activity_staff_all on activity;
drop policy if exists activity_authenticated_all on activity;
drop policy if exists activity_owner_all on activity;
create policy activity_owner_all on activity
  for all to authenticated
  using (is_staff() and (
           (partnership_id is not null and my_partnership_access(partnership_id))
        or (job_id is not null and my_job_access(job_id))))
  with check (is_staff() and (
           (partnership_id is not null and my_partnership_access(partnership_id))
        or (job_id is not null and my_job_access(job_id))));

drop policy if exists campaign_placements_staff_all on campaign_placements;
drop policy if exists campaign_placements_authenticated_all on campaign_placements;
drop policy if exists campaign_placements_owner_all on campaign_placements;
create policy campaign_placements_owner_all on campaign_placements
  for all to authenticated
  using (is_staff() and my_partnership_access(partnership_id))
  with check (is_staff() and my_partnership_access(partnership_id));
