-- =====================================================================
-- 060 — phone-first sign-in for customers
--
-- The sign-in screen asks for a phone number first. Two helpers support that:
--   * phone_has_account(phone): tells the sign-in screen whether to ask for a
--     password (existing account) or to create one (new account). It returns
--     only true or false. Note: this lets someone check whether a number has
--     an account.
--   * link_my_jobs(): links every job whose phone matches the signed-in
--     account's verified phone. The My jobs page calls it on each visit, so a
--     job that arrives later is still linked. (The same linking already runs
--     when the phone is verified, from migration 048.)
-- Safe to re-run.
-- =====================================================================

create or replace function phone_has_account(p_phone text) returns boolean
language sql stable security definer set search_path = public as $$
  select length(phone_key(p_phone)) = 10
     and exists (
       select 1 from auth.users u
        where phone_key(u.phone) = phone_key(p_phone)
     );
$$;
comment on function phone_has_account(text) is 'True when an account already uses this phone number. Used by the phone-first sign-in screen.';
grant execute on function phone_has_account(text) to anon, authenticated;

create or replace function link_my_jobs() returns integer
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    return 0;
  end if;
  return link_verified_jobs(auth.uid());
end $$;
comment on function link_my_jobs() is 'Links the signed-in customer''s jobs by their verified phone and email. Returns how many were linked.';
grant execute on function link_my_jobs() to authenticated;
