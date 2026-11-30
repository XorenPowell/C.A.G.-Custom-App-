-- =====================================================================
-- 055 — dispatch books (ownership by container, not by row)
-- A dispatch book is a container with one owner (a dispatcher's login).
-- Jobs, partnerships and contacts each point at a book. Everything attached
-- to a job or partnership follows that book. So:
--   * a dispatcher sees the records in books they own;
--   * moving one record = change its book (only between books you own);
--   * transferring a whole book = change its owner (Local Admin only);
--   * a dispatcher gets a book automatically when the role is set;
--   * a Local Admin sees every book.
-- The roster (entities and the rest of the worker records) stays global.
-- Existing records go into the one dispatcher's book (if there is exactly one
-- dispatcher login). Local Admin (contact@) keeps seeing everything.
-- Not in this slice (later): visit days and stops, face-to-face records, time
-- entries, card receipts, scheduled actions, and reports.
-- Safe to re-run.
-- =====================================================================

-- ---------- the books ---------------------------------------------------
create table if not exists dispatch_books (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  -- The login that owns everything in this book. Null = nobody (Local Admin only).
  owner_id    uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
comment on table dispatch_books is 'A container for one dispatcher''s work (jobs, partnerships, contacts). Ownership sits here, not on each record.';

drop trigger if exists dispatch_books_updated_at on dispatch_books;
create trigger dispatch_books_updated_at before update on dispatch_books
  for each row execute function set_updated_at();

alter table dispatch_books enable row level security;
drop policy if exists dispatch_books_read on dispatch_books;
create policy dispatch_books_read on dispatch_books
  for select to authenticated
  using (is_local_admin() or (is_staff() and owner_id = auth.uid()));
drop policy if exists dispatch_books_admin_write on dispatch_books;
create policy dispatch_books_admin_write on dispatch_books
  for all to authenticated
  using (is_local_admin()) with check (is_local_admin());

-- ---------- book pointers on the records ------------------------------
alter table jobs         add column if not exists book_id uuid references dispatch_books(id) on delete set null;
alter table partnerships add column if not exists book_id uuid references dispatch_books(id) on delete set null;
alter table contacts     add column if not exists book_id uuid references dispatch_books(id) on delete set null;
create index if not exists jobs_book_idx         on jobs (book_id);
create index if not exists partnerships_book_idx on partnerships (book_id);
create index if not exists contacts_book_idx     on contacts (book_id);

-- ---------- helpers (security definer: no policy recursion) -----------
create or replace function my_book_access(p_book uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_local_admin() or exists (
    select 1 from dispatch_books b where b.id = p_book and b.owner_id = auth.uid()
  );
$$;
comment on function my_book_access(uuid) is 'True when the signed-in account is a Local Admin or owns this book.';

create or replace function my_job_access(p_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_local_admin() or exists (
    select 1 from jobs j
      join dispatch_books b on b.id = j.book_id
     where j.id = p_job and b.owner_id = auth.uid()
  );
$$;
comment on function my_job_access(uuid) is 'True when the signed-in account may use this job: it is in a book they own.';

create or replace function my_partnership_access(p_partnership uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select is_local_admin() or exists (
    select 1 from partnerships p
      join dispatch_books b on b.id = p.book_id
     where p.id = p_partnership and b.owner_id = auth.uid()
  );
$$;
comment on function my_partnership_access(uuid) is 'True when the signed-in account may use this partnership: it is in a book they own.';

create or replace function my_first_book() returns uuid
language sql stable security definer set search_path = public as $$
  select id from dispatch_books where owner_id = auth.uid() order by created_at limit 1;
$$;
comment on function my_first_book() is 'The signed-in account''s own book, used as the default for new records.';

-- ---------- new records land in the creator's book --------------------
create or replace function set_record_book() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.book_id is null then
    new.book_id := my_first_book();
  end if;
  return new;
end;
$$;

drop trigger if exists jobs_set_book on jobs;
create trigger jobs_set_book before insert on jobs
  for each row execute function set_record_book();
drop trigger if exists partnerships_set_book on partnerships;
create trigger partnerships_set_book before insert on partnerships
  for each row execute function set_record_book();
drop trigger if exists contacts_set_book on contacts;
create trigger contacts_set_book before insert on contacts
  for each row execute function set_record_book();

-- ---------- a dispatcher always has a book ----------------------------
create or replace function ensure_dispatcher_book() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'dispatcher' and not exists (
       select 1 from dispatch_books where owner_id = new.id
     ) then
    insert into dispatch_books (name, owner_id)
    values (coalesce(nullif(new.full_name, ''), 'Dispatch book') || '''s book', new.id);
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_ensure_book on profiles;
create trigger profiles_ensure_book after insert or update of role on profiles
  for each row execute function ensure_dispatcher_book();

-- ---------- backfill --------------------------------------------------
do $$
declare
  v_dispatchers int;
  v_owner       uuid;
  v_book        uuid;
begin
  -- Existing dispatcher logins get a book.
  insert into dispatch_books (name, owner_id)
  select coalesce(nullif(p.full_name, ''), 'Dispatch') || '''s book', p.id
    from profiles p
   where p.role = 'dispatcher'
     and not exists (select 1 from dispatch_books b where b.owner_id = p.id);

  -- Existing jobs, partnerships and contacts go to the one dispatcher's book.
  -- If there is not exactly one dispatcher, nothing is assigned: those records
  -- stay visible to Local Admin only until the owner is set.
  select count(*) into v_dispatchers from profiles where role = 'dispatcher';
  if v_dispatchers <> 1 then
    raise notice 'Found % dispatcher logins; existing records were not assigned to a book.', v_dispatchers;
    return;
  end if;

  select id into v_owner from profiles where role = 'dispatcher';
  select id into v_book from dispatch_books where owner_id = v_owner order by created_at limit 1;

  update jobs         set book_id = v_book where book_id is null;
  update partnerships set book_id = v_book where book_id is null;
  update contacts     set book_id = v_book where book_id is null;
end $$;

-- ---------- policies: jobs and everything on a job -------------------
drop policy if exists jobs_staff_all on jobs;
drop policy if exists jobs_authenticated_all on jobs;
drop policy if exists jobs_owner_all on jobs;
drop policy if exists jobs_book_all on jobs;
create policy jobs_book_all on jobs
  for all to authenticated
  using (is_staff() and my_book_access(book_id))
  with check (is_staff() and my_book_access(book_id));

do $$
declare t text;
begin
  foreach t in array array[
    'job_stops','job_offers','job_workers','job_needs','job_pool','job_events',
    'job_costs','job_arrival_windows','job_photos','job_checklist_items',
    'job_signoffs','job_status_events','customer_payments'
  ] loop
    execute format('drop policy if exists %I on %I', t || '_staff_all', t);
    execute format('drop policy if exists %I on %I', t || '_authenticated_all', t);
    execute format('drop policy if exists %I on %I', t || '_owner_all', t);
    execute format(
      'create policy %I on %I for all to authenticated using (is_staff() and my_job_access(job_id)) with check (is_staff() and my_job_access(job_id))',
      t || '_owner_all', t);
  end loop;
end $$;

-- ---------- policies: partnerships, contacts, activity, placements ----
drop policy if exists partnerships_staff_all on partnerships;
drop policy if exists partnerships_authenticated_all on partnerships;
drop policy if exists partnerships_book_all on partnerships;
create policy partnerships_book_all on partnerships
  for all to authenticated
  using (is_staff() and my_book_access(book_id))
  with check (is_staff() and my_book_access(book_id));

drop policy if exists contacts_staff_all on contacts;
drop policy if exists contacts_authenticated_all on contacts;
drop policy if exists contacts_book_all on contacts;
create policy contacts_book_all on contacts
  for all to authenticated
  using (is_staff() and my_book_access(book_id))
  with check (is_staff() and my_book_access(book_id));

drop policy if exists activity_staff_all on activity;
drop policy if exists activity_authenticated_all on activity;
drop policy if exists activity_owner_all on activity;
create policy activity_owner_all on activity
  for all to authenticated
  using (is_staff() and (
           (partnership_id is not null and my_partnership_access(partnership_id))
        or (job_id is not null and my_job_access(job_id))))
  with check (is_staff() and (
           (partnership_id is not null and my_partnership_access(partnership_id))
        or (job_id is not null and my_job_access(job_id))));

drop policy if exists campaign_placements_staff_all on campaign_placements;
drop policy if exists campaign_placements_authenticated_all on campaign_placements;
drop policy if exists campaign_placements_owner_all on campaign_placements;
create policy campaign_placements_owner_all on campaign_placements
  for all to authenticated
  using (is_staff() and my_partnership_access(partnership_id))
  with check (is_staff() and my_partnership_access(partnership_id));
