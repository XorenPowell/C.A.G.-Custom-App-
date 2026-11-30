-- =====================================================================
-- 050 — permission presets
-- A preset is a named set of modules (Jobs, Roster, Reports...). The Local
-- Admin creates presets and attaches one to each role. Every account gets
-- its role's preset, so an account is just its role. has_module() now also
-- checks the role's preset; the per-account grants in module_grants (044)
-- still work as extras. Local Admins always have every module.
-- Additive: new tables, and has_module() is replaced with the same signature.
-- Safe to re-run.
-- =====================================================================

-- ---------- the modules the app has -----------------------------------
create table if not exists app_modules (
  key         text primary key,
  label       text not null,
  sort_order  integer not null default 0
);
comment on table app_modules is 'Every module a preset can switch on. Keys match the staff nav routes.';

insert into app_modules (key, label, sort_order) values
  ('jobs',          'Jobs',          1),
  ('partnerships',  'Partnerships',  2),
  ('contacts',      'Contacts',      3),
  ('visits',        'Visits',        4),
  ('campaigns',     'SAFC',          5),
  ('cards',         'Cards',         6),
  ('roster',        'Roster',        7),
  ('face_to_face',  'F2F',           8),
  ('reports',       'Reports',       9),
  ('time_clock',    'Clock',        10),
  ('settings',      'Settings',     11)
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order;

-- ---------- presets ----------------------------------------------------
create table if not exists permission_presets (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  description text,
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table permission_presets is 'Named sets of modules. Attached to roles through role_presets.';

drop trigger if exists permission_presets_updated_at on permission_presets;
create trigger permission_presets_updated_at before update on permission_presets
  for each row execute function set_updated_at();

create table if not exists permission_preset_modules (
  preset_id   uuid not null references permission_presets(id) on delete cascade,
  module_key  text not null references app_modules(key) on delete cascade,
  primary key (preset_id, module_key)
);
comment on table permission_preset_modules is 'Which modules a preset switches on.';

-- ---------- which preset each role gets -------------------------------
create table if not exists role_presets (
  role        text primary key check (role in ('customer','worker','dispatcher','local_admin')),
  preset_id   uuid references permission_presets(id) on delete set null,
  updated_by  uuid references profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);
comment on table role_presets is 'The preset each role gets. A null preset gives that role no modules. Local Admin ignores this table and always has every module.';

insert into role_presets (role) values ('customer'), ('worker'), ('dispatcher'), ('local_admin')
on conflict (role) do nothing;

-- ---------- row-level security -----------------------------------------
alter table app_modules enable row level security;
drop policy if exists app_modules_read on app_modules;
create policy app_modules_read on app_modules
  for select to authenticated using (true);
drop policy if exists app_modules_admin_write on app_modules;
create policy app_modules_admin_write on app_modules
  for all to authenticated using (is_local_admin()) with check (is_local_admin());

alter table permission_presets enable row level security;
drop policy if exists permission_presets_staff_read on permission_presets;
create policy permission_presets_staff_read on permission_presets
  for select to authenticated using (is_staff());
drop policy if exists permission_presets_admin_write on permission_presets;
create policy permission_presets_admin_write on permission_presets
  for all to authenticated using (is_local_admin()) with check (is_local_admin());

alter table permission_preset_modules enable row level security;
drop policy if exists permission_preset_modules_staff_read on permission_preset_modules;
create policy permission_preset_modules_staff_read on permission_preset_modules
  for select to authenticated using (is_staff());
drop policy if exists permission_preset_modules_admin_write on permission_preset_modules;
create policy permission_preset_modules_admin_write on permission_preset_modules
  for all to authenticated using (is_local_admin()) with check (is_local_admin());

alter table role_presets enable row level security;
drop policy if exists role_presets_staff_read on role_presets;
create policy role_presets_staff_read on role_presets
  for select to authenticated using (is_staff());
drop policy if exists role_presets_admin_write on role_presets;
create policy role_presets_admin_write on role_presets
  for all to authenticated using (is_local_admin()) with check (is_local_admin());

-- ---------- has_module: presets first, then per-account grants ----------
create or replace function has_module(p_key text) returns boolean
language sql stable security definer set search_path = public as $$
  select is_local_admin()
      or exists (
           select 1
             from role_presets rp
             join permission_preset_modules m on m.preset_id = rp.preset_id
            where rp.role = my_role()
              and m.module_key = p_key
         )
      or exists (
           select 1 from module_grants g
            where g.module_key = p_key
              and (g.role = my_role() or g.profile_id = auth.uid())
         );
$$;
comment on function has_module(text) is 'True when the signed-in account may use the named module: Local Admin always; otherwise its role''s preset or a per-account grant.';

-- The modules the signed-in account may use, in nav order.
create or replace function my_modules() returns setof text
language sql stable security definer set search_path = public as $$
  select key from app_modules where has_module(key) order by sort_order;
$$;
comment on function my_modules() is 'The module keys the signed-in account may use, in nav order. The app uses this for the top nav and route checks.';
