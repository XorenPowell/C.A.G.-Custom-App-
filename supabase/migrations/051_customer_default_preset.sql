-- =====================================================================
-- 051 — default customer preset
-- Adds the Job booking module and a default preset that holds it, and
-- attaches that preset to the customer role. Every new customer account
-- therefore gets only Job booking. Staff roles keep their own presets,
-- which the Local Admin sets on the Presets screen. Safe to re-run.
-- =====================================================================

insert into app_modules (key, label, sort_order)
values ('job_booking', 'Job booking', 100)
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order;

insert into permission_presets (name, description)
values ('Customer: job booking', 'Default for customer accounts. Lets a customer book and follow their own jobs.')
on conflict (name) do nothing;

insert into permission_preset_modules (preset_id, module_key)
select p.id, 'job_booking'
  from permission_presets p
 where p.name = 'Customer: job booking'
on conflict (preset_id, module_key) do nothing;

-- Only fill the customer role when it has no preset yet, so a later choice
-- made on the Presets screen is never overwritten by re-running this file.
update role_presets
   set preset_id = (select id from permission_presets where name = 'Customer: job booking')
 where role = 'customer'
   and preset_id is null;
