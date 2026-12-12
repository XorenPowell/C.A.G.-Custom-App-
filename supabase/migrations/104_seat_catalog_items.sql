-- =====================================================================
-- 103 — Seats priced from a Square catalog item
-- A seat can name the catalog item it is paid by. The item's price becomes the
-- seat's rate (hourly) or flat pay, so the existing pay and invoice math is
-- unchanged. catalog_items.unit says whether an item is per hour.
-- customer_job_lines gives the customer the quote/bill lines, derived from the seats.
-- Additive and safe to re-run.
-- =====================================================================

alter table catalog_items add column if not exists unit text;
comment on column catalog_items.unit is 'hour when the item is priced per hour (Square measurement unit, else a /hr name); null = flat.';
update catalog_items set unit = 'hour'
 where unit is null and (coalesce(item_name, '') || ' ' || coalesce(variation_name, '')) ~* '/\s*(hr|hour)';

alter table job_workers add column if not exists catalog_variation_id text;
alter table job_workers add column if not exists catalog_item_name text;
comment on column job_workers.catalog_variation_id is 'The Square catalog variation this seat is paid by. Null on seats priced by hand (older jobs).';
comment on column job_workers.catalog_item_name is 'The item''s name when it was chosen, shown to the customer.';

-- A new seat starts like the last one, item included.
create or replace function add_seat(p_job uuid, p_role text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
  v_last job_workers%rowtype;
  v_id uuid;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to change the seats on this job';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if v_status in ('On the way','Working','Pending balance')
     or exists (select 1 from job_statuses s where s.code = v_status and s.is_closed) then
    raise exception 'Seats can''t be added once the job has started (this job is %)', v_status;
  end if;
  select * into v_last from job_workers where job_id = p_job and released_at is null
   order by sort_order desc, created_at desc limit 1;
  insert into job_workers (job_id, entity_id, role, pay_type, flat_pay, regular_rate, regular_hours, min_hours,
                           catalog_variation_id, catalog_item_name, sort_order)
  values (p_job, null, coalesce(p_role, v_last.role), coalesce(v_last.pay_type, 'hourly'),
          v_last.flat_pay, coalesce(v_last.regular_rate, 0), coalesce(v_last.regular_hours, 0), v_last.min_hours,
          v_last.catalog_variation_id, v_last.catalog_item_name,
          coalesce(v_last.sort_order + 1, 0))
  returning id into v_id;
  if v_status = 'Assigned' then
    perform apply_job_status_action(p_job, 'give_seat_back', null);
  end if;
  return v_id;
end $$;
grant execute on function add_seat(uuid, text) to authenticated;

-- ---------- the customer's quote / bill lines, one set per seat ---------------------
-- Item (hours x rate, or the flat price), travel, and anything else on the seat
-- (other hours, fees, an override) so the lines add up to the crew total.
create or replace function customer_job_lines(p_job uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v jsonb;
begin
  if not exists (select 1 from jobs where id = p_job and customer_profile_id = auth.uid()) then
    return null;
  end if;
  with seats as (
    select w.sort_order, w.catalog_variation_id, w.catalog_item_name, w.role, w.pay_type, w.regular_rate,
           w.travel_hours, w.travel_rate,
           seat_pay(w) as pay,
           case when w.pay_type = 'flat' then coalesce(w.flat_pay, 0)
                else greatest(w.regular_hours, coalesce(w.min_hours, 0)) * w.regular_rate end as base,
           case when w.pay_type = 'flat' then 0 else w.travel_hours * w.travel_rate end as trv,
           case when w.pay_type = 'flat' then null else greatest(w.regular_hours, coalesce(w.min_hours, 0)) end as hrs
      from job_workers w where w.job_id = p_job and w.released_at is null
  ), parts as (
    select sort_order, 1 as ord,
           jsonb_build_object('label', coalesce(catalog_item_name, nullif(role, ''), 'Crew'), 'amount', round(base, 2),
                              'hours', hrs, 'rate', case when pay_type = 'flat' then null else regular_rate end) as r
      from seats
    union all
    select sort_order, 2, jsonb_build_object('label', 'Travel', 'amount', round(trv, 2), 'hours', travel_hours, 'rate', travel_rate)
      from seats where trv <> 0
    union all
    select sort_order, 3, jsonb_build_object('label', 'Other', 'amount', round(pay - base - trv, 2))
      from seats where round(pay - base - trv, 2) <> 0
  )
  select jsonb_build_object(
           'itemized', coalesce((select bool_or(catalog_variation_id is not null) from seats), false),
           'lines', coalesce((select jsonb_agg(r order by sort_order, ord) from parts where (r->>'amount')::numeric <> 0), '[]'::jsonb))
    into v;
  return v;
end $$;
comment on function customer_job_lines(uuid) is 'The signed-in customer''s quote or bill lines, derived from the job''s seats. No worker names or pay split beyond the lines.';
grant execute on function customer_job_lines(uuid) to authenticated;
