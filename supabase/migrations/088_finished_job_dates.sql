-- =====================================================================
-- 088 — a date on every finished job in Earnings and Past jobs
--
-- my_earnings() and my_past_jobs() (083) showed no date for a job with no
-- arrival date set. They now fall back to the day the job was completed
-- (America/Chicago). Otherwise unchanged.
-- Safe to re-run.
-- =====================================================================

create or replace function my_earnings()
returns table (
  job_worker_id uuid, job_id uuid, job_number text, title text, job_date date,
  pay_type text, hours numeric, gross_pay numeric, net_pay numeric,
  job_status text, pay_status text
)
language sql stable security definer set search_path = public as $$
  select
    w.id, j.id, j.job_id, coalesce(j.title, sc.name),
    coalesce(j.confirmed_arrival_date, j.arrival_date, (j.completed_at at time zone 'America/Chicago')::date),
    w.pay_type,
    case when w.pay_type = 'flat' then null
         else coalesce(w.regular_hours, 0) + coalesce(w.travel_hours, 0) + coalesce(w.other_hours, 0) end,
    p.gross,
    round(p.gross * (1 - s.transfer_fee_percent / 100.0), 2),
    j.status,
    'Owed'::text
  from job_workers w
  join jobs j on j.id = w.job_id
  cross join settings s
  left join list_items sc on sc.id = j.service_category_id
  cross join lateral (
    select coalesce(w.total_pay_override,
      case when w.pay_type = 'flat' then coalesce(w.flat_pay, 0)
           else w.regular_hours * w.regular_rate + w.travel_hours * w.travel_rate
              + w.other_hours * w.other_rate end
      + coalesce((select sum(f.amount) from job_worker_fees f where f.job_worker_id = w.id), 0)) as gross
  ) p
  where s.id = true
    and my_entity_id() is not null
    and w.entity_id = my_entity_id()
    and w.released_at is null
    and j.status in ('Pending balance', 'Completed')
  order by coalesce(j.confirmed_arrival_date, j.arrival_date, (j.completed_at at time zone 'America/Chicago')::date) desc nulls last, w.created_at desc;
$$;
grant execute on function my_earnings() to authenticated;

create or replace function my_past_jobs()
returns table (job_id uuid, job_number text, title text, service text, job_date date, status text)
language sql stable security definer set search_path = public as $$
  select j.id, j.job_id, coalesce(j.title, sc.name), sc.name,
         coalesce(j.confirmed_arrival_date, j.arrival_date, (j.completed_at at time zone 'America/Chicago')::date), j.status
    from jobs j
    left join list_items sc on sc.id = j.service_category_id
   where my_entity_id() is not null
     and j.status in ('Completed', 'Archived')
     and exists (select 1 from job_workers w
                  where w.job_id = j.id and w.entity_id = my_entity_id() and w.released_at is null)
   order by coalesce(j.confirmed_arrival_date, j.arrival_date, (j.completed_at at time zone 'America/Chicago')::date) desc nulls last, j.created_at desc;
$$;
grant execute on function my_past_jobs() to authenticated;
