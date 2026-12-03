-- =====================================================================
-- 076 — commission per dispatcher
--
-- Each dispatcher's book has its own commission %, set by the Local Admin.
-- Empty means the company default (settings.default_commission_percent).
--
-- A job keeps its % in jobs.commission_percent_snapshot (039). It is now set
-- from the book's %, and set again when the job moves to another book or the
-- Local Admin changes a book's %, as long as the job is not finished
-- (Completed, Cancelled, Lost, Rejected, Archived keep theirs).
--
-- job_financials (025) and v_customer_jobs (066) now read the job's % instead
-- of the company default. Same views otherwise.
-- Requires 025, 039, 055, 066. Safe to re-run.
-- =====================================================================

alter table dispatch_books add column if not exists commission_percent numeric(6,3);
comment on column dispatch_books.commission_percent is 'This dispatcher''s commission %. Empty = the company default.';

-- The % a job in this book gets.
create or replace function book_commission_percent(p_book uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select commission_percent from dispatch_books where id = p_book),
                  (select default_commission_percent from settings where id = true));
$$;
revoke execute on function book_commission_percent(uuid) from public, anon;
grant execute on function book_commission_percent(uuid) to authenticated;

-- New jobs, and a job moving to another book: take that book's %.
create or replace function job_commission_from_book() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT'
     or (new.book_id is distinct from old.book_id
         and not exists (select 1 from job_statuses s where s.code = new.status and s.is_closed)) then
    new.commission_percent_snapshot := book_commission_percent(new.book_id);
  end if;
  return new;
end $$;

-- Runs after jobs_snapshot_rates (039) on insert: trigger names sort that way.
drop trigger if exists jobs_zz_commission_from_book on jobs;
create trigger jobs_zz_commission_from_book before insert or update of book_id on jobs
  for each row execute function job_commission_from_book();

-- The Local Admin sets a book's %. Open jobs in that book follow it.
create or replace function set_book_commission(p_book uuid, p_percent numeric) returns int
language plpgsql security definer set search_path = public as $$
declare
  v_count int;
begin
  if my_role() is distinct from 'local_admin' then
    raise exception 'Only the Local Admin can set a dispatcher''s commission';
  end if;
  if p_percent is not null and (p_percent < 0 or p_percent > 100) then
    raise exception 'Commission must be between 0 and 100 percent';
  end if;
  update dispatch_books set commission_percent = p_percent, updated_at = now() where id = p_book;
  if not found then
    raise exception 'That dispatcher''s book was not found';
  end if;
  update jobs j
     set commission_percent_snapshot = book_commission_percent(p_book)
   where j.book_id = p_book
     and not exists (select 1 from job_statuses s where s.code = j.status and s.is_closed);
  get diagnostics v_count = row_count;
  return v_count;
end $$;
comment on function set_book_commission(uuid, numeric) is 'Local Admin sets a dispatcher''s commission % (null = company default). Open jobs in the book take the new %. Returns how many jobs changed.';
grant execute on function set_book_commission(uuid, numeric) to authenticated;

-- Jobs not finished yet take their book's % now.
update jobs j
   set commission_percent_snapshot = book_commission_percent(j.book_id)
 where not exists (select 1 from job_statuses s where s.code = j.status and s.is_closed);

-- ---------- job_financials: the job's own % ------------------------------------
drop view if exists job_financials;

create view job_financials as
select
  j.id as job_id,
  case when j.direct_to_worker then 0 else fin.calculated_worker_payout end as calculated_worker_payout,
  case when j.direct_to_worker then 0 else fin.total_worker_payout      end as total_worker_payout,
  case when j.direct_to_worker then 0 else fin.other_costs_total        end as other_costs_total,
  case when j.direct_to_worker then 0 else fin.pos_fee_amount           end as pos_fee_amount,
  case when j.direct_to_worker then 0 else fin.commission_target        end as commission_target,
  case when j.direct_to_worker then 0 else fin.cag_target               end as cag_target,
  case when j.direct_to_worker then 0 else fin.target_total_invoice     end as target_total_invoice,
  case when j.direct_to_worker then 0 else fin.commission_amount        end as commission_amount,
  case when j.direct_to_worker then 0 else fin.cag_amount               end as cag_amount,
  date_trunc('week', coalesce(j.date_of_invoice, j.arrival_date, j.created_at::date))::date as week_of,
  to_char(coalesce(j.date_of_invoice, j.arrival_date, j.created_at::date), 'YYYY-MM')       as month,
  exists (
    select 1 from jobs prior
    where prior.id <> j.id
      and prior.status = 'Completed'
      and nullif(regexp_replace(coalesce(prior.customer_phone,''), '\D', '', 'g'), '')
          = nullif(regexp_replace(coalesce(j.customer_phone,''), '\D', '', 'g'), '')
      and coalesce(prior.date_of_invoice, prior.arrival_date, prior.created_at::date)
          < coalesce(j.date_of_invoice, j.arrival_date, j.created_at::date)
  )                                                         as repeat_customer
from jobs j
cross join settings s
left join lateral (
  select sum(effective_pay) as payout
  from job_worker_pay
  where job_id = j.id
) p on true
left join lateral (
  select sum(amount) as costs_total
  from job_costs
  where job_id = j.id
) oc on true
cross join lateral (
  with base as (
    select
      coalesce(j.total_worker_payout_override, p.payout, 0) as total_worker_payout,
      coalesce(oc.costs_total, 0)                            as other_costs_total
  ),
  -- Worker payout + other job costs + CAG together form the base that
  -- commission % and POS fee % both compute from.
  fees as (
    select
      b.total_worker_payout,
      b.other_costs_total,
      5.0                                                                                                   as cag_target, -- hard-coded, not settings-driven
      round((b.total_worker_payout + b.other_costs_total + 5.0) * j.pos_fee_percent / 100.0, 2)             as pos_fee_amount,
      round((b.total_worker_payout + b.other_costs_total + 5.0) * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2)  as commission_target
    from base b
  ),
  totals as (
    select
      f.*,
      round(f.total_worker_payout + f.other_costs_total + f.commission_target + f.pos_fee_amount + f.cag_target, 2) as target_total_invoice,
      -- What's actually deposited, net of the real deposit fee — separate
      -- from (and not necessarily equal to) the POS fee % above.
      j.total_invoice_paid * (1 - s.deposit_fee_percent / 100.0) as deposited
    from fees f
  )
  select
    coalesce(p.payout, 0)                                                        as calculated_worker_payout,
    t.total_worker_payout,
    t.other_costs_total,
    t.pos_fee_amount,
    t.commission_target,
    t.cag_target,
    t.target_total_invoice,
    round(t.deposited - t.total_worker_payout - t.other_costs_total - t.cag_target, 2) as commission_amount,
    t.cag_target                                                                 as cag_amount
  from totals t
) fin;

alter view job_financials set (security_invoker = on);
grant select on job_financials to authenticated;

-- ---------- the customer's quote: the job's own % --------------------------------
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
