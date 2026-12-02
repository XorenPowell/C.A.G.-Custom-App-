-- =====================================================================
-- 062 — one global list of job statuses, and the actions that move a job
--
-- Adds (does not change any existing row or function yet):
--   * job_statuses      the global list: staff label, customer label, order,
--                       and whether the job is closed. The customer's My jobs
--                       page shows customer_label straight from this table.
--   * job_status_moves  the allowed moves: which action takes a job from which
--                       status to which, and which role may do it.
--   * set_job_status()  the one way to change a job's status. It checks the
--                       move is allowed, the caller may do it, and a reason is
--                       given for the endings. The change itself is logged by
--                       the existing jobs_record_status trigger.
--   * jobs_status_check is widened to accept the new names as well as the old
--     ones, so existing functions keep working until they are moved over.
--
-- Safe to re-run.
-- =====================================================================

-- ---------- the list -----------------------------------------------------
create table if not exists job_statuses (
  code           text primary key,
  staff_label    text not null,
  customer_label text not null,
  sort_order     integer not null,
  is_ending      boolean not null default false,
  is_closed      boolean not null default false,
  created_at     timestamptz not null default now()
);
comment on table job_statuses is 'The one global list of job statuses. The customer and staff labels come from here.';

insert into job_statuses (code, staff_label, customer_label, sort_order, is_ending, is_closed) values
  ('Pending review',   'Pending review',   'Pending review',    10,  false, false),
  ('Being reviewed',   'Being reviewed',   'Being reviewed',    20,  false, false),
  ('Quoted',           'Quoted',           'Quote ready',       30,  false, false),
  ('Quote accepted',   'Quote accepted',   'Quote accepted',    40,  false, false),
  ('Assigned',         'Assigned',         'Crew assigned',     50,  false, false),
  ('Pending deposit',  'Pending deposit',  'Pending deposit',   60,  false, false),
  ('Booked',           'Booked',           'Booked',            70,  false, false),
  ('On the way',       'On the way',       'On the way',        80,  false, false),
  ('Working',          'Working',          'Working',           90,  false, false),
  ('Pending balance',  'Pending balance',  'Pending balance',  100,  false, false),
  ('Completed',        'Completed',        'Completed',        110,  false, true),
  ('Cancelled',        'Cancelled',        'Cancelled',        900,  true,  true),
  ('Lost',             'Lost',             'Closed',           910,  true,  true),
  ('Rejected',         'Rejected',         'Closed',           920,  true,  true)
on conflict (code) do update set
  staff_label = excluded.staff_label,
  customer_label = excluded.customer_label,
  sort_order = excluded.sort_order,
  is_ending = excluded.is_ending,
  is_closed = excluded.is_closed;

alter table job_statuses enable row level security;
drop policy if exists job_statuses_read on job_statuses;
create policy job_statuses_read on job_statuses for select to authenticated, anon using (true);

-- ---------- the allowed moves ----------------------------------------------
-- from_status '*' means "any open status" (the endings use this).
-- who: 'staff' (dispatcher or Local Admin, for jobs in their book),
--      'customer' (the job's own customer), 'crew' (a crew member on the job).
create table if not exists job_status_moves (
  action_key   text primary key,
  from_status  text not null,
  to_status    text not null references job_statuses(code),
  who          text[] not null,
  needs_reason boolean not null default false,
  description  text not null
);
comment on table job_status_moves is 'Every allowed status move, and the action that makes it. set_job_status() reads this table.';

insert into job_status_moves (action_key, from_status, to_status, who, needs_reason, description) values
  ('open_review',     'Pending review', 'Being reviewed',  '{staff}',          false, 'Dispatcher opens the request and starts reviewing it'),
  ('send_quote',      'Being reviewed', 'Quoted',          '{staff}',          false, 'Dispatcher sends the quote'),
  ('revise_quote',    'Quoted',         'Being reviewed',  '{staff}',          false, 'Dispatcher pulls a quote back to change it'),
  ('accept_quote',    'Quoted',         'Quote accepted',  '{staff,customer}',       false, 'Customer accepts the quote'),
  ('crew_declines',   'Quote accepted', 'Quoted',          '{staff}',          false, 'Crew will not take the job at the quoted price, so the dispatcher re-quotes'),
  ('fill_last_seat',  'Quote accepted', 'Assigned',        '{staff}',          false, 'Every seat is filled'),
  ('request_deposit', 'Assigned',       'Pending deposit', '{staff}',          false, 'A deposit is due before the job is booked'),
  ('deposit_paid',    'Pending deposit','Booked',          '{staff}',          false, 'Deposit received (Square)'),
  ('no_deposit_due',  'Assigned',       'Booked',          '{staff}',          false, 'No deposit is due, so the job is booked'),
  ('crew_on_the_way', 'Booked',         'On the way',      '{staff,crew}',           false, 'A crew member starts travelling'),
  ('crew_arrives',    'On the way',     'Working',         '{staff,crew}',           false, 'The crew arrives on site'),
  ('crew_finishes',   'Working',        'Pending balance', '{staff,crew}',           false, 'The work is done; the balance is due'),
  ('balance_paid',    'Pending balance','Completed',       '{staff}',          false, 'Remaining balance received (Square)'),
  ('cancel_job',      '*',              'Cancelled',       '{staff,customer}', true,  'The job is called off'),
  ('mark_lost',       '*',              'Lost',            '{staff}',          true,  'Could not be filled, or the customer went elsewhere'),
  ('reject_job',      '*',              'Rejected',        '{staff}',          true,  'We declined the job')
on conflict (action_key) do update set
  from_status = excluded.from_status,
  to_status = excluded.to_status,
  who = excluded.who,
  needs_reason = excluded.needs_reason,
  description = excluded.description;

alter table job_status_moves enable row level security;
drop policy if exists job_status_moves_read on job_status_moves;
create policy job_status_moves_read on job_status_moves for select to authenticated, anon using (true);

-- ---------- the one way to change a status ---------------------------------
create or replace function set_job_status(p_job uuid, p_action text, p_reason text default null)
returns text
language plpgsql security definer set search_path = public as $$
declare
  v_cur  text;
  v_move job_status_moves%rowtype;
  v_ok   boolean;
begin
  select status into v_cur from jobs where id = p_job for update;
  if not found then
    raise exception 'That job does not exist';
  end if;

  select m.* into v_move
    from job_status_moves m
   where m.action_key = p_action
     and (m.from_status = v_cur
          or (m.from_status = '*'
              and not exists (select 1 from job_statuses s where s.code = v_cur and s.is_closed)));
  if not found then
    raise exception 'That action cannot be done to a job that is %', v_cur;
  end if;

  if v_move.needs_reason and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give a reason for this change';
  end if;

  v_ok := ('staff' = any(v_move.who) and is_staff() and my_job_access(p_job))
       or ('customer' = any(v_move.who) and exists (
             select 1 from jobs j where j.id = p_job and j.customer_profile_id = auth.uid()))
       or ('crew' = any(v_move.who) and exists (
             select 1 from job_workers jw
              where jw.job_id = p_job and jw.released_at is null
                and jw.entity_id = my_entity_id()));
  if not coalesce(v_ok, false) then
    raise exception 'You are not allowed to do that to this job';
  end if;

  update jobs
     set status = v_move.to_status,
         ending_note = case when v_move.needs_reason then trim(p_reason) else ending_note end
   where id = p_job;

  return v_move.to_status;
end $$;
comment on function set_job_status(uuid, text, text) is 'The one way to change a job status. Checks the move, the caller and the reason; the change is logged by jobs_record_status.';
grant execute on function set_job_status(uuid, text, text) to authenticated;

-- ---------- widen the status check (old and new names both allowed) -------
alter table jobs drop constraint if exists jobs_status_check;
alter table jobs add constraint jobs_status_check check (status in (
  -- old names, still written by existing functions until they are moved over
  'Inquiry', 'Assigning', 'Queued',
  -- new names (job_statuses)
  'Pending review', 'Being reviewed', 'Quoted', 'Quote accepted', 'Assigned',
  'Pending deposit', 'Booked', 'On the way', 'Working', 'Pending balance',
  'Completed', 'Cancelled', 'Lost', 'Rejected'));

-- ---------- short button labels for the job page ------------------------------
alter table job_status_moves add column if not exists button_label text not null default '';
update job_status_moves set button_label = case action_key
  when 'open_review'     then 'Start review'
  when 'send_quote'      then 'Send quote'
  when 'revise_quote'    then 'Pull back quote'
  when 'accept_quote'    then 'Mark quote accepted'
  when 'crew_declines'   then 'Crew declined price (re-quote)'
  when 'fill_last_seat'  then 'Mark crew filled'
  when 'request_deposit' then 'Request deposit'
  when 'deposit_paid'    then 'Mark deposit paid'
  when 'no_deposit_due'  then 'Book (no deposit)'
  when 'crew_on_the_way' then 'Crew on the way'
  when 'crew_arrives'    then 'Crew arrived'
  when 'crew_finishes'   then 'Crew finished'
  when 'balance_paid'    then 'Mark balance paid'
  when 'cancel_job'      then 'Cancel job'
  when 'mark_lost'       then 'Mark lost'
  when 'reject_job'      then 'Reject job'
  else action_key end
where button_label = '';

-- ---------- website requests still insert the old name --------------------------
-- create_job_request writes 'Inquiry'. Until it is moved over, a new job is
-- stored as 'Pending review' so the New requests panel and the status list agree.
create or replace function jobs_new_status_on_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.status = 'Inquiry' then
    new.status := 'Pending review';
  end if;
  return new;
end $$;

drop trigger if exists jobs_new_status_on_insert on jobs;
create trigger jobs_new_status_on_insert before insert on jobs
  for each row execute function jobs_new_status_on_insert();
