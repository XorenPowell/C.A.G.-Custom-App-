-- =====================================================================
-- 114 — a personal background photo and brightness for staff and workers
--
-- Dispatchers, Local Admins and workers pick their own background photo
-- and a brightness from -100 (black) to +100 (white). A null photo means
-- the default couch background.
--
-- Adds:
--   * profiles.background_url, the public URL of the account's photo
--   * profiles.background_brightness, -100..100, default 0
--   * the public backgrounds bucket, one folder per account:
--     backgrounds/<profile id>/<file>. An account writes only its own
--     folder; anyone can read.
--   * set_my_background(url, brightness): the account sets its own two
--     fields. Accounts never update profiles directly.
-- Safe to re-run.
-- =====================================================================

alter table profiles add column if not exists background_url text;
comment on column profiles.background_url is 'Public URL of the account''s background photo in the backgrounds bucket. Null means the default couch photo.';

alter table profiles add column if not exists background_brightness int not null default 0;
alter table profiles drop constraint if exists profiles_background_brightness_range;
alter table profiles add constraint profiles_background_brightness_range
  check (background_brightness between -100 and 100);
comment on column profiles.background_brightness is 'Background brightness: -100 fully black, 0 the default darkening, +100 fully white.';

insert into storage.buckets (id, name, public)
values ('backgrounds', 'backgrounds', true)
on conflict (id) do update set public = true;

drop policy if exists storage_backgrounds_own on storage.objects;
create policy storage_backgrounds_own on storage.objects
  for all to authenticated
  using (bucket_id = 'backgrounds' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'backgrounds' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists storage_backgrounds_public_read on storage.objects;
create policy storage_backgrounds_public_read on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'backgrounds');

create or replace function set_my_background(p_url text, p_brightness int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if p_url is not null and p_url not like '%/backgrounds/' || auth.uid()::text || '/%' then
    raise exception 'That photo is not in your own folder';
  end if;
  if p_brightness is null or p_brightness not between -100 and 100 then
    raise exception 'Brightness must be between -100 and 100';
  end if;
  update profiles
     set background_url = p_url, background_brightness = p_brightness
   where id = auth.uid();
  if not found then
    raise exception 'Your profile was not found';
  end if;
end $$;
comment on function set_my_background(text, int) is 'The signed-in account sets its own background photo (a file in its own backgrounds folder, or null for the default) and brightness.';
revoke execute on function set_my_background(text, int) from public, anon;
grant execute on function set_my_background(text, int) to authenticated;
