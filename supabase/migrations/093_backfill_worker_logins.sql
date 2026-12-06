-- =====================================================================
-- 093 — roster contacts become sign-ins for logins made before 092
--
-- A worker login created from the phone alone never got the roster entry's
-- POC email, so that email could not find the account. This copies each
-- linked entry's POC email onto its login (when the login has none and no
-- other login uses it), and marks logins that have never signed in as
-- needs_setup so their first sign-in is verify-by-code, then choose a
-- password. Safe to re-run.
-- =====================================================================

update auth.users u
   set email = lower(trim(e.poc_email)),
       email_confirmed_at = coalesce(u.email_confirmed_at, now())
  from entities e
 where e.profile_id = u.id
   and u.email is null
   and nullif(trim(e.poc_email), '') is not null
   and not exists (select 1 from auth.users o where lower(o.email) = lower(trim(e.poc_email)));

update profiles p
   set email = lower(trim(e.poc_email))
  from entities e, auth.users u
 where e.profile_id = p.id
   and u.id = p.id
   and p.email is null
   and lower(u.email) = lower(trim(e.poc_email));

update profiles p
   set needs_setup = true
  from auth.users u
 where u.id = p.id
   and p.role = 'worker'
   and u.last_sign_in_at is null
   and p.must_change_password = false;
