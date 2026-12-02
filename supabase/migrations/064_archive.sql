-- =====================================================================
-- 064 — archive a job ticket
--
-- Archive is an exit that works from any status, including the closed ones.
-- An archived job stays in the database. It is hidden from every regular
-- list (the dispatcher's jobs, Home, the work queue, the worker's jobs, and the
-- customer's My jobs). The Jobs page can show archived jobs when the box is
-- ticked. The status it had before archiving is kept, so it can be restored
-- later.
--
-- Adds:
--   * the Archived status (job_statuses, closed, an ending)
--   * the archive_job move, from any status (from_status '@')
--   * jobs.archived_from_status, the status the job had when archived
--   * apply_job_status_action and set_job_status, updated for '@' moves
--   * the customer and worker views exclude archived jobs (at the end of this file)
-- Safe to re-run.
-- =====================================================================

insert into job_statuses (code, staff_label, customer_label, sort_order, is_ending, is_closed)
values ('Archived', 'Archived', 'Archived', 950, true, true)
on conflict (code) do update set
  staff_label = excluded.staff_label,
  customer_label = excluded.customer_label,
  sort_order = excluded.sort_order,
  is_ending = excluded.is_ending,
  is_closed = excluded.is_closed;

-- '@' means "from any status", closed ones included.
insert into job_status_moves (action_key, from_status, to_status, who, needs_reason, description, button_label)
values ('archive_job', '@', 'Archived', '{staff}', false,
        'Archive the job: it leaves every regular list but stays in the database', 'Archive job')
on conflict (action_key) do update set
  from_status = excluded.from_status, to_status = excluded.to_status, who = excluded.who,
  needs_reason = excluded.needs_reason, description = excluded.description, button_label = excluded.button_label;

alter table jobs add column if not exists archived_from_status text;
comment on column jobs.archived_from_status is 'The status the job had when it was archived. Used to restore it.';

alter table jobs drop constraint if exists jobs_status_check;
alter table jobs add constraint jobs_status_check check (status in (
  'Inquiry', 'Assigning', 'Queued',
  'Pending review', 'Being reviewed', 'Quoted', 'Quote accepted', 'Assigned',
  'Pending deposit', 'Booked', 'On the way', 'Working', 'Pending balance',
  'Completed', 'Cancelled', 'Lost', 'Rejected', 'Archived'));

-- ---------- one move, checked against the table ---------------------------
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
          or m.from_status = '@'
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
         ending_note = case when v_move.needs_reason then trim(p_reason) else ending_note end,
         archived_from_status = case when v_move.to_status = 'Archived' then v_cur else archived_from_status end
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
          or m.from_status = '@'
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
grant execute on function set_job_status(uuid, text, text) to authenticated;

-- ---------- views: archived jobs are hidden from customers and workers -------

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
  and j.status <> 'Archived'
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
where j.customer_profile_id = auth.uid()
  and j.status <> 'Archived';
comment on view v_customer_jobs is 'The signed-in customer''s jobs: plain-word status (canvas 2.1.1), quote, crew first names and vehicles once booked, and the Square payment. Never payout, commission or internal notes.';
grant select on v_customer_jobs to authenticated;
