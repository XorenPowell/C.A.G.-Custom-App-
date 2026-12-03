-- =====================================================================
-- 080 — change history on every job ticket
--
-- audit_log (044) is keyed by table and row, and job_events (040) holds
-- customer requests, so neither fits "show the customer when the ticket was
-- edited". This adds a history built around the job instead.
--
-- Adds:
--   * job_changes, one row per changed field: what, old, new, who, when.
--     A dispatcher can attach a note to a row and choose who sees it:
--     staff only, the customer, the worker, or both.
--   * log_job_change(): the one internal writer. It never raises, so a
--     logging problem can never block or break a save.
--   * Triggers on jobs, job_stops, job_arrival_windows and job_workers.
--     A status move is logged as a 'status' change.
--   * annotate_job_change(change, note, visible_to) and
--     add_job_note(job, note, visible_to): staff only.
--   * job_history_for_me(job): what the caller may see. Staff see all rows;
--     the customer sees their own job's rows marked customer or both; a
--     worker on (or formerly on) the job sees rows marked worker or both.
-- Safe to re-run.
-- =====================================================================

create table if not exists job_changes (
  id          uuid primary key default gen_random_uuid(),
  job_id      uuid not null references jobs(id) on delete cascade,
  changed_at  timestamptz not null default now(),
  changed_by  uuid references profiles(id) on delete set null,
  source      text not null default 'job'
              check (source in ('job', 'stop', 'window', 'crew', 'status')),
  field       text not null,
  old_value   text,
  new_value   text,
  note        text,
  note_by     uuid references profiles(id) on delete set null,
  note_at     timestamptz,
  visible_to  text not null default 'staff'
              check (visible_to in ('staff', 'customer', 'worker', 'both'))
);
comment on table job_changes is 'History of changes to a job ticket. Written by triggers; a dispatcher can add a note and choose who sees it.';
create index if not exists job_changes_job_idx on job_changes (job_id, changed_at desc);

alter table job_changes enable row level security;
drop policy if exists job_changes_staff_read on job_changes;
create policy job_changes_staff_read on job_changes
  for select to authenticated
  using (is_staff() and exists (select 1 from jobs j where j.id = job_changes.job_id));
-- No insert/update/delete policy: triggers and the functions below write here.

-- ---------- the one writer ---------------------------------------------------
create or replace function log_job_change(
  p_job uuid, p_source text, p_field text, p_old text, p_new text,
  p_visible text default 'staff', p_note text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into job_changes (job_id, changed_by, source, field, old_value, new_value, visible_to, note, note_by, note_at)
  values (p_job, auth.uid(), p_source, p_field, p_old, p_new, p_visible, p_note,
          case when p_note is not null then auth.uid() end,
          case when p_note is not null then now() end);
exception when others then
  -- History is a record, never a gate on the write it describes.
  null;
end $$;
revoke execute on function log_job_change(uuid, text, text, text, text, text, text) from public, anon, authenticated;

-- Plain-words name for a column.
create or replace function job_field_label(p_col text) returns text
language sql immutable set search_path = public as $$
  select case p_col
    when 'status'                 then 'Status'
    when 'confirmed_arrival_date' then 'Arrival date'
    when 'confirmed_arrival_time' then 'Arrival time'
    when 'customer_name'          then 'Customer name'
    when 'customer_phone'         then 'Customer phone'
    when 'customer_email'         then 'Customer email'
    when 'seats_needed'           then 'Crew size'
    when 'ending_note'            then 'Reason it ended'
    else initcap(replace(regexp_replace(p_col, '_id$', ''), '_', ' '))
  end;
$$;

-- ---------- jobs -----------------------------------------------------------------
create or replace function job_changes_from_jobs() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  old_j jsonb := to_jsonb(old);
  new_j jsonb := to_jsonb(new);
  k text;
begin
  begin
    for k in select jsonb_object_keys(new_j) loop
      -- Columns that change on their own, or only mirror something logged elsewhere.
      continue when k in ('updated_at', 'created_at', 'addresses', 'lat', 'lng',
                          'follow_up_at', 'follow_up_kind', 'follow_up_note', 'follow_up_urgent',
                          'arrival_date', 'arrival_time', 'archived_from_status');
      if old_j->k is distinct from new_j->k then
        perform log_job_change(new.id,
          case when k = 'status' then 'status' else 'job' end,
          job_field_label(k), old_j->>k, new_j->>k);
      end if;
    end loop;
  exception when others then
    null;
  end;
  return new;
end $$;
drop trigger if exists jobs_log_changes on jobs;
create trigger jobs_log_changes after update on jobs
  for each row execute function job_changes_from_jobs();

-- ---------- stops --------------------------------------------------------------------
-- A save that deletes and re-adds a stop in one transaction is not a change,
-- so a re-add cancels the matching removal instead of logging both.
create or replace function job_changes_from_stops() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    if tg_op = 'INSERT' then
      delete from job_changes
       where job_id = new.job_id and source = 'stop' and field = 'Stop removed'
         and old_value = new.address and changed_at = now();
      if not found then
        perform log_job_change(new.job_id, 'stop', 'Stop added', null, new.address);
      end if;
    elsif tg_op = 'DELETE' then
      perform log_job_change(old.job_id, 'stop', 'Stop removed', old.address, null);
    elsif old.address is distinct from new.address then
      perform log_job_change(new.job_id, 'stop', 'Stop ' || (new.position + 1) || ' address', old.address, new.address);
    end if;
  exception when others then
    null;
  end;
  return coalesce(new, old);
end $$;
drop trigger if exists job_stops_log_changes on job_stops;
create trigger job_stops_log_changes after insert or update or delete on job_stops
  for each row execute function job_changes_from_stops();

-- ---------- arrival windows ------------------------------------------------
create or replace function job_window_text(p_date date, p_start time, p_end time) returns text
language sql immutable set search_path = public as $$
  select to_char(p_date, 'Mon FMDD')
      || coalesce(', ' || to_char(p_start, 'FMHH12:MI AM'), '')
      || case when p_end is not null then ' – ' || to_char(p_end, 'FMHH12:MI AM') else '' end;
$$;

create or replace function job_changes_from_windows() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  txt text;
begin
  begin
    if tg_op = 'INSERT' then
      txt := job_window_text(new.date, new.start_time, new.end_time);
      delete from job_changes
       where job_id = new.job_id and source = 'window' and field = 'Arrival window removed'
         and old_value = txt and changed_at = now();
      if not found then
        perform log_job_change(new.job_id, 'window', 'Arrival window added', null, txt);
      end if;
    elsif tg_op = 'DELETE' then
      perform log_job_change(old.job_id, 'window', 'Arrival window removed',
        job_window_text(old.date, old.start_time, old.end_time), null);
    elsif (old.date, old.start_time, old.end_time) is distinct from (new.date, new.start_time, new.end_time) then
      perform log_job_change(new.job_id, 'window', 'Arrival window ' || (new.sort_order + 1),
        job_window_text(old.date, old.start_time, old.end_time),
        job_window_text(new.date, new.start_time, new.end_time));
    end if;
  exception when others then
    null;
  end;
  return coalesce(new, old);
end $$;
drop trigger if exists job_arrival_windows_log_changes on job_arrival_windows;
create trigger job_arrival_windows_log_changes after insert or update or delete on job_arrival_windows
  for each row execute function job_changes_from_windows();

-- ---------- crew --------------------------------------------------------------------------
create or replace function job_changes_from_crew() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  nm text;
begin
  begin
    if tg_op = 'INSERT' then
      select entity_name into nm from entities where id = new.entity_id;
      perform log_job_change(new.job_id, 'crew', 'Crew added', null, coalesce(nm, 'A worker'));
    elsif tg_op = 'DELETE' then
      select entity_name into nm from entities where id = old.entity_id;
      perform log_job_change(old.job_id, 'crew', 'Crew removed', coalesce(nm, 'A worker'), null);
    elsif old.released_at is null and new.released_at is not null then
      select entity_name into nm from entities where id = new.entity_id;
      perform log_job_change(new.job_id, 'crew', 'Crew released', coalesce(nm, 'A worker'), null);
    end if;
  exception when others then
    null;
  end;
  return coalesce(new, old);
end $$;
drop trigger if exists job_workers_log_changes on job_workers;
create trigger job_workers_log_changes after insert or update or delete on job_workers
  for each row execute function job_changes_from_crew();

-- ---------- notes ---------------------------------------------------------------------------
create or replace function annotate_job_change(p_change uuid, p_note text, p_visible_to text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_job uuid;
begin
  if not is_staff() then
    raise exception 'Only staff can add a note to the history';
  end if;
  if p_visible_to not in ('staff', 'customer', 'worker', 'both') then
    raise exception 'Pick who can see this note';
  end if;
  select job_id into v_job from job_changes where id = p_change;
  if not found or not my_job_access(v_job) then
    raise exception 'You are not allowed to change this job';
  end if;
  update job_changes
     set note = nullif(trim(p_note), ''),
         note_by = auth.uid(),
         note_at = now(),
         visible_to = p_visible_to
   where id = p_change;
end $$;
grant execute on function annotate_job_change(uuid, text, text) to authenticated;

create or replace function add_job_note(p_job uuid, p_note text, p_visible_to text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if not is_staff() then
    raise exception 'Only staff can add a note to the history';
  end if;
  if not my_job_access(p_job) then
    raise exception 'You are not allowed to change this job';
  end if;
  if coalesce(trim(p_note), '') = '' then
    raise exception 'Write the note first';
  end if;
  if p_visible_to not in ('staff', 'customer', 'worker', 'both') then
    raise exception 'Pick who can see this note';
  end if;
  insert into job_changes (job_id, changed_by, source, field, note, note_by, note_at, visible_to)
  values (p_job, auth.uid(), 'job', 'Note', trim(p_note), auth.uid(), now(), p_visible_to)
  returning id into v_id;
  return v_id;
end $$;
grant execute on function add_job_note(uuid, text, text) to authenticated;

-- ---------- what the caller may see ---------------------------------------------------
-- Names of who made a change are shown to staff only.
create or replace function job_history_for_me(p_job uuid)
returns table (
  id uuid, changed_at timestamptz, source text, field text,
  old_value text, new_value text, note text, note_at timestamptz,
  visible_to text, changed_by_name text
)
language plpgsql stable security definer set search_path = public as $$
declare
  v_staff boolean := coalesce(is_staff() and my_job_access(p_job), false);
  v_cust  boolean := exists (select 1 from jobs j where j.id = p_job and j.customer_profile_id = auth.uid());
  v_work  boolean := exists (select 1 from job_workers jw
                              where jw.job_id = p_job and jw.entity_id = my_entity_id()
                                and my_entity_id() is not null);
begin
  return query
    select c.id, c.changed_at, c.source, c.field, c.old_value, c.new_value,
           c.note, c.note_at, c.visible_to,
           case when v_staff then p.full_name end
      from job_changes c
      left join profiles p on p.id = c.changed_by
     where c.job_id = p_job
       and (v_staff
            or (v_cust and c.visible_to in ('customer', 'both'))
            or (v_work and c.visible_to in ('worker', 'both')))
     order by c.changed_at desc;
end $$;
grant execute on function job_history_for_me(uuid) to authenticated;
