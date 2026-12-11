-- =====================================================================
-- 099 — Square payment links (deposit and balance)
-- One customer_payments row per kind per job holds the Square payment link
-- and order. Customers read their deposit through my_job_deposit(). The
-- webhook (service role) moves a job on payment through system_job_status().
-- The deposit notice now carries the pay link, so the generic
-- "payment due" notice no longer fires on Assigned -> Pending deposit.
-- Safe to re-run.
-- =====================================================================

alter table customer_payments add column if not exists payment_kind text check (payment_kind in ('deposit', 'balance'));
alter table customer_payments add column if not exists square_payment_link_id text;
alter table customer_payments add column if not exists pay_url text;
comment on column customer_payments.payment_kind is 'deposit or balance for a Square payment link; null for the older single invoice row.';
create unique index if not exists customer_payments_job_kind_key on customer_payments (job_id, payment_kind);
create index if not exists customer_payments_order_idx on customer_payments (square_order_id);

-- ---------- the customer's deposit --------------------------------------------------------
create or replace function my_job_deposit(p_job uuid)
returns table (status text, amount_invoiced numeric, pay_url text)
language sql stable security definer set search_path = public as $$
  select cp.status, cp.amount_invoiced, cp.pay_url
    from customer_payments cp join jobs j on j.id = cp.job_id
   where cp.job_id = p_job and cp.payment_kind = 'deposit' and j.customer_profile_id = auth.uid();
$$;
comment on function my_job_deposit(uuid) is 'The signed-in customer''s deposit for their job: status, amount and Square pay link.';
revoke execute on function my_job_deposit(uuid) from public, anon;
grant execute on function my_job_deposit(uuid) to authenticated;

-- ---------- the quote total, for the server -----------------------------------------------
create or replace function job_quote_total(p_job uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select round(q.base
           + round(q.base * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2)
           + round(q.base * coalesce(j.pos_fee_percent, 0) / 100.0, 2), 2)
    from jobs j
    cross join settings s
    cross join lateral (
      select coalesce((select sum(seat_pay(w)) from job_workers w where w.job_id = j.id and w.released_at is null), 0)
           + coalesce((select sum(c.amount) from job_costs c where c.job_id = j.id), 0) + 5.0 as base
    ) q
   where j.id = p_job and s.id = true;
$$;
comment on function job_quote_total(uuid) is 'The customer quote total (same arithmetic as v_customer_jobs.quote_total), for the server that creates Square links.';
revoke execute on function job_quote_total(uuid) from public, anon, authenticated;
grant execute on function job_quote_total(uuid) to service_role;

-- ---------- the system moves a job (the Square webhook) ------------------------------------
create or replace function system_job_status(p_job uuid, p_action text) returns text
language plpgsql security definer set search_path = public as $$
begin
  -- Not the job's current step (a repeat or out-of-order event): nothing to do.
  if not exists (
    select 1 from jobs j join job_status_moves m on m.action_key = p_action and m.from_status = j.status
     where j.id = p_job
  ) then
    return null;
  end if;
  return apply_job_status_action(p_job, p_action, null);
end $$;
comment on function system_job_status(uuid, text) is 'Moves a job with a status action as the system (no signed-in person; the status log shows no actor). Does nothing when the job is not at the action''s starting status. Service role only.';
revoke execute on function system_job_status(uuid, text) from public, anon, authenticated;
grant execute on function system_job_status(uuid, text) to service_role;

-- ---------- the pay-link notice ---------------------------------------------------------
insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, default_push, sort_order)
values ('pay_link', 'Payment link', 'A link to pay your deposit.', '{customer}', true, true, true, true, 115)
on conflict (kind) do nothing;
update notification_kinds set locked = true, locked_channels = '{email}', locked_roles = '{customer}' where kind = 'pay_link';
grant execute on function notify(uuid, text, text, text, uuid, text) to service_role;
grant execute on function job_title_text(uuid) to service_role;

-- The deposit notice is the pay-link notice now (sent with the link).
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

  elsif new.status = 'Pending balance' and old.status = 'Working' then
    perform notify(v_to, 'payment_due',
      'Balance due: ' || v_title,
      'The work is done. The remaining balance is due.',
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

-- ---------- the final bill: the deposit counts as paid -------------------------------------
create or replace function customer_job_bill(p_job uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  j      jobs%rowtype;
  s      settings%rowtype;
  pm     customer_payments%rowtype;
  v_crew numeric;
  v_hours numeric;
  v_other numeric;
  v_base numeric;
  v_comm numeric;
  v_pos  numeric;
  v_total numeric;
  v_paid numeric;
begin
  select * into j from jobs where id = p_job and customer_profile_id = auth.uid();
  if not found then
    return null;
  end if;
  select * into s from settings where id = true;
  select * into pm from customer_payments
   where job_id = p_job and payment_kind is distinct from 'deposit' order by created_at desc limit 1;

  select coalesce(sum(seat_pay(w)), 0),
         coalesce(sum(case when w.pay_type <> 'flat' then w.regular_hours + w.travel_hours + w.other_hours else 0 end), 0)
    into v_crew, v_hours
    from job_workers w where w.job_id = p_job and w.released_at is null;
  select coalesce(sum(c.amount), 0) into v_other from job_costs c where c.job_id = p_job;

  v_base  := v_crew + v_other + 5.0;
  v_comm  := round(v_base * coalesce(j.commission_percent_snapshot, s.default_commission_percent) / 100.0, 2);
  v_pos   := round(v_base * coalesce(j.pos_fee_percent, 0) / 100.0, 2);
  v_total := round(v_base + v_comm + v_pos, 2);
  select greatest(coalesce(sum(coalesce(amount_paid, 0) - coalesce(amount_refunded, 0)), 0), 0) into v_paid
    from customer_payments where job_id = p_job;

  return jsonb_build_object(
    'crew',          round(v_crew, 2),
    'crew_hours',    v_hours,
    'other_costs',   round(v_other, 2),
    'fees',          round(v_total - v_crew - v_other, 2),
    'total',         v_total,
    'paid',          v_paid,
    'balance',       greatest(round(v_total - v_paid, 2), 0),
    'payment_status', coalesce(pm.status, 'none'),
    'payment_link',  coalesce(pm.pay_url, pm.square_link),
    'receipt_url',   pm.receipt_url,
    'due_on',        pm.due_on
  );
end $$;
comment on function customer_job_bill(uuid) is 'The signed-in customer''s bill for their job: crew, other costs, fees, total, paid, balance, payment link, receipt. Same money logic as the quote; no worker pay, commission or notes.';
grant execute on function customer_job_bill(uuid) to authenticated;
