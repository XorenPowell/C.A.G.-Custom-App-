-- =====================================================================
-- 077 — crew accounts: members on file, and a crew filling several seats
--
-- A worker account is an individual or a crew (entities.entity_kind, 038:
-- 'individual', 'crew' or 'vendor'). A crew keeps its people on file
-- (crew_members: name, phone, photo). When a crew takes a job it can take
-- several seats at once, up to the open seats and the people it has on file,
-- and then names who is coming on each job.
--
-- One crew is still one seat row (job_workers), so its steps, photos and pay
-- stay together. The row now says how many of the job's seats it fills
-- (job_workers.seat_count). Every count of filled seats uses
-- job_seats_taken(job), the sum of seat_count, instead of counting rows.
--
-- Pay: a seat with seat_count N starts with the quoted pay for N people
-- (flat x N, or the estimated hours x N at the hourly rate).
--
-- Adds: crew_members, job_worker_members, job_workers.seat_count,
-- job_seats_taken, my_entity_kind, set_seat_members, set_seat_count.
-- Replaces: crew_check_full, cascade_next, on_job_worker_taken,
-- fill_seat_from_quote, assign_worker (now with seats), take_offer (now
-- with seats), apply_job_status_action, v_worker_jobs.
-- Requires 065, 067, 070, 071, 075. Safe to re-run.
-- =====================================================================

-- ---------- the crew's people ----------------------------------------------------
create table if not exists crew_members (
  id          uuid primary key default gen_random_uuid(),
  entity_id   uuid not null references entities(id) on delete cascade,
  name        text not null,
  phone       text,
  photo_path  text,
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);
comment on table crew_members is 'The people a crew account has on file. The crew names which of them come on each job.';
comment on column crew_members.photo_path is 'Storage path of the member''s photo in the entity-photos bucket (<entity_id>/...).';
comment on column crew_members.active is 'False when the member no longer works with the crew. Kept for past jobs.';
create index if not exists crew_members_entity_idx on crew_members (entity_id);

alter table crew_members enable row level security;
drop policy if exists crew_members_staff_all on crew_members;
create policy crew_members_staff_all on crew_members
  for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists crew_members_own on crew_members;
create policy crew_members_own on crew_members
  for all to authenticated
  using (entity_id = my_entity_id())
  with check (entity_id = my_entity_id());

-- ---------- how many seats a seat row fills, and who comes ----------------------
alter table job_workers add column if not exists seat_count integer not null default 1;
alter table job_workers drop constraint if exists job_workers_seat_count_check;
alter table job_workers add constraint job_workers_seat_count_check check (seat_count >= 1);
comment on column job_workers.seat_count is 'How many of the job''s seats this entity fills. 1 for an individual; a crew can fill several.';

create table if not exists job_worker_members (
  job_worker_id  uuid not null references job_workers(id) on delete cascade,
  crew_member_id uuid not null references crew_members(id) on delete restrict,
  primary key (job_worker_id, crew_member_id)
);
comment on table job_worker_members is 'Which of a crew''s people come on a job (one row per person).';
alter table job_worker_members enable row level security;
drop policy if exists job_worker_members_staff_all on job_worker_members;
create policy job_worker_members_staff_all on job_worker_members
  for all to authenticated using (is_staff()) with check (is_staff());
drop policy if exists job_worker_members_own_read on job_worker_members;
create policy job_worker_members_own_read on job_worker_members
  for select to authenticated using (job_worker_id in (select my_job_worker_ids()));

create or replace function job_seats_taken(p_job uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(seat_count), 0)::int from job_workers where job_id = p_job and released_at is null;
$$;
comment on function job_seats_taken(uuid) is 'Seats filled on a job: the sum of seat_count over the seats still on it.';
grant execute on function job_seats_taken(uuid) to authenticated;

create or replace function my_entity_kind() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(entity_kind, case when roster_size > 1 then 'crew' else 'individual' end)
    from entities where id = my_entity_id();
$$;
comment on function my_entity_kind() is 'individual, crew or vendor for the signed-in worker (derived from roster_size when not set).';
grant execute on function my_entity_kind() to authenticated;

-- ---------- a new seat starts with the quoted pay, for each of its people --------
create or replace function fill_seat_from_quote() returns trigger
language plpgsql set search_path = public as $$
declare
  j record;
begin
  if new.pay_type <> 'hourly' or new.flat_pay is not null or new.total_pay_override is not null
     or new.regular_hours <> 0 or new.regular_rate <> 0
     or new.travel_hours <> 0 or new.travel_rate <> 0
     or new.other_hours <> 0 or new.other_rate <> 0 then
    return new;
  end if;

  select quote_type, quote_fixed_total, quote_hourly_rate, quote_min_hours, quote_est_hours
    into j from jobs where id = new.job_id;

  if j.quote_type = 'fixed' and j.quote_fixed_total is not null then
    new.pay_type := 'flat';
    new.flat_pay := j.quote_fixed_total * new.seat_count;
  elsif j.quote_type = 'estimate' and j.quote_hourly_rate is not null then
    new.regular_rate  := j.quote_hourly_rate;
    new.regular_hours := coalesce(j.quote_est_hours, j.quote_min_hours, 0) * new.seat_count;
  end if;
  return new;
end $$;
comment on function fill_seat_from_quote() is 'A seat added with no pay starts with the job''s quoted pay per person, times the seats it fills.';

-- ---------- full crew -> Assigned, counting seats ---------------------------------
create or replace function crew_check_full(p_job uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_seats int;
  v_status text;
begin
  select seats_needed, status into v_seats, v_status from jobs where id = p_job;
  if job_seats_taken(p_job) < v_seats then
    return false;
  end if;
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and outcome in ('waiting','offered');
  if v_status = 'Quote accepted' then
    perform apply_job_status_action(p_job, 'fill_last_seat', null);
  end if;
  update jobs set queued_at = null, follow_up_at = now(), follow_up_note = 'Crew filled'
   where id = p_job;
  return true;
end $$;
revoke execute on function crew_check_full(uuid) from public, anon, authenticated;

create or replace function cascade_next(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_wait int := coalesce((select offer_open_seconds from settings where id = true), 60);
  v_seats int;
  v_taken int;
  v_next uuid;
  v_status text;
  v_queued timestamptz;
begin
  select seats_needed, status, queued_at into v_seats, v_status, v_queued from jobs where id = p_job;
  v_taken := job_seats_taken(p_job);
  if v_taken >= v_seats then
    return 'full';
  end if;
  if exists (select 1 from job_offers where job_id = p_job and outcome = 'offered') then
    return 'offered';
  end if;

  select id into v_next from job_offers
   where job_id = p_job and outcome = 'waiting'
   order by position limit 1;

  if v_next is not null then
    update job_offers
       set outcome = 'offered', offered_at = now(), opened_at = null, held_at = null, hold_minutes = null,
           expires_at = now() + make_interval(secs => v_wait)
     where id = v_next;
    return 'offered';
  end if;

  if v_status = 'Quote accepted' and v_queued is null then
    update jobs set queued_at = now(), follow_up_at = now(),
                    follow_up_note = 'Offers ran out — call workers or assign directly'
     where id = p_job;
    perform alert_job_dispatcher(p_job, 'offers_ran_out',
      'Offers ran out: ' || (select job_id from jobs where id = p_job),
      format('%s of %s seats filled. The job is on the open board.', v_taken, v_seats));
  end if;
  return 'queued';
end $$;
revoke execute on function cascade_next(uuid) from public, anon, authenticated;

create or replace function on_job_worker_taken() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = new.job_id and entity_id = new.entity_id and outcome in ('offered','waiting');

  if job_seats_taken(new.job_id) >= (select seats_needed from jobs where id = new.job_id) then
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = new.job_id and outcome in ('waiting','offered');
  elsif new.assigned_via is distinct from 'manual'
     or exists (select 1 from job_offers
                 where job_id = new.job_id and outcome in ('waiting','offered')) then
    perform cascade_next(new.job_id);
  end if;
  return new;
end $$;

-- ---------- hand pick, with how many seats ---------------------------------------
drop function if exists assign_worker(uuid, uuid);
create or replace function assign_worker(p_job uuid, p_entity uuid, p_seats int default 1) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_job   jobs%rowtype;
  v_taken int;
  v_rate  entity_rates%rowtype;
  v_seat  uuid;
  v_kind  text;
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
  if exists (select 1 from job_workers where job_id = p_job and entity_id = p_entity and released_at is null) then
    raise exception 'That worker is already on this job';
  end if;
  select coalesce(entity_kind, case when roster_size > 1 then 'crew' else 'individual' end)
    into v_kind from entities where id = p_entity;
  if coalesce(p_seats, 1) < 1 or (p_seats > 1 and v_kind = 'individual') then
    raise exception 'An individual fills one seat';
  end if;
  v_taken := job_seats_taken(p_job);
  if v_taken + p_seats > v_job.seats_needed then
    raise exception 'Only % of % seats are open', v_job.seats_needed - v_taken, v_job.seats_needed;
  end if;

  if v_job.quote_type is null then
    select * into v_rate from entity_rates
     where entity_id = p_entity and service_category_id = v_job.service_category_id;
  end if;

  insert into job_workers (job_id, entity_id, assigned_via, assigned_at, is_leader, is_point_of_contact,
                           regular_rate, travel_rate, other_rate, sort_order, seat_count)
  values (p_job, p_entity, 'manual', now(), v_taken = 0, v_taken = 0,
          coalesce(v_rate.regular_rate, 0), coalesce(v_rate.travel_rate, 0), coalesce(v_rate.other_rate, 0),
          v_taken, p_seats)
  returning id into v_seat;

  insert into job_worker_fees (job_worker_id, description, amount, sort_order)
  select v_seat, coalesce(ef.fee_name, ef.description), ef.amount, ef.sort_order
    from entity_fees ef where ef.entity_id = p_entity;

  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and entity_id = p_entity and outcome in ('waiting','offered');

  perform crew_check_full(p_job);
  return v_seat;
end $$;
comment on function assign_worker(uuid, uuid, int) is 'Staff hand-pick a worker (or a crew, for several seats) into open seats. The last seat moves a Quote accepted job to Assigned.';
grant execute on function assign_worker(uuid, uuid, int) to authenticated;

-- ---------- staff change how many seats a crew fills -----------------------------
create or replace function set_seat_count(p_seat uuid, p_seats int) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_job uuid;
  v_old int;
  v_kind text;
begin
  select w.job_id, w.seat_count,
         coalesce(e.entity_kind, case when e.roster_size > 1 then 'crew' else 'individual' end)
    into v_job, v_old, v_kind
    from job_workers w join entities e on e.id = w.entity_id
   where w.id = p_seat and w.released_at is null;
  if v_job is null then
    raise exception 'That seat is not on the job';
  end if;
  if not (is_staff() and my_job_access(v_job)) then
    raise exception 'You are not allowed to change the crew on this job';
  end if;
  perform 1 from jobs where id = v_job for update;
  if coalesce(p_seats, 0) < 1 or (p_seats > 1 and v_kind = 'individual') then
    raise exception 'An individual fills one seat';
  end if;
  if job_seats_taken(v_job) - v_old + p_seats > (select seats_needed from jobs where id = v_job) then
    raise exception 'That is more seats than the job needs';
  end if;
  update job_workers set seat_count = p_seats where id = p_seat;
  if p_seats < v_old and (select status from jobs where id = v_job) = 'Assigned' then
    perform apply_job_status_action(v_job, 'give_seat_back', null);
  else
    perform crew_check_full(v_job);
  end if;
end $$;
comment on function set_seat_count(uuid, int) is 'Staff change how many seats a crew fills. Pay is not changed: correct it in Crew pay.';
grant execute on function set_seat_count(uuid, int) to authenticated;

-- ---------- the crew names who is coming ----------------------------------------
create or replace function set_seat_members(p_seat uuid, p_members uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_seat job_workers%rowtype;
  v_count int := coalesce(array_length(p_members, 1), 0);
begin
  select * into v_seat from job_workers where id = p_seat and released_at is null;
  if not found then
    raise exception 'That seat is not on the job';
  end if;
  if not (v_seat.entity_id = my_entity_id() or (is_staff() and my_job_access(v_seat.job_id))) then
    raise exception 'Only the crew on this seat can name who is coming';
  end if;
  if v_count > v_seat.seat_count then
    raise exception 'This job has % seat(s) for your crew. Pick no more than that', v_seat.seat_count;
  end if;
  if exists (select 1 from unnest(p_members) m(id)
              where not exists (select 1 from crew_members cm
                                 where cm.id = m.id and cm.entity_id = v_seat.entity_id and cm.active)) then
    raise exception 'Pick people from your own crew list';
  end if;
  delete from job_worker_members where job_worker_id = p_seat;
  insert into job_worker_members (job_worker_id, crew_member_id)
  select p_seat, m.id from unnest(p_members) m(id);
  return v_count;
end $$;
comment on function set_seat_members(uuid, uuid[]) is 'The crew (or staff) names which of its people come on this job, up to the seats it fills.';
grant execute on function set_seat_members(uuid, uuid[]) to authenticated;

-- ---------- a take, with how many seats ------------------------------------------
drop function if exists take_offer(uuid, date, time, time);
create or replace function take_offer(p_job uuid, p_date date, p_from time, p_to time, p_seats int default 1)
returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_seats int;
  v_taken int;
  v_status text;
  v_queued timestamptz;
  v_kind text := my_entity_kind();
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
  if coalesce(p_seats, 1) < 1 then
    raise exception 'Take at least one seat';
  end if;
  if p_seats > 1 and v_kind = 'individual' then
    raise exception 'An individual takes one seat';
  end if;
  if p_seats > 1 and p_seats > (select count(*) from crew_members where entity_id = me and active) then
    raise exception 'You have % people on file. Add your crew members first', (select count(*) from crew_members where entity_id = me and active);
  end if;

  perform expire_offers(p_job);
  select seats_needed, status, queued_at into v_seats, v_status, v_queued from jobs where id = p_job for update;
  if not found then
    raise exception 'job not found';
  end if;

  if not (exists (select 1 from job_offers where job_id = p_job and entity_id = me and outcome = 'offered')
          or (v_queued is not null and v_status = 'Quote accepted')) then
    return 'already_gone';
  end if;
  if exists (select 1 from job_workers where job_id = p_job and entity_id = me and released_at is null) then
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

  v_taken := job_seats_taken(p_job);
  if v_taken >= v_seats then
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = p_job and entity_id = me and outcome in ('offered','waiting');
    return 'already_gone';
  end if;
  if v_taken + p_seats > v_seats then
    raise exception 'Only % seat(s) are open', v_seats - v_taken;
  end if;

  insert into job_workers (job_id, entity_id, assigned_via, assigned_at, is_leader, is_point_of_contact,
                           sort_order, available_date, available_from, available_to, seat_count)
  values (p_job, me, case when v_queued is not null then 'queue' else 'offer' end, now(),
          v_taken = 0, v_taken = 0, v_taken, p_date, p_from, p_to, p_seats);

  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = p_job and entity_id = me and outcome in ('offered','waiting');

  if not crew_check_full(p_job) and v_queued is null then
    perform cascade_next(p_job);
  end if;
  return 'taken';
end $$;
comment on function take_offer(uuid, date, time, time, int) is 'A worker (or a crew, for several seats) takes seats from their offer or the open board, saying when they are available inside the customer''s windows.';
grant execute on function take_offer(uuid, date, time, time, int) to authenticated;

-- ---------- status moves: Mark crew filled counts seats --------------------------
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

  if p_action = 'send_quote' and not (
       (v_job.quote_type = 'fixed' and coalesce(v_job.quote_fixed_total, 0) > 0)
    or (v_job.quote_type = 'estimate' and coalesce(v_job.quote_hourly_rate, 0) > 0
        and greatest(coalesce(v_job.quote_est_hours, 0), coalesce(v_job.quote_min_hours, 0)) > 0)) then
    raise exception 'Fill in the quoted pay (Workers section) and save before sending the quote';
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

-- ---------- the worker's jobs: seats counted, my crew's seats and people ---------
drop view if exists v_worker_jobs;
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
  coalesce(seat.seat_count, 1)                             as my_seat_count,
  (select e.entity_kind from entities e where e.id = me.eid) as my_entity_kind,
  (select array_agg(cm.id order by cm.name) from job_worker_members jm join crew_members cm on cm.id = jm.crew_member_id
    where jm.job_worker_id = seat.id)                      as my_member_ids,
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
            'name', coalesce(p.full_name, e.entity_name),
            'seats', cw.seat_count,
            'members', (select array_agg(cm.name order by cm.name) from job_worker_members jm
                          join crew_members cm on cm.id = jm.crew_member_id where jm.job_worker_id = cw.id),
            'is_leader', cw.is_leader,
            'is_point_of_contact', cw.is_point_of_contact,
            'is_me', cw.entity_id = me.eid,
            'phone', case when rv.revealed then coalesce(p.phone, e.poc_phone) end)
          order by cw.sort_order, cw.created_at)
     from job_workers cw
     join entities e on e.id = cw.entity_id
     left join profiles p on p.id = e.profile_id
    where cw.job_id = j.id and cw.released_at is null)     as crew,
  -- My pay on this job: my seat's pay once I am on it, else the quoted pay per entity.
  case
    when seat.id is not null then coalesce(seat.total_pay_override,
      case when seat.pay_type = 'flat' then coalesce(seat.flat_pay, 0)
           else seat.regular_hours * seat.regular_rate + seat.travel_hours * seat.travel_rate
              + seat.other_hours * seat.other_rate end
      + coalesce((select sum(f.amount) from job_worker_fees f where f.job_worker_id = seat.id), 0))
    when j.quote_type = 'fixed' then j.quote_fixed_total
    when j.quote_type = 'estimate' then
      round(j.quote_hourly_rate * greatest(coalesce(j.quote_est_hours, 0), coalesce(j.quote_min_hours, 0)), 2)
    else round(coalesce(j.quote_est_hours, j.estimated_duration_minutes / 60.0) * r.regular_rate, 2)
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
   where w.job_id = j.id and w.entity_id = me.eid and w.released_at is null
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
comment on view v_worker_jobs is 'The signed-in worker''s offers (while their clock runs), open-board jobs and their own jobs, with the customer''s arrival windows. Customer name, phone and addresses stay hidden until contact_reveal_minutes before arrival (Chicago time). No invoice, commission or other crew members'' pay.';
grant select on v_worker_jobs to authenticated;
