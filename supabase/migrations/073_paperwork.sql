-- =====================================================================
-- 073 — paperwork to review and sign
-- The Local Admin sends a PDF to an account. It shows up as a required task
-- until the person signs it by typing their full name. Each request keeps the
-- signed name and the time it was signed. Safe to re-run.
-- =====================================================================

-- Private bucket for the PDFs. Files live at <profile_id>/<uuid>-<name>.pdf.
insert into storage.buckets (id, name, public)
values ('paperwork', 'paperwork', false)
on conflict (id) do update set public = false;

-- One row per document sent for signature.
create table if not exists paperwork_requests (
  id           uuid primary key default gen_random_uuid(),
  -- The account that must sign.
  profile_id   uuid not null references profiles(id) on delete cascade,
  title        text not null,
  -- Where the PDF sits in the paperwork bucket.
  storage_path text not null,
  -- The Local Admin who sent it.
  sent_by      uuid references profiles(id) on delete set null,
  sent_at      timestamptz not null default now(),
  -- The full name typed when signing. Null until signed.
  signed_name  text,
  -- When it was signed. Null until signed.
  signed_at    timestamptz,
  status       text not null default 'pending' check (status in ('pending','signed'))
);
comment on table paperwork_requests is 'Documents the Local Admin sent for review and signature. Each one is a task for one account until it is signed.';
comment on column paperwork_requests.profile_id is 'The account that must sign this document.';
comment on column paperwork_requests.title is 'The name of the document, as the Local Admin typed it.';
comment on column paperwork_requests.storage_path is 'Where the PDF is kept in the paperwork bucket.';
comment on column paperwork_requests.sent_by is 'The Local Admin who sent the document.';
comment on column paperwork_requests.sent_at is 'When the document was sent.';
comment on column paperwork_requests.signed_name is 'The full name the signer typed when signing.';
comment on column paperwork_requests.signed_at is 'When the document was signed.';
comment on column paperwork_requests.status is 'pending until the signer signs, then signed. Only sign_paperwork changes this.';

create index if not exists paperwork_requests_profile_idx on paperwork_requests (profile_id, status);

alter table paperwork_requests enable row level security;

-- The Local Admin sees, sends and removes requests. There is no update policy:
-- signing goes through sign_paperwork below, so nobody can edit a signature.
drop policy if exists paperwork_requests_admin_read on paperwork_requests;
create policy paperwork_requests_admin_read on paperwork_requests
  for select to authenticated
  using (my_role() = 'local_admin');

drop policy if exists paperwork_requests_admin_insert on paperwork_requests;
create policy paperwork_requests_admin_insert on paperwork_requests
  for insert to authenticated
  with check (my_role() = 'local_admin');

drop policy if exists paperwork_requests_admin_delete on paperwork_requests;
create policy paperwork_requests_admin_delete on paperwork_requests
  for delete to authenticated
  using (my_role() = 'local_admin');

-- Any account reads its own requests.
drop policy if exists paperwork_requests_own_read on paperwork_requests;
create policy paperwork_requests_own_read on paperwork_requests
  for select to authenticated
  using (profile_id = auth.uid());

-- Storage: the Local Admin manages every file in the bucket. An account reads
-- only files in its own folder.
drop policy if exists storage_paperwork_admin_all on storage.objects;
create policy storage_paperwork_admin_all on storage.objects
  for all to authenticated
  using (bucket_id = 'paperwork' and my_role() = 'local_admin')
  with check (bucket_id = 'paperwork' and my_role() = 'local_admin');

drop policy if exists storage_paperwork_own_read on storage.objects;
create policy storage_paperwork_own_read on storage.objects
  for select to authenticated
  using (bucket_id = 'paperwork' and (storage.foldername(name))[1] = auth.uid()::text);

-- Signing. Runs as the owner so it can write the row, but only for the caller's
-- own request, and only once. The typed name must not be blank.
create or replace function sign_paperwork(p_request uuid, p_signed_name text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_name text := btrim(coalesce(p_signed_name, ''));
  v_row  paperwork_requests%rowtype;
begin
  if v_name = '' then
    raise exception 'Type your full name to sign.';
  end if;

  select * into v_row from paperwork_requests where id = p_request;
  if not found or v_row.profile_id is distinct from auth.uid() then
    raise exception 'This document is not yours to sign.';
  end if;

  if v_row.status = 'signed' then
    raise exception 'This document is already signed.';
  end if;

  update paperwork_requests
     set signed_name = v_name,
         signed_at = now(),
         status = 'signed'
   where id = p_request;
end;
$$;
comment on function sign_paperwork(uuid, text) is 'Signs one paperwork request for the signed-in account. Records the typed name and the time. Fails if the request is not theirs, is already signed, or the name is blank.';

revoke execute on function sign_paperwork(uuid, text) from public, anon;
grant execute on function sign_paperwork(uuid, text) to authenticated;
