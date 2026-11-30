-- =====================================================================
-- 054 — module groups
-- A module group is a set of modules that share the same data, for example
-- Partnerships and Contacts (both read the partnership records), or Jobs.
-- The Presets screen shows checkboxes per group, not per module. Each group
-- lists the roles it applies to, so the screen only offers the groups that
-- fit the role. Groups are data, so the Local Admin can change them later.
-- Safe to re-run.
-- =====================================================================

create table if not exists module_groups (
  key         text primary key,
  label       text not null,
  sort_order  integer not null default 0,
  -- Which roles this group applies to. A group can apply to several roles.
  roles       text[] not null default '{}',
  created_at  timestamptz not null default now()
);
comment on table module_groups is 'Groups of modules that share data. Presets choose whole groups or single modules within them.';

alter table app_modules add column if not exists group_key text references module_groups(key) on delete set null;
comment on column app_modules.group_key is 'The module group this module belongs to.';

insert into module_groups (key, label, sort_order, roles) values
  ('partnerships',      'Partnerships & contacts', 1, '{dispatcher}'),
  ('jobs',              'Jobs',                    2, '{dispatcher}'),
  ('staff_time',        'Clock',                   3, '{dispatcher,local_admin}'),
  ('own_settings',      'My settings',             4, '{customer,worker,dispatcher}'),
  ('customer_booking',  'Customer booking',        5, '{customer}'),
  ('business',          'Business',                6, '{local_admin}')
on conflict (key) do update set
  label = excluded.label,
  sort_order = excluded.sort_order,
  roles = excluded.roles;

update app_modules am
   set group_key = v.g
  from (values
          ('partnerships',   'partnerships'),
          ('contacts',       'partnerships'),
          ('visits',         'partnerships'),
          ('campaigns',      'partnerships'),
          ('face_to_face',   'partnerships'),
          ('jobs',           'jobs'),
          ('time_clock',     'staff_time'),
          ('settings_customer',   'own_settings'),
          ('settings_worker',     'own_settings'),
          ('settings_dispatcher', 'own_settings'),
          ('job_booking',    'customer_booking'),
          ('reports',        'business'),
          ('cards',          'business'),
          ('roster',         'business'),
          ('settings',       'business'),
          ('admin_accounts', 'business')
       ) as v(k, g)
 where am.key = v.k;

alter table module_groups enable row level security;
drop policy if exists module_groups_read on module_groups;
create policy module_groups_read on module_groups
  for select to authenticated using (true);
drop policy if exists module_groups_admin_write on module_groups;
create policy module_groups_admin_write on module_groups
  for all to authenticated using (is_local_admin()) with check (is_local_admin());
