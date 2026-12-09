-- 095: The Local Admin can move a job back one step.
--
-- For a mistake: a worker slid "On the way" the day before, a deposit was
-- marked paid too soon. Moving back also undoes the crew's own step, so their
-- phones match the ticket again:
--   Pending deposit → Assigned
--   Booked          → Pending deposit
--   On the way      → Booked          (clears the crew's "On the way")
--   Working         → On the way      (clears "Arrived"; photos stay)
--   Pending balance → Working         (clears "Complete"; it is taken again with its hours)
-- A reason is required. The status change is logged by the job_changes
-- trigger as usual; the reason is added to the history, and the crew is told.

create or replace function step_back_target(p_status text) returns text
language sql immutable set search_path = public as $$
  select case p_status
    when 'Pending deposit' then 'Assigned'
    when 'Booked'          then 'Pending deposit'
    when 'On the way'      then 'Booked'
    when 'Working'         then 'On the way'
    when 'Pending balance' then 'Working'
  end;
$$;
grant execute on function step_back_target(text) to authenticated;

create or replace function step_back_job(p_job uuid, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_to   text;
  v_slide text;
begin
  if my_role() is distinct from 'local_admin' then
    raise exception 'Only the Local Admin can move a job back';
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    raise exception 'Say why it is moving back';
  end if;

  select status into v_cur from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;
  v_to := step_back_target(v_cur);
  if v_to is null then
    raise exception 'A job that is % cannot be moved back here', v_cur;
  end if;

  -- The crew's step that put the job where it is.
  v_slide := case v_cur
    when 'On the way'      then 'online'
    when 'Working'         then 'arrive'
    when 'Pending balance' then 'complete'
  end;
  if v_slide is not null then
    delete from job_slides s
     using job_workers w
     where s.job_worker_id = w.id and w.job_id = p_job and s.kind = v_slide;
  end if;

  update jobs set status = v_to where id = p_job;

  perform log_job_change(p_job, 'status', 'Moved back', v_cur, v_to, 'staff', btrim(p_reason));
  perform notify_job_crew(p_job, 'job_changed',
    'Moved back: ' || job_title_text(p_job),
    'Dispatch moved this job back to ' || v_to || '. ' ||
      case v_slide
        when 'online'   then 'Slide On the way again when you actually leave.'
        when 'arrive'   then 'Take the arrival photo again when you get there.'
        when 'complete' then 'Slide Complete again when the work is done.'
        else 'Nothing for you to do.'
      end);
  return v_to;
end $$;
comment on function step_back_job(uuid, text) is 'Local Admin: move a job back one step for a mistake, undoing the crew''s matching slide. Needs a reason.';
grant execute on function step_back_job(uuid, text) to authenticated;
