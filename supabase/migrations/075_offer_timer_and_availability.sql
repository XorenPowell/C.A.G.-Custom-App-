-- =====================================================================
-- 075 — the offer timer, "Need time", and the worker's availability
--
-- An offer now runs on two clocks, both set by the Local Admin:
--   1. offer_open_seconds (default 60): the worker has this long to open it.
--   2. offer_accept_seconds (default 60): once opened, this long to take it.
--   A worker who needs to check their schedule presses "Need time" once and
--   picks 1 to need_time_max_minutes (default 3, at most 10 by default); the
--   offer waits that long instead. The dispatcher gets an alert (074), and
--   the request is kept on the offer (held_at, hold_minutes).
-- When a clock runs out the offer times out and the next worker is offered.
-- There is no server timer: expire_offers runs whenever the job, the worker's
-- jobs or the ticket is opened, and the worker's phone calls it when its
-- countdown reaches zero.
--
-- Taking a seat needs the worker's availability: a date and a from/to time
-- inside one of the customer's arrival windows. It is kept on the seat
-- (available_date, available_from, available_to) so the dispatcher can pick
-- the confirmed time at Book.
--
-- The offers running out with seats still open alerts the dispatcher.
-- Replaces take_offer(uuid) with take_offer(uuid, date, time, time).
-- Requires 063, 067, 069, 074. Safe to re-run.
-- =====================================================================

-- ---------- settings the Local Admin controls ---------------------------------
alter table settings add column if not exists offer_open_seconds    integer not null default 60;
alter table settings add column if not exists offer_accept_seconds  integer not null default 60;
alter table settings add column if not exists need_time_default_minutes integer not null default 3;
alter table settings add column if not exists need_time_max_minutes integer not null default 10;
comment on column settings.offer_open_seconds is 'How long a worker has to open an offer before it passes to the next worker.';
comment on column settings.offer_accept_seconds is 'Once opened, how long the worker has to take it.';
comment on column settings.need_time_default_minutes is 'The time a worker asks for by default when they press Need time.';
comment on column settings.need_time_max_minutes is 'The most time a worker may ask for to check their schedule.';

-- ---------- what happened on each offer ----------------------------------------
alter table job_offers add column if not exists opened_at    timestamptz;
alter table job_offers add column if not exists held_at      timestamptz;
alter table job_offers add column if not exists hold_minutes integer;
comment on column job_offers.opened_at is 'When the worker opened the offer. Starts the accept clock.';
comment on column job_offers.held_at is 'When the worker pressed Need time to check their schedule.';
comment on column job_offers.hold_minutes is 'How many minutes they asked for.';

-- ---------- the worker's availability on their seat ----------------------------
alter table job_workers add column if not exists available_date date;
alter table job_workers add column if not exists available_from time;
alter table job_workers add column if not exists available_to   time;
comment on column job_workers.available_date is 'The day the worker said they can do the job, inside the customer''s windows.';
comment on column job_workers.available_from is 'From when they are available that day.';
comment on column job_workers.available_to is 'Until when they are available that day.';

-- ---------- the Local Admin sets the clocks ------------------------------------
create or replace function set_offer_timing(p_open int, p_accept int, p_hold_default int, p_hold_max int)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'local_admin' then
    raise exception 'Only the Local Admin can change the offer timing';
  end if;
  if p_open < 10 or p_accept < 10 then
    raise exception 'Give each offer at least 10 seconds';
  end if;
  if p_hold_max < 1 or p_hold_default < 1 or p_hold_default > p_hold_max then
    raise exception 'Need time must be at least 1 minute, and the default no more than the most';
  end if;
  update settings
     set offer_open_seconds = p_open, offer_accept_seconds = p_accept,
         need_time_default_minutes = p_hold_default, need_time_max_minutes = p_hold_max,
         dispatch_wait_seconds = p_open
   where id = true;
end $$;
grant execute on function set_offer_timing(int, int, int, int) to authenticated;

create or replace view v_app_settings as
select dispatch_wait_seconds, contact_reveal_minutes, rating_threshold, expiring_soon_days, crew_cap,
       offer_open_seconds, offer_accept_seconds, need_time_default_minutes, need_time_max_minutes
  from settings
 where id = true;
comment on view v_app_settings is 'Settings the phone app needs (offer clocks, contact reveal, rating threshold). Leaves out fees and goals.';
grant select on v_app_settings to authenticated;

-- ---------- the next offer, with the open clock; alert when they run out -------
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
  select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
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

-- ---------- times out an offer whose clock ran out ------------------------------
-- Safe for anyone to call: it only acts on an offer that has already expired.
create or replace function expire_offers(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_offer job_offers%rowtype;
begin
  perform 1 from jobs where id = p_job for update;
  select * into v_offer from job_offers
   where job_id = p_job and outcome = 'offered' and expires_at <= now()
   limit 1;
  if not found then
    return 'none';
  end if;
  update job_offers set outcome = 'timed_out', responded_at = now() where id = v_offer.id;
  return cascade_next(p_job);
end $$;
comment on function expire_offers(uuid) is 'Times out the job''s current offer if its clock has run out, and offers the next worker.';
grant execute on function expire_offers(uuid) to authenticated;

-- Every expired offer the signed-in worker can see (their home screen).
create or replace function expire_my_offers() returns int
language plpgsql security definer set search_path = public as $$
declare
  v_job uuid;
  v_count int := 0;
begin
  for v_job in
    select distinct o.job_id from job_offers o
     where o.entity_id = my_entity_id() and o.outcome = 'offered' and o.expires_at <= now()
  loop
    perform expire_offers(v_job);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
grant execute on function expire_my_offers() to authenticated;

-- ---------- the worker opens the offer: the accept clock starts ----------------
create or replace function open_offer(p_job uuid) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_accept int := coalesce((select offer_accept_seconds from settings where id = true), 60);
  v_offer job_offers%rowtype;
begin
  perform expire_offers(p_job);
  select * into v_offer from job_offers
   where job_id = p_job and entity_id = my_entity_id() and outcome = 'offered';
  if not found then
    return null;
  end if;
  if v_offer.opened_at is null then
    update job_offers set opened_at = now(), expires_at = now() + make_interval(secs => v_accept)
     where id = v_offer.id
     returning expires_at into v_offer.expires_at;
  end if;
  return v_offer.expires_at;
end $$;
comment on function open_offer(uuid) is 'The offered worker opens the offer: the accept clock starts (once).';
grant execute on function open_offer(uuid) to authenticated;

-- ---------- Need time to check schedule ----------------------------------------
create or replace function hold_offer(p_job uuid, p_minutes int) returns timestamptz
language plpgsql security definer set search_path = public as $$
declare
  v_max int := coalesce((select need_time_max_minutes from settings where id = true), 10);
  v_offer job_offers%rowtype;
  v_name text;
begin
  perform expire_offers(p_job);
  select * into v_offer from job_offers
   where job_id = p_job and entity_id = my_entity_id() and outcome = 'offered';
  if not found then
    raise exception 'This offer is no longer open to you';
  end if;
  if v_offer.held_at is not null then
    raise exception 'You already asked for time on this offer';
  end if;
  if p_minutes is null or p_minutes < 1 or p_minutes > v_max then
    raise exception 'Ask for 1 to % minutes', v_max;
  end if;

  update job_offers
     set held_at = now(), hold_minutes = p_minutes,
         opened_at = coalesce(opened_at, now()),
         expires_at = now() + make_interval(mins => p_minutes)
   where id = v_offer.id
   returning expires_at into v_offer.expires_at;

  select entity_name into v_name from entities where id = my_entity_id();
  perform alert_job_dispatcher(p_job, 'worker_needs_time',
    format('%s needs %s min to check their schedule', coalesce(v_name, 'A worker'), p_minutes),
    'On ' || (select job_id from jobs where id = p_job) || '. The offer waits for them, then moves on.');
  return v_offer.expires_at;
end $$;
comment on function hold_offer(uuid, int) is 'The offered worker asks for time to check their schedule (once). The dispatcher is alerted.';
grant execute on function hold_offer(uuid, int) to authenticated;

-- ---------- a take: needs the worker's availability -----------------------------
drop function if exists take_offer(uuid);
create or replace function take_offer(p_job uuid, p_date date, p_from time, p_to time) returns text
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_seats int;
  v_taken int;
  v_status text;
  v_queued timestamptz;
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

  -- Inside one of the customer's windows, when the job has any.
  if exists (select 1 from job_arrival_windows where job_id = p_job)
     and not exists (
       select 1 from job_arrival_windows w
        where w.job_id = p_job and w.date = p_date
          and (w.start_time is null or p_from >= w.start_time)
          and (w.end_time is null or p_to <= w.end_time)) then
    raise exception 'Pick a time inside one of the customer''s arrival windows';
  end if;

  select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
  if v_taken >= v_seats then
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = p_job and entity_id = me and outcome in ('offered','waiting');
    return 'already_gone';
  end if;

  insert into job_workers (job_id, entity_id, assigned_via, assigned_at, is_leader, is_point_of_contact,
                           sort_order, available_date, available_from, available_to)
  values (p_job, me, case when v_queued is not null then 'queue' else 'offer' end, now(),
          v_taken = 0, v_taken = 0, v_taken, p_date, p_from, p_to);

  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = p_job and entity_id = me and outcome in ('offered','waiting');

  if not crew_check_full(p_job) and v_queued is null then
    perform cascade_next(p_job);
  end if;
  return 'taken';
end $$;
comment on function take_offer(uuid, date, time, time) is 'A worker takes a seat from their offer or the open board, saying when they are available inside the customer''s windows.';
grant execute on function take_offer(uuid, date, time, time) to authenticated;

-- ---------- the worker's jobs: offer clocks and the customer's windows ---------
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
  (select count(*) from job_workers cw2 where cw2.job_id = j.id and cw2.released_at is null) as seats_taken,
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
