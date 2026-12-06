-- =====================================================================
-- 092 — first-time sign-in: verify the phone or email, then set a password
--
-- A Local Admin can create a login without choosing a password for the
-- person (from Accounts, or from a roster entry). Those logins are marked
-- needs_setup. The sign-in screen asks login_state(phone, email) what to do:
--   * 'none'     no login uses this phone or email
--   * 'setup'    a login exists but its owner has not chosen a password yet:
--                send a code to the phone or email, then ask for a password
--   * 'password' a normal account: ask for the password
-- Also adds an email to roster entries (entities.poc_email), so a worker
-- login can be created with an email instead of a phone.
-- login_state returns only a word, like phone_has_account (migration 060).
-- Safe to re-run.
-- =====================================================================

alter table entities add column if not exists poc_email text;
comment on column entities.poc_email is 'POC email. Used to create the roster entry''s login and searched on the Roster.';

alter table profiles add column if not exists needs_setup boolean not null default false;
comment on column profiles.needs_setup is 'True for a login a Local Admin created without a password, until its owner verifies their phone or email and sets one.';

create or replace function login_state(p_phone text, p_email text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  v_id uuid;
begin
  if p_email is not null and trim(p_email) <> '' then
    select u.id into v_id from auth.users u
     where lower(trim(u.email)) = lower(trim(p_email)) limit 1;
  elsif p_phone is not null and length(phone_key(p_phone)) = 10 then
    select u.id into v_id from auth.users u
     where phone_key(u.phone) = phone_key(p_phone) limit 1;
  end if;

  if v_id is null then
    return 'none';
  end if;
  if exists (select 1 from profiles p where p.id = v_id and p.needs_setup) then
    return 'setup';
  end if;
  return 'password';
end $$;
comment on function login_state(text, text) is 'none, setup or password: tells the sign-in screen which step comes next for a phone or email.';
grant execute on function login_state(text, text) to anon, authenticated;

create or replace function finish_account_setup() returns void
language plpgsql security definer set search_path = public as $$
begin
  update profiles set needs_setup = false where id = auth.uid();
end $$;
comment on function finish_account_setup() is 'Called after the person verified their phone or email and set their own password.';
revoke execute on function finish_account_setup() from public, anon;
grant execute on function finish_account_setup() to authenticated;
