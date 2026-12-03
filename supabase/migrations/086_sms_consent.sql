-- =====================================================================
-- 086 — text message (SMS) consent, for A2P 10DLC
--
-- Automated texts may only go to people who clearly opted in. This adds:
--   * sms_consents: every opt-in and opt-out, with the exact words shown,
--     where it happened (website form, app, profile) and when. Kept forever
--     as the record carriers can ask for.
--   * profiles.sms_opt_in / sms_opt_in_at / sms_opt_out_at: the current
--     answer for an account.
--   * record_sms_consent(): the website request form records its checkbox
--     (callable without signing in; it only inserts).
--   * set_my_sms_consent() / my_sms_consent(): the signed-in person turns
--     texts on or off from Account > Text messages.
--   * notify() now queues a text only for an account that opted in, or
--     whose phone number latest recorded answer is yes. Everything else
--     about notify() is unchanged (copied from 079).
--   * Terms and Privacy get a "Text messages" section with the program
--     details carriers require, and the old implied-consent sentence in the
--     Terms is replaced.
-- Safe to re-run.
-- =====================================================================

create table if not exists sms_consents (
  id            uuid primary key default gen_random_uuid(),
  phone_digits  text not null,
  profile_id    uuid references profiles(id) on delete set null,
  job_id        uuid references jobs(id) on delete set null,
  agreed        boolean not null,
  source        text not null check (source in ('website_form', 'app_request', 'account', 'staff')),
  consent_text  text,
  text_version  text,
  page          text,
  ip            text,
  user_agent    text,
  created_at    timestamptz not null default now()
);
comment on table sms_consents is 'Every text-message opt-in and opt-out: the words shown, where, when. The latest row for a phone number is its current answer.';
create index if not exists sms_consents_phone_idx on sms_consents (phone_digits, created_at desc);
alter table sms_consents enable row level security;
drop policy if exists sms_consents_read on sms_consents;
create policy sms_consents_read on sms_consents
  for select to authenticated using (is_staff() or profile_id = auth.uid());
revoke insert, update, delete on sms_consents from anon, authenticated;

alter table profiles add column if not exists sms_opt_in boolean not null default false;
alter table profiles add column if not exists sms_opt_in_at timestamptz;
alter table profiles add column if not exists sms_opt_out_at timestamptz;

-- Last 10 digits of a US number, so (312) 555-0142 and +13125550142 match.
create or replace function sms_digits(p_phone text) returns text
language sql immutable as $$
  select right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10)
$$;

-- Does this account (or its phone number) currently agree to texts?
create or replace function sms_allowed(p_profile uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare
  v_in     boolean;
  v_phone  text;
  v_latest boolean;
begin
  select sms_opt_in, sms_digits(phone) into v_in, v_phone from profiles where id = p_profile;
  if v_in then return true; end if;
  if v_phone is null or length(v_phone) < 10 then return false; end if;
  select agreed into v_latest from sms_consents
   where phone_digits = v_phone order by created_at desc limit 1;
  -- An explicit opt-out on the account always wins over an old form answer.
  if coalesce(v_latest, false) and not exists (
    select 1 from profiles where id = p_profile and sms_opt_out_at is not null
      and sms_opt_out_at > (select max(created_at) from sms_consents where phone_digits = v_phone and agreed)
  ) then
    return true;
  end if;
  return false;
end $$;
revoke execute on function sms_allowed(uuid) from public, anon, authenticated;

-- The website form checkbox. Insert only; anyone may call it.
create or replace function record_sms_consent(
  p_phone text, p_agreed boolean, p_source text, p_text text, p_version text,
  p_job uuid default null, p_page text default null, p_ip text default null, p_user_agent text default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_digits text := sms_digits(p_phone);
begin
  if length(v_digits) < 10 then return; end if;
  if p_source not in ('website_form', 'app_request') then
    raise exception 'Unknown consent source';
  end if;
  insert into sms_consents (phone_digits, profile_id, job_id, agreed, source, consent_text, text_version, page, ip, user_agent)
  values (v_digits, auth.uid(), p_job, coalesce(p_agreed, false), p_source,
          left(p_text, 2000), left(p_version, 100), left(p_page, 500), left(p_ip, 100), left(p_user_agent, 500));
end $$;
grant execute on function record_sms_consent(text, boolean, text, text, text, uuid, text, text, text) to anon, authenticated;

-- The signed-in person turns texts on or off.
create or replace function set_my_sms_consent(p_agree boolean, p_text text, p_version text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_phone text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select phone into v_phone from profiles where id = auth.uid();
  if p_agree and length(sms_digits(v_phone)) < 10 then
    raise exception 'Add your phone number first: Account > Name, photo, email and phone';
  end if;
  update profiles
     set sms_opt_in = p_agree,
         sms_opt_in_at = case when p_agree then now() else sms_opt_in_at end,
         sms_opt_out_at = case when p_agree then null else now() end
   where id = auth.uid();
  insert into sms_consents (phone_digits, profile_id, agreed, source, consent_text, text_version)
  values (coalesce(sms_digits(v_phone), ''), auth.uid(), p_agree, 'account', left(p_text, 2000), left(p_version, 100));
end $$;
grant execute on function set_my_sms_consent(boolean, text, text) to authenticated;

create or replace function my_sms_consent()
returns table (opted_in boolean, opted_in_at timestamptz, opted_out_at timestamptz, phone text)
language sql stable security definer set search_path = public as $$
  select sms_allowed(p.id), p.sms_opt_in_at, p.sms_opt_out_at, p.phone
    from profiles p where p.id = auth.uid();
$$;
grant execute on function my_sms_consent() to authenticated;

-- notify(): as in 079, plus: a text is queued only when sms_allowed().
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
  v_phone  text;
  v_addr   text;
  v_id     uuid;
begin
  if p_profile is null then return null; end if;
  select * into v_k from notification_kinds where kind = p_kind;
  select * into v_pref from notification_prefs where profile_id = p_profile and kind = p_kind;
  if found then
    v_in_app := v_pref.in_app; v_text := v_pref.text; v_email := v_pref.email;
  else
    v_in_app := coalesce(v_k.default_in_app, true);
    v_text   := coalesce(v_k.default_text, false);
    v_email  := coalesce(v_k.default_email, false);
  end if;

  select nullif(btrim(p.phone), ''), coalesce(nullif(btrim(p.email), ''), nullif(btrim(u.email), ''))
    into v_phone, v_addr
    from profiles p left join auth.users u on u.id = p.id
   where p.id = p_profile and p.status = 'active';
  if not found then return null; end if;

  if v_phone is null then v_text := false; end if;
  -- Automated texts only to people who opted in (A2P 10DLC).
  if v_text and not sms_allowed(p_profile) then v_text := false; end if;
  if v_addr is null then v_email := false; end if;
  if not (v_in_app or v_text or v_email) then return null; end if;

  insert into notifications (profile_id, kind, title, body, job_id, link, in_app)
  values (p_profile, p_kind, p_title, p_body, p_job, p_link, v_in_app)
  returning id into v_id;

  if v_text then
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'text', v_phone);
  end if;
  if v_email then
    insert into notification_outbox (notification_id, channel, to_address) values (v_id, 'email', v_addr);
  end if;
  return v_id;
end $$;
revoke execute on function notify(uuid, text, text, text, uuid, text) from public, anon, authenticated;

-- ---------- Terms and Privacy: the text message program ----------------------------
update legal_pages
   set body = replace(body,
     'By giving us your phone number and email you agree that we may text and email you about your jobs, such as quotes, arrival times and receipts. You can change what you get in Notification settings.',
     'We email you about your jobs, such as quotes, arrival times and receipts. We only send automated text messages if you opt in; see Text messages below. You can change what you get in Notification settings.'),
       updated_at = now()
 where key = 'terms'
   and body like '%By giving us your phone number and email you agree that we may text%';

update legal_pages
   set body = body || E'\n\n## Text messages\n'
     || E'Program: Call A Guy Chicago job updates. If you opt in, by checking the box on our request form or turning on Text messages in your account, we send automated text messages to the number you gave us. Customers get messages about their requests, quotes, scheduling, crew arrival, job updates, payment and support replies. Workers get messages about job offers, schedule changes, job updates and their account.\n\n'
     || E'Opting in is optional and is not a condition of any purchase or of working with us. Message frequency varies with your jobs. Message and data rates may apply. Carriers are not liable for delayed or undelivered messages.\n\n'
     || E'To stop, reply STOP to any message. You will get one message confirming you are opted out and no more after that. You can also turn texts off in your account under Text messages. To start again, reply START or turn them back on. For help, reply HELP or contact support@callaguychicago.com.',
       updated_at = now()
 where key = 'terms' and body not like '%## Text messages%';

update legal_pages
   set body = body || E'\n\n## Text messages\n'
     || E'If you opt in to text messages, we use your phone number only to send you the messages described in our Terms. No mobile information will be shared with third parties or affiliates for marketing or promotional purposes. Text messaging opt-in data and consent are never shared with any third party. We keep a record of when and where you opted in or out. Reply STOP to any message to opt out, or HELP for help.',
       updated_at = now()
 where key = 'privacy' and body not like '%## Text messages%';
