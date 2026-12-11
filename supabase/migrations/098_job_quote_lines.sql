-- =====================================================================
-- 098 — Itemized customer quote lines
-- Each line is a self-contained snapshot (name and price copied), so a
-- catalog change never rewrites a quote. catalog_variation_id is only a
-- pointer back to where it came from. Editable while the quote is still
-- being put together; the customer reads them once the quote is sent.
-- Safe to re-run.
-- =====================================================================

create table if not exists job_quote_lines (
  id                   uuid primary key default gen_random_uuid(),
  job_id               uuid not null references jobs(id) on delete cascade,
  catalog_variation_id text references catalog_items(variation_id) on delete set null,
  name                 text not null check (length(trim(name)) > 0),
  qty                  numeric not null default 1 check (qty > 0),
  unit_price_cents     int not null check (unit_price_cents >= 0),
  note                 text,
  sort                 int not null default 0,
  created_at           timestamptz not null default now()
);
create index if not exists job_quote_lines_job_idx on job_quote_lines (job_id, sort);
comment on table job_quote_lines is 'Itemized customer quote lines. Name and price are copied, so a line never changes when the catalog does. Staff write while the job is in Pending review or Being reviewed; the customer reads once the quote is sent.';

create or replace function customer_quote_visible(p_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from jobs j
     where j.id = p_job and j.customer_profile_id = auth.uid() and j.quote_sent_at is not null
  );
$$;
comment on function customer_quote_visible(uuid) is 'True when the signed-in customer owns this job and its quote has been sent.';
grant execute on function customer_quote_visible(uuid) to authenticated;

create or replace function quote_lines_editable(p_job uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select my_job_access(p_job) and exists (
    select 1 from jobs j where j.id = p_job and j.status in ('Pending review', 'Being reviewed')
  );
$$;
comment on function quote_lines_editable(uuid) is 'True when the signed-in staff account may change this job''s quote lines: the job is theirs and the quote is not yet sent.';
grant execute on function quote_lines_editable(uuid) to authenticated;

alter table job_quote_lines enable row level security;

drop policy if exists job_quote_lines_staff_read on job_quote_lines;
create policy job_quote_lines_staff_read on job_quote_lines
  for select to authenticated using (is_staff() and my_job_access(job_id));

drop policy if exists job_quote_lines_customer_read on job_quote_lines;
create policy job_quote_lines_customer_read on job_quote_lines
  for select to authenticated using (customer_quote_visible(job_id));

drop policy if exists job_quote_lines_staff_insert on job_quote_lines;
create policy job_quote_lines_staff_insert on job_quote_lines
  for insert to authenticated with check (is_staff() and quote_lines_editable(job_id));

drop policy if exists job_quote_lines_staff_update on job_quote_lines;
create policy job_quote_lines_staff_update on job_quote_lines
  for update to authenticated
  using (is_staff() and quote_lines_editable(job_id))
  with check (is_staff() and quote_lines_editable(job_id));

drop policy if exists job_quote_lines_staff_delete on job_quote_lines;
create policy job_quote_lines_staff_delete on job_quote_lines
  for delete to authenticated using (is_staff() and quote_lines_editable(job_id));
