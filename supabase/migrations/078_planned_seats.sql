-- =====================================================================
-- 078 — seats are planned on the ticket, each with its own pay
--
-- A job's seats now exist before anyone fills them. Each seat is one
-- job_workers row with a role (Driver, Helper…), its own pay (hourly rate x
-- estimated hours, or flat), and its own minimum hours. An open seat has no
-- entity (entity_id is null). The quote is the sum of the seats.
--
-- * jobs.seats_needed is kept equal to the number of seats, and
--   jobs.quote_type to 'fixed' when every seat is flat, else 'estimate'.
--   The per-entity quote fields (quote_fixed_total and the rest) are no
--   longer used.
-- * Hourly pay counts at least the seat's minimum hours.
-- * The offer is the ticket. A worker opens it, sees the open seats (role and
--   pay), and takes one for themselves (take_offer with a seat). A crew
--   leader on the job then fills open seats with their own crew members
--   (fill_seat_with_member).
-- * Staff hand pick into a given seat (assign_worker with a seat), add and
--   delete open seats (add_seat, delete_seat). Taking a worker off a job
--   that has not started opens the seat again; it keeps its pay.
-- * A crew member's seat is the crew's: the leader's steps finish it, and
--   its pay goes to the crew.
-- * Replaces 077's "one row counts several seats": seat_count,
--   job_worker_members, set_seat_count and set_seat_members are removed.
--
-- Existing open jobs get their open seats from their old quote.
-- Requires 074–077. Safe to re-run.
-- =====================================================================

-- ---------- seat columns -----------------------------------------------------------
alter table job_workers add column if not exists role text;
alter table job_workers add column if not exists min_hours numeric(6,2);
alter table job_workers add column if not exists crew_member_id uuid references crew_members(id) on delete restrict;
comment on column job_workers.role is 'What this seat is for, e.g. Driver or Helper.';
comment on column job_workers.min_hours is 'Hourly seats are paid at least this many hours.';
comment on column job_workers.crew_member_id is 'When a crew fills this seat with one of its people: who. The seat belongs to the crew (entity_id).';
comment on column job_workers.entity_id is 'Who fills the seat. Null = an open seat.';

-- ---------- what one seat pays ----------------------------------------------------
create or replace function seat_pay(w job_workers) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(w.total_pay_override,
           case when w.pay_type = 'flat' then coalesce(w.flat_pay, 0)
                else greatest(w.regular_hours, coalesce(w.min_hours, 0)) * w.regular_rate
                   + w.travel_hours * w.travel_rate + w.other_hours * w.other_rate end
           + coalesce((select sum(f.amount) from job_worker_fees f where f.job_worker_id = w.id), 0));
$$;
comment on function seat_pay(job_workers) is 'One seat''s pay: flat, or hourly (at least the minimum hours) plus travel and other, plus fees. The override wins.';
grant execute on function seat_pay(job_workers) to authenticated;


-- ---------- seats filled = seats with someone in them ------------------------------
create or replace function job_seats_taken(p_job uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from job_workers where job_id = p_job and released_at is null and entity_id is not null;
$$;
comment on function job_seats_taken(uuid) is 'Seats filled on a job (an entity in them).';

-- ---------- keep the job's seat count and quote type in step -------------------------
create or replace function sync_job_seats(p_job uuid) returns void
language sql security definer set search_path = public as $$
  update jobs j
     set seats_needed = greatest(1, (select count(*) from job_workers w where w.job_id = p_job and w.released_at is null)),
         quote_type = case
           when not exists (select 1 from job_workers w where w.job_id = p_job and w.released_at is null) then j.quote_type
           when not exists (select 1 from job_workers w where w.job_id = p_job and w.released_at is null and w.pay_type <> 'flat') then 'fixed'
           else 'estimate' end
   where j.id = p_job;
$$;
revoke execute on function sync_job_seats(uuid) from public, anon, authenticated;

create or replace function on_seat_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform sync_job_seats(coalesce(new.job_id, old.job_id));
  return null;
end $$;
drop trigger if exists job_workers_sync_seats on job_workers;
create trigger job_workers_sync_seats after insert or delete or update of released_at, pay_type on job_workers
  for each row execute function on_seat_change();

-- A new seat no longer copies the job-level quote: each seat carries its own pay.
drop trigger if exists job_workers_fill_from_quote on job_workers;

-- ---------- filling a seat moves the offers on (was: after insert) -------------------
drop trigger if exists job_workers_cascade on job_workers;
drop trigger if exists job_workers_seat_filled on job_workers;
create trigger job_workers_seat_filled after update of entity_id on job_workers
  for each row when (old.entity_id is null and new.entity_id is not null)
  execute function on_job_worker_taken();

-- ---------- 077's one-row-many-seats goes ------------------------------------------
-- The worker's view reads those; it is rebuilt at the end of this file.
drop view if exists v_worker_jobs;
drop function if exists set_seat_count(uuid, int);
drop function if exists set_seat_members(uuid, uuid[]);
drop table if exists job_worker_members;

-- A crew row that counted several seats (077) becomes that many seats.
do $$
begin
  if exists (select 1 from information_schema.columns
              where table_name = 'job_workers' and column_name = 'seat_count') then
    insert into job_workers (job_id, entity_id, assigned_via, assigned_at, pay_type, flat_pay,
                             regular_rate, regular_hours, sort_order, available_date, available_from, available_to)
    select w.job_id, w.entity_id, w.assigned_via, w.assigned_at, w.pay_type,
           case when w.pay_type = 'flat' then w.flat_pay / w.seat_count end,
           w.regular_rate, w.regular_hours / w.seat_count, w.sort_order, w.available_date, w.available_from, w.available_to
      from job_workers w cross join lateral generate_series(2, w.seat_count) g(n)
     where w.seat_count > 1 and w.released_at is null;
    update job_workers
       set flat_pay = case when pay_type = 'flat' then flat_pay / seat_count else flat_pay end,
           regular_hours = regular_hours / seat_count,
           seat_count = 1
     where seat_count > 1;
  end if;
end $$;

-- ---------- existing open jobs: open seats from the old quote ------------------------
insert into job_workers (job_id, entity_id, pay_type, flat_pay, regular_rate, regular_hours, min_hours, sort_order)
select j.id, null,
       case when j.quote_type = 'fixed' then 'flat' else 'hourly' end,
       case when j.quote_type = 'fixed' then j.quote_fixed_total end,
       case when j.quote_type = 'estimate' then coalesce(j.quote_hourly_rate, 0) else 0 end,
       case when j.quote_type = 'estimate' then coalesce(j.quote_est_hours, j.quote_min_hours, 0) else 0 end,
       case when j.quote_type = 'estimate' then j.quote_min_hours end,
       (select count(*) from job_workers w where w.job_id = j.id) + g.n
  from jobs j
  cross join lateral generate_series(1, greatest(0, j.seats_needed
          - (select count(*) from job_workers w where w.job_id = j.id and w.released_at is null))) g(n)
 where not exists (select 1 from job_statuses s where s.code = j.status and s.is_closed)
   and j.status not in ('On the way','Working','Pending balance');

drop function if exists fill_seat_from_quote();

-- seat_count goes now, before any view reads whole seat rows (a view that does
-- would stop the column being dropped).
alter table job_workers drop column if exists seat_count;

-- ---------- pay per seat, open seats included -----------------------------------
create or replace view job_worker_pay with (security_invoker = on) as
select
  w.id                as job_worker_id,
  w.job_id,
  w.entity_id,
  coalesce(f.fees_total, 0)                                as fees_total,
  case when w.pay_type = 'flat'
       then coalesce(w.flat_pay, 0)
       else greatest(w.regular_hours, coalesce(w.min_hours, 0)) * w.regular_rate
          + (w.travel_hours * w.travel_rate)
          + (w.other_hours  * w.other_rate)
  end + coalesce(f.fees_total, 0)                          as calculated_pay,
  seat_pay(w)                                              as effective_pay
from job_workers w
left join lateral (
  select sum(amount) as fees_total from job_worker_fees where job_worker_id = w.id
) f on true
where w.released_at is null;
comment on view job_worker_pay is 'Pay per seat still on the job, open seats included (they are the quote). Hourly counts at least the minimum hours. The override wins.';

-- ---------- every new job starts with one open seat --------------------------------
create or replace function on_job_first_seat() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into job_workers (job_id, entity_id, pay_type, sort_order) values (new.id, null, 'hourly', 0);
  return new;
end $$;
drop trigger if exists jobs_first_seat on jobs;
create trigger jobs_first_seat after insert on jobs
  for each row execute function on_job_first_seat();

-- ---------- staff: add and delete open seats ----------------------------------------
create or replace function add_seat(p_job uuid, p_role text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_last job_workers%rowtype;
  v_id uuid;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to change the seats on this job';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if v_status in ('On the way','Working','Pending balance')
     or exists (select 1 from job_statuses s where s.code = v_status and s.is_closed) then
    raise exception 'Seats can''t be added once the job has started (this job is %)', v_status;
  end if;
  -- A new seat starts like the last one, so a second helper is one click.
  select * into v_last from job_workers where job_id = p_job and released_at is null
   order by sort_order desc, created_at desc limit 1;
  insert into job_workers (job_id, entity_id, role, pay_type, flat_pay, regular_rate, regular_hours, min_hours, sort_order)
  values (p_job, null, coalesce(p_role, v_last.role), coalesce(v_last.pay_type, 'hourly'),
          v_last.flat_pay, coalesce(v_last.regular_rate, 0), coalesce(v_last.regular_hours, 0), v_last.min_hours,
          coalesce(v_last.sort_order + 1, 0))
  returning id into v_id;
  if v_status = 'Assigned' then
    perform apply_job_status_action(p_job, 'give_seat_back', null);
  end if;
  return v_id;
end $$;
comment on function add_seat(uuid, text) is 'Staff add an open seat, starting with the last seat''s role and pay. An Assigned job goes back to Quote accepted.';
grant execute on function add_seat(uuid, text) to authenticated;

create or replace function delete_seat(p_seat uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_seat job_workers%rowtype;
begin
  select * into v_seat from job_workers where id = p_seat;
  if not found then
    raise exception 'That seat does not exist';
  end if;
  if not (is_staff() and my_job_access(v_seat.job_id)) then
    raise exception 'You are not allowed to change the seats on this job';
  end if;
  if v_seat.entity_id is not null then
    raise exception 'Take the worker off this seat first';
  end if;
  if (select count(*) from job_workers where job_id = v_seat.job_id and released_at is null) <= 1 then
    raise exception 'A job needs at least one seat';
  end if;
  delete from job_workers where id = p_seat;
  perform crew_check_full(v_seat.job_id);
end $$;
comment on function delete_seat(uuid) is 'Staff delete an open seat. If every other seat is filled, the job moves to Assigned.';
grant execute on function delete_seat(uuid) to authenticated;

-- Empties a seat: nobody in it, its pay kept, the worker's own fees removed.
create or replace function open_seat(p_seat uuid) returns void
language sql security definer set search_path = public as $$
  delete from job_worker_fees where job_worker_id = p_seat;
  update job_workers
     set entity_id = null, crew_member_id = null, assigned_via = null, assigned_at = null,
         is_leader = false, is_point_of_contact = false,
         available_date = null, available_from = null, available_to = null
   where id = p_seat;
$$;
revoke execute on function open_seat(uuid) from public, anon, authenticated;

-- ---------- staff hand pick into a seat ------------------------------------------
drop function if exists assign_worker(uuid, uuid, int);
drop function if exists assign_worker(uuid, uuid);
create or replace function assign_worker(p_job uuid, p_entity uuid, p_seat uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_job   jobs%rowtype;
  v_seat  uuid;
  v_first boolean;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to assign crew on this job';
  end if;
  select * into v_job from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;
  if v_job.status not in ('Quote accepted','Assigned','Pending deposit','Booked') then
    raise exception 'Crew can be assigned once the quote is accepted (this job is %)', v_job.status;
  end if;
  if exists (select 1 from job_workers where job_id = p_job and entity_id = p_entity
                and released_at is null and crew_member_id is null) then
    raise exception 'That worker is already on this job';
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
comment on function assign_worker(uuid, uuid, uuid) is 'Staff hand-pick a worker into a seat (or the first open one). The last seat moves a Quote accepted job to Assigned.';
grant execute on function assign_worker(uuid, uuid, uuid) to authenticated;

-- ---------- taking a worker off: the seat opens again -----------------------------
create or replace function remove_worker(p_job_worker uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_job    uuid;
  v_status text;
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

  if v_status in ('On the way','Working','Pending balance','Completed') then
    -- Started: keep the row so its slides and photos stay.
    update job_workers set released_at = now(), is_leader = false, is_point_of_contact = false
     where id = p_job_worker;
  else
    perform open_seat(p_job_worker);
  end if;

  if v_status = 'Assigned' then
    perform apply_job_status_action(v_job, 'give_seat_back', null);
    update jobs set follow_up_at = now(), follow_up_note = 'A seat opened: fill the crew'
     where id = v_job;
  end if;
  return 'removed';
end $$;
comment on function remove_worker(uuid) is 'Staff take a worker off a seat. Before the job starts the seat opens again with its pay. An open seat on an Assigned job moves it back to Quote accepted.';
grant execute on function remove_worker(uuid) to authenticated;

-- ---------- a worker gives back their seats (and their crew's) -----------------------
create or replace function give_back_job(p_job uuid, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_rule record;
  v_status text;
  v_seat uuid;
begin
  if not exists (select 1 from job_workers
                  where job_id = p_job and entity_id = my_entity_id() and released_at is null) then
    raise exception 'you are not on this job';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if v_status in ('On the way','Working','Pending balance','Completed') then
    raise exception 'this job has already started — use Something''s up instead';
  end if;

  for v_seat in select id from job_workers
                 where job_id = p_job and entity_id = my_entity_id() and released_at is null
  loop
    perform open_seat(v_seat);
  end loop;

  insert into job_events (job_id, kind, body, raised_by)
  values (p_job, 'give_back', p_note, auth.uid());

  if v_status = 'Assigned' then
    perform apply_job_status_action(p_job, 'give_seat_back', p_note);
  end if;

  update jobs
     set queued_at = now(), follow_up_at = now(),
         follow_up_note = 'A worker gave their seat back — fill the crew'
   where id = p_job and status = 'Quote accepted';
  perform alert_job_dispatcher(p_job, 'gave_back',
    'A worker gave back their seat: ' || (select job_id from jobs where id = p_job),
    coalesce(p_note, 'No reason given.'));

  select id, delta into v_rule from rating_rules where event_key = 'give_back' and active;
  if found then
    insert into rating_events (entity_id, rule_id, delta, job_id, created_by)
    values (my_entity_id(), v_rule.id, v_rule.delta, p_job, auth.uid());
  end if;
  return 'released';
end $$;
comment on function give_back_job(uuid, text) is 'Worker gives back their seat (and their crew members'' seats) before the job starts. The seats open again; the dispatcher is alerted.';
grant execute on function give_back_job(uuid, text) to authenticated;

-- ---------- a take: the worker picks a seat on the ticket ---------------------------
drop function if exists take_offer(uuid, date, time, time, int);
drop function if exists take_offer(uuid, date, time, time);
create or replace function take_offer(p_job uuid, p_seat uuid, p_date date, p_from time, p_to time)
returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_status text;
  v_queued timestamptz;
  v_seat uuid;
  v_first boolean;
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
comment on function take_offer(uuid, uuid, date, time, time) is 'A worker takes a seat on the ticket (or the first open one), from their offer or the open board, saying when they are available inside the customer''s windows.';
grant execute on function take_offer(uuid, uuid, date, time, time) to authenticated;

-- ---------- a crew leader fills open seats with their people ---------------------------
create or replace function fill_seat_with_member(p_seat uuid, p_member uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_seat job_workers%rowtype;
  v_mine job_workers%rowtype;
  v_status text;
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

  update job_workers
     set entity_id = me, crew_member_id = p_member, assigned_via = v_mine.assigned_via, assigned_at = now(),
         available_date = v_mine.available_date, available_from = v_mine.available_from,
         available_to = v_mine.available_to
   where id = p_seat;
  perform crew_check_full(v_seat.job_id);
end $$;
comment on function fill_seat_with_member(uuid, uuid) is 'A crew leader on the job puts one of their crew members in an open seat. The seat is the crew''s.';
grant execute on function fill_seat_with_member(uuid, uuid) to authenticated;

-- A crew leader (or staff) takes one of the crew's people back off a seat before the job starts.
create or replace function unfill_member_seat(p_seat uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_seat job_workers%rowtype;
  v_status text;
begin
  select * into v_seat from job_workers where id = p_seat and released_at is null;
  if not found or v_seat.crew_member_id is null
     or not (v_seat.entity_id = my_entity_id() or (is_staff() and my_job_access(v_seat.job_id))) then
    raise exception 'That is not one of your crew''s seats';
  end if;
  select status into v_status from jobs where id = v_seat.job_id for update;
  if v_status in ('On the way','Working','Pending balance','Completed') then
    raise exception 'The job has started';
  end if;
  perform open_seat(p_seat);
  if v_status = 'Assigned' then
    perform apply_job_status_action(v_seat.job_id, 'give_seat_back', null);
  end if;
end $$;
comment on function unfill_member_seat(uuid) is 'A crew leader (or staff) opens a seat one of the crew''s people was in, before the job starts.';
grant execute on function unfill_member_seat(uuid) to authenticated;

-- ---------- the leader's steps finish the crew members' seats ------------------------
create or replace function on_job_slide() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_job uuid;
  v_entity uuid;
  v_status text;
  v_open integer;
  v_done integer;
  h record;
begin
  select w.job_id, w.entity_id into v_job, v_entity from job_workers w where w.id = new.job_worker_id;
  select status into v_status from jobs where id = v_job for update;

  if new.kind = 'online' and v_status = 'Booked' then
    perform apply_job_status_action(v_job, 'crew_on_the_way', null);

  elsif new.kind = 'complete' then
    select * into h from slide_hours(new.job_worker_id);
    -- This seat, and the seats the crew's people fill, take its hours.
    update job_workers w
       set travel_hours  = h.travel_hours,
           regular_hours = h.regular_hours
     where w.hours_corrected_at is null
       and (w.id = new.job_worker_id
            or (w.job_id = v_job and w.entity_id = v_entity and w.crew_member_id is not null
                and w.released_at is null));

    -- Done when every worker with their own phone (not a crew member's seat) has completed.
    select count(*) filter (where w.released_at is null and w.entity_id is not null and w.crew_member_id is null),
           count(*) filter (where w.released_at is null and w.entity_id is not null and w.crew_member_id is null
                              and exists (select 1 from job_slides s where s.job_worker_id = w.id and s.kind = 'complete'))
      into v_open, v_done
      from job_workers w where w.job_id = v_job;

    if v_open > 0 and v_open = v_done and v_status = 'Working' then
      perform apply_job_status_action(v_job, 'crew_finishes', null);
      update jobs set follow_up_at = now(),
                      follow_up_note = 'Work done — waiting on the balance, then the Square invoice'
       where id = v_job;
      insert into payouts (job_worker_id)
      select w.id from job_workers w where w.job_id = v_job and w.released_at is null and w.entity_id is not null
      on conflict (job_worker_id) do nothing;
    end if;
  end if;
  return new;
end $$;
comment on function on_job_slide() is 'On the way when a crew member goes online; Pending balance (with hours and payouts) when every worker has completed. A crew member''s seat takes its leader''s hours.';

-- ---------- status moves: send_quote checks the seats --------------------------------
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

  return v_move.to_status;
end $$;
revoke execute on function apply_job_status_action(uuid, text, text) from public, anon, authenticated;

-- ---------- the customer's quote: the sum of the seats --------------------------------
drop view if exists v_customer_jobs;
create view v_customer_jobs as
select
  j.id                                                     as job_id,
  j.job_id                                                 as job_number,
  coalesce(j.title, sc.name)                               as title,
  sc.name                                                  as service,
  j.status,
  coalesce((select s.customer_label from job_statuses s where s.code = j.status), j.status)  as status_label,
  er.name                                                  as ending_reason,
  coalesce(j.confirmed_arrival_date, j.arrival_date)       as job_date,
  coalesce(j.confirmed_arrival_time, j.arrival_time)       as arrival_time,
  j.confirmed_arrival_end_time                             as arrival_end_time,
  (select jsonb_agg(jsonb_build_object('date', aw.date, 'start', aw.start_time, 'end', aw.end_time) order by aw.sort_order)
     from job_arrival_windows aw where aw.job_id = j.id)   as arrival_windows,
  (select array_agg(st.address order by st.position) from job_stops st where st.job_id = j.id) as stop_addresses,
  j.onsite_same_as_payer,
  j.onsite_name,
  j.onsite_phone,
  j.customer_description                                   as description,
  j.category_answers,
  j.site_parking,
  j.site_access,
  j.site_rules,
  j.site_flags,
  -- The quote: only once it has been sent.
  case when q.shown then j.quote_type end                  as quote_type,
  case when q.shown then j.quote_fixed_total end           as quote_fixed_total,
  case when q.shown then j.quote_hourly_rate end           as quote_hourly_rate,
  case when q.shown then j.quote_min_hours end             as quote_min_hours,
  case when q.shown then j.quote_est_hours end             as quote_est_hours,
  case when q.shown then j.seats_needed end                as quote_seats,
  -- The seats by role, e.g. Driver x1, Helper x2 (no names, no pay per person).
  case when q.shown then (select jsonb_agg(jsonb_build_object('role', x.role, 'count', x.n) order by x.first_sort)
     from (select coalesce(nullif(trim(w.role), ''), 'Crew') as role, count(*) as n, min(w.sort_order) as first_sort
             from job_workers w where w.job_id = j.id and w.released_at is null
            group by coalesce(nullif(trim(w.role), ''), 'Crew')) x) end as quote_seat_lines,
  case when q.shown then q.crew_pay end                    as quote_crew_pay,
  case when q.shown then q.other_costs end                 as quote_other_costs,
  case when q.shown then coalesce(j.commission_percent_snapshot, s.default_commission_percent) end  as quote_commission_percent,
  case when q.shown then round(q.base * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2) end as quote_commission,
  case when q.shown then j.pos_fee_percent end             as quote_pos_fee_percent,
  case when q.shown then round(q.base * j.pos_fee_percent / 100.0, 2) end as quote_pos_fee,
  case when q.shown then 5.0 end                           as quote_cag_fee,
  case when q.shown then round(q.base
                             + round(q.base * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2)
                             + round(q.base * j.pos_fee_percent / 100.0, 2), 2) end as quote_total,
  j.quote_sent_at,
  j.quote_accepted_at,
  case when j.status in ('Booked','On the way','Working','Pending balance','Completed') then
    (select jsonb_agg(jsonb_build_object(
              'first_name', split_part(coalesce(cm.name, p.full_name, e.entity_name), ' ', 1),
              'photo_path', e.photo_path,
              'vehicles', (select array_agg(li.name) from list_items li where li.id = any(e.vehicle_type_ids)))
            order by cw.sort_order, cw.created_at)
       from job_workers cw
       join entities e on e.id = cw.entity_id
       left join profiles p on p.id = e.profile_id
       left join crew_members cm on cm.id = cw.crew_member_id
      where cw.job_id = j.id and cw.released_at is null)
  end                                                      as crew,
  coalesce(pm.status, 'none')                              as payment_status,
  pm.square_link                                           as payment_link,
  pm.amount_invoiced,
  pm.amount_paid,
  pm.tip,
  pm.amount_refunded,
  pm.due_on,
  (pm.status in ('unpaid','partly_paid') and pm.due_on < current_date) as payment_overdue,
  exists (select 1 from signed_agreements sa join agreement_texts t on t.id = sa.agreement_text_id
           where sa.profile_id = auth.uid() and t.kind = 'customer') as agreement_signed
from jobs j
cross join settings s
left join list_items sc on sc.id = j.service_category_id
left join list_items er on er.id = j.ending_reason_id
left join lateral (
  select * from customer_payments cp where cp.job_id = j.id order by cp.created_at desc limit 1
) pm on true
cross join lateral (
  select
    (j.quote_sent_at is not null and j.quote_type is not null) as shown,
    (select coalesce(sum(seat_pay(w)), 0) from job_workers w
      where w.job_id = j.id and w.released_at is null) as crew_pay,
    coalesce((select sum(c.amount) from job_costs c where c.job_id = j.id), 0) as other_costs
) q0
cross join lateral (
  -- Crew pay + other costs + CAG is the base the commission % and POS fee % are taken from.
  select q0.shown, q0.crew_pay, q0.other_costs, q0.crew_pay + q0.other_costs + 5.0 as base
) q
where s.id = true
  and j.customer_profile_id = auth.uid()
  and j.status <> 'Archived';
comment on view v_customer_jobs is 'The signed-in customer''s jobs: plain-word status, the quote as pay plus fees (once sent), crew first names and vehicles once booked, and the Square payment. Never internal notes.';
grant select on v_customer_jobs to authenticated;

-- ---------- the worker's jobs: per seat --------------------------------------------
create view v_worker_jobs as
select
  j.id                                                     as job_id,
  j.job_id                                                 as job_number,
  coalesce(j.title, sc.name)                               as title,
  sc.name                                                  as service,
  z.name                                                   as zone,
  j.status,
  case
    when seat.id is null and o.outcome = 'offered'                 then 'Offered'
    when seat.id is null and j.queued_at is not null and j.status = 'Quote accepted' then 'Open board'
    when j.status in ('Pending review','Being reviewed','Quoted','Quote accepted') then 'Pending'
    when j.status in ('Assigned','Pending deposit','Booked')       then 'Scheduled'
    else j.status
  end                                                      as worker_status,
  coalesce(j.confirmed_arrival_date, j.arrival_date)       as job_date,
  coalesce(j.confirmed_arrival_time, j.arrival_time)       as arrival_time,
  j.confirmed_arrival_end_time                             as arrival_end_time,
  seat.be_online_by,
  seat.id                                                  as my_job_worker_id,
  coalesce(seat.is_leader, false)                          as my_is_leader,
  coalesce(seat.is_point_of_contact, false)                as my_is_point_of_contact,
  (seat.id is not null)                                    as on_crew,
  o.outcome                                                as offer_outcome,
  o.offered_at,
  o.expires_at,
  o.opened_at                                              as offer_opened_at,
  o.held_at                                                as offer_held_at,
  o.hold_minutes                                           as offer_hold_minutes,
  seat.available_date                                      as my_available_date,
  seat.available_from                                      as my_available_from,
  seat.available_to                                        as my_available_to,
  (select jsonb_agg(jsonb_build_object('date', aw.date, 'start', aw.start_time, 'end', aw.end_time) order by aw.sort_order)
     from job_arrival_windows aw where aw.job_id = j.id)   as arrival_windows,
  j.seats_needed,
  job_seats_taken(j.id)                                    as seats_taken,
  seat.role                                                as my_seat_role,
  (select e.entity_kind from entities e where e.id = me.eid) as my_entity_kind,
  -- The seats on the ticket still open, each with its role and pay, so a worker can pick one.
  (select jsonb_agg(jsonb_build_object('id', os.id, 'role', os.role, 'pay_type', os.pay_type,
            'rate', os.regular_rate, 'est_hours', os.regular_hours, 'min_hours', os.min_hours,
            'pay', seat_pay(os)) order by os.sort_order, os.created_at)
     from job_workers os where os.job_id = j.id and os.entity_id is null and os.released_at is null) as open_seats,
  -- Seats my crew's people fill on this job (I am the crew leader).
  (select jsonb_agg(jsonb_build_object('id', ms.id, 'role', ms.role, 'member_id', ms.crew_member_id,
            'member_name', cm.name) order by ms.sort_order, ms.created_at)
     from job_workers ms join crew_members cm on cm.id = ms.crew_member_id
    where ms.job_id = j.id and ms.entity_id = me.eid and ms.released_at is null) as my_crew_seats,
  (select count(*) from job_stops st where st.job_id = j.id) as stop_count,
  rv.revealed,
  case when rv.revealed then
    case when j.onsite_same_as_payer then j.customer_name else coalesce(j.onsite_name, j.customer_name) end
  end                                                      as customer_name,
  case when rv.revealed then
    case when j.onsite_same_as_payer then j.customer_phone else coalesce(j.onsite_phone, j.customer_phone) end
  end                                                      as customer_phone,
  case when rv.revealed then
    (select array_agg(st.address order by st.position) from job_stops st where st.job_id = j.id)
  end                                                      as stop_addresses,
  j.site_parking,
  j.site_access,
  j.site_rules,
  j.site_flags,
  j.details                                                as site_details,
  j.customer_description                                   as description,
  j.category_answers,
  (select array_agg(coalesce(n.item_name, li.name) || case when n.quantity > 1 then ' ×' || n.quantity else '' end order by n.created_at)
     from job_needs n left join list_items li on li.id = n.list_item_id
    where n.job_id = j.id)                                 as needs,
  (select jsonb_agg(jsonb_build_object(
            'name', coalesce(cm.name, p.full_name, e.entity_name),
            'role', cw.role,
            'is_leader', cw.is_leader,
            'is_point_of_contact', cw.is_point_of_contact,
            'is_me', cw.entity_id = me.eid,
            'phone', case when rv.revealed then coalesce(p.phone, e.poc_phone) end)
          order by cw.sort_order, cw.created_at)
     from job_workers cw
     join entities e on e.id = cw.entity_id
     left join profiles p on p.id = e.profile_id
     left join crew_members cm on cm.id = cw.crew_member_id
    where cw.job_id = j.id and cw.released_at is null)     as crew,
  -- My pay: my seat's pay once I am on it; before, the best-paid open seat.
  case
    when seat.id is not null then seat_pay((select w2 from job_workers w2 where w2.id = seat.id))
    else (select max(seat_pay(os)) from job_workers os
           where os.job_id = j.id and os.entity_id is null and os.released_at is null)
  end                                                      as estimated_pay,
  j.quote_type,
  j.quote_fixed_total,
  j.quote_hourly_rate,
  j.quote_min_hours,
  j.quote_est_hours,
  s.transfer_fee_percent,
  d.full_name                                              as dispatcher_name,
  d.phone                                                  as dispatcher_phone
from jobs j
cross join (select my_entity_id() as eid) me
cross join settings s
left join lateral (
  select w.* from job_workers w
   where w.job_id = j.id and w.entity_id = me.eid and w.released_at is null and w.crew_member_id is null
   order by w.created_at desc limit 1
) seat on true
left join lateral (
  select o2.* from job_offers o2
   where o2.job_id = j.id and o2.entity_id = me.eid
   order by o2.created_at desc limit 1
) o on true
left join list_items sc on sc.id = j.service_category_id
left join list_items z on z.id = j.zone_id
left join entity_rates r on r.entity_id = me.eid and r.service_category_id = j.service_category_id
left join profiles d on d.id = j.owner_dispatcher_id
cross join lateral (
  select (j.status in ('On the way','Working','Pending balance','Completed')
          or job_arrival_at(j) - make_interval(mins => s.contact_reveal_minutes) <= now()) as revealed
) rv
where s.id = true
  and me.eid is not null
  and j.status <> 'Archived'
  and (
    seat.id is not null
    or (o.outcome = 'offered' and o.expires_at > now())
    or (j.queued_at is not null and j.status = 'Quote accepted')
  );
comment on view v_worker_jobs is 'Per seat (078). The signed-in worker''s offers (while their clock runs), open-board jobs and their own jobs, with the customer''s arrival windows. Customer name, phone and addresses stay hidden until contact_reveal_minutes before arrival (Chicago time). No invoice, commission or other crew members'' pay.';
grant select on v_worker_jobs to authenticated;

