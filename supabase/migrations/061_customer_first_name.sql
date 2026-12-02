-- =====================================================================
-- 061 — a customer's first name, asked for when a linked job has none
--
-- The request form already requires a first name. An account can be made
-- without one (phone sign-up does not ask). If a job linked to the account
-- still has no name, My jobs asks for the first name once. These two
-- functions support that: one tells the page whether to ask, the other saves
-- the name to the account and to the blank jobs. Safe to re-run.
-- =====================================================================

create or replace function my_needs_first_name() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from jobs j
     where j.customer_profile_id = auth.uid()
       and coalesce(trim(j.customer_name), '') = ''
  );
$$;
comment on function my_needs_first_name() is 'True when a job linked to the signed-in customer has no name yet.';
grant execute on function my_needs_first_name() to authenticated;

create or replace function set_my_first_name(p_name text) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_n integer;
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if coalesce(trim(p_name), '') = '' then
    raise exception 'Enter your first name.';
  end if;

  update profiles
     set full_name = trim(p_name)
   where id = auth.uid()
     and coalesce(trim(full_name), '') in ('', 'Customer');

  update jobs
     set customer_name = trim(p_name)
   where customer_profile_id = auth.uid()
     and coalesce(trim(customer_name), '') = '';
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function set_my_first_name(text) is 'Saves the signed-in customer''s first name to the account and to their linked jobs that have no name.';
grant execute on function set_my_first_name(text) to authenticated;
