-- =====================================================================
-- 100 — Quote accepted + crew filled (either order) -> Pending deposit
-- A deferred trigger on jobs.status, so it runs at commit after the move that
-- caused it has finished (crew notices, start time) and covers every path
-- (customer accept, worker taking an offer, dispatcher assigning):
--   Quoted -> Quote accepted  with every seat already filled -> crew_check_full
--                              (fill_last_seat, start time, crew notice)
--   Quote accepted -> Assigned                               -> request_deposit
-- The dispatcher's manual Request deposit and Book (no deposit) still work
-- (a job moved back to Assigned is left alone). The app makes the Square link
-- after the move; it cannot be made in the database.
-- Safe to re-run.
-- =====================================================================

create or replace function job_auto_deposit_step() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_status text;
begin
  select status into v_status from jobs where id = new.id;
  if v_status is distinct from new.status then
    return null; -- Moved on again before commit.
  end if;

  if new.status = 'Quote accepted' and old.status = 'Quoted' then
    perform crew_check_full(new.id); -- Moves to Assigned only when every seat is filled.
  elsif new.status = 'Assigned' and old.status = 'Quote accepted' then
    perform apply_job_status_action(new.id, 'request_deposit', null);
  end if;
  return null;
-- Runs at commit: a failure here must never undo the save that caused it.
exception when others then
  raise warning 'job_auto_deposit_step failed for job %: %', new.id, sqlerrm;
  return null;
end $$;
revoke execute on function job_auto_deposit_step() from public, anon, authenticated;

drop trigger if exists jobs_auto_deposit_step on jobs;
create constraint trigger jobs_auto_deposit_step
  after update of status on jobs
  deferrable initially deferred
  for each row execute function job_auto_deposit_step();
