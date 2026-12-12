-- The signed-in customer's payment links across all their jobs, in one call (the job list's Pay button).
-- Additive. Safe to re-run.
create or replace function my_pay_links()
returns table (job_id uuid, payment_kind text, status text, amount_invoiced numeric, pay_url text)
language sql stable security definer set search_path = public as $$
  select cp.job_id, coalesce(cp.payment_kind, 'bill'), cp.status, cp.amount_invoiced, coalesce(cp.pay_url, cp.square_link)
    from customer_payments cp join jobs j on j.id = cp.job_id
   where j.customer_profile_id = auth.uid() and coalesce(cp.pay_url, cp.square_link) is not null;
$$;
comment on function my_pay_links() is 'The signed-in customer''s deposit, balance and bill payment links, one row each per job.';
revoke execute on function my_pay_links() from public, anon;
grant execute on function my_pay_links() to authenticated;
