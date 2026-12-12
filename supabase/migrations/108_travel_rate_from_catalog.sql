-- Travel rate is one rate for everyone: the active catalog item named Travel (item or variation, any case).
-- job_workers.travel_rate stays as the stored rate each seat is paid at; whenever it is set or changed
-- (a new seat, or the old defaults from a worker's own rates) it takes the catalog rate. No Travel item = 0.
-- Seats that already have a rate are left alone until something changes their travel_rate.

create or replace function catalog_travel_rate() returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select c.price_cents / 100.0 from catalog_items c
                    where c.active and c.price_cents is not null
                      and (lower(c.item_name) = 'travel' or lower(c.variation_name) = 'travel')
                    order by c.variation_id limit 1), 0);
$$;
comment on function catalog_travel_rate() is 'The hourly rate of the catalog item named Travel; 0 when there is none.';
grant execute on function catalog_travel_rate() to authenticated, service_role;

create or replace function job_workers_travel_rate() returns trigger
language plpgsql as $$
begin
  if tg_op = 'INSERT' or new.travel_rate is distinct from old.travel_rate then
    new.travel_rate := catalog_travel_rate();
  end if;
  return new;
end $$;

drop trigger if exists job_workers_travel_rate on job_workers;
create trigger job_workers_travel_rate before insert or update of travel_rate on job_workers
  for each row execute function job_workers_travel_rate();

-- Live total for working seats: same as 101, travel at the catalog rate instead of the worker's own.
create or replace function job_running_total(p_job uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
declare
  j      jobs%rowtype;
  s      settings%rowtype;
  v_crew numeric;
  v_base numeric;
begin
  select * into j from jobs where id = p_job;
  if not found then return null; end if;
  select * into s from settings where id = true;

  select coalesce(sum(seat_pay(jsonb_populate_record(w,
           case when w.hours_corrected_at is not null or sl.t_complete is not null then '{}'::jsonb
           else jsonb_build_object(
             'travel_hours', case when sl.t_online is not null and sl.t_arrive is not null
                                  then greatest(0.25, ceil(extract(epoch from (sl.t_arrive - sl.t_online)) / 900.0) / 4) else 0 end,
             'regular_hours', case when sl.t_arrive is not null
                                   then greatest(0.25, ceil(extract(epoch from (now() - sl.t_arrive)) / 900.0) / 4) else 0 end,
             'regular_rate', case when w.regular_rate <> 0 then w.regular_rate else coalesce(
                               (select r.regular_rate from entity_rates r
                                 where r.entity_id = w.entity_id and r.service_category_id = j.service_category_id), 0) end,
             'travel_rate',  catalog_travel_rate())
           end))), 0)
    into v_crew
    from job_workers w
    left join lateral (
      select min(occurred_at) filter (where kind = 'online')   as t_online,
             min(occurred_at) filter (where kind = 'arrive')   as t_arrive,
             max(occurred_at) filter (where kind = 'complete') as t_complete
        from job_slides where job_worker_id = w.id
    ) sl on true
   where w.job_id = p_job and w.released_at is null;

  v_base := v_crew + coalesce((select sum(c.amount) from job_costs c where c.job_id = p_job), 0) + 5.0;
  return round(v_base
           + round(v_base * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2)
           + round(v_base * coalesce(j.pos_fee_percent, 0) / 100.0, 2), 2);
end $$;
revoke execute on function job_running_total(uuid) from public, anon, authenticated;
grant execute on function job_running_total(uuid) to service_role;
