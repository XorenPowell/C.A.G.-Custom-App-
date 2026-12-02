-- =====================================================================
-- 070 — two guards on status moves
--
-- * A move to the status the job already has is refused. Archive works
--   from any status ('@'), so an archived job could be archived again, which
--   overwrote archived_from_status with 'Archived' and lost the status to
--   restore to.
-- * Mark crew filled (fill_last_seat) needs every seat filled. One seat is
--   one entity: a vendor crew fills one seat and brings its own people.
--   Taking or hand-picking the last seat already moves the job to Assigned.
-- Same function as 066 otherwise. Requires 066. Safe to re-run.
-- =====================================================================

create or replace function apply_job_status_action(p_job uuid, p_action text, p_reason text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_job  jobs%rowtype;
  v_move job_status_moves%rowtype;
  v_taken int;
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

  if v_move.to_status = v_cur then
    raise exception 'This job is already %', v_cur;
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

  if p_action = 'fill_last_seat' then
    select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
    if v_taken < v_job.seats_needed then
      raise exception 'Only % of % seats are filled. Assign crew first', v_taken, v_job.seats_needed;
    end if;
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
