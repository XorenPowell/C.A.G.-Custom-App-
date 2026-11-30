-- =====================================================================
-- Dev only — not a migration. Turns one login into a working test worker.
--
-- 1. Supabase dashboard → Authentication → Users → Add user.
--    Use the email below, pick a password, and tick "Auto Confirm User".
-- 2. Change the email on the first line of the block if you used another.
-- 3. Run this whole file in the SQL editor. Safe to re-run.
--
-- It makes the login a worker, gives it a roster record (entity), approves
-- the four required documents so the worker appears in the dispatcher's
-- pool, and sets example rates for every service.
-- =====================================================================
do $$
declare
  v_email text := 'worker.test@example.com';   -- ← the login you created
  v_name  text := 'Test Worker';
  v_user  uuid;
  v_ent   uuid;
  v_doc   text;
begin
  select id into v_user from auth.users where lower(email) = lower(v_email);
  if v_user is null then
    raise exception 'No login with email %. Create it in Authentication → Users first.', v_email;
  end if;

  insert into profiles (id, role, full_name, email)
  values (v_user, 'worker', v_name, v_email)
  on conflict (id) do update set role = 'worker', full_name = excluded.full_name, status = 'active';
  delete from customer_details where profile_id = v_user;

  select id into v_ent from entities where profile_id = v_user;
  if v_ent is null then
    insert into entities (entity_name, status, profile_id, entity_kind, payout_method, payout_handle)
    values (v_name, 'Active', v_user, 'individual', 'Cash App', '$testworker')
    returning id into v_ent;
  end if;

  foreach v_doc in array array['w9','ic_agreement','photo_id','background_check'] loop
    if not exists (select 1 from entity_documents where entity_id = v_ent and doc_type = v_doc and status = 'approved') then
      insert into entity_documents (entity_id, doc_type, status, storage_path, reviewed_at)
      values (v_ent, v_doc, 'approved', 'dev-seed/' || v_doc, now());
    end if;
  end loop;

  insert into entity_rates (entity_id, service_category_id, regular_rate, travel_rate, other_rate)
  select v_ent, li.id, 28, 20, 24
    from list_items li
   where li.kind = 'service_category' and not li.archived
  on conflict (entity_id, service_category_id) do nothing;

  raise notice 'Test worker ready: login % → entity %', v_email, v_ent;
end $$;
