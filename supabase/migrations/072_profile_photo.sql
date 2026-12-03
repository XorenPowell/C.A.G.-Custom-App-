-- =====================================================================
-- 072 — a profile photo for every account
--
-- The customer's My account tab shows their name, phone and a profile
-- photo. (Workers already have entities.photo_path for the roster.)
--
-- Adds:
--   * profiles.photo_path, the file in the profile-photos bucket
--   * the private profile-photos bucket, one folder per account:
--     profile-photos/<profile id>/<file>. An account reads and writes its
--     own folder; staff read every folder.
--   * set_my_photo(path): the account points its profile at a file in its
--     own folder. Accounts never update profiles directly.
-- Safe to re-run.
-- =====================================================================

alter table profiles add column if not exists photo_path text;
comment on column profiles.photo_path is 'Storage path of the account''s profile photo in the profile-photos bucket.';

insert into storage.buckets (id, name, public)
values ('profile-photos', 'profile-photos', false)
on conflict (id) do update set public = false;

drop policy if exists storage_profile_photos_own on storage.objects;
create policy storage_profile_photos_own on storage.objects
  for all to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists storage_profile_photos_staff_read on storage.objects;
create policy storage_profile_photos_staff_read on storage.objects
  for select to authenticated
  using (bucket_id = 'profile-photos' and is_staff());

create or replace function set_my_photo(p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in first';
  end if;
  if p_path is null or split_part(p_path, '/', 1) <> auth.uid()::text then
    raise exception 'That photo is not in your own folder';
  end if;
  update profiles set photo_path = p_path where id = auth.uid();
  if not found then
    raise exception 'Your profile was not found';
  end if;
end $$;
comment on function set_my_photo(text) is 'The signed-in account sets its own profile photo (a file in its own profile-photos folder).';
revoke execute on function set_my_photo(text) from public, anon;
grant execute on function set_my_photo(text) to authenticated;
