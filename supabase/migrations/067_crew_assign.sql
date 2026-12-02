-- =====================================================================
-- 067 — assigning crew: hand pick, offer one by one, open board
--
-- Every change to who is on a job now goes through a database function, so
-- the seat count and the status always agree. The job form no longer deletes
-- and re-adds crew rows on save (that wiped slides and photos links).
--
-- Adds:
--   * assign_worker(job, entity)       staff hand pick. Fills the last seat ->
--                                      Assigned. Copies standing fees; uses
--                                      the quoted pay, or the roster rate when
--                                      the job has no quoted pay.
--   * remove_worker(job_worker)        staff take a worker off. Before the job
--                                      starts the row is deleted; after, it is
--                                      released so its slides stay. An open
--                                      seat on an Assigned job -> Quote accepted.
--   * set_offer_list(job, entities[])  staff set who the job is offered to, in
--                                      order (job_pool). release_to_cascade (063)
--                                      starts the offers; advance_cascade skips.
--   * send_to_open_board(job)          staff put the job on the open board
--                                      (queued_at). Offers not answered are
--                                      withdrawn. The cascade running out does
--                                      the same (063).
--   * pass_offer(job)                  the offered worker says no; the next on
--                                      the list is offered. take_offer now also
--                                      offers the next worker while seats are open.
--   * the open board is open to every worker, not only the offer list:
--     take_offer and v_worker_jobs changed to match. worker_status says
--     'Open board'.
--   * job_worker_pay leaves out released seats, so a worker who gave the job
--     back is not counted in the payout.
-- Requires 063-066. Safe to re-run.
-- =====================================================================

-- ---------- pay: released seats do not count ---------------------------------
create or replace view job_worker_pay with (security_invoker = on) as
select
  w.id                as job_worker_id,
  w.job_id,
  w.entity_id,
  coalesce(f.fees_total, 0)                                as fees_total,
  case when w.pay_type = 'flat'
       then coalesce(w.flat_pay, 0)
       else (w.regular_hours * w.regular_rate)
          + (w.travel_hours * w.travel_rate)
          + (w.other_hours  * w.other_rate)
  end + coalesce(f.fees_total, 0)                          as calculated_pay,
  coalesce(
    w.total_pay_override,
    case when w.pay_type = 'flat'
         then coalesce(w.flat_pay, 0)
         else (w.regular_hours * w.regular_rate)
            + (w.travel_hours * w.travel_rate)
            + (w.other_hours  * w.other_rate)
    end + coalesce(f.fees_total, 0)
  )                                                        as effective_pay
from job_workers w
left join lateral (
  select sum(amount) as fees_total
  from job_worker_fees
  where job_worker_id = w.id
) f on true
where w.released_at is null;
comment on view job_worker_pay is 'Pay per seat still on the job: hourly (hours x rate) or flat, plus fees. The override wins when set. Released seats are left out.';

-- ---------- after a seat is filled: full crew -> Assigned ---------------------
-- Not callable from outside; the functions below call it after their checks.
create or replace function crew_check_full(p_job uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_seats int;
  v_taken int;
  v_status text;
begin
  select seats_needed, status into v_seats, v_status from jobs where id = p_job;
  select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
  if v_taken < v_seats then
    return false;
  end if;
  -- Full: nobody else is offered it, and it leaves the open board.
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

-- ---------- hand pick ----------------------------------------------------------
create or replace function assign_worker(p_job uuid, p_entity uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_job   jobs%rowtype;
  v_taken int;
  v_rate  entity_rates%rowtype;
  v_seat  uuid;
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
  select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
  if v_taken >= v_job.seats_needed then
    raise exception 'Every seat is filled (% of %). Raise seats needed or remove a worker first', v_taken, v_job.seats_needed;
  end if;

  -- No quoted pay: start from the worker's roster rate for this service.
  -- With quoted pay, the insert is left blank and fill_seat_from_quote (065) fills it.
  if v_job.quote_type is null then
    select * into v_rate from entity_rates
     where entity_id = p_entity and service_category_id = v_job.service_category_id;
  end if;

  insert into job_workers (job_id, entity_id, assigned_via, assigned_at, is_leader, is_point_of_contact,
                           regular_rate, travel_rate, other_rate, sort_order)
  values (p_job, p_entity, 'manual', now(), v_taken = 0, v_taken = 0,
          coalesce(v_rate.regular_rate, 0), coalesce(v_rate.travel_rate, 0), coalesce(v_rate.other_rate, 0),
          v_taken)
  returning id into v_seat;

  insert into job_worker_fees (job_worker_id, description, amount, sort_order)
  select v_seat, coalesce(ef.fee_name, ef.description), ef.amount, ef.sort_order
    from entity_fees ef where ef.entity_id = p_entity;

  -- Their own offer, if any, is settled.
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and entity_id = p_entity and outcome in ('waiting','offered');

  perform crew_check_full(p_job);
  return v_seat;
end $$;
comment on function assign_worker(uuid, uuid) is 'Staff hand-pick a worker into an open seat. The last seat moves a Quote accepted job to Assigned.';
grant execute on function assign_worker(uuid, uuid) to authenticated;

-- ---------- take a worker off ---------------------------------------------------
create or replace function remove_worker(p_job_worker uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_job    uuid;
  v_status text;
begin
  select job_id into v_job from job_workers where id = p_job_worker and released_at is null;
  if v_job is null then
    raise exception 'That worker is not on this job';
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
    delete from job_workers where id = p_job_worker;
  end if;

  if v_status = 'Assigned' then
    perform apply_job_status_action(v_job, 'give_seat_back', null);
    update jobs set follow_up_at = now(), follow_up_note = 'A seat opened: fill the crew'
     where id = v_job;
  end if;
  return 'removed';
end $$;
comment on function remove_worker(uuid) is 'Staff take a worker off a job. An open seat on an Assigned job moves it back to Quote accepted.';
grant execute on function remove_worker(uuid) to authenticated;

-- ---------- the offer list ---------------------------------------------------
create or replace function set_offer_list(p_job uuid, p_entities uuid[]) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to change the offer list on this job';
  end if;
  delete from job_pool where job_id = p_job;
  insert into job_pool (job_id, entity_id, position)
  select p_job, e.id, e.ord - 1
    from unnest(p_entities) with ordinality as e(id, ord)
  on conflict (job_id, entity_id) do nothing;
  return coalesce(array_length(p_entities, 1), 0);
end $$;
comment on function set_offer_list(uuid, uuid[]) is 'Staff set who a job is offered to, in order. Start offers with release_to_cascade.';
grant execute on function set_offer_list(uuid, uuid[]) to authenticated;

-- ---------- the open board ---------------------------------------------------
create or replace function send_to_open_board(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to do that to this job';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if v_status <> 'Quote accepted' then
    raise exception 'Only a job in Quote accepted with an open seat goes on the open board (this job is %)', v_status;
  end if;
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and outcome in ('waiting','offered');
  update jobs set queued_at = now(), follow_up_at = now() + interval '1 hour',
                  follow_up_note = 'On the open board'
   where id = p_job;
  return 'open_board';
end $$;
comment on function send_to_open_board(uuid) is 'Staff put a Quote accepted job on the open board, where any worker can take a seat.';
grant execute on function send_to_open_board(uuid) to authenticated;

-- ---------- a take: from an offer, or from the open board -----------------------
create or replace function take_offer(p_job uuid) returns text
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

  select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
  if v_taken >= v_seats then
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = p_job and entity_id = me and outcome in ('offered','waiting');
    return 'already_gone';
  end if;

  insert into job_workers (job_id, entity_id, assigned_via, assigned_at, is_leader, is_point_of_contact, sort_order)
  values (p_job, me, case when v_queued is not null then 'queue' else 'offer' end, now(),
          v_taken = 0, v_taken = 0, v_taken);

  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = p_job and entity_id = me and outcome in ('offered','waiting');

  if not crew_check_full(p_job) and v_queued is null then
    -- Seats still open: offer the next worker on the list.
    perform cascade_next(p_job);
  end if;
  return 'taken';
end $$;
grant execute on function take_offer(uuid) to authenticated;

-- ---------- a worker passes on their offer ---------------------------------------
create or replace function pass_offer(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from jobs where id = p_job for update;
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and entity_id = my_entity_id() and outcome = 'offered';
  if not found then
    return 'already_gone';
  end if;
  perform cascade_next(p_job);
  return 'passed';
end $$;
comment on function pass_offer(uuid) is 'The offered worker says no; the next worker on the list is offered the job.';
grant execute on function pass_offer(uuid) to authenticated;

-- ---------- the worker's jobs: the open board is open to every worker ----------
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
    when seat.id is not null then pay.effective_pay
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
left join job_worker_pay pay on pay.job_worker_id = seat.id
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
    or o.outcome = 'offered'
    or (j.queued_at is not null and j.status = 'Quote accepted')
  );
comment on view v_worker_jobs is 'The signed-in worker''s offers, open-board jobs and their own jobs. Customer name, phone and addresses stay hidden until contact_reveal_minutes before arrival (Chicago time). No invoice, commission or other crew members'' pay.';
grant select on v_worker_jobs to authenticated;
