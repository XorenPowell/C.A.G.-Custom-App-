-- =====================================================================
-- 084 — job flow fixes, staff and worker side
--
-- Adds:
--   * Be online by. settings.online_lead_minutes_default (15) and
--     job_workers.online_lead_minutes (per seat, null = the default).
--     job_workers.be_online_by (already there, 040) is now kept filled:
--     arrival time (or the first window's start) minus the lead.
--   * Leader and point of contact per seat. set_seat_details() lets staff
--     choose them and the lead time. (is_leader is 014, is_point_of_contact
--     is 048; one of each per job.) my_job_poc() gives the job's customer the
--     point of contact's first name and phone, close to arrival.
--   * Photo steps: 071 already does exactly the owner's rule (arrival photo
--     before the first Arrived; an After photo before every Left; later stops
--     arrive with no photo; Complete needs an After photo). Not changed here.
--   * Double-booking. seat_conflict() finds a clash with another active job
--     the same worker (or crew member) holds a seat on. take_offer (the offer
--     and the open board), assign_worker (hand pick) and fill_seat_with_member
--     now refuse with a message that starts "Double-booked:" and names the
--     other job.
--   * Reschedule reconfirmation. A new status time_changed ("New time,
--     confirming crew"). When staff change a job's date, arrival time or
--     arrival windows while it is Assigned, Pending deposit or Booked, the job
--     moves to time_changed and remembers where to return. Every worker on it
--     gets a job_time_confirmations row and a time_reconfirm notification.
--     answer_time_change() is their Yes / No (a No says what time works and
--     alerts the dispatcher). The last Yes returns the job. The customer gets
--     job_changed. A save that rewrites the same windows is not a change: the
--     trigger compares a signature of the times (job_time_state) at commit.
--     save_job_windows() rewrites the windows in one transaction so that holds.
--   * Cancel and removal: a cancelled job that had a crew notifies the crew
--     (job_cancelled); a worker taken off a job gets removed_from_job with the
--     reason (remove_worker_with_reason; remove_worker still works).
-- Requires 062-081. Safe to re-run.
-- =====================================================================

-- ---------- settings and columns ---------------------------------------------------
alter table settings add column if not exists online_lead_minutes_default integer not null default 15;
comment on column settings.online_lead_minutes_default is 'Workers must be online this many minutes before arrival, unless the seat says otherwise.';

alter table job_workers add column if not exists online_lead_minutes integer;
alter table job_workers add column if not exists released_reason text; -- also added by 083
alter table job_workers drop constraint if exists job_workers_online_lead_check;
alter table job_workers add constraint job_workers_online_lead_check
  check (online_lead_minutes is null or online_lead_minutes between 0 and 240);
comment on column job_workers.online_lead_minutes is 'Minutes before arrival this seat must be online. Null = settings.online_lead_minutes_default.';

-- ---------- the new status ---------------------------------------------------------
insert into job_statuses (code, staff_label, customer_label, sort_order, is_ending, is_closed) values
  ('time_changed', 'New time, confirming crew', 'Confirming the new time', 65, false, false)
on conflict (code) do update set
  staff_label = excluded.staff_label, customer_label = excluded.customer_label,
  sort_order = excluded.sort_order, is_ending = excluded.is_ending, is_closed = excluded.is_closed;

alter table jobs drop constraint if exists jobs_status_check;
alter table jobs add constraint jobs_status_check check (status in (
  'Inquiry', 'Assigning', 'Queued',
  'Pending review', 'Being reviewed', 'Quoted', 'Quote accepted', 'Assigned',
  'Pending deposit', 'Booked', 'On the way', 'Working', 'Pending balance',
  'Completed', 'Cancelled', 'Lost', 'Rejected', 'Archived', 'time_changed'));

-- No move rows: cancel, lost, reject and archive already work from any open status
-- ('*' / '@'), and the way back goes to the saved status, so it is a function
-- (time_confirm_check / resolve_time_change), not a fixed move.

-- ---------- notification kinds -----------------------------------------------------
insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, sort_order) values
  ('time_declined', 'A worker can''t make the new time', 'A worker said the new time does not work and told you what does.', '{dispatcher,local_admin}', true, true, false, 45)
on conflict (kind) do nothing;

-- ---------- time helpers -----------------------------------------------------------
-- The job's start as a real moment (Chicago), or null when no time is known.
create or replace function job_start_at(p_job uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select (x.d + x.t) at time zone 'America/Chicago'
    from (select coalesce(j.confirmed_arrival_date, j.arrival_date) as d,
                 coalesce(j.confirmed_arrival_time, j.arrival_time,
                          (select min(w.start_time) from job_arrival_windows w
                            where w.job_id = j.id and w.date = coalesce(j.confirmed_arrival_date, j.arrival_date))) as t
            from jobs j where j.id = p_job) x
   where x.d is not null and x.t is not null;
$$;
revoke execute on function job_start_at(uuid) from public, anon, authenticated;

-- How long a job is assumed to take: estimated hours, else the stored duration, else 3.
create or replace function job_hours_guess(p_job uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(j.quote_est_hours, 0) from jobs j where j.id = p_job),
                  (select nullif(j.estimated_duration_minutes, 0) / 60.0 from jobs j where j.id = p_job),
                  3);
$$;
revoke execute on function job_hours_guess(uuid) from public, anon, authenticated;

-- "Fri Dec 5, 10:00 AM" for the job's current date and time.
create or replace function job_time_text(p_job uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(to_char(x.d, 'Dy Mon FMDD') || coalesce(', ' || to_char(x.t, 'FMHH12:MI AM'), ''), 'a new time')
    from (select coalesce(j.confirmed_arrival_date, j.arrival_date) as d,
                 coalesce(j.confirmed_arrival_time, j.arrival_time) as t
            from jobs j where j.id = p_job) x;
$$;
revoke execute on function job_time_text(uuid) from public, anon, authenticated;

create or replace function job_title_text(p_job uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(j.title, sc.name, j.job_id)
    from jobs j left join list_items sc on sc.id = j.service_category_id
   where j.id = p_job;
$$;
revoke execute on function job_title_text(uuid) from public, anon, authenticated;

-- ---------- be online by -----------------------------------------------------------
create or replace function job_be_online_by(p_job uuid, p_lead integer) returns timestamptz
language sql stable security definer set search_path = public as $$
  select job_start_at(p_job)
         - make_interval(mins => coalesce(p_lead, (select s.online_lead_minutes_default from settings s where s.id = true), 15));
$$;
revoke execute on function job_be_online_by(uuid, integer) from public, anon, authenticated;

create or replace function job_workers_set_online_by() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.entity_id is not null then
    new.be_online_by := job_be_online_by(new.job_id, new.online_lead_minutes);
  end if;
  return new;
end $$;
drop trigger if exists job_workers_online_by on job_workers;
create trigger job_workers_online_by before insert or update of entity_id, online_lead_minutes on job_workers
  for each row execute function job_workers_set_online_by();

-- Existing seats get their be-online time now.
update job_workers w set be_online_by = job_be_online_by(w.job_id, w.online_lead_minutes)
 where w.entity_id is not null and w.released_at is null and w.be_online_by is null;

-- ---------- leader, point of contact and lead time per seat (staff) -------------------
create or replace function set_seat_details(p_seat uuid, p_leader boolean, p_poc boolean, p_lead integer)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_seat job_workers%rowtype;
begin
  select * into v_seat from job_workers where id = p_seat and released_at is null;
  if not found then
    raise exception 'That seat does not exist';
  end if;
  if not (is_staff() and my_job_access(v_seat.job_id)) then
    raise exception 'You are not allowed to change the seats on this job';
  end if;
  if p_lead is not null and (p_lead < 0 or p_lead > 240) then
    raise exception 'Be online by: pick between 0 and 240 minutes before arrival';
  end if;
  if (coalesce(p_leader, false) or coalesce(p_poc, false)) then
    if v_seat.entity_id is null then
      raise exception 'Fill the seat first. Only a worker can be the crew leader or point of contact';
    end if;
    if v_seat.crew_member_id is not null then
      raise exception 'A crew member in a seat can''t be the leader or point of contact. Pick the crew''s own seat';
    end if;
  end if;

  -- One leader and one point of contact per job: clear the others first.
  if coalesce(p_leader, false) then
    update job_workers set is_leader = false where job_id = v_seat.job_id and is_leader and id <> p_seat;
  end if;
  if coalesce(p_poc, false) then
    update job_workers set is_point_of_contact = false
     where job_id = v_seat.job_id and is_point_of_contact and id <> p_seat;
  end if;

  update job_workers
     set is_leader = coalesce(p_leader, false),
         is_point_of_contact = coalesce(p_poc, false),
         online_lead_minutes = p_lead,
         be_online_by = case when entity_id is not null then job_be_online_by(job_id, p_lead) else be_online_by end
   where id = p_seat;
end $$;
comment on function set_seat_details(uuid, boolean, boolean, integer) is 'Staff set a seat''s crew leader and point of contact flags (one each per job) and its be-online lead in minutes (null = the default).';
grant execute on function set_seat_details(uuid, boolean, boolean, integer) to authenticated;

-- ---------- the customer sees the point of contact close to arrival ---------------------
create or replace function my_job_poc(p_job uuid)
returns table (first_name text, phone text)
language sql stable security definer set search_path = public as $$
  select split_part(coalesce(cm.name, p.full_name, e.entity_name), ' ', 1)::text,
         coalesce(p.phone, e.poc_phone)::text
    from jobs j
    cross join settings s
    join job_workers w on w.job_id = j.id and w.is_point_of_contact and w.released_at is null and w.entity_id is not null
    join entities e on e.id = w.entity_id
    left join profiles p on p.id = e.profile_id
    left join crew_members cm on cm.id = w.crew_member_id
   where j.id = p_job
     and s.id = true
     and j.customer_profile_id = auth.uid()
     and (j.status in ('On the way', 'Working', 'Pending balance')
          or job_start_at(j.id) - make_interval(mins => s.contact_reveal_minutes) <= now());
$$;
comment on function my_job_poc(uuid) is 'The signed-in customer''s point of contact on a job: first name and that phone only, from contact_reveal_minutes before arrival.';
grant execute on function my_job_poc(uuid) to authenticated;

-- ---------- double-booking ------------------------------------------------------------
-- Returns "JOB-0012 (Fri Dec 5, 10:00 AM)" when this worker (or crew member) already
-- holds a seat on another active job that overlaps this one, else null.
-- Start = the job's arrival (or first window start); a date with no time counts
-- as 8:00 AM; p_fallback is used when the job has no date. Length = estimated
-- hours, else 3.
create or replace function seat_conflict(p_entity uuid, p_member uuid, p_job uuid, p_fallback timestamptz default null)
returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_s timestamptz;
  v_e timestamptz;
  v_os timestamptz;
  r record;
begin
  v_s := coalesce(job_start_at(p_job), p_fallback,
                  (select (coalesce(j.confirmed_arrival_date, j.arrival_date) + time '08:00') at time zone 'America/Chicago'
                     from jobs j where j.id = p_job));
  if v_s is null or p_entity is null then
    return null;
  end if;
  v_e := v_s + make_interval(secs => (job_hours_guess(p_job) * 3600)::int);

  for r in
    select distinct j.id, j.job_id as number
      from job_workers w
      join jobs j on j.id = w.job_id
     where w.entity_id = p_entity
       and w.crew_member_id is not distinct from p_member
       and w.released_at is null
       and w.job_id <> p_job
       and j.status in ('Quote accepted', 'Assigned', 'Pending deposit', 'time_changed', 'Booked',
                        'On the way', 'Working', 'Pending balance')
  loop
    v_os := coalesce(job_start_at(r.id),
                     (select (coalesce(j.confirmed_arrival_date, j.arrival_date) + time '08:00') at time zone 'America/Chicago'
                        from jobs j where j.id = r.id));
    if v_os is not null
       and v_s < v_os + make_interval(secs => (job_hours_guess(r.id) * 3600)::int)
       and v_os < v_e then
      return r.number || ' (' || to_char(v_os at time zone 'America/Chicago', 'Dy Mon FMDD, FMHH12:MI AM') || ')';
    end if;
  end loop;
  return null;
end $$;
revoke execute on function seat_conflict(uuid, uuid, uuid, timestamptz) from public, anon, authenticated;

-- ---------- hand pick (078 + double-booking check) ---------------------------------------
create or replace function assign_worker(p_job uuid, p_entity uuid, p_seat uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_job   jobs%rowtype;
  v_seat  uuid;
  v_first boolean;
  v_clash text;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to assign crew on this job';
  end if;
  select * into v_job from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;
  if v_job.status not in ('Quote accepted','Assigned','Pending deposit','Booked') then
    raise exception 'Crew can be assigned once the quote is accepted (this job is %)',
      case when v_job.status = 'time_changed' then 'waiting on the crew to confirm its new time' else v_job.status end;
  end if;
  if exists (select 1 from job_workers where job_id = p_job and entity_id = p_entity
                and released_at is null and crew_member_id is null) then
    raise exception 'That worker is already on this job';
  end if;

  v_clash := seat_conflict(p_entity, null, p_job);
  if v_clash is not null then
    raise exception 'Double-booked: % is already on % at that time',
      coalesce((select entity_name from entities where id = p_entity), 'That worker'), v_clash;
  end if;

  select id into v_seat from job_workers
   where job_id = p_job and entity_id is null and released_at is null
     and (p_seat is null or id = p_seat)
   order by sort_order, created_at limit 1
   for update;
  if v_seat is null then
    raise exception 'That seat is not open';
  end if;

  v_first := job_seats_taken(p_job) = 0;
  update job_workers
     set entity_id = p_entity, assigned_via = 'manual', assigned_at = now(),
         is_leader = v_first, is_point_of_contact = v_first
   where id = v_seat;

  insert into job_worker_fees (job_worker_id, description, amount, sort_order)
  select v_seat, coalesce(ef.fee_name, ef.description), ef.amount, ef.sort_order
    from entity_fees ef where ef.entity_id = p_entity;

  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and entity_id = p_entity and outcome in ('waiting','offered');

  perform crew_check_full(p_job);
  return v_seat;
end $$;
comment on function assign_worker(uuid, uuid, uuid) is 'Staff hand-pick a worker into a seat (or the first open one). Refuses a double-booking. The last seat moves a Quote accepted job to Assigned.';
grant execute on function assign_worker(uuid, uuid, uuid) to authenticated;

-- ---------- a take: the offer and the open board (078 + double-booking check) ------------------
create or replace function take_offer(p_job uuid, p_seat uuid, p_date date, p_from time, p_to time)
returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_status text;
  v_queued timestamptz;
  v_seat uuid;
  v_first boolean;
  v_clash text;
begin
  if me is null then
    raise exception 'no worker record for this account';
  end if;
  if p_date is null or p_from is null or p_to is null then
    raise exception 'Say when you are available: a day and a from and to time';
  end if;
  if p_to <= p_from then
    raise exception 'Your "to" time must be after your "from" time';
  end if;

  perform expire_offers(p_job);
  select status, queued_at into v_status, v_queued from jobs where id = p_job for update;
  if not found then
    raise exception 'job not found';
  end if;

  if not (exists (select 1 from job_offers where job_id = p_job and entity_id = me and outcome = 'offered')
          or (v_queued is not null and v_status = 'Quote accepted')) then
    return 'already_gone';
  end if;
  if exists (select 1 from job_workers where job_id = p_job and entity_id = me
                and released_at is null and crew_member_id is null) then
    return 'taken';
  end if;

  if exists (select 1 from job_arrival_windows where job_id = p_job)
     and not exists (
       select 1 from job_arrival_windows w
        where w.job_id = p_job and w.date = p_date
          and (w.start_time is null or p_from >= w.start_time)
          and (w.end_time is null or p_to <= w.end_time)) then
    raise exception 'Pick a time inside one of the customer''s arrival windows';
  end if;

  v_clash := seat_conflict(me, null, p_job, (p_date + p_from) at time zone 'America/Chicago');
  if v_clash is not null then
    raise exception 'Double-booked: you are already on % at that time. Give that one back first, or pick a different job', v_clash;
  end if;

  select id into v_seat from job_workers
   where job_id = p_job and entity_id is null and released_at is null
     and (p_seat is null or id = p_seat)
   order by sort_order, created_at limit 1
   for update;
  if v_seat is null then
    if p_seat is not null and exists (select 1 from job_workers where job_id = p_job
                                        and entity_id is null and released_at is null) then
      raise exception 'Someone just took that seat. Pick another one';
    end if;
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = p_job and entity_id = me and outcome in ('offered','waiting');
    return 'already_gone';
  end if;

  v_first := job_seats_taken(p_job) = 0;
  update job_workers
     set entity_id = me, assigned_via = case when v_queued is not null then 'queue' else 'offer' end,
         assigned_at = now(), is_leader = v_first, is_point_of_contact = v_first,
         available_date = p_date, available_from = p_from, available_to = p_to
   where id = v_seat;

  insert into job_worker_fees (job_worker_id, description, amount, sort_order)
  select v_seat, coalesce(ef.fee_name, ef.description), ef.amount, ef.sort_order
    from entity_fees ef where ef.entity_id = me;

  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = p_job and entity_id = me and outcome in ('offered','waiting');

  if not crew_check_full(p_job) and v_queued is null then
    perform cascade_next(p_job);
  end if;
  return 'taken';
end $$;
comment on function take_offer(uuid, uuid, date, time, time) is 'A worker takes a seat on the ticket (or the first open one), from their offer or the open board, saying when they are available inside the customer''s windows. Refuses a double-booking.';
grant execute on function take_offer(uuid, uuid, date, time, time) to authenticated;

-- ---------- a crew leader fills a seat with one of their people (078 + double-booking check) ------
create or replace function fill_seat_with_member(p_seat uuid, p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_seat job_workers%rowtype;
  v_mine job_workers%rowtype;
  v_status text;
  v_clash text;
begin
  select * into v_seat from job_workers where id = p_seat and released_at is null for update;
  if not found or v_seat.entity_id is not null then
    raise exception 'That seat is not open';
  end if;
  select status into v_status from jobs where id = v_seat.job_id for update;
  if v_status <> 'Quote accepted' then
    raise exception 'Seats can be filled while the job is looking for crew (this job is %)', v_status;
  end if;
  select * into v_mine from job_workers
   where job_id = v_seat.job_id and entity_id = me and crew_member_id is null and released_at is null;
  if not found then
    raise exception 'Take a seat on this job yourself first';
  end if;
  if my_entity_kind() = 'individual' then
    raise exception 'Only a crew can fill seats with its people';
  end if;
  if not exists (select 1 from crew_members where id = p_member and entity_id = me and active) then
    raise exception 'Pick someone from your own crew list';
  end if;
  if exists (select 1 from job_workers where job_id = v_seat.job_id and crew_member_id = p_member and released_at is null) then
    raise exception 'That person is already on this job';
  end if;

  v_clash := seat_conflict(me, p_member, v_seat.job_id);
  if v_clash is not null then
    raise exception 'Double-booked: % is already on % at that time',
      coalesce((select name from crew_members where id = p_member), 'That person'), v_clash;
  end if;

  update job_workers
     set entity_id = me, crew_member_id = p_member, assigned_via = v_mine.assigned_via, assigned_at = now(),
         available_date = v_mine.available_date, available_from = v_mine.available_from,
         available_to = v_mine.available_to
   where id = p_seat;
  perform crew_check_full(v_seat.job_id);
end $$;
comment on function fill_seat_with_member(uuid, uuid) is 'A crew leader on the job puts one of their crew members in an open seat. The seat is the crew''s. Refuses a double-booking of that person.';
grant execute on function fill_seat_with_member(uuid, uuid) to authenticated;

-- ---------- taking a worker off: they hear why (078 + notice) ----------------------------------
create or replace function remove_worker_with_reason(p_job_worker uuid, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_job     uuid;
  v_status  text;
  v_profile uuid;
begin
  select job_id into v_job from job_workers
   where id = p_job_worker and released_at is null and entity_id is not null;
  if v_job is null then
    raise exception 'Nobody is in that seat';
  end if;
  if not (is_staff() and my_job_access(v_job)) then
    raise exception 'You are not allowed to change the crew on this job';
  end if;
  select status into v_status from jobs where id = v_job for update;

  select e.profile_id into v_profile
    from job_workers w join entities e on e.id = w.entity_id where w.id = p_job_worker;

  if v_status in ('On the way','Working','Pending balance','Completed') then
    -- Started: keep the row so its slides and photos stay.
    update job_workers set released_at = now(), is_leader = false, is_point_of_contact = false,
                           released_reason = nullif(btrim(coalesce(p_reason, '')), '')
     where id = p_job_worker;
  else
    -- The seat opens again (no row keeps the reason); the notice below is its only record.
    perform open_seat(p_job_worker);
  end if;

  if v_status = 'Assigned' then
    perform apply_job_status_action(v_job, 'give_seat_back', null);
    update jobs set follow_up_at = now(), follow_up_note = 'A seat opened: fill the crew'
     where id = v_job;
  end if;

  perform notify(v_profile, 'removed_from_job',
    'You were taken off ' || job_title_text(v_job),
    case when nullif(btrim(coalesce(p_reason, '')), '') is not null
         then 'Reason: ' || btrim(p_reason) else 'Your dispatcher took you off this job.' end,
    v_job, '/w');
  return 'removed';
end $$;
comment on function remove_worker_with_reason(uuid, text) is 'Staff take a worker off a seat; the worker is told, with the reason. Before the job starts the seat opens again with its pay. An open seat on an Assigned job moves it back to Quote accepted.';
grant execute on function remove_worker_with_reason(uuid, text) to authenticated;

create or replace function remove_worker(p_job_worker uuid) returns text
language sql security definer set search_path = public as $$
  select remove_worker_with_reason(p_job_worker, null);
$$;
comment on function remove_worker(uuid) is 'Staff take a worker off a seat (no reason given). See remove_worker_with_reason.';
grant execute on function remove_worker(uuid) to authenticated;

-- ---------- cancelling tells the crew (078 + notice) ----------------------------------------------
create or replace function apply_job_status_action(p_job uuid, p_action text, p_reason text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_job  jobs%rowtype;
  v_move job_status_moves%rowtype;
  v_taken int;
begin
  select * into v_job from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;
  v_cur := v_job.status;

  select m.* into v_move
    from job_status_moves m
   where m.action_key = p_action
     and (m.from_status = v_cur
          or m.from_status = '@'
          or (m.from_status = '*'
              and not exists (select 1 from job_statuses s where s.code = v_cur and s.is_closed)));
  if not found then
    raise exception 'That action cannot be done to a job that is %', v_cur;
  end if;

  if v_move.to_status = v_cur then
    raise exception 'This job is already %', v_cur;
  end if;

  if v_move.needs_reason and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason for this change';
  end if;

  if p_action = 'send_quote' then
    if not exists (select 1 from job_workers where job_id = p_job and released_at is null) then
      raise exception 'Add at least one seat with its pay before sending the quote';
    end if;
    if exists (select 1 from job_workers w where w.job_id = p_job and w.released_at is null and seat_pay(w) <= 0) then
      raise exception 'Every seat needs its pay (rate and hours, or flat) before sending the quote';
    end if;
  end if;

  if p_action = 'fill_last_seat' then
    v_taken := job_seats_taken(p_job);
    if v_taken < v_job.seats_needed then
      raise exception 'Only % of % seats are filled. Assign crew first', v_taken, v_job.seats_needed;
    end if;
  end if;

  update jobs
     set status = v_move.to_status,
         ending_note = case when v_move.needs_reason then trim(p_reason) else ending_note end,
         archived_from_status = case when v_move.to_status = 'Archived' then v_cur else archived_from_status end,
         quote_sent_at = case
           when p_action = 'send_quote'   then now()
           when p_action = 'revise_quote' then null
           else quote_sent_at end,
         quote_accepted_at = case
           when p_action = 'accept_quote' then coalesce(quote_accepted_at, now())
           when p_action in ('revise_quote', 'crew_declines') then null
           else quote_accepted_at end
   where id = p_job;

  -- A job that had a crew is cancelled: the crew hears (and the customer, when staff did it).
  if v_move.to_status = 'Cancelled'
     and v_cur in ('Assigned', 'Pending deposit', 'time_changed', 'Booked', 'On the way', 'Working') then
    perform notify_job_crew(p_job, 'job_cancelled',
      'Job cancelled: ' || job_title_text(p_job),
      'This job was cancelled. ' || coalesce('Reason: ' || nullif(btrim(coalesce(p_reason, '')), ''), 'You do not need to go.'));
    if v_job.customer_profile_id is not null and v_job.customer_profile_id is distinct from auth.uid() then
      perform notify(v_job.customer_profile_id, 'job_cancelled',
        'Your job was cancelled: ' || job_title_text(p_job),
        coalesce('Reason: ' || nullif(btrim(coalesce(p_reason, '')), ''), 'Call us if you have questions.'),
        p_job, '/c/jobs');
    end if;
  end if;

  return v_move.to_status;
end $$;
revoke execute on function apply_job_status_action(uuid, text, text) from public, anon, authenticated;

-- =====================================================================
-- Reschedule reconfirmation
-- =====================================================================

-- What the times looked like when last settled, and where to return to.
-- (Kept off jobs so it does not show up in the job history.)
create table if not exists job_time_state (
  job_id        uuid primary key references jobs(id) on delete cascade,
  signature     text not null,
  return_status text
);
comment on table job_time_state is 'Per job: a signature of its date, arrival time and windows as last settled, and the status to return to once the crew confirms a new time.';
alter table job_time_state enable row level security;
drop policy if exists job_time_state_staff_read on job_time_state;
create policy job_time_state_staff_read on job_time_state
  for select to authenticated using (is_staff() and my_job_access(job_id));
-- No write policies: the functions below write here.

create table if not exists job_time_confirmations (
  id           uuid primary key default gen_random_uuid(),
  job_id       uuid not null references jobs(id) on delete cascade,
  entity_id    uuid not null references entities(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'yes', 'no')),
  alt_time     text,
  responded_at timestamptz,
  created_at   timestamptz not null default now(),
  unique (job_id, entity_id)
);
comment on table job_time_confirmations is 'One row per worker (or crew) on a job whose time changed: have they said the new time works?';
comment on column job_time_confirmations.alt_time is 'When the answer is no: what time works for them (free text or a time they picked).';
alter table job_time_confirmations enable row level security;
drop policy if exists job_time_confirmations_staff_read on job_time_confirmations;
create policy job_time_confirmations_staff_read on job_time_confirmations
  for select to authenticated using (is_staff() and my_job_access(job_id));
drop policy if exists job_time_confirmations_own_read on job_time_confirmations;
create policy job_time_confirmations_own_read on job_time_confirmations
  for select to authenticated using (entity_id = my_entity_id());
-- No write policies: answer_time_change and the time check write here.

create or replace function job_time_signature(p_job uuid) returns text
language sql stable security definer set search_path = public as $$
  select md5(concat_ws('|',
           j.confirmed_arrival_date, j.confirmed_arrival_time, j.confirmed_arrival_end_time,
           j.arrival_date, j.arrival_time,
           (select string_agg(w.date::text || '/' || coalesce(w.start_time::text, '') || '/' || coalesce(w.end_time::text, ''),
                              ';' order by w.date, w.start_time, w.end_time)
              from job_arrival_windows w where w.job_id = j.id)))
    from jobs j where j.id = p_job;
$$;
revoke execute on function job_time_signature(uuid) from public, anon, authenticated;

-- Existing jobs: their current times are the baseline.
insert into job_time_state (job_id, signature)
select j.id, job_time_signature(j.id) from jobs j
on conflict (job_id) do nothing;

-- A new job gets its baseline too.
create or replace function job_time_state_on_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into job_time_state (job_id, signature) values (new.id, job_time_signature(new.id))
  on conflict (job_id) do nothing;
  return null;
end $$;
drop trigger if exists jobs_time_state_insert on jobs;
create trigger jobs_time_state_insert after insert on jobs
  for each row execute function job_time_state_on_insert();

-- Returns the job to its saved status once nobody is still waiting or has said no.
-- p_force: staff carry on regardless.
create or replace function time_confirm_check(p_job uuid, p_force boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_ret    text;
begin
  select status into v_status from jobs where id = p_job for update;
  if not found or v_status <> 'time_changed' then
    return 'not_waiting';
  end if;
  if not p_force and exists (
       select 1 from job_time_confirmations c
        where c.job_id = p_job and c.status <> 'yes'
          and exists (select 1 from job_workers w
                       where w.job_id = p_job and w.entity_id = c.entity_id and w.released_at is null)) then
    return 'waiting';
  end if;

  select return_status into v_ret from job_time_state where job_id = p_job;
  v_ret := coalesce(v_ret, 'Booked');
  -- A seat opened while we waited: the crew is not full any more.
  if v_ret in ('Assigned', 'Pending deposit', 'Booked')
     and exists (select 1 from job_workers w where w.job_id = p_job and w.released_at is null and w.entity_id is null) then
    v_ret := 'Quote accepted';
  end if;

  update jobs set status = v_ret where id = p_job;
  update job_time_state set return_status = null where job_id = p_job;
  perform notify_job_dispatcher(p_job, 'staff_alert',
    'New time confirmed: ' || job_title_text(p_job),
    case when p_force then 'You carried on without every answer.' else 'Every worker said the new time works.' end);
  return 'returned';
end $$;
revoke execute on function time_confirm_check(uuid, boolean) from public, anon, authenticated;

-- A worker leaving a seat can be the last one we were waiting on.
create or replace function on_seat_left_time_check() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.entity_id is not null
     and (new.entity_id is distinct from old.entity_id or (old.released_at is null and new.released_at is not null)) then
    perform time_confirm_check(new.job_id);
  end if;
  return null;
end $$;
drop trigger if exists job_workers_time_check on job_workers;
create trigger job_workers_time_check after update of entity_id, released_at on job_workers
  for each row execute function on_seat_left_time_check();

-- The check itself. Runs at commit (deferred), so a save that deletes and
-- re-adds the same windows ends with the same signature and does nothing.
create or replace function check_job_time_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id     uuid;
  v_job    jobs%rowtype;
  v_sig    text;
  v_old    text;
  v_when   text;
  v_profile uuid;
begin
  v_id := case when tg_table_name = 'jobs' then new.id else coalesce(new.job_id, old.job_id) end;
  select * into v_job from jobs where id = v_id for update;
  if not found then
    return null;
  end if;

  v_sig := job_time_signature(v_id);
  select signature into v_old from job_time_state where job_id = v_id;
  if not found then
    insert into job_time_state (job_id, signature) values (v_id, v_sig);
    return null;
  end if;
  if v_sig = v_old then
    return null;
  end if;

  update job_time_state set signature = v_sig where job_id = v_id;
  -- Seats' be-online times follow the new arrival.
  update job_workers w set be_online_by = job_be_online_by(w.job_id, w.online_lead_minutes)
   where w.job_id = v_id and w.entity_id is not null and w.released_at is null;

  -- Only a dispatcher's change, only on a job with a crew and not yet started.
  if not (is_staff() and my_job_access(v_id)) then
    return null;
  end if;
  if v_job.status not in ('Assigned', 'Pending deposit', 'Booked', 'time_changed') then
    return null;
  end if;
  if not exists (select 1 from job_workers w where w.job_id = v_id and w.released_at is null and w.entity_id is not null) then
    return null;
  end if;

  if v_job.status <> 'time_changed' then
    update job_time_state set return_status = v_job.status where job_id = v_id;
    update jobs set status = 'time_changed' where id = v_id;
  end if;

  -- Everyone answers afresh for the newest time.
  delete from job_time_confirmations where job_id = v_id;
  insert into job_time_confirmations (job_id, entity_id)
  select distinct v_id, w.entity_id from job_workers w
   where w.job_id = v_id and w.released_at is null and w.entity_id is not null;

  v_when := job_time_text(v_id);
  for v_profile in
    select distinct e.profile_id
      from job_workers w
      join entities e on e.id = w.entity_id
      join profiles p on p.id = e.profile_id and p.status = 'active'
     where w.job_id = v_id and w.released_at is null and e.profile_id is not null
  loop
    perform notify(v_profile, 'time_reconfirm',
      'New time: ' || job_title_text(v_id),
      'The time changed to ' || v_when || '. Does this work for you?',
      v_id, '/w/jobs/' || v_id || '#new-time');
  end loop;

  if v_job.customer_profile_id is not null then
    perform notify(v_job.customer_profile_id, 'job_changed',
      'New time for your job',
      'Your job moved to ' || v_when || '. We are checking it with your crew and will let you know.',
      v_id, '/c/jobs');
  end if;
  return null;
-- Runs at commit: a failure here must never undo the dispatcher save.
exception when others then
  raise warning 'check_job_time_change failed for job %: %', v_id, sqlerrm;
  return null;
end $$;

drop trigger if exists jobs_time_check on jobs;
create constraint trigger jobs_time_check
  after update of confirmed_arrival_date, confirmed_arrival_time, confirmed_arrival_end_time, arrival_date, arrival_time
  on jobs deferrable initially deferred
  for each row execute function check_job_time_change();

drop trigger if exists job_arrival_windows_time_check on job_arrival_windows;
create constraint trigger job_arrival_windows_time_check
  after insert or update or delete on job_arrival_windows
  deferrable initially deferred
  for each row execute function check_job_time_change();

-- The job save rewrites the windows in one transaction (it used to delete in
-- one request and insert in the next, which looks like a change in between).
create or replace function save_job_windows(p_job uuid, p_windows jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to change this job';
  end if;
  delete from job_arrival_windows where job_id = p_job;
  insert into job_arrival_windows (job_id, sort_order, date, start_time, end_time)
  select p_job, (x.ord - 1)::int, (x.w->>'date')::date, nullif(x.w->>'start_time', '')::time, nullif(x.w->>'end_time', '')::time
    from jsonb_array_elements(coalesce(p_windows, '[]'::jsonb)) with ordinality as x(w, ord)
   where nullif(x.w->>'date', '') is not null;
end $$;
comment on function save_job_windows(uuid, jsonb) is 'Staff rewrite a job''s arrival windows in one transaction: [{date, start_time, end_time}] in slot order. Saving the same windows again is not a time change.';
grant execute on function save_job_windows(uuid, jsonb) to authenticated;

-- ---------- the worker's answer ------------------------------------------------------------------
create or replace function answer_time_change(p_job uuid, p_yes boolean, p_alt text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_status text;
  v_name text;
begin
  if me is null then
    raise exception 'no worker record for this account';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if not found or v_status <> 'time_changed' then
    raise exception 'There is nothing to confirm on this job right now';
  end if;
  if not exists (select 1 from job_time_confirmations where job_id = p_job and entity_id = me) then
    raise exception 'You are not on this job';
  end if;
  if not coalesce(p_yes, false) and nullif(btrim(coalesce(p_alt, '')), '') is null then
    raise exception 'What time works for you?';
  end if;

  update job_time_confirmations
     set status = case when p_yes then 'yes' else 'no' end,
         alt_time = case when p_yes then null else btrim(p_alt) end,
         responded_at = now()
   where job_id = p_job and entity_id = me;

  if not p_yes then
    select entity_name into v_name from entities where id = me;
    perform notify_job_dispatcher(p_job, 'time_declined',
      coalesce(v_name, 'A worker') || ' can''t make the new time: ' || job_title_text(p_job),
      'What works for them: ' || btrim(p_alt));
    return 'no';
  end if;
  return time_confirm_check(p_job);
end $$;
comment on function answer_time_change(uuid, boolean, text) is 'A worker answers a new time: yes, or no with the time that works. The last yes returns the job to its saved status; a no alerts the dispatcher.';
grant execute on function answer_time_change(uuid, boolean, text) to authenticated;

-- Staff decide: carry on without waiting for everyone.
create or replace function resolve_time_change(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to change this job';
  end if;
  return time_confirm_check(p_job, true);
end $$;
comment on function resolve_time_change(uuid) is 'Staff carry on with the new time without waiting for every worker: the job returns to its saved status.';
grant execute on function resolve_time_change(uuid) to authenticated;
