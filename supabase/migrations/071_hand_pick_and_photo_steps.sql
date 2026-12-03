-- =====================================================================
-- 071 — hand pick stays hand pick; photos are steps
--
-- * Hand pick no longer puts the job on the open board. Before, every new
--   seat ran cascade_next, so a hand pick with seats still open and no
--   offers out sent the job to the open board (049/063). Now a hand pick
--   (assigned_via = 'manual') only moves the offers on when an offer run
--   is going.
-- * The worker's photo steps (the job page, /w/jobs/[id]):
--     - the first Arrived needs that worker's arrival photo (kind 'before').
--       The app sends the photo first, so the clock never starts without it.
--       The arrival photo still moves an On the way job to Working (063).
--     - Left a stop needs an After photo at that stop.
--     - Complete needs an After photo at the stop they arrived at last
--       (on a job without stops, any After photo, as in 068).
-- Requires 049, 063, 067, 068. Safe to re-run.
-- =====================================================================

create or replace function on_job_worker_taken() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The new crew member's own offer is taken.
  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = new.job_id and entity_id = new.entity_id and outcome in ('offered','waiting');

  if (select count(*) from job_workers where job_id = new.job_id and released_at is null)
     >= (select seats_needed from jobs where id = new.job_id) then
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = new.job_id and outcome in ('waiting','offered');
  elsif new.assigned_via is distinct from 'manual'
     or exists (select 1 from job_offers
                 where job_id = new.job_id and outcome in ('waiting','offered')) then
    -- A take from an offer or the board, or a hand pick while offers are out:
    -- keep the offers moving. A hand pick with no offers out leaves it alone.
    perform cascade_next(new.job_id);
  end if;
  return new;
end $$;
comment on function on_job_worker_taken() is 'After a seat is filled: settles that worker''s offer; a full crew withdraws the rest. A hand pick with no offers out does not touch the open board.';

create or replace function check_complete_slide() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_last_stop int;
begin
  if new.kind = 'arrive'
     and not exists (select 1 from job_slides s
                      where s.job_worker_id = new.job_worker_id and s.kind = 'arrive')
     and not exists (select 1 from job_photos p
                      where p.job_worker_id = new.job_worker_id and p.kind = 'before') then
    raise exception 'Take the arrival photo first';
  end if;

  if new.kind = 'leave' and not exists (
       select 1 from job_photos p
        where p.job_worker_id = new.job_worker_id and p.kind = 'after'
          and p.stop_position is not distinct from new.stop_position) then
    raise exception 'Take the After photo at this stop before leaving it';
  end if;

  if new.kind = 'complete' then
    select s.stop_position into v_last_stop
      from job_slides s
     where s.job_worker_id = new.job_worker_id and s.kind = 'arrive'
     order by s.occurred_at desc limit 1;
    if not exists (
         select 1 from job_photos p
          where p.job_worker_id = new.job_worker_id and p.kind = 'after'
            and (v_last_stop is null or p.stop_position = v_last_stop)) then
      raise exception 'Upload an After photo of the finished work before completing';
    end if;
  end if;
  return new;
end $$;
comment on function check_complete_slide() is 'Photo steps: the first Arrived needs the arrival photo; Left a stop and Complete need an After photo at that stop.';

-- Same trigger as 068, now also on arrive and leave.
drop trigger if exists job_slides_check_complete on job_slides;
create trigger job_slides_check_complete before insert on job_slides
  for each row execute function check_complete_slide();
