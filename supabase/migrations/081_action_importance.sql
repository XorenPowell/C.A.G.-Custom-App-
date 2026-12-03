-- =====================================================================
-- 081 — urgent next actions, and the customer's quote change request
--
-- Adds:
--   * scheduled_actions.importance ('normal' | 'urgent').
--   * The next-action kind 'quote_change', on scheduled_actions and on the
--     follow_up_kind mirrors on jobs and partnerships.
--   * follow_up_urgent on jobs and partnerships: a trigger-kept mirror of the
--     action the card and work queue show. An urgent action is the one shown
--     first, ahead of a normal action that is due sooner.
--   * The status move request_quote_change (Quoted -> Being reviewed, by the
--     job's customer).
--   * request_quote_change(job, message): the customer asks to adjust a quote.
--     Moves the job back to review, adds an urgent next action due now with
--     their words as the note, tells the dispatcher, and logs it in the job
--     history (staff only).
-- Safe to re-run. Needs 062-077 and 080. The dispatcher alert uses
-- notify_job_dispatcher from 079.
-- =====================================================================

alter table scheduled_actions
  add column if not exists importance text not null default 'normal';
alter table scheduled_actions drop constraint if exists scheduled_actions_importance_check;
alter table scheduled_actions add constraint scheduled_actions_importance_check
  check (importance in ('normal', 'urgent'));

alter table jobs add column if not exists follow_up_urgent boolean not null default false;
alter table partnerships add column if not exists follow_up_urgent boolean not null default false;

-- Widen the kind lists additively.
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'scheduled_actions'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) like '%kind%' loop
    execute format('alter table scheduled_actions drop constraint %I', c);
  end loop;
end $$;
alter table scheduled_actions add constraint scheduled_actions_kind_check
  check (kind in ('call', 'visit', 'text', 'email', 'quote_change'));

alter table jobs drop constraint if exists jobs_follow_up_kind_check;
alter table jobs add constraint jobs_follow_up_kind_check
  check (follow_up_kind in ('call', 'visit', 'text', 'email', 'quote_change'));
alter table partnerships drop constraint if exists partnerships_follow_up_kind_check;
alter table partnerships add constraint partnerships_follow_up_kind_check
  check (follow_up_kind in ('call', 'visit', 'text', 'email', 'quote_change'));

-- Same as 024, plus: urgent first, then earliest; and the urgent mirror.
create or replace function sync_next_scheduled_action() returns trigger
language plpgsql as $$
declare
  pid uuid;
  jid uuid;
  nxt record;
begin
  pid := coalesce(new.partnership_id, old.partnership_id);
  jid := coalesce(new.job_id, old.job_id);

  if pid is not null then
    select due_at, kind, note, (importance = 'urgent') as urgent into nxt
      from scheduled_actions
     where partnership_id = pid
     order by (importance = 'urgent') desc, due_at
     limit 1;

    update partnerships
       set follow_up_at     = nxt.due_at,
           follow_up_kind   = coalesce(nxt.kind, 'call'),
           follow_up_note   = nxt.note,
           follow_up_urgent = coalesce(nxt.urgent, false)
     where id = pid;
  end if;

  if jid is not null then
    select due_at, kind, note, (importance = 'urgent') as urgent into nxt
      from scheduled_actions
     where job_id = jid
     order by (importance = 'urgent') desc, due_at
     limit 1;

    update jobs
       set follow_up_at     = nxt.due_at,
           follow_up_kind   = coalesce(nxt.kind, 'call'),
           follow_up_note   = nxt.note,
           follow_up_urgent = coalesce(nxt.urgent, false)
     where id = jid;
  end if;

  return coalesce(new, old);
end $$;

-- The customer may move their own quoted job back to review.
insert into job_status_moves (action_key, from_status, to_status, who, needs_reason, description) values
  ('request_quote_change', 'Quoted', 'Being reviewed', '{customer}', false,
   'Customer asks to adjust their quote, so it goes back to review')
on conflict (action_key) do update set
  from_status = excluded.from_status,
  to_status = excluded.to_status,
  who = excluded.who,
  needs_reason = excluded.needs_reason,
  description = excluded.description;

create or replace function request_quote_change(p_job uuid, p_message text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_job jobs%rowtype;
  v_msg text := trim(coalesce(p_message, ''));
begin
  select * into v_job from jobs where id = p_job;
  if not found or v_job.customer_profile_id is distinct from auth.uid() then
    raise exception 'That is not your job';
  end if;
  if v_job.status <> 'Quoted' then
    raise exception 'You can only ask for a change while your quote is waiting for you';
  end if;
  if v_msg = '' then
    raise exception 'Tell us what you would like changed';
  end if;

  perform set_job_status(p_job, 'request_quote_change', null);

  -- Same as a dispatcher pulling the quote back: it is no longer sent.
  update jobs set quote_sent_at = null, quote_accepted_at = null where id = p_job;

  insert into scheduled_actions (job_id, kind, due_at, note, importance)
  values (p_job, 'quote_change', now(), v_msg, 'urgent');

  perform log_job_change(p_job, 'status', 'Quote change requested', null, v_msg, 'staff');

  begin
    perform notify_job_dispatcher(p_job, 'quote_change_request',
      'Customer wants to adjust their quote', v_msg);
  exception when others then
    -- The request is saved either way; the urgent next action still shows on Home.
    null;
  end;
end $$;
comment on function request_quote_change(uuid, text) is 'The customer asks to adjust a quote: back to review, urgent next action, dispatcher told, logged.';
grant execute on function request_quote_change(uuid, text) to authenticated;
