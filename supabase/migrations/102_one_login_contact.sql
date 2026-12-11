-- =====================================================================
-- 102 — one phone and one email per account, held on the login
--
-- auth.users.phone / auth.users.email are the single source. Everything else
-- is derived:
--   * profiles.phone / profiles.email follow the login (trigger below)
--   * entities.poc_phone / poc_email of a roster entry with a login follow its
--     profile (trigger below)
-- Nobody edits the copies. Only a Local Admin changes a login's phone or email,
-- through the Accounts screen or the roster entry (server code, service role).
-- A person can no longer change their own: update_my_profile loses its phone.
-- Safe to re-run. Does not touch existing data: mismatches are fixed by hand.
-- =====================================================================

-- Login -> profile (replaces the email-only trigger from 082).
drop trigger if exists on_auth_user_email_changed on auth.users;
drop function if exists sync_profile_email();

create or replace function sync_profile_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update profiles set
    phone = case when nullif(new.phone, '') is null then null
                 else '+' || regexp_replace(new.phone, '\D', '', 'g') end,
    email = nullif(new.email, '')
   where id = new.id;
  return new;
end $$;
drop trigger if exists on_auth_user_contact_changed on auth.users;
create trigger on_auth_user_contact_changed after update of phone, email on auth.users
  for each row when (old.phone is distinct from new.phone or old.email is distinct from new.email)
  execute function sync_profile_contact();

-- Profile -> roster entry.
create or replace function sync_roster_contact() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update entities set poc_phone = new.phone, poc_email = new.email where profile_id = new.id;
  return new;
end $$;
drop trigger if exists on_profile_contact_changed on profiles;
create trigger on_profile_contact_changed after update of phone, email on profiles
  for each row when (old.phone is distinct from new.phone or old.email is distinct from new.email)
  execute function sync_roster_contact();

-- A person edits their own name and home address, not their phone or email.
drop function if exists update_my_profile(text, text, jsonb);
create or replace function update_my_profile(p_full_name text default null, p_home jsonb default null)
returns void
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
comment on function update_my_profile(text, jsonb) is 'The signed-in account edits its own name and home address. Phone and email are changed only by a Local Admin.';
revoke execute on function update_my_profile(text, jsonb) from public, anon;
grant execute on function update_my_profile(text, jsonb) to authenticated;
