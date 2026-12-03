-- =====================================================================
-- 082 — account basics for every role
--
-- Adds:
--   * profiles: home address (home_line1, home_line2, home_city, home_state,
--     home_zip, home_lat, home_lng). Email already exists on profiles; a
--     trigger on auth.users keeps it in step when the login email changes.
--   * update_my_profile(name, phone, home): the account edits its own name,
--     phone and home address. Accounts never update profiles directly.
--   * clear_must_change_password(): clears the first-sign-in flag.
--   * request_account_deletion(): deactivates the account, keeps every record
--     and tells the Local Admins. The web server then removes the login.
--   * legal_pages: About, Terms and Privacy text (public read, Local Admin
--     edits), seeded with first drafts. save_legal_page(key, body).
--   * support_requests + the private 'claims' bucket: support messages,
--     problems and damage claims with photos. create_support_request(...),
--     reply_support_request(...). Staff reply notifies via 'support_reply'.
--   * my_agreements(): the signed agreements and the unsigned required ones.
--   * New notification kinds: support_new, account_deleted.
--
-- accept_quote (063) already refuses with 'agreement_required' until the
-- customer agreement is signed, and signs inline when a name is typed. That is
-- unchanged.
-- Requires 034, 037, 073, 079. Safe to re-run.
-- =====================================================================

-- ---------- profile data: home address ---------------------------------------------
alter table profiles add column if not exists home_line1 text;
alter table profiles add column if not exists home_line2 text;
alter table profiles add column if not exists home_city  text;
alter table profiles add column if not exists home_state text;
alter table profiles add column if not exists home_zip   text;
alter table profiles add column if not exists home_lat   double precision;
alter table profiles add column if not exists home_lng   double precision;
comment on column profiles.home_line1 is 'Home address, line 1. Other features (travel time, saved addresses) read it from here.';
comment on column profiles.home_lat is 'Latitude of the home address; null until it is looked up.';

-- Fill in any missing profile email from the login.
update profiles p set email = u.email
  from auth.users u
 where u.id = p.id and p.email is null and u.email is not null;

create or replace function sync_profile_email() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update profiles set email = new.email where id = new.id;
  end if;
  return new;
-- Never block a login change because the mirror failed.
exception when others then
  return new;
end $$;
drop trigger if exists on_auth_user_email_changed on auth.users;
create trigger on_auth_user_email_changed after update of email on auth.users
  for each row execute function sync_profile_email();

-- p_home is a json object with line1, line2, city, state, zip, lat, lng. When it
-- is given the whole address is replaced; null leaves the address alone.
create or replace function update_my_profile(
  p_full_name text default null, p_phone text default null, p_home jsonb default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if p_full_name is not null and trim(p_full_name) = '' then
    raise exception 'Enter your name';
  end if;
  update profiles set
    full_name  = coalesce(nullif(trim(p_full_name), ''), full_name),
    phone      = case when p_phone is null then phone else nullif(trim(p_phone), '') end,
    home_line1 = case when p_home is null then home_line1 else nullif(trim(p_home->>'line1'), '') end,
    home_line2 = case when p_home is null then home_line2 else nullif(trim(p_home->>'line2'), '') end,
    home_city  = case when p_home is null then home_city  else nullif(trim(p_home->>'city'), '') end,
    home_state = case when p_home is null then home_state else nullif(trim(p_home->>'state'), '') end,
    home_zip   = case when p_home is null then home_zip   else nullif(trim(p_home->>'zip'), '') end,
    home_lat   = case when p_home is null then home_lat   else nullif(p_home->>'lat', '')::double precision end,
    home_lng   = case when p_home is null then home_lng   else nullif(p_home->>'lng', '')::double precision end
   where id = auth.uid();
  if not found then
    raise exception 'Your profile was not found';
  end if;
end $$;
comment on function update_my_profile(text, text, jsonb) is 'The signed-in account edits its own name, phone and home address.';
revoke execute on function update_my_profile(text, text, jsonb) from public, anon;
grant execute on function update_my_profile(text, text, jsonb) to authenticated;

-- ---------- forced password change ---------------------------------------------------
create or replace function clear_must_change_password() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  update profiles set must_change_password = false where id = auth.uid();
end $$;
comment on function clear_must_change_password() is 'Called after the person has set their own password.';
revoke execute on function clear_must_change_password() from public, anon;
grant execute on function clear_must_change_password() to authenticated;

-- ---------- notification kinds ---------------------------------------------------------
insert into notification_kinds (kind, label, description, roles, default_in_app, default_text, default_email, sort_order) values
  ('support_new',     'New support message', 'Someone sent a support message, problem or damage claim.', '{local_admin}', true, false, true, 131),
  ('account_deleted', 'Account deleted',     'Someone deleted their account.',                           '{local_admin}', true, false, true, 132)
on conflict (kind) do nothing;

-- ---------- delete my account ------------------------------------------------------------
-- The account is deactivated, not erased: jobs, pay and tax records stay. The
-- web server removes the login afterwards (see the deleteMyAccount action).
create or replace function request_account_deletion() returns void
language plpgsql security definer set search_path = public as $$
declare
  v_me profiles%rowtype;
  v_admin uuid;
begin
  select * into v_me from profiles where id = auth.uid() and status = 'active';
  if not found then
    raise exception 'Your account was not found';
  end if;
  if v_me.role = 'local_admin'
     and not exists (select 1 from profiles where role = 'local_admin' and status = 'active' and id <> v_me.id) then
    raise exception 'You are the only Local Admin. Make someone else a Local Admin first.';
  end if;

  update profiles set status = 'deactivated', must_change_password = false where id = v_me.id;

  for v_admin in select id from profiles where role = 'local_admin' and status = 'active' and id <> v_me.id loop
    perform notify(v_admin, 'account_deleted', 'Account deleted',
                   coalesce(nullif(v_me.full_name, ''), 'Someone') || ' (' || v_me.role || ') deleted their account. Their jobs and records are kept.',
                   null, '/admin/accounts');
  end loop;
end $$;
comment on function request_account_deletion() is 'Deactivates the signed-in account, keeps its records and tells the Local Admins.';
revoke execute on function request_account_deletion() from public, anon;
grant execute on function request_account_deletion() to authenticated;

-- ---------- legal and info pages -----------------------------------------------------------
create table if not exists legal_pages (
  key         text primary key check (key in ('about', 'terms', 'privacy')),
  title       text not null,
  body        text not null,
  updated_at  timestamptz not null default now(),
  updated_by  uuid references profiles(id) on delete set null
);
comment on table legal_pages is 'The text of /about, /terms and /privacy. Lines starting with ## are headings; blank lines split paragraphs.';
alter table legal_pages enable row level security;
drop policy if exists legal_pages_read on legal_pages;
create policy legal_pages_read on legal_pages for select to anon, authenticated using (true);
drop policy if exists legal_pages_admin_write on legal_pages;
create policy legal_pages_admin_write on legal_pages for all to authenticated
  using (is_local_admin()) with check (is_local_admin());

create or replace function save_legal_page(p_key text, p_body text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_local_admin() then
    raise exception 'Only a Local Admin can edit these pages';
  end if;
  if coalesce(trim(p_body), '') = '' then
    raise exception 'The page cannot be empty';
  end if;
  update legal_pages set body = p_body, updated_at = now(), updated_by = auth.uid() where key = p_key;
  if not found then
    raise exception 'Unknown page';
  end if;
end $$;
revoke execute on function save_legal_page(text, text) from public, anon;
grant execute on function save_legal_page(text, text) to authenticated;

insert into legal_pages (key, title, body) values
('about', 'About Call A Guy Chicago', $about$Last updated December 3, 2026

## Who we are
Call A Guy Chicago is a small Chicago company that sends reliable local help to your door. We do moving, furniture assembly, junk hauling and cleaning. You tell us what you need, we send you a clear quote, and a crew shows up when we said they would.

## How it works
You send a request with the address, the date and what needs doing. A dispatcher looks it over and sends you a quote. When you accept it, we find a crew and book your job. You can see your crew, your arrival time and your photos in the app. When the job is done we send the final bill.

## Our crews
The people who come to your door are independent workers who we vet, sign up and send out. Every job has a dispatcher you can reach if something is not right.

## Where we work
We serve Chicago and the nearby suburbs. If you are not sure we cover your address, send a request and we will tell you.

## Contact us
Questions, problems or compliments: support@callaguychicago.com. You can also use Contact support inside the app.$about$),
('terms', 'Terms of Use', $terms$Last updated December 3, 2026

These terms are an agreement between you and Call A Guy Chicago ("we", "us"). By making an account or booking a job you agree to them.

## What we do
Call A Guy Chicago connects customers with independent workers for moving, assembly, junk haul and cleaning jobs in the Chicago area. We run the app, set up the job, send the quote and take payment. The work itself is done by independent contractors, not employees of Call A Guy Chicago.

## Your account
Give us true information and keep your password to yourself. You are responsible for what happens under your account. Tell us right away if someone else has used it. You can delete your account at any time from Account settings.

## Quotes and booking
A quote is the price for the job as you described it. If the job turns out to be bigger or different, the dispatcher will talk to you before the price changes. A job is booked when you accept the quote and sign the customer agreement.

## Payment
We take payment through Square. Hourly jobs are billed for the hours worked at the quoted rate, and the final bill shows the breakdown. Deposits and balances are due when the quote says they are.

## Changes and cancellations
You can ask to change or cancel a job from the app or by contacting us. Cancelling close to the start time can carry a fee. The cancellation policy shown with your quote is the one that applies.

## For workers
Workers are independent contractors. You choose which jobs to take, you are paid for the jobs you complete, and you are responsible for your own taxes. We send a 1099 where the law requires it. You must keep your paperwork up to date to get offers. Pay is sent to the payout method you set up.

## Damage and claims
If something is damaged, tell us as soon as you can and send photos through Report damage in the app. We look at every claim and will get back to you.

## Texts and email
By giving us your phone number and email you agree that we may text and email you about your jobs, such as quotes, arrival times and receipts. You can change what you get in Notification settings.

## Our responsibility
We do our best to send good crews on time. To the extent the law allows, our liability for a job is limited to the amount you paid for that job.

## Changes to these terms
We may update these terms. The date at the top tells you when they last changed. If you keep using the app after a change, you accept the new terms.

## Contact
support@callaguychicago.com$terms$),
('privacy', 'Privacy Policy', $privacy$Last updated December 3, 2026

This explains what Call A Guy Chicago collects, why, and what you can do about it.

## What we collect
Your name, phone number, email and home or job addresses. For customers, the details of your job, the photos taken on it and what you pay. For workers, also your paperwork (such as a W-9 and ID), your payout details, your availability and your work history.

## Location
We use location only while a worker is working a job, to show the crew on the way and to work out travel time. We do not follow anyone's location outside of work.

## Payments
Payments are processed by Square. We do not keep your full card number. Worker payouts go to the Zelle, Cash App, Venmo or bank details the worker gives us. Bank account numbers are stored in a protected vault and only a Local Admin can look at them, and each look is logged.

## Texts and email
We send texts and emails about your jobs: quotes, arrival times, changes, receipts and replies from support. You choose what you get in Notification settings. Message and data rates may apply.

## Who sees your information
Your dispatcher and our Local Admins can see your account and job details. The crew on your job sees your name, address, phone and job details for that job. We use Square to take payments, and a text and email provider to send messages. We do not sell your information.

## How long we keep it
We keep job, pay and tax records for as long as the law and our accounting require. When you delete your account we turn off your login and stop using your information to contact you, but we keep the records we are required to keep.

## Deleting your account
You can delete your account from Account settings. You will keep nothing in the app afterwards, and we keep only the job, payment and tax records that we must keep. To ask about your information, write to us.

## Children
The app is not for anyone under 18.

## Changes
We may update this policy. The date at the top tells you when it last changed.

## Contact
support@callaguychicago.com$privacy$)
on conflict (key) do nothing;

-- ---------- support requests and claims -------------------------------------------------------
create table if not exists support_requests (
  id            uuid primary key default gen_random_uuid(),
  profile_id    uuid not null references profiles(id) on delete cascade,
  kind          text not null check (kind in ('support', 'problem', 'damage_claim')),
  job_id        uuid references jobs(id) on delete set null,
  message       text not null,
  photos        text[] not null default '{}',
  status        text not null default 'open' check (status in ('open', 'in_progress', 'resolved')),
  staff_reply   text,
  replied_by    uuid references profiles(id) on delete set null,
  replied_at    timestamptz,
  resolved_at   timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint support_damage_needs_photo check (kind <> 'damage_claim' or cardinality(photos) >= 1)
);
comment on table support_requests is 'Contact support, problems and damage claims from customers and workers. Photos are paths in the claims bucket.';
create index if not exists support_requests_profile_idx on support_requests (profile_id, created_at desc);
create index if not exists support_requests_open_idx on support_requests (status, created_at desc);
alter table support_requests enable row level security;
drop policy if exists support_requests_own_read on support_requests;
create policy support_requests_own_read on support_requests
  for select to authenticated using (profile_id = auth.uid() or is_staff());
-- No insert or update policies: writes go through the functions below.

insert into storage.buckets (id, name, public) values ('claims', 'claims', false)
on conflict (id) do update set public = false;
drop policy if exists storage_claims_own on storage.objects;
create policy storage_claims_own on storage.objects
  for all to authenticated
  using (bucket_id = 'claims' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'claims' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists storage_claims_staff_read on storage.objects;
create policy storage_claims_staff_read on storage.objects
  for select to authenticated using (bucket_id = 'claims' and is_staff());

create or replace function create_support_request(
  p_kind text, p_message text, p_job uuid default null, p_photos text[] default '{}'
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_me profiles%rowtype;
  v_id uuid;
  v_photo text;
  v_photos text[] := coalesce(p_photos, '{}');
begin
  select * into v_me from profiles where id = auth.uid() and status = 'active';
  if not found then
    raise exception 'Sign in first';
  end if;
  if v_me.role not in ('customer', 'worker') then
    raise exception 'Staff answer support messages, they do not send them';
  end if;
  if p_kind not in ('support', 'problem', 'damage_claim') then
    raise exception 'Unknown kind';
  end if;
  if coalesce(trim(p_message), '') = '' then
    raise exception 'Write a message first';
  end if;
  if p_kind = 'damage_claim' and cardinality(v_photos) < 1 then
    raise exception 'Add at least one photo of the damage';
  end if;
  foreach v_photo in array v_photos loop
    if split_part(v_photo, '/', 1) <> auth.uid()::text then
      raise exception 'That photo is not in your own folder';
    end if;
  end loop;
  if p_job is not null and not (
       exists (select 1 from jobs j where j.id = p_job and j.customer_profile_id = auth.uid())
    or exists (select 1 from job_workers w join entities e on e.id = w.entity_id
                where w.job_id = p_job and e.profile_id = auth.uid())
  ) then
    raise exception 'That job is not yours';
  end if;

  insert into support_requests (profile_id, kind, job_id, message, photos)
  values (auth.uid(), p_kind, p_job, trim(p_message), v_photos)
  returning id into v_id;

  perform alert_local_admins('support_new',
    case p_kind when 'damage_claim' then 'Damage claim' when 'problem' then 'Problem reported' else 'Support message' end,
    coalesce(nullif(v_me.full_name, ''), 'Someone') || ': ' || left(trim(p_message), 140),
    p_job);
  return v_id;
end $$;
comment on function create_support_request(text, text, uuid, text[]) is 'A customer or worker sends a support message, problem or damage claim.';
revoke execute on function create_support_request(text, text, uuid, text[]) from public, anon;
grant execute on function create_support_request(text, text, uuid, text[]) to authenticated;

-- Staff answer and/or change the status. p_reply null keeps the old reply.
create or replace function reply_support_request(p_id uuid, p_reply text default null, p_status text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_req support_requests%rowtype;
  v_reply text := nullif(trim(coalesce(p_reply, '')), '');
begin
  if not is_staff() then
    raise exception 'Only staff can answer';
  end if;
  if p_status is not null and p_status not in ('open', 'in_progress', 'resolved') then
    raise exception 'Unknown status';
  end if;
  select * into v_req from support_requests where id = p_id for update;
  if not found then
    raise exception 'Request not found';
  end if;

  update support_requests set
    staff_reply = coalesce(v_reply, staff_reply),
    replied_by  = case when v_reply is null then replied_by else auth.uid() end,
    replied_at  = case when v_reply is null then replied_at else now() end,
    status      = coalesce(p_status, case when v_reply is not null and status = 'open' then 'in_progress' else status end),
    resolved_at = case when coalesce(p_status, status) = 'resolved' then coalesce(resolved_at, now()) else null end,
    updated_at  = now()
   where id = p_id;

  if v_reply is not null then
    perform notify(v_req.profile_id, 'support_reply', 'Reply from support', left(v_reply, 200), v_req.job_id,
                   case (select role from profiles where id = v_req.profile_id) when 'worker' then '/support' else '/support' end);
  end if;
end $$;
comment on function reply_support_request(uuid, text, text) is 'Staff reply to and/or change the status of a support request. A reply notifies the sender.';
revoke execute on function reply_support_request(uuid, text, text) from public, anon;
grant execute on function reply_support_request(uuid, text, text) to authenticated;

-- ---------- my agreements --------------------------------------------------------------------------
-- Signed customer/worker agreements and signed paperwork, plus what is still
-- waiting to be signed (paperwork) and whether the customer agreement is signed.
create or replace function my_agreements() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'signed', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', sa.id, 'title', case t.kind when 'customer' then 'Customer agreement' else 'Contractor agreement' end,
               'signed_name', sa.signed_name, 'signed_at', sa.signed_at, 'body', t.body, 'kind', 'agreement')
             order by sa.signed_at desc)
        from signed_agreements sa join agreement_texts t on t.id = sa.agreement_text_id
       where sa.profile_id = auth.uid()), '[]'::jsonb),
    'paperwork_signed', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'signed_name', r.signed_name, 'signed_at', r.signed_at)
             order by r.signed_at desc)
        from paperwork_requests r where r.profile_id = auth.uid() and r.status = 'signed'), '[]'::jsonb),
    'paperwork_pending', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'title', r.title, 'sent_at', r.sent_at) order by r.sent_at)
        from paperwork_requests r where r.profile_id = auth.uid() and r.status = 'pending'), '[]'::jsonb),
    'customer_agreement_signed', exists (
      select 1 from signed_agreements sa join agreement_texts t on t.id = sa.agreement_text_id
       where sa.profile_id = auth.uid() and t.kind = 'customer')
  );
$$;
comment on function my_agreements() is 'The signed-in account''s signed agreements and paperwork, and what is still to sign.';
revoke execute on function my_agreements() from public, anon;
grant execute on function my_agreements() to authenticated;
