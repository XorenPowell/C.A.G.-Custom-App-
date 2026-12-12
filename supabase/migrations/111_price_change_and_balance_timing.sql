-- =====================================================================
-- 111 — Price changes after acceptance, the balance shown during Working,
-- and the paid total from confirmed Square payments only
--
-- * quote_price_changed()  a price change after the customer accepted, with no
--                          deposit paid, puts the job back to Quoted so they
--                          accept again. Staff only. The change is logged by
--                          jobs_record_status like any other status change.
-- * my_job_balance_due()   the signed-in customer's live balance while the crew
--                          works or waits on it. The Square link is made only
--                          at Pending balance.
-- * sync_job_paid_total()  jobs.total_invoice_paid is the sum of the paid
--                          Square payments (tips excluded). Service role only.
-- Safe to re-run.
-- =====================================================================

-- ---------- a price change after the customer accepted ----------------------
create or replace function quote_price_changed(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur    text;
  v_to     uuid;
  v_title  text;
begin
  if not (is_staff() and my_job_access(p_job)) then
    raise exception 'You are not allowed to do that to this job';
  end if;
  select status, customer_profile_id into v_cur, v_to from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;
  if v_cur not in ('Quote accepted', 'Assigned', 'Pending deposit') then
    return v_cur;
  end if;

  update jobs
     set status = 'Quoted',
         quote_accepted_at = null,
         follow_up_at = now(),
         follow_up_note = 'Price changed after the customer accepted: they need to accept the quote again'
   where id = p_job;

  if v_to is not null then
    v_title := job_title_text(p_job);
    perform notify(v_to, 'quote_ready',
      'Your quote has changed: ' || v_title,
      'The price was updated. Open it to see the new price and accept it again.',
      p_job, '/c/jobs/' || p_job);
  end if;
  return 'Quoted';
end $$;
comment on function quote_price_changed(uuid) is 'Puts a job back to Quoted when its price changes after the customer accepted and before the deposit is paid. Returns the status after the check.';
revoke execute on function quote_price_changed(uuid) from public, anon;
grant execute on function quote_price_changed(uuid) to authenticated;

-- ---------- the customer's live balance while the crew works ----------------
create or replace function my_job_balance_due(p_job uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when j.status in ('Working', 'Pending balance') then greatest(job_balance_due(p_job), 0) end
    from jobs j
   where j.id = p_job and j.customer_profile_id = auth.uid();
$$;
comment on function my_job_balance_due(uuid) is 'The signed-in customer''s live balance for their job while the crew works or waits on it; null otherwise.';
revoke execute on function my_job_balance_due(uuid) from public, anon;
grant execute on function my_job_balance_due(uuid) to authenticated;

-- ---------- the paid total from confirmed Square payments -------------------
create or replace function sync_job_paid_total(p_job uuid) returns void
language sql security definer set search_path = public as $$
  update jobs
     set total_invoice_paid = (
           select coalesce(sum(amount_paid), 0) - coalesce(sum(amount_refunded), 0)
             from customer_payments
            where job_id = p_job)
   where id = p_job;
$$;
comment on function sync_job_paid_total(uuid) is 'Sets jobs.total_invoice_paid to the paid Square payments less refunds (tips excluded). Service role only.';
revoke execute on function sync_job_paid_total(uuid) from public, anon, authenticated;
grant execute on function sync_job_paid_total(uuid) to service_role;
