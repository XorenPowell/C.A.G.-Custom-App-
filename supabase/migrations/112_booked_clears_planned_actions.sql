-- =====================================================================
-- 112 — A booked job has nothing left to chase
--
-- Once a job is Booked (deposit paid, or no deposit due), the crew and
-- customer reminders run on the global intervals the Local Admin sets
-- (job_reminder_rules, migration 094). Any planned call or text left on the
-- job is cleared here, so the ticket's next action empties. The trigger
-- covers every path into Booked: the Square webhook, staff moves and fixes.
--
-- Requires 024 and 062. Run once. Safe to re-run.
-- =====================================================================

create or replace function clear_planned_actions_when_booked() returns trigger
language plpgsql as $$
begin
  if new.status = 'Booked' and old.status is distinct from 'Booked' then
    delete from scheduled_actions where job_id = new.id;
  end if;
  return new;
end $$;

drop trigger if exists jobs_clear_planned_when_booked on jobs;
create trigger jobs_clear_planned_when_booked
  after update of status on jobs
  for each row execute function clear_planned_actions_when_booked();
