-- =====================================================================
-- 065 — crew pay: flat or hourly, and the quoted pay per entity
--
-- One seat is one entity (an individual or a crew), paid one amount.
-- That amount is either hourly (hours x rate) or a flat price. Fees are
-- added on top either way.
--
-- Adds:
--   * job_workers.pay_type ('hourly' or 'flat') and job_workers.flat_pay
--   * job_worker_pay: a flat seat's pay is flat_pay + fees (same columns as
--     before, so every view built on it keeps working)
--   * the job's quote columns (from 039) now mean the quoted pay per entity:
--     quote_type 'fixed' = flat price per entity, 'estimate' = hourly
--   * a trigger: when a seat is added with no pay filled in (for example a
--     worker taking an offer or the open board), it starts with the job's
--     quoted pay. A human corrects it before the balance is requested.
-- Safe to re-run.
-- =====================================================================

alter table job_workers add column if not exists pay_type text not null default 'hourly';
alter table job_workers drop constraint if exists job_workers_pay_type_check;
alter table job_workers add constraint job_workers_pay_type_check
  check (pay_type in ('hourly', 'flat'));
alter table job_workers add column if not exists flat_pay numeric(12,2);

comment on column job_workers.pay_type is 'hourly = hours x rate (regular, travel, other); flat = flat_pay. Fees are added on top either way.';
comment on column job_workers.flat_pay is 'The flat price for this seat when pay_type is flat. Ignored when hourly.';

comment on column jobs.quote_type is 'The quoted pay per entity (one seat). fixed = flat price per entity (quote_fixed_total); estimate = hourly (quote_hourly_rate, quote_min_hours, quote_est_hours).';
comment on column jobs.quote_fixed_total is 'Flat price per entity, when quote_type is fixed. A new seat starts with this as its flat pay.';
comment on column jobs.quote_hourly_rate is 'Hourly rate per entity, when quote_type is estimate. A new seat starts with this as its regular rate.';
comment on column jobs.quote_est_hours is 'Estimated hours per entity. A new seat starts with this as its regular hours (or the minimum when blank).';

-- ---------- pay per seat --------------------------------------------------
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
) f on true;

comment on view job_worker_pay is 'Pay per seat: hourly (hours x rate) or flat, plus fees. The override wins when set.';
grant select on job_worker_pay to authenticated;

-- ---------- a new seat starts with the quoted pay -------------------------
create or replace function fill_seat_from_quote() returns trigger
language plpgsql set search_path = public as $$
declare
  j record;
begin
  -- Only a seat with no pay typed in. Anything a human entered is kept.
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
    new.flat_pay := j.quote_fixed_total;
  elsif j.quote_type = 'estimate' and j.quote_hourly_rate is not null then
    new.regular_rate  := j.quote_hourly_rate;
    new.regular_hours := coalesce(j.quote_est_hours, j.quote_min_hours, 0);
  end if;
  return new;
end $$;
comment on function fill_seat_from_quote() is 'A seat added with no pay starts with the job''s quoted pay per entity (flat or hourly).';

drop trigger if exists job_workers_fill_from_quote on job_workers;
create trigger job_workers_fill_from_quote before insert on job_workers
  for each row execute function fill_seat_from_quote();
