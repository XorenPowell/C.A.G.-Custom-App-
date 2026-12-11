-- =====================================================================
-- 096 — push notifications, locked channels, and the customer's notices
--
--   * push_subscriptions: one row per device (browser push now, Expo/native
--     tokens later). Written only through save_push_subscription /
--     save_push_token; read and removed by their owner. The flush route
--     (service role) looks subscriptions up by profile.
--   * Defaults: email and push are on for every kind (notification_kinds gets
--     default_push). Text/SMS defaults and sms_allowed() gating are untouched.
--   * Locked channels: notification_kinds.locked / locked_channels /
--     locked_roles. staff_alert is locked on (in_app, email, push) for staff;
--     the customer's job_cancelled and payment_due email are locked on.
--     set_notification_pref ignores an attempt to turn a locked channel off,
--     and notify() always sends on a locked channel.
--   * notify(): as in 086, plus a 'push' outbox row when the effective push
--     choice is on and the account has at least one push_subscriptions row.
--   * Customer notices that were in the catalogue but never sent, now emitted
--     by an AFTER UPDATE OF status trigger on jobs:
--       quote_ready, agreement_needed, booked, crew_on_the_way, payment_due,
--       job_completed.
--   * my_notification_settings() also returns default_push and the lock flags.
-- Requires 079, 086, 094. Safe to re-run.
-- =====================================================================

-- ---------- devices ------------------------------------------------------------------
create table if not exists push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  profile_id   uuid not null references profiles(id) on delete cascade,
  endpoint     text not null unique,
  p256dh       text,
  auth         text,
  kind         text not null default 'web' check (kind in ('web', 'expo')),
  token        text,
  user_agent   text,
  created_at   timestamptz not null default now(),
  last_used_at timestamptz
);
comment on table push_subscriptions is 'One row per device that can receive push. kind web = browser Web Push (endpoint, p256dh, auth); kind expo = a native Expo/APNs token (token, endpoint = ''expo:'' || token).';
create index if not exists push_subscriptions_profile_idx on push_subscriptions (profile_id);
alter table push_subscriptions enable row level security;
drop policy if exists push_subscriptions_own_read on push_subscriptions;
create policy push_subscriptions_own_read on push_subscriptions
  for select to authenticated using (profile_id = auth.uid());
drop policy if exists push_subscriptions_own_delete on push_subscriptions;
create policy push_subscriptions_own_delete on push_subscriptions
  for delete to authenticated using (profile_id = auth.uid());
revoke all on push_subscriptions from anon;
revoke insert, update on push_subscriptions from authenticated;

-- Register (or re-register) this browser for the signed-in person. If the same
-- device was last used by another account, it moves to this one.
create or replace function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(btrim(p_endpoint), '') = '' then raise exception 'Missing push endpoint'; end if;
  insert into push_subscriptions (profile_id, endpoint, p256dh, auth, kind, user_agent, last_used_at)
  values (auth.uid(), btrim(p_endpoint), p_p256dh, p_auth, 'web', left(p_user_agent, 500), now())
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, p256dh = excluded.p256dh, auth = excluded.auth,
        user_agent = excluded.user_agent, last_used_at = now()
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function save_push_subscription(text, text, text, text) from public, anon;
grant execute on function save_push_subscription(text, text, text, text) to authenticated;

-- For the native app later: an Expo / APNs token.
create or replace function save_push_token(p_token text, p_user_agent text default null)
returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if coalesce(btrim(p_token), '') = '' then raise exception 'Missing push token'; end if;
  insert into push_subscriptions (profile_id, endpoint, kind, token, user_agent, last_used_at)
  values (auth.uid(), 'expo:' || btrim(p_token), 'expo', btrim(p_token), left(p_user_agent, 500), now())
  on conflict (endpoint) do update
    set profile_id = excluded.profile_id, user_agent = excluded.user_agent, last_used_at = now()
  returning id into v_id;
  return v_id;
end $$;
revoke execute on function save_push_token(text, text) from public, anon;
grant execute on function save_push_token(text, text) to authenticated;

create or replace function delete_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  delete from push_subscriptions where endpoint = p_endpoint and profile_id = auth.uid();
end $$;
revoke execute on function delete_push_subscription(text) from public, anon;
grant execute on function delete_push_subscription(text) to authenticated;

create or replace function my_push_status()
returns table (device_count integer, has_web boolean, has_native boolean)
language sql stable security definer set search_path = public as $$
  select count(*)::int,
         coalesce(bool_or(kind = 'web'), false),
         coalesce(bool_or(kind = 'expo'), false)
    from push_subscriptions where profile_id = auth.uid();
$$;
revoke execute on function my_push_status() from public, anon;
grant execute on function my_push_status() to authenticated;

-- ---------- defaults and locks ----------------------------------------------------------
alter table notification_kinds add column if not exists default_push boolean not null default true;
alter table notification_kinds add column if not exists locked boolean not null default false;
-- Which channels are locked on: any of in_app, email, push.
alter table notification_kinds add column if not exists locked_channels text[] not null default '{}';
-- Whose choices are locked. Null = everyone the kind applies to.
alter table notification_kinds add column if not exists locked_roles text[];

-- Email and push on for every kind. Text/SMS defaults are left exactly as they are.
update notification_kinds set default_email = true, default_push = true
 where default_email is distinct from true or default_push is distinct from true;

update notification_kinds
   set locked = true, locked_channels = '{in_app,email,push}', locked_roles = null
 where kind = 'staff_alert';
update notification_kinds
   set locked = true, locked_channels = '{email}', locked_roles = '{customer}'
 where kind in ('payment_due', 'job_cancelled');

-- Is this channel locked on for someone in this role?
create or replace function kind_channel_locked(p_kind text, p_role text, p_channel text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select k.locked and p_channel = any (k.locked_channels)
           and (k.locked_roles is null or p_role = any (k.locked_roles))
      from notification_kinds k where k.kind = p_kind
  ), false);
$$;
revoke execute on function kind_channel_locked(text, text, text) from public, anon, authenticated;

-- ---------- notify(): as in 086, plus push and locks ----------------------------------------
create or replace function notify(
  p_profile uuid, p_kind text, p_title text, p_body text,
  p_job uuid default null, p_link text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_k      notification_kinds%rowtype;
  v_pref   notification_prefs%rowtype;
  v_in_app boolean;
  v_text   boolean;
  v_email  boolean;
  v_push   boolean;
  v_phone  text;
  v_addr   text;
  v_role   text;
  v_id     uuid;
begin
  if p_profile is null then return null; end if;
  select * into v_k from notification_kinds where kind = p_kind;
  select * into v_pref from notification_prefs where profile_id = p_profile and kind = p_kind;
  if found then
    v_in_app := v_pref.in_app; v_text := v_pref.text; v_email := v_pref.email; v_push := v_pref.push;
  else
    v_in_app := coalesce(v_k.default_in_app, true);
    v_text   := coalesce(v_k.default_text, false);
    v_email  := coalesce(v_k.default_email, true);
    v_push   := coalesce(v_k.default_push, true);
  end if;

  select nullif(btrim(p.phone), ''), coalesce(nullif(btrim(p.email), ''), nullif(btrim(u.email), '')), p.role::text
    into v_phone, v_addr, v_role
    from profiles p left join auth.users u on u.id = p.id
   where p.id = p_profile and p.status = 'active';
  if not found then return null; end if;

  -- Locked channels always send.
  if kind_channel_locked(p_kind, v_role, 'in_app') then v_in_app := true; end if;
  if kind_channel_locked(p_kind, v_role, 'email') then v_email := true; end if;
  if kind_channel_locked(p_kind, v_role, 'push') then v_push := true; end if;

  if v_phone is null then v_text := false; end if;
  -- Automated texts only to people who opted in (A2P 10DLC).
  if v_text and not sms_allowed(p_profile) then v_text := false; end if;
  if v_addr is null then v_email := false; end if;
  -- Push needs at least one registered device.
  if v_push and not exists (select 1 from push_subscriptions where profile_id = p_profile) then
    v_push := false;
  end if;
  if not (v_in_app or v_text or v_email or v_push) then return null; end if;

  insert into notifications (profile_id, kind, title, body, job_id, link, in_app)
  values (p_profile, p_kind, p_title, p_body, p_job, p_link, v_in_app)
  returning id into v_id;

  if v_text then
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'text', v_phone);
  end if;
  if v_email then
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'email', v_addr);
  end if;
  if v_push then
    -- The flush route looks up the person's devices from push_subscriptions.
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'push', null);
  end if;
  return v_id;
end $$;
revoke execute on function notify(uuid, text, text, text, uuid, text) from public, anon, authenticated;

-- ---------- the person's own choices -----------------------------------------------------------
-- A locked channel stays on whatever is sent; the rest is saved as given.
create or replace function set_notification_pref(p_kind text, p_in_app boolean, p_text boolean, p_email boolean, p_push boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_role text := my_role()::text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from notification_kinds where kind = p_kind) then
    raise exception 'Unknown notification kind';
  end if;
  insert into notification_prefs (profile_id, kind, in_app, text, email, push)
  values (auth.uid(), p_kind,
          p_in_app or kind_channel_locked(p_kind, v_role, 'in_app'),
          p_text,
          p_email  or kind_channel_locked(p_kind, v_role, 'email'),
          p_push   or kind_channel_locked(p_kind, v_role, 'push'))
  on conflict (profile_id, kind) do update
    set in_app = excluded.in_app, text = excluded.text, email = excluded.email, push = excluded.push;
end $$;
grant execute on function set_notification_pref(text, boolean, boolean, boolean, boolean) to authenticated;

-- Return type grows, so the old definition has to go first.
drop function if exists my_notification_settings();
create function my_notification_settings()
returns table (
  kind text, label text, description text,
  in_app boolean, send_text boolean, send_email boolean, send_push boolean,
  locked boolean, lock_in_app boolean, lock_email boolean, lock_push boolean
)
language sql stable security definer set search_path = public as $$
  select k.kind, k.label, k.description,
         coalesce(p.in_app, k.default_in_app) or kind_channel_locked(k.kind, my_role()::text, 'in_app'),
         coalesce(p.text,   k.default_text),
         coalesce(p.email,  k.default_email)  or kind_channel_locked(k.kind, my_role()::text, 'email'),
         coalesce(p.push,   k.default_push)   or kind_channel_locked(k.kind, my_role()::text, 'push'),
         (kind_channel_locked(k.kind, my_role()::text, 'in_app')
            or kind_channel_locked(k.kind, my_role()::text, 'email')
            or kind_channel_locked(k.kind, my_role()::text, 'push')),
         kind_channel_locked(k.kind, my_role()::text, 'in_app'),
         kind_channel_locked(k.kind, my_role()::text, 'email'),
         kind_channel_locked(k.kind, my_role()::text, 'push')
    from notification_kinds k
    left join notification_prefs p on p.kind = k.kind and p.profile_id = auth.uid()
   where my_role()::text = any (k.roles)
   order by k.sort_order, k.label;
$$;
grant execute on function my_notification_settings() to authenticated;

-- ---------- the customer hears about their job ------------------------------------------------------
-- One trigger on the status change. Only the forward move that matters is
-- matched (old status named), so a Local Admin stepping a job back (095) does
-- not re-send, and the existing emitters are not duplicated:
--   job_cancelled / job_changed to the customer: already sent in 084 / 094.
--   quote_ready      Being reviewed -> Quoted
--   agreement_needed same moment, when they have no signed customer agreement
--   booked           Assigned | Pending deposit -> Booked
--   payment_due      Assigned -> Pending deposit, Working -> Pending balance
--   crew_on_the_way  Booked -> On the way
--   job_completed    Pending balance -> Completed
create or replace function on_job_status_customer_notice() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_to    uuid := new.customer_profile_id;
  v_link  text := '/c/jobs/' || new.id;
  v_title text;
begin
  if v_to is null then return null; end if;
  v_title := job_title_text(new.id);

  if new.status = 'Quoted' and old.status = 'Being reviewed' then
    perform notify(v_to, 'quote_ready',
      'Your quote is ready: ' || v_title,
      'Open it to see the price and accept it when you are ready.',
      new.id, v_link);
    if exists (select 1 from agreement_texts where kind = 'customer' and effective_from <= current_date)
       and not exists (select 1 from signed_agreements sa join agreement_texts t on t.id = sa.agreement_text_id
                        where sa.profile_id = v_to and t.kind = 'customer') then
      perform notify(v_to, 'agreement_needed',
        'Agreement to sign',
        'Sign the customer agreement to accept your quote. It takes a minute.',
        new.id, v_link);
    end if;

  elsif new.status = 'Booked' and old.status in ('Assigned', 'Pending deposit') then
    perform notify(v_to, 'booked',
      'Booked: ' || v_title,
      'Your job is booked for ' || job_time_text(new.id) || '.',
      new.id, v_link);

  elsif new.status = 'Pending deposit' and old.status = 'Assigned' then
    perform notify(v_to, 'payment_due',
      'Deposit due: ' || v_title,
      'Your crew is lined up. Pay the deposit to book your job.',
      new.id, v_link);

  elsif new.status = 'Pending balance' and old.status = 'Working' then
    perform notify(v_to, 'payment_due',
      'Balance due: ' || v_title,
      'The work is done. The remaining balance is due.',
      new.id, v_link);

  elsif new.status = 'On the way' and old.status = 'Booked' then
    perform notify(v_to, 'crew_on_the_way',
      'Your crew is on the way: ' || v_title,
      'They are heading to you now.',
      new.id, v_link);

  elsif new.status = 'Completed' and old.status = 'Pending balance' then
    perform notify(v_to, 'job_completed',
      'Job finished: ' || v_title,
      'Thanks for choosing us. Open your job to rate your crew.',
      new.id, v_link);
  end if;
  return null;
exception when others then
  raise warning 'on_job_status_customer_notice failed for job %: %', new.id, sqlerrm;
  return null;
end $$;
revoke execute on function on_job_status_customer_notice() from public, anon, authenticated;

drop trigger if exists jobs_status_customer_notice on jobs;
create trigger jobs_status_customer_notice
  after update of status on jobs
  for each row when (new.status is distinct from old.status)
  execute function on_job_status_customer_notice();

-- ---- Text types default on once a person has opted in (sms_allowed() still gates sending) ----
update notification_kinds set default_text = true;

-- ---- Test button ----
insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, default_push, sort_order)
values ('test', 'Test notification', 'Sent by the test button.', '{customer,worker,dispatcher,local_admin}', true, true, true, true, 999)
on conflict (kind) do nothing;

create or replace function send_test_notification() returns uuid
language sql security definer set search_path = public as $$
  select notify(auth.uid(), 'test', 'Test notification', 'If you can read this, notifications work on this device.', null, '/');
$$;
revoke all on function send_test_notification() from public, anon;
grant execute on function send_test_notification() to authenticated;
