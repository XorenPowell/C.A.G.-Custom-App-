-- =====================================================================
-- 063 — the database uses the new status names and the status actions
--
-- * Every status change goes through apply_job_status_action(), which checks
--   the move against job_status_moves. set_job_status() (customers and staff,
--   with the role check) calls it too.
-- * Queued is no longer a status. A job in the queue is 'Quote accepted' with
--   queued_at set. Filling its last seat clears queued_at and moves it to
--   Assigned.
-- * The customer must accept the quote before the crew is offered.
-- * Crew actions: online = On the way, first photo = Working, complete =
--   Pending balance. Completed comes from balance_paid (staff, Square).
-- * The customer's My jobs label comes from job_statuses.
-- Requires migrations 061 and 062. Safe to re-run.
-- =====================================================================

-- ---------- one move, checked against the table ---------------------------
-- No sign-in check here: only other database functions call it, and they do
-- their own checks first. Nothing outside the database can run it.
create or replace function apply_job_status_action(p_job uuid, p_action text, p_reason text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_move job_status_moves%rowtype;
begin
  select status into v_cur from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;

  select m.* into v_move
    from job_status_moves m
   where m.action_key = p_action
     and (m.from_status = v_cur
          or (m.from_status = '*'
              and not exists (select 1 from job_statuses s where s.code = v_cur and s.is_closed)));
  if not found then
    raise exception 'That action cannot be done to a job that is %', v_cur;
  end if;

  if v_move.needs_reason and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason for this change';
  end if;

  update jobs
     set status = v_move.to_status,
         ending_note = case when v_move.needs_reason then trim(p_reason) else ending_note end
   where id = p_job;

  return v_move.to_status;
end $$;
revoke execute on function apply_job_status_action(uuid, text, text) from public, anon, authenticated;

-- The one way the app changes a status: checks who may do the move, then applies it.
create or replace function set_job_status(p_job uuid, p_action text, p_reason text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_move job_status_moves%rowtype;
  v_ok   boolean;
begin
  select status into v_cur from jobs where id = p_job;
  if not found then
    raise exception 'That job does not exist';
  end if;

  select m.* into v_move
    from job_status_moves m
   where m.action_key = p_action
     and (m.from_status = v_cur
          or (m.from_status = '*'
              and not exists (select 1 from job_statuses s where s.code = v_cur and s.is_closed)));
  if not found then
    raise exception 'That action cannot be done to a job that is %', v_cur;
  end if;

  v_ok := ('staff' = any(v_move.who) and is_staff() and my_job_access(p_job))
       or ('customer' = any(v_move.who) and exists (
             select 1 from jobs j where j.id = p_job and j.customer_profile_id = auth.uid()))
       or ('crew' = any(v_move.who) and exists (
             select 1 from job_workers jw
              where jw.job_id = p_job and jw.released_at is null
                and jw.entity_id = my_entity_id()));
  if not coalesce(v_ok, false) then
    raise exception 'You are not allowed to do that to this job';
  end if;

  return apply_job_status_action(p_job, p_action, p_reason);
end $$;
comment on function set_job_status(uuid, text, text) is 'The one way the app changes a job status. Checks the move and the caller; the change is logged by jobs_record_status.';
grant execute on function set_job_status(uuid, text, text) to authenticated;

-- A crew member gives their seat back after the crew was filled.
insert into job_status_moves (action_key, from_status, to_status, who, needs_reason, description, button_label)
values ('give_seat_back', 'Assigned', 'Quote accepted', '{staff,crew}', false,
        'A crew member gives their seat back, so the crew must be filled again', 'Seat given back')
on conflict (action_key) do update set
  from_status = excluded.from_status, to_status = excluded.to_status, who = excluded.who,
  needs_reason = excluded.needs_reason, description = excluded.description, button_label = excluded.button_label;

-- ---------- the customer accepts the quote ---------------------------------
create or replace function accept_quote(p_job uuid, p_signed_name text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_text uuid;
begin
  select status into v_status from jobs
   where id = p_job and customer_profile_id = auth.uid()
   for update;
  if not found then
    raise exception 'job not found';
  end if;
  if v_status <> 'Quoted' then
    raise exception 'this quote is no longer open';
  end if;

  if not exists (select 1 from signed_agreements sa join agreement_texts t on t.id = sa.agreement_text_id
                  where sa.profile_id = auth.uid() and t.kind = 'customer') then
    select id into v_text from agreement_texts
     where kind = 'customer' and effective_from <= current_date
     order by effective_from desc limit 1;
    if v_text is not null then
      if coalesce(trim(p_signed_name), '') = '' then
        return 'agreement_required';
      end if;
      insert into signed_agreements (agreement_text_id, profile_id, job_id, signed_name)
      values (v_text, auth.uid(), p_job, trim(p_signed_name))
      on conflict (profile_id, agreement_text_id) do nothing;
    end if;
  end if;

  perform apply_job_status_action(p_job, 'accept_quote', null);
  update jobs
     set quote_accepted_at = now(),
         follow_up_at = now(), follow_up_note = 'Quote accepted — offer the job to the crew'
   where id = p_job;
  return 'accepted';
end $$;
comment on function accept_quote(uuid, text) is 'Customer accepts a quote. Returns agreement_required when they still need to sign the customer agreement, else moves the job to Quote accepted.';
grant execute on function accept_quote(uuid, text) to authenticated;

-- ---------- the cascade: offers, then the queue ------------------------------
-- Sends the next waiting offer, or queues the job when nobody is left.
-- The queue is a flag: the job stays Quote accepted with queued_at set.
create or replace function cascade_next(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_wait int := coalesce((select dispatch_wait_seconds from settings where id = true), 60);
  v_seats int;
  v_taken int;
  v_next uuid;
begin
  select seats_needed into v_seats from jobs where id = p_job;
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
       set outcome = 'offered', offered_at = now(), expires_at = now() + make_interval(secs => v_wait)
     where id = v_next;
    return 'offered';
  end if;

  update jobs set queued_at = now(), follow_up_at = now(),
                  follow_up_note = 'Cascade ran out — call workers or assign directly'
   where id = p_job and status = 'Quote accepted';
  return 'queued';
end $$;
revoke execute on function cascade_next(uuid) from public, anon, authenticated;

-- Dispatcher: offer the job to its pool, in pool order. Only after the quote is accepted.
create or replace function release_to_cascade(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  if not is_staff() then
    raise exception 'only staff can release a job';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if v_status is null then
    raise exception 'job not found';
  end if;
  if v_status <> 'Quote accepted' then
    raise exception 'The customer must accept the quote before the crew is offered';
  end if;

  -- Start fresh: any offer not yet answered is withdrawn.
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and outcome in ('waiting','offered');

  insert into job_offers (job_id, entity_id, position, outcome)
  select p_job, jp.entity_id, row_number() over (order by jp.position) - 1, 'waiting'
    from job_pool jp
   where jp.job_id = p_job
     and not exists (select 1 from job_workers w
                      where w.job_id = p_job and w.entity_id = jp.entity_id and w.released_at is null);

  update jobs set queued_at = null, follow_up_at = now() + interval '1 hour',
                  follow_up_note = 'Watching the cascade'
   where id = p_job;

  return cascade_next(p_job);
end $$;
comment on function release_to_cascade(uuid) is 'Dispatcher offers an accepted job to its pool, one worker at a time, in pool order.';
grant execute on function release_to_cascade(uuid) to authenticated;

-- The current offer's window ran out (or staff skip it): pass it on.
create or replace function advance_cascade(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_offer record;
begin
  perform 1 from jobs where id = p_job for update;
  select * into v_offer from job_offers where job_id = p_job and outcome = 'offered' limit 1;
  if not found then
    return cascade_next(p_job);
  end if;

  if not (is_staff()
          or (v_offer.entity_id = my_entity_id() and v_offer.expires_at <= now() + interval '2 seconds')) then
    raise exception 'this offer has not expired yet';
  end if;

  update job_offers set outcome = 'timed_out', responded_at = now() where id = v_offer.id;
  return cascade_next(p_job);
end $$;
comment on function advance_cascade(uuid) is 'Times out the current offer and sends the next one. Staff any time; the offered worker once their window has passed.';
grant execute on function advance_cascade(uuid) to authenticated;

-- A take: from an offer, or from the queue. Filling the last seat moves the job to Assigned.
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
          or (v_queued is not null and v_status = 'Quote accepted'
              and exists (select 1 from job_pool where job_id = p_job and entity_id = me))) then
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

  insert into job_workers (job_id, entity_id, assigned_via, assigned_at, is_leader, is_point_of_contact)
  values (p_job, me, case when v_queued is not null then 'queue' else 'offer' end, now(),
          v_taken = 0, v_taken = 0);

  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = p_job and entity_id = me and outcome in ('offered','waiting');

  if v_taken + 1 >= v_seats then
    perform apply_job_status_action(p_job, 'fill_last_seat', null);
    update jobs set queued_at = null, follow_up_at = now(), follow_up_note = 'Crew filled'
     where id = p_job;
  end if;
  return 'taken';
end $$;
grant execute on function take_offer(uuid) to authenticated;

-- A worker gives their seat back before the job starts.
create or replace function give_back_job(p_job uuid, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_seat uuid;
  v_rule record;
  v_status text;
begin
  select id into v_seat from job_workers
   where job_id = p_job and entity_id = my_entity_id() and released_at is null
   for update;
  if v_seat is null then
    raise exception 'you are not on this job';
  end if;
  select status into v_status from jobs where id = p_job;
  if v_status in ('On the way','Working','Pending balance','Completed') then
    raise exception 'this job has already started — use Something''s up instead';
  end if;

  update job_workers set released_at = now(), is_leader = false, is_point_of_contact = false where id = v_seat;

  insert into job_events (job_id, kind, body, raised_by)
  values (p_job, 'give_back', p_note, auth.uid());

  if v_status = 'Assigned' then
    perform apply_job_status_action(p_job, 'give_seat_back', p_note);
  end if;

  update jobs
     set queued_at = now(), follow_up_at = now(),
         follow_up_note = 'A worker gave their seat back — fill the crew'
   where id = p_job and status = 'Quote accepted';

  select id, delta into v_rule from rating_rules where event_key = 'give_back' and active;
  if found then
    insert into rating_events (entity_id, rule_id, delta, job_id, created_by)
    values (my_entity_id(), v_rule.id, v_rule.delta, p_job, auth.uid());
  end if;
  return 'released';
end $$;
comment on function give_back_job(uuid, text) is 'Worker gives their seat back before the job starts. Alerts the dispatcher and applies the give_back rating rule if one exists.';
grant execute on function give_back_job(uuid, text) to authenticated;

-- ---------- the crew: slides and photos move the job -----------------------
create or replace function on_job_photo() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.kind = 'before' and exists (select 1 from jobs where id = new.job_id and status = 'On the way') then
    perform apply_job_status_action(new.job_id, 'crew_arrives', null);
  end if;
  return new;
end $$;

create or replace function on_job_slide() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_job uuid;
  v_status text;
  v_open integer;
  v_done integer;
  h record;
begin
  select w.job_id into v_job from job_workers w where w.id = new.job_worker_id;
  select status into v_status from jobs where id = v_job for update;

  if new.kind = 'online' and v_status = 'Booked' then
    perform apply_job_status_action(v_job, 'crew_on_the_way', null);

  elsif new.kind = 'complete' then
    -- This seat's hours from its own slides, unless a dispatcher corrected them.
    select * into h from slide_hours(new.job_worker_id);
    update job_workers w
       set travel_hours  = h.travel_hours,
           regular_hours = h.regular_hours,
           regular_rate  = case when w.regular_rate = 0 then coalesce(
                             (select r.regular_rate from entity_rates r join jobs j on j.id = w.job_id
                               where r.entity_id = w.entity_id and r.service_category_id = j.service_category_id), 0)
                           else w.regular_rate end,
           travel_rate   = case when w.travel_rate = 0 then coalesce(
                             (select r.travel_rate from entity_rates r join jobs j on j.id = w.job_id
                               where r.entity_id = w.entity_id and r.service_category_id = j.service_category_id), 0)
                           else w.travel_rate end
     where w.id = new.job_worker_id and w.hours_corrected_at is null;

    select count(*) filter (where w.released_at is null),
           count(*) filter (where w.released_at is null
                              and exists (select 1 from job_slides s where s.job_worker_id = w.id and s.kind = 'complete'))
      into v_open, v_done
      from job_workers w where w.job_id = v_job;

    if v_open > 0 and v_open = v_done and v_status = 'Working' then
      perform apply_job_status_action(v_job, 'crew_finishes', null);
      update jobs set follow_up_at = now(),
                      follow_up_note = 'Work done — waiting on the balance, then the Square invoice'
       where id = v_job;
      insert into payouts (job_worker_id)
      select w.id from job_workers w where w.job_id = v_job and w.released_at is null
      on conflict (job_worker_id) do nothing;
    end if;
  end if;
  return new;
end $$;
comment on function on_job_slide() is 'Moves the job to On the way when a crew member goes online, and to Pending balance (with hours and payouts) when the whole crew has completed.';


-- ---------- views: new status names ---------------------------------------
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
    when seat.id is null and j.queued_at is not null and j.status = 'Quote accepted' then 'In the queue'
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
  case
    when seat.id is not null and coalesce(pay.effective_pay, 0) > 0 then pay.effective_pay
    else round(coalesce(j.quote_est_hours, j.estimated_duration_minutes / 60.0) * r.regular_rate, 2)
  end                                                      as estimated_pay,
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
  and (
    seat.id is not null
    or o.outcome = 'offered'
    or (j.queued_at is not null and j.status = 'Quote accepted' and exists (select 1 from job_pool jp where jp.job_id = j.id and jp.entity_id = me.eid))
  );
comment on view v_worker_jobs is 'The signed-in worker''s offers, queue seats and jobs. Customer name, phone and addresses stay hidden until contact_reveal_minutes before arrival (Chicago time). No invoice, commission or other crew members'' pay.';
grant select on v_worker_jobs to authenticated;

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
  j.quote_type,
  j.quote_fixed_total,
  j.quote_hourly_rate,
  j.quote_min_hours,
  j.quote_est_hours,
  j.quote_sent_at,
  j.quote_accepted_at,
  case when j.status in ('Booked','On the way','Working','Pending balance','Completed') then
    (select jsonb_agg(jsonb_build_object(
              'first_name', split_part(coalesce(p.full_name, e.entity_name), ' ', 1),
              'photo_path', e.photo_path,
              'vehicles', (select array_agg(li.name) from list_items li where li.id = any(e.vehicle_type_ids)))
            order by cw.sort_order, cw.created_at)
       from job_workers cw
       join entities e on e.id = cw.entity_id
       left join profiles p on p.id = e.profile_id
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
left join list_items sc on sc.id = j.service_category_id
left join list_items er on er.id = j.ending_reason_id
left join lateral (
  select * from customer_payments cp where cp.job_id = j.id order by cp.created_at desc limit 1
) pm on true
where j.customer_profile_id = auth.uid();
comment on view v_customer_jobs is 'The signed-in customer''s jobs: plain-word status (canvas 2.1.1), quote, crew first names and vehicles once booked, and the Square payment. Never payout, commission or internal notes.';
grant select on v_customer_jobs to authenticated;
