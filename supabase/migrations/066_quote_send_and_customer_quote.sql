-- =====================================================================
-- 066 — sending a quote, accepting it, and the customer's quote
--
-- * Send quote needs the quoted pay filled in (065): a pay type and its
--   amount. It stamps quote_sent_at.
-- * Revise quote clears quote_sent_at and quote_accepted_at.
-- * Accept quote stamps quote_accepted_at, whoever presses it (the customer
--   or the dispatcher). The crew declining clears it.
--   All of this is in apply_job_status_action, so every path gets it.
-- * The customer sees the quote as pay plus fees: crew pay (per entity x
--   seats), other job costs, commission %, POS fee %, the CAG fee, and the
--   total. Same math as job_financials. Nothing shows until the quote is sent.
-- Requires 064 and 065. Safe to re-run.
-- =====================================================================

-- ---------- one move, checked against the table ---------------------------
create or replace function apply_job_status_action(p_job uuid, p_action text, p_reason text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_job  jobs%rowtype;
  v_move job_status_moves%rowtype;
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

  if v_move.needs_reason and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason for this change';
  end if;

  if p_action = 'send_quote' and not (
       (v_job.quote_type = 'fixed' and coalesce(v_job.quote_fixed_total, 0) > 0)
    or (v_job.quote_type = 'estimate' and coalesce(v_job.quote_hourly_rate, 0) > 0
        and greatest(coalesce(v_job.quote_est_hours, 0), coalesce(v_job.quote_min_hours, 0)) > 0)) then
    raise exception 'Fill in the quoted pay (Workers section) and save before sending the quote';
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

-- ---------- the customer's jobs, with the quote as pay plus fees -----------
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
  case when q.shown then q.crew_pay end                    as quote_crew_pay,
  case when q.shown then q.other_costs end                 as quote_other_costs,
  case when q.shown then s.default_commission_percent end  as quote_commission_percent,
  case when q.shown then round(q.base * s.default_commission_percent / 100.0, 2) end as quote_commission,
  case when q.shown then j.pos_fee_percent end             as quote_pos_fee_percent,
  case when q.shown then round(q.base * j.pos_fee_percent / 100.0, 2) end as quote_pos_fee,
  case when q.shown then 5.0 end                           as quote_cag_fee,
  case when q.shown then round(q.base
                             + round(q.base * s.default_commission_percent / 100.0, 2)
                             + round(q.base * j.pos_fee_percent / 100.0, 2), 2) end as quote_total,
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
cross join settings s
left join list_items sc on sc.id = j.service_category_id
left join list_items er on er.id = j.ending_reason_id
left join lateral (
  select * from customer_payments cp where cp.job_id = j.id order by cp.created_at desc limit 1
) pm on true
cross join lateral (
  select
    (j.quote_sent_at is not null and j.quote_type is not null) as shown,
    round(j.seats_needed * case
      when j.quote_type = 'fixed' then coalesce(j.quote_fixed_total, 0)
      else coalesce(j.quote_hourly_rate, 0)
         * greatest(coalesce(j.quote_est_hours, 0), coalesce(j.quote_min_hours, 0))
    end, 2) as crew_pay,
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
