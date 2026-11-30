-- =====================================================================
-- 049 — the dispatch cascade
-- The dispatcher releases a job to its worker pool; offers go out one at a
-- time, each for settings.dispatch_wait_seconds (canvas 2.2.1). When an
-- offer's window runs out it passes to the next worker in the pool; when the
-- pool runs out with seats still open the job goes to Queued and the
-- dispatcher is alerted (canvas 2.2.4). There is no decline.
--
-- advance_cascade may be called by staff, or by the worker whose offer has
-- just expired (their phone calls it when the countdown hits zero), so the
-- cascade keeps moving without a server timer. Safe to re-run.
-- =====================================================================

-- Sends the next waiting offer, or queues the job when nobody is left.
create or replace function cascade_next(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_wait int := coalesce((select dispatch_wait_seconds from settings where id = true), 60);
  v_seats int;
  v_taken int;
  v_next uuid;
begin
  select seats_needed into v_seats from jobs where id = p_job;
  select count(*) into v_taken from job_workers where job_id = p_job and released_at is null;
  if v_taken >= v_seats then
    return 'full';
  end if;
  if exists (select 1 from job_offers where job_id = p_job and outcome = 'offered') then
    return 'offered';
  end if;

  select id into v_next from job_offers
   where job_id = p_job and outcome = 'waiting'
   order by position limit 1;

  if v_next is not null then
    update job_offers
       set outcome = 'offered', offered_at = now(), expires_at = now() + make_interval(secs => v_wait)
     where id = v_next;
    return 'offered';
  end if;

  update jobs set status = 'Queued', queued_at = now(), follow_up_at = now(),
                  follow_up_note = 'Cascade ran out — call workers or assign directly'
   where id = p_job and status in ('Inquiry','Assigning');
  return 'queued';
end $$;
revoke execute on function cascade_next(uuid) from public, anon, authenticated;

-- Dispatcher: offer the job to its pool, in pool order (canvas 2.2.1).
create or replace function release_to_cascade(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
begin
  if not is_staff() then
    raise exception 'only staff can release a job';
  end if;
  perform 1 from jobs where id = p_job for update;

  -- Start fresh: any offer not yet answered is withdrawn.
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and outcome in ('waiting','offered');

  insert into job_offers (job_id, entity_id, position, outcome)
  select p_job, jp.entity_id, row_number() over (order by jp.position) - 1, 'waiting'
    from job_pool jp
   where jp.job_id = p_job
     and not exists (select 1 from job_workers w
                      where w.job_id = p_job and w.entity_id = jp.entity_id and w.released_at is null);

  update jobs set status = 'Assigning', follow_up_at = now() + interval '1 hour',
                  follow_up_note = 'Watching the cascade'
   where id = p_job and status in ('Inquiry','Queued');

  return cascade_next(p_job);
end $$;
comment on function release_to_cascade(uuid) is 'Dispatcher releases a job: one offer per pool member in order; the first goes out now.';
grant execute on function release_to_cascade(uuid) to authenticated;

-- The current offer's window ran out (or staff skip it): pass it on.
create or replace function advance_cascade(p_job uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_offer record;
begin
  perform 1 from jobs where id = p_job for update;
  select * into v_offer from job_offers where job_id = p_job and outcome = 'offered' limit 1;
  if not found then
    return cascade_next(p_job);
  end if;

  if not (is_staff()
          or (v_offer.entity_id = my_entity_id() and v_offer.expires_at <= now() + interval '2 seconds')) then
    raise exception 'this offer has not expired yet';
  end if;

  update job_offers set outcome = 'timed_out', responded_at = now() where id = v_offer.id;
  return cascade_next(p_job);
end $$;
comment on function advance_cascade(uuid) is 'Times out the current offer and sends the next one. Staff any time; the offered worker once their window has passed.';
grant execute on function advance_cascade(uuid) to authenticated;

-- When a take fills the last seat, withdraw the offers still waiting.
create or replace function on_job_worker_taken() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The new crew member's own offer is taken (take_offer marks it too; this
  -- runs first, so cascade_next below does not see it as still open).
  update job_offers set outcome = 'taken', responded_at = now()
   where job_id = new.job_id and entity_id = new.entity_id and outcome in ('offered','waiting');

  if (select count(*) from job_workers where job_id = new.job_id and released_at is null)
     >= (select seats_needed from jobs where id = new.job_id) then
    update job_offers set outcome = 'skipped', responded_at = now()
     where job_id = new.job_id and outcome in ('waiting','offered');
  else
    perform cascade_next(new.job_id);
  end if;
  return new;
end $$;

drop trigger if exists job_workers_cascade on job_workers;
create trigger job_workers_cascade after insert on job_workers
  for each row execute function on_job_worker_taken();
