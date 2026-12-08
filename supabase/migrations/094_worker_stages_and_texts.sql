-- 094: Worker job stages, automatic start time, and a notice (and text) at each step.
--
-- What the worker hears, in order:
--   offer_new     a job is offered to them                  (job_offers → 'offered')
--   crew_full     the last seat is filled                   (crew_check_full)
--   time_set      the start time is set                     (automatic, or a dispatcher)
--   booked        the deposit is paid / none is due          (status → Booked)
--   job_reminder  morning of, 2 h before, head out, starting (cron, timing set by the Local Admin)
--   job_paid      the customer paid the balance              (Pending balance → Completed)
--
-- Every one of these goes through notify(), so it lands in the inbox and is
-- queued as a text when the person allows texts. Texts go out once Twilio is
-- connected; which kinds are texted can be changed later in notification_kinds
-- (default_text) or per person in notification_prefs.
--
-- Also:
--   * When the crew fills, the start time is picked automatically: the earliest
--     time every worker on the crew said they can start (same day, overlapping
--     hours). With no time in common it waits for the dispatcher, as before.
--   * A dispatcher setting a start time that every worker already said they are
--     available for no longer forces a re-confirm: the crew just hears the time.
--   * A seat can no longer be given back once the job is booked.
--   * v_worker_jobs gains time_set, so the app can tell "crew full" from "time set".

-- ---------- notification kinds -------------------------------------------------------
insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, sort_order) values
  ('crew_full',    'Crew is full',        'Every seat on your job is filled.',                             '{worker}', true, true, false, 51),
  ('time_set',     'Start time set',      'The start time for your job is set.',                           '{worker}', true, true, false, 52),
  ('job_reminder', 'Job reminders',       'Reminders before a job: morning of, 2 hours before, head out, starting.', '{worker}', true, true, false, 85),
  ('job_paid',     'Job paid',            'The customer paid the balance; your pay goes in the next payout.', '{worker}', true, true, false, 115)
on conflict (kind) do nothing;

-- ---------- offers: the worker hears the moment it reaches them ----------------------
create or replace function on_offer_offered() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_profile uuid;
begin
  if new.outcome = 'offered' and (tg_op = 'INSERT' or old.outcome is distinct from 'offered') then
    select e.profile_id into v_profile from entities e where e.id = new.entity_id;
    if v_profile is not null then
      perform notify(v_profile, 'offer_new',
        'New job offer: ' || job_title_text(new.job_id),
        job_time_text(new.job_id) || '. Open it in the app to take it before it passes to the next worker.',
        new.job_id, '/w/jobs/' || new.job_id);
    end if;
  end if;
  return null;
exception when others then
  raise warning 'on_offer_offered failed for offer %: %', new.id, sqlerrm;
  return null;
end $$;
revoke execute on function on_offer_offered() from public, anon, authenticated;

drop trigger if exists job_offers_notify on job_offers;
create trigger job_offers_notify
  after insert or update of outcome on job_offers
  for each row execute function on_offer_offered();

-- ---------- automatic start time ---------------------------------------------------
-- The earliest moment every seated worker said they can start: on the earliest
-- day they all gave, the latest of their "from" times, as long as it is not
-- past anyone's "to". Only seats with their own availability count (a crew's
-- people ride on their leader's seat). Sets nothing when a time is already set
-- or the crew has no time in common. Returns true when it set the time.
create or replace function auto_set_start_time(p_job uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_seats int;
  v_date  date;
  v_from  time;
begin
  if exists (select 1 from jobs where id = p_job and confirmed_arrival_time is not null) then
    return false;
  end if;

  select count(*) into v_seats from job_workers w
   where w.job_id = p_job and w.released_at is null and w.entity_id is not null and w.crew_member_id is null;
  if v_seats = 0 then
    return false;
  end if;

  select x.d, x.f into v_date, v_from
    from (select w.available_date as d,
                 max(w.available_from) as f,
                 min(coalesce(w.available_to, time '23:59')) as t,
                 count(*) as n
            from job_workers w
           where w.job_id = p_job and w.released_at is null and w.entity_id is not null
             and w.crew_member_id is null
             and w.available_date is not null and w.available_from is not null
           group by w.available_date) x
   where x.n = v_seats and x.f <= x.t
   order by x.d
   limit 1;

  if v_date is null then
    return false;
  end if;

  -- Tell the time-change check (at commit) that this is the automatic pick, so
  -- it neither asks the crew to re-confirm nor sends a second notice.
  perform set_config('cag.auto_time_job', p_job::text, true);
  update jobs set confirmed_arrival_date = v_date, confirmed_arrival_time = v_from where id = p_job;
  return true;
end $$;
revoke execute on function auto_set_start_time(uuid) from public, anon, authenticated;

-- crew_check_full: as in 077, plus the automatic start time and the crew's notice.
create or replace function crew_check_full(p_job uuid) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  v_seats int;
  v_status text;
  v_set boolean;
  v_timed boolean;
begin
  select seats_needed, status into v_seats, v_status from jobs where id = p_job;
  if job_seats_taken(p_job) < v_seats then
    return false;
  end if;
  update job_offers set outcome = 'skipped', responded_at = now()
   where job_id = p_job and outcome in ('waiting','offered');
  if v_status = 'Quote accepted' then
    perform apply_job_status_action(p_job, 'fill_last_seat', null);
  end if;
  update jobs set queued_at = null, follow_up_at = now(), follow_up_note = 'Crew filled'
   where id = p_job;

  if v_status = 'Quote accepted' then
    begin
      v_set := auto_set_start_time(p_job);
      select confirmed_arrival_time is not null into v_timed from jobs where id = p_job;
      if v_set then
        perform notify_job_crew(p_job, 'time_set',
          'Crew full, start time set: ' || job_title_text(p_job),
          'The crew is full. Start time: ' || job_time_text(p_job)
            || '. It is not booked until the customer pays the deposit; we will let you know.');
      elsif v_timed then
        perform notify_job_crew(p_job, 'crew_full',
          'Crew is full: ' || job_title_text(p_job),
          'The crew is full. Start time: ' || job_time_text(p_job)
            || '. It is not booked until the customer pays the deposit.');
      else
        perform notify_job_crew(p_job, 'crew_full',
          'Crew is full: ' || job_title_text(p_job),
          'The crew is full. The dispatcher will set the start time and we will text you.');
        perform notify_job_dispatcher(p_job, 'staff_alert',
          'Set the start time: ' || (select job_id from jobs where id = p_job),
          'The crew is full but has no start time in common. Pick a time on the ticket.');
      end if;
    exception when others then
      raise warning 'crew_check_full: start time / notice failed for job %: %', p_job, sqlerrm;
    end;
  end if;
  return true;
end $$;
revoke execute on function crew_check_full(uuid) from public, anon, authenticated;

-- ---------- a dispatcher's time inside everyone's availability needs no re-confirm --
create or replace function job_time_fits_crew(p_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from job_workers w
                  where w.job_id = p_job and w.released_at is null and w.entity_id is not null
                    and w.crew_member_id is null)
     and not exists (
       select 1 from job_workers w join jobs j on j.id = w.job_id
        where w.job_id = p_job and w.released_at is null and w.entity_id is not null
          and w.crew_member_id is null
          and not (j.confirmed_arrival_date is not null and j.confirmed_arrival_time is not null
                   and w.available_date = j.confirmed_arrival_date
                   and w.available_from is not null and j.confirmed_arrival_time >= w.available_from
                   and (w.available_to is null or j.confirmed_arrival_time <= w.available_to)));
$$;
revoke execute on function job_time_fits_crew(uuid) from public, anon, authenticated;

-- check_job_time_change: as in 084, plus the two cases above.
create or replace function check_job_time_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id     uuid;
  v_job    jobs%rowtype;
  v_sig    text;
  v_old    text;
  v_when   text;
  v_profile uuid;
begin
  v_id := case when tg_table_name = 'jobs' then new.id else coalesce(new.job_id, old.job_id) end;
  select * into v_job from jobs where id = v_id for update;
  if not found then
    return null;
  end if;

  v_sig := job_time_signature(v_id);
  select signature into v_old from job_time_state where job_id = v_id;
  if not found then
    insert into job_time_state (job_id, signature) values (v_id, v_sig);
    return null;
  end if;
  if v_sig = v_old then
    return null;
  end if;

  update job_time_state set signature = v_sig where job_id = v_id;
  -- Seats' be-online times follow the new arrival.
  update job_workers w set be_online_by = job_be_online_by(w.job_id, w.online_lead_minutes)
   where w.job_id = v_id and w.entity_id is not null and w.released_at is null;

  -- The automatic pick when the crew filled: crew_check_full already told them.
  if current_setting('cag.auto_time_job', true) = v_id::text then
    return null;
  end if;

  -- Only a dispatcher's change, only on a job with a crew and not yet started.
  if not (is_staff() and my_job_access(v_id)) then
    return null;
  end if;
  if v_job.status not in ('Assigned', 'Pending deposit', 'Booked', 'time_changed') then
    return null;
  end if;
  if not exists (select 1 from job_workers w where w.job_id = v_id and w.released_at is null and w.entity_id is not null) then
    return null;
  end if;

  v_when := job_time_text(v_id);

  -- Every worker already said they can start then: no re-confirm, just tell them.
  if v_job.status in ('Assigned', 'Pending deposit', 'Booked') and job_time_fits_crew(v_id) then
    perform notify_job_crew(v_id, 'time_set',
      case when v_job.status = 'Booked' then 'Start time moved: ' else 'Start time set: ' end || job_title_text(v_id),
      'Start time: ' || v_when || '.'
        || case when v_job.status = 'Booked' then ''
                else ' It is not booked until the customer pays the deposit; we will let you know.' end);
    if v_job.status = 'Booked' and v_job.customer_profile_id is not null then
      perform notify(v_job.customer_profile_id, 'job_changed',
        'New time for your job', 'Your job is now ' || v_when || '.', v_id, '/c/jobs');
    end if;
    return null;
  end if;

  if v_job.status <> 'time_changed' then
    update job_time_state set return_status = v_job.status where job_id = v_id;
    update jobs set status = 'time_changed' where id = v_id;
  end if;

  -- Everyone answers afresh for the newest time.
  delete from job_time_confirmations where job_id = v_id;
  insert into job_time_confirmations (job_id, entity_id)
  select distinct v_id, w.entity_id from job_workers w
   where w.job_id = v_id and w.released_at is null and w.entity_id is not null;

  for v_profile in
    select distinct e.profile_id
      from job_workers w
      join entities e on e.id = w.entity_id
      join profiles p on p.id = e.profile_id and p.status = 'active'
     where w.job_id = v_id and w.released_at is null and e.profile_id is not null
  loop
    perform notify(v_profile, 'time_reconfirm',
      'New time: ' || job_title_text(v_id),
      'The time changed to ' || v_when || '. Does this work for you?',
      v_id, '/w/jobs/' || v_id || '#new-time');
  end loop;

  if v_job.customer_profile_id is not null then
    perform notify(v_job.customer_profile_id, 'job_changed',
      'New time for your job',
      'Your job moved to ' || v_when || '. We are checking it with your crew and will let you know.',
      v_id, '/c/jobs');
  end if;
  return null;
-- Runs at commit: a failure here must never undo the dispatcher save.
exception when others then
  raise warning 'check_job_time_change failed for job %: %', v_id, sqlerrm;
  return null;
end $$;

-- ---------- booked, and paid: the crew hears ---------------------------------------
create or replace function on_job_status_crew_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'Booked' and old.status in ('Assigned', 'Pending deposit') then
    perform notify_job_crew(new.id, 'booked',
      'Booked: ' || job_title_text(new.id),
      'Job is booked: the deposit is in. ' || job_time_text(new.id) || '. You are working this job.');
  elsif new.status = 'Completed' and old.status = 'Pending balance' then
    perform notify_job_crew(new.id, 'job_paid',
      'Job paid: ' || job_title_text(new.id),
      'The customer paid in full. Your pay for this job goes in your next payout.');
  end if;
  return null;
exception when others then
  raise warning 'on_job_status_crew_notice failed for job %: %', new.id, sqlerrm;
  return null;
end $$;
revoke execute on function on_job_status_crew_notice() from public, anon, authenticated;

drop trigger if exists jobs_status_crew_notice on jobs;
create trigger jobs_status_crew_notice
  after update of status on jobs
  for each row when (new.status is distinct from old.status)
  execute function on_job_status_crew_notice();

-- ---------- no giving a seat back once booked ---------------------------------------
-- give_back_job: as in 078, refused from Booked on (and while a new time is being confirmed).
create or replace function give_back_job(p_job uuid, p_note text default null) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_rule record;
  v_status text;
  v_seat uuid;
begin
  if not exists (select 1 from job_workers
                  where job_id = p_job and entity_id = my_entity_id() and released_at is null) then
    raise exception 'you are not on this job';
  end if;
  select status into v_status from jobs where id = p_job for update;
  if v_status in ('On the way','Working','Pending balance','Completed') then
    raise exception 'this job has already started — use Something''s up instead';
  end if;
  if v_status not in ('Quote accepted', 'Assigned', 'Pending deposit') then
    raise exception 'This job is booked, so the seat can''t be given back here. Call your dispatcher if you can''t make it';
  end if;

  for v_seat in select id from job_workers
                 where job_id = p_job and entity_id = my_entity_id() and released_at is null
  loop
    perform open_seat(v_seat);
  end loop;

  insert into job_events (job_id, kind, body, raised_by)
  values (p_job, 'give_back', p_note, auth.uid());

  if v_status = 'Assigned' then
    perform apply_job_status_action(p_job, 'give_seat_back', p_note);
  end if;

  update jobs
     set queued_at = now(), follow_up_at = now(),
         follow_up_note = 'A worker gave their seat back — fill the crew'
   where id = p_job and status = 'Quote accepted';
  perform alert_job_dispatcher(p_job, 'gave_back',
    'A worker gave back their seat: ' || (select job_id from jobs where id = p_job),
    coalesce(p_note, 'No reason given.'));

  select id, delta into v_rule from rating_rules where event_key = 'give_back' and active;
  if found then
    insert into rating_events (entity_id, rule_id, delta, job_id, created_by)
    values (my_entity_id(), v_rule.id, v_rule.delta, p_job, auth.uid());
  end if;
  return 'released';
end $$;
comment on function give_back_job(uuid, text) is 'Worker gives back their seat (and their crew members'' seats) until the job is booked. The seats open again; the dispatcher is alerted.';
grant execute on function give_back_job(uuid, text) to authenticated;

-- ---------- reminders, timing set by the Local Admin -------------------------------
create table if not exists job_reminder_rules (
  key            text primary key,
  label          text not null,
  -- Either minutes before the start time, or a clock time on the job day (Chicago).
  minutes_before integer check (minutes_before is null or minutes_before between 0 and 2880),
  at_local_time  time,
  enabled        boolean not null default true,
  sort_order     integer not null default 0,
  check ((minutes_before is null) <> (at_local_time is null))
);
comment on table job_reminder_rules is 'When reminder texts go to the crew of a booked job. Edited by the Local Admin (set_reminder_rule).';
alter table job_reminder_rules enable row level security;
drop policy if exists job_reminder_rules_staff_read on job_reminder_rules;
create policy job_reminder_rules_staff_read on job_reminder_rules for select to authenticated using (is_staff());

insert into job_reminder_rules (key, label, minutes_before, at_local_time, enabled, sort_order) values
  ('morning_of', 'Morning of',        null, '07:00', true, 10),
  ('two_hours',  '2 hours before',    120,  null,    true, 20),
  ('en_route',   'Time to head out',  45,   null,    true, 30),
  ('starting',   'Starting now',      0,    null,    true, 40)
on conflict (key) do nothing;

create table if not exists job_reminders_sent (
  job_id     uuid not null references jobs(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  rule_key   text not null references job_reminder_rules(key) on delete cascade,
  due_at     timestamptz not null,
  sent_at    timestamptz not null default now(),
  primary key (job_id, profile_id, rule_key, due_at)
);
comment on table job_reminders_sent is 'One row per reminder sent, so none goes twice. A moved start time gives a new due_at, so its reminders go again.';
alter table job_reminders_sent enable row level security;
drop policy if exists job_reminders_sent_staff_read on job_reminders_sent;
create policy job_reminders_sent_staff_read on job_reminders_sent for select to authenticated using (is_staff());

create or replace function set_reminder_rule(p_key text, p_enabled boolean, p_minutes integer, p_at time)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if my_role() is distinct from 'local_admin' then
    raise exception 'Only the Local Admin can change the reminder timing';
  end if;
  if (p_minutes is null) = (p_at is null) then
    raise exception 'Give either minutes before the start or a time of day, not both';
  end if;
  if p_minutes is not null and (p_minutes < 0 or p_minutes > 2880) then
    raise exception 'Minutes before must be between 0 and 2880 (two days)';
  end if;
  update job_reminder_rules
     set enabled = p_enabled, minutes_before = p_minutes, at_local_time = p_at
   where key = p_key;
  if not found then
    raise exception 'Unknown reminder';
  end if;
end $$;
grant execute on function set_reminder_rule(text, boolean, integer, time) to authenticated;

-- Sends every reminder that came due in the last 20 minutes and has not gone yet.
-- (Run each minute; the 20-minute grace covers a missed run without sending
-- stale reminders for jobs booked late.)
create or replace function send_job_reminders() returns integer
language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_count int := 0;
  v_title text;
  v_body text;
begin
  for r in
    select j.id as job_id, j.status, e.profile_id, rr.key, rr.label,
           case when rr.at_local_time is not null
                then (coalesce(j.confirmed_arrival_date, j.arrival_date) + rr.at_local_time) at time zone 'America/Chicago'
                else job_start_at(j.id) - make_interval(mins => rr.minutes_before) end as due_at,
           bool_or(exists (select 1 from job_slides s where s.job_worker_id = w.id and s.kind = 'arrive')) as arrived
      from jobs j
      join job_workers w on w.job_id = j.id and w.released_at is null and w.entity_id is not null
      join entities e on e.id = w.entity_id and e.profile_id is not null
      join profiles p on p.id = e.profile_id and p.status = 'active'
      cross join job_reminder_rules rr
     where rr.enabled
       and j.status in ('Booked', 'On the way')
       and job_start_at(j.id) is not null
     group by j.id, j.status, e.profile_id, rr.key, rr.label, rr.at_local_time, rr.minutes_before
  loop
    continue when r.due_at is null or r.due_at > now() or r.due_at <= now() - interval '20 minutes';
    -- Head-out only while nobody has left yet; Starting only until they arrive.
    continue when r.key = 'en_route' and r.status <> 'Booked';
    continue when r.key = 'starting' and r.arrived;
    continue when exists (select 1 from job_reminders_sent s
                           where s.job_id = r.job_id and s.profile_id = r.profile_id
                             and s.rule_key = r.key and s.due_at = r.due_at);

    v_title := case r.key
      when 'morning_of' then 'Today: ' || job_title_text(r.job_id)
      when 'en_route'   then 'Time to head out: ' || job_title_text(r.job_id)
      when 'starting'   then 'Starting now: ' || job_title_text(r.job_id)
      else 'Reminder: ' || job_title_text(r.job_id) end;
    v_body := case r.key
      when 'morning_of' then 'You have a job today: ' || job_time_text(r.job_id) || '.'
      when 'en_route'   then 'Head out now for ' || job_time_text(r.job_id) || '. Slide On the way in the app when you leave.'
      when 'starting'   then 'You are due now (' || job_time_text(r.job_id) || '). Take the arrival photo when you get there.'
      else 'Coming up: ' || job_time_text(r.job_id) || '.' end;

    insert into job_reminders_sent (job_id, profile_id, rule_key, due_at)
    values (r.job_id, r.profile_id, r.key, r.due_at)
    on conflict do nothing;
    perform notify(r.profile_id, 'job_reminder', v_title, v_body, r.job_id, '/w/jobs/' || r.job_id);
    v_count := v_count + 1;
  end loop;
  return v_count;
end $$;
revoke execute on function send_job_reminders() from public, anon, authenticated;

do $$
begin
  perform cron.unschedule(jobid) from cron.job where jobname = 'job-reminders';
  perform cron.schedule('job-reminders', '* * * * *', 'select public.send_job_reminders()');
exception when others then
  raise warning 'Could not schedule job-reminders (is pg_cron on?): %', sqlerrm;
end $$;

-- ---------- v_worker_jobs: + time_set ----------------------------------------------
-- As in 078, with one column added at the end.
create or replace view v_worker_jobs as
select
  j.id                                                     as job_id,
  j.job_id                                                 as job_number,
  coalesce(j.title, sc.name)                               as title,
  sc.name                                                  as service,
  z.name                                                   as zone,
  j.status,
  case
    when seat.id is null and o.outcome = 'offered'                 then 'Offered'
    when seat.id is null and j.queued_at is not null and j.status = 'Quote accepted' then 'Open board'
    when j.status in ('Pending review','Being reviewed','Quoted','Quote accepted') then 'Pending'
    when j.status in ('Assigned','Pending deposit','Booked')       then 'Scheduled'
    else j.status
  end                                                      as worker_status,
  coalesce(j.confirmed_arrival_date, j.arrival_date)       as job_date,
  coalesce(j.confirmed_arrival_time, j.arrival_time)       as arrival_time,
  j.confirmed_arrival_end_time                             as arrival_end_time,
  seat.be_online_by,
  seat.id                                                  as my_job_worker_id,
  coalesce(seat.is_leader, false)                          as my_is_leader,
  coalesce(seat.is_point_of_contact, false)                as my_is_point_of_contact,
  (seat.id is not null)                                    as on_crew,
  o.outcome                                                as offer_outcome,
  o.offered_at,
  o.expires_at,
  o.opened_at                                              as offer_opened_at,
  o.held_at                                                as offer_held_at,
  o.hold_minutes                                           as offer_hold_minutes,
  seat.available_date                                      as my_available_date,
  seat.available_from                                      as my_available_from,
  seat.available_to                                        as my_available_to,
  (select jsonb_agg(jsonb_build_object('date', aw.date, 'start', aw.start_time, 'end', aw.end_time) order by aw.sort_order)
     from job_arrival_windows aw where aw.job_id = j.id)   as arrival_windows,
  j.seats_needed,
  job_seats_taken(j.id)                                    as seats_taken,
  seat.role                                                as my_seat_role,
  (select e.entity_kind from entities e where e.id = me.eid) as my_entity_kind,
  -- The seats on the ticket still open, each with its role and pay, so a worker can pick one.
  (select jsonb_agg(jsonb_build_object('id', os.id, 'role', os.role, 'pay_type', os.pay_type,
            'rate', os.regular_rate, 'est_hours', os.regular_hours, 'min_hours', os.min_hours,
            'pay', seat_pay(os)) order by os.sort_order, os.created_at)
     from job_workers os where os.job_id = j.id and os.entity_id is null and os.released_at is null) as open_seats,
  -- Seats my crew's people fill on this job (I am the crew leader).
  (select jsonb_agg(jsonb_build_object('id', ms.id, 'role', ms.role, 'member_id', ms.crew_member_id,
            'member_name', cm.name) order by ms.sort_order, ms.created_at)
     from job_workers ms join crew_members cm on cm.id = ms.crew_member_id
    where ms.job_id = j.id and ms.entity_id = me.eid and ms.released_at is null) as my_crew_seats,
  (select count(*) from job_stops st where st.job_id = j.id) as stop_count,
  rv.revealed,
  case when rv.revealed then
    case when j.onsite_same_as_payer then j.customer_name else coalesce(j.onsite_name, j.customer_name) end
  end                                                      as customer_name,
  case when rv.revealed then
    case when j.onsite_same_as_payer then j.customer_phone else coalesce(j.onsite_phone, j.customer_phone) end
  end                                                      as customer_phone,
  case when rv.revealed then
    (select array_agg(st.address order by st.position) from job_stops st where st.job_id = j.id)
  end                                                      as stop_addresses,
  j.site_parking,
  j.site_access,
  j.site_rules,
  j.site_flags,
  j.details                                                as site_details,
  j.customer_description                                   as description,
  j.category_answers,
  (select array_agg(coalesce(n.item_name, li.name) || case when n.quantity > 1 then ' ×' || n.quantity else '' end order by n.created_at)
     from job_needs n left join list_items li on li.id = n.list_item_id
    where n.job_id = j.id)                                 as needs,
  (select jsonb_agg(jsonb_build_object(
            'name', coalesce(cm.name, p.full_name, e.entity_name),
            'role', cw.role,
            'is_leader', cw.is_leader,
            'is_point_of_contact', cw.is_point_of_contact,
            'is_me', cw.entity_id = me.eid,
            'phone', case when rv.revealed then coalesce(p.phone, e.poc_phone) end)
          order by cw.sort_order, cw.created_at)
     from job_workers cw
     join entities e on e.id = cw.entity_id
     left join profiles p on p.id = e.profile_id
     left join crew_members cm on cm.id = cw.crew_member_id
    where cw.job_id = j.id and cw.released_at is null)     as crew,
  -- My pay: my seat's pay once I am on it; before, the best-paid open seat.
  case
    when seat.id is not null then seat_pay((select w2 from job_workers w2 where w2.id = seat.id))
    else (select max(seat_pay(os)) from job_workers os
           where os.job_id = j.id and os.entity_id is null and os.released_at is null)
  end                                                      as estimated_pay,
  j.quote_type,
  j.quote_fixed_total,
  j.quote_hourly_rate,
  j.quote_min_hours,
  j.quote_est_hours,
  s.transfer_fee_percent,
  d.full_name                                              as dispatcher_name,
  d.phone                                                  as dispatcher_phone,
  (j.confirmed_arrival_time is not null)                   as time_set
from jobs j
cross join (select my_entity_id() as eid) me
cross join settings s
left join lateral (
  select w.* from job_workers w
   where w.job_id = j.id and w.entity_id = me.eid and w.released_at is null and w.crew_member_id is null
   order by w.created_at desc limit 1
) seat on true
left join lateral (
  select o2.* from job_offers o2
   where o2.job_id = j.id and o2.entity_id = me.eid
   order by o2.created_at desc limit 1
) o on true
left join list_items sc on sc.id = j.service_category_id
left join list_items z on z.id = j.zone_id
left join entity_rates r on r.entity_id = me.eid and r.service_category_id = j.service_category_id
left join profiles d on d.id = j.owner_dispatcher_id
cross join lateral (
  select (j.status in ('On the way','Working','Pending balance','Completed')
          or job_arrival_at(j) - make_interval(mins => s.contact_reveal_minutes) <= now()) as revealed
) rv
where s.id = true
  and me.eid is not null
  and j.status <> 'Archived'
  and (
    seat.id is not null
    or (o.outcome = 'offered' and o.expires_at > now())
    or (j.queued_at is not null and j.status = 'Quote accepted')
  );
comment on view v_worker_jobs is 'Per seat (078; time_set 094). The signed-in worker''s offers (while their clock runs), open-board jobs and their own jobs, with the customer''s arrival windows. Customer name, phone and addresses stay hidden until contact_reveal_minutes before arrival (Chicago time). No invoice, commission or other crew members'' pay.';
grant select on v_worker_jobs to authenticated;
