-- =====================================================================
-- 053 — the dispatcher and local admin tool sets
-- Sets the two working presets:
--   Dispatcher:  Partnerships, Contacts, Visits, SAFC, Jobs, F2F, Clock,
--                plus My settings.
--   Local admin: Reports, Cards, Roster, Settings (business),
--                Accounts & permissions.
-- Adds the Accounts & permissions module. my_modules() now returns the
-- signed-in account's OWN preset, so the Local Admin's top nav shows its own
-- tools. has_module() is unchanged, so Local Admin keeps access to all data
-- as before. Safe to re-run.
-- =====================================================================

insert into app_modules (key, label, sort_order)
values ('admin_accounts', 'Accounts & permissions', 12)
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into permission_presets (name, description) values
  ('Dispatcher',  'Dispatch tools: partnerships, contacts, visits, SAFC, jobs, F2F and clock.'),
  ('Local admin', 'Business tools: reports, cards, roster, settings, accounts and permissions.')
on conflict (name) do nothing;

insert into permission_preset_modules (preset_id, module_key)
select p.id, t.mk
  from (values
          ('Dispatcher',  'partnerships'),
          ('Dispatcher',  'contacts'),
          ('Dispatcher',  'visits'),
          ('Dispatcher',  'campaigns'),
          ('Dispatcher',  'jobs'),
          ('Dispatcher',  'face_to_face'),
          ('Dispatcher',  'time_clock'),
          ('Dispatcher',  'settings_dispatcher'),
          ('Local admin', 'reports'),
          ('Local admin', 'cards'),
          ('Local admin', 'roster'),
          ('Local admin', 'settings'),
          ('Local admin', 'admin_accounts')
       ) as t(pn, mk)
  join permission_presets p on p.name = t.pn
on conflict (preset_id, module_key) do nothing;

-- Only fill a role that has no preset yet, so a later choice on the Presets
-- screen is never overwritten by re-running this file.
update role_presets
   set preset_id = (select id from permission_presets where name = 'Dispatcher')
 where role = 'dispatcher' and preset_id is null;

update role_presets
   set preset_id = (select id from permission_presets where name = 'Local admin')
 where role = 'local_admin' and preset_id is null;

-- The modules the signed-in account's own preset gives it, in nav order.
create or replace function my_modules() returns setof text
language sql stable security definer set search_path = public as $$
  select am.key
    from app_modules am
   where exists (
           select 1
             from role_presets rp
             join permission_preset_modules m on m.preset_id = rp.preset_id
            where rp.role = my_role()
              and m.module_key = am.key
         )
      or exists (
           select 1 from module_grants g
            where g.module_key = am.key
              and (g.role = my_role() or g.profile_id = auth.uid())
         )
   order by am.sort_order;
$$;
comment on function my_modules() is 'The module keys from the signed-in account''s own preset plus its per-account grants, in nav order. Drives the top nav and route checks.';
