-- =====================================================================
-- 052 — "My settings" module for each role
-- Adds one settings module per non-admin role (a person's own profile,
-- contact details and preferences). The existing `settings` module stays as
-- the business-wide settings that only a Local Admin uses. Also adds
-- settings_customer to the default customer preset, so customers can edit
-- their own details. Safe to re-run.
-- =====================================================================

insert into app_modules (key, label, sort_order) values
  ('settings_customer',   'My settings', 101),
  ('settings_worker',     'My settings', 102),
  ('settings_dispatcher', 'My settings', 103)
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order;

-- The customer default preset (051) also gets the customer's own settings.
insert into permission_preset_modules (preset_id, module_key)
select p.id, 'settings_customer'
  from permission_presets p
 where p.name = 'Customer: job booking'
on conflict (preset_id, module_key) do nothing;
