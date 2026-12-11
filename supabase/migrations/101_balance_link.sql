-- =====================================================================
-- 101 — The running balance and its Square pay link
-- While the crew works, the balance (customer total from the real logged
-- hours, minus what is already paid) is kept on one customer_payments row of
-- kind 'balance'. The app refreshes the Square link's amount every 15 minutes
-- and sends the link when the whole crew has finished.
--   job_running_total(job)  the customer total from live hours: seats still
--                           working count their slide hours up to now; seats
--                           that completed (or were corrected) use their
--                           stored hours. Same arithmetic as the quote and
--                           customer_job_bill.
--   job_balance_due(job)    that total minus everything paid except the balance link.
--   my_job_balance(job)     the signed-in customer's balance link.
-- The pay-link notice now also carries the balance, so the generic
-- "payment due" notice no longer fires on Working -> Pending balance.
-- Safe to re-run.
-- =====================================================================

alter table customer_payments add column if not exists link_updated_at timestamptz;
alter table customer_payments add column if not exists link_sent_at timestamptz;
comment on column customer_payments.link_updated_at is 'When the Square link''s amount was last checked or changed (balance link: refreshed every 15 minutes while the crew works).';
comment on column customer_payments.link_sent_at is 'When the customer was sent the link (balance link: once the whole crew has finished).';

-- ---------- the customer total from live hours -------------------------------------------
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
             'travel_rate',  case when w.travel_rate <> 0 then w.travel_rate else coalesce(
                               (select r.travel_rate from entity_rates r
                                 where r.entity_id = w.entity_id and r.service_category_id = j.service_category_id), 0) end)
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
comment on function job_running_total(uuid) is 'The customer total from the hours logged so far (working seats count up to now). Same arithmetic as the quote and customer_job_bill. Service role only.';
revoke execute on function job_running_total(uuid) from public, anon, authenticated;
grant execute on function job_running_total(uuid) to service_role;

create or replace function job_balance_due(p_job uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select round(job_running_total(p_job)
           - coalesce((select sum(coalesce(amount_paid, 0) - coalesce(amount_refunded, 0))
                         from customer_payments
                        where job_id = p_job and payment_kind is distinct from 'balance'), 0), 2);
$$;
comment on function job_balance_due(uuid) is 'Running total minus everything paid except the balance link. Zero or less means nothing is left to collect. Service role only.';
revoke execute on function job_balance_due(uuid) from public, anon, authenticated;
grant execute on function job_balance_due(uuid) to service_role;

-- ---------- the customer's balance ---------------------------------------------------------
create or replace function my_job_balance(p_job uuid)
returns table (status text, amount_invoiced numeric, pay_url text, link_updated_at timestamptz)
language sql stable security definer set search_path = public as $$
  select cp.status, cp.amount_invoiced, cp.pay_url, cp.link_updated_at
    from customer_payments cp join jobs j on j.id = cp.job_id
   where cp.job_id = p_job and cp.payment_kind = 'balance' and cp.pay_url is not null
     and j.customer_profile_id = auth.uid();
$$;
comment on function my_job_balance(uuid) is 'The signed-in customer''s running balance for their job: status, amount, Square pay link and when it was last updated.';
revoke execute on function my_job_balance(uuid) from public, anon;
grant execute on function my_job_balance(uuid) to authenticated;

-- ---------- notices -----------------------------------------------------------------------
update notification_kinds set description = 'A link to pay your deposit or balance.' where kind = 'pay_link';

-- The balance notice is the pay-link notice now (sent with the link): drop the generic one.
create or replace function on_job_status_customer_notice() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_to    uuid := new.customer_profile_id;
  v_link  text := '/c/jobs/' || new.id;
  v_title text;
begin
  if v_to is null then return null; end if;
  v_title := job_title_text(new.id);

  if new.status = 'Quoted' and old.status = 'Being reviewed' then
    perform notify(v_to, 'quote_ready',
      'Your quote is ready: ' || v_title,
      'Open it to see the price and accept it when you are ready.',
      new.id, v_link);
    if exists (select 1 from agreement_texts where kind = 'customer' and effective_from <= current_date)
       and not exists (select 1 from signed_agreements sa join agreement_texts t on t.id = sa.agreement_text_id
                        where sa.profile_id = v_to and t.kind = 'customer') then
      perform notify(v_to, 'agreement_needed',
        'Agreement to sign',
        'Sign the customer agreement to accept your quote. It takes a minute.',
        new.id, v_link);
    end if;

  elsif new.status = 'Booked' and old.status in ('Assigned', 'Pending deposit') then
    perform notify(v_to, 'booked',
      'Booked: ' || v_title,
      'Your job is booked for ' || job_time_text(new.id) || '.',
      new.id, v_link);

  elsif new.status = 'On the way' and old.status = 'Booked' then
    perform notify(v_to, 'crew_on_the_way',
      'Your crew is on the way: ' || v_title,
      'They are heading to you now.',
      new.id, v_link);

  elsif new.status = 'Completed' and old.status = 'Pending balance' then
    perform notify(v_to, 'job_completed',
      'Job finished: ' || v_title,
      'Thanks for choosing us. Open your job to rate your crew.',
      new.id, v_link);
  end if;
  return null;
exception when others then
  raise warning 'on_job_status_customer_notice failed for job %: %', new.id, sqlerrm;
  return null;
end $$;
revoke execute on function on_job_status_customer_notice() from public, anon, authenticated;
