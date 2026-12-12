-- Live updates: one row per job, touched whenever the job or anything the screens
-- show about it changes. Every role's AutoRefresh listens to this single table
-- over Realtime and re-reads the page. Realtime honours RLS, so each person only
-- hears about jobs they can already see. (Customers cannot read `jobs` itself, and
-- views cannot be subscribed to, hence this table.)
create table if not exists job_changes (
  job_id              uuid primary key references jobs(id) on delete cascade,
  customer_profile_id uuid,
  touched_at          timestamptz not null default now()
);
comment on table job_changes is 'One row per job, touched on every change to the job, crew, payments, costs or quote lines. Only exists to feed Realtime.';

alter table job_changes enable row level security;
-- Staff and workers: exactly the jobs their own RLS on jobs lets them see.
create policy job_changes_job_visible on job_changes for select to authenticated
  using (exists (select 1 from jobs j where j.id = job_changes.job_id));
-- Customers: their own jobs only.
create policy job_changes_customer_own on job_changes for select to authenticated
  using (customer_profile_id = auth.uid());
grant select on job_changes to authenticated;

create or replace function touch_job_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_job uuid;
begin
  v_job := case when tg_table_name = 'jobs' then coalesce(new.id, old.id)
                else coalesce(new.job_id, old.job_id) end;
  insert into job_changes (job_id, customer_profile_id)
    select j.id, j.customer_profile_id from jobs j where j.id = v_job
  on conflict (job_id) do update
    set touched_at = now(), customer_profile_id = excluded.customer_profile_id;
  return null;
end $$;
revoke execute on function touch_job_change() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['jobs','job_workers','customer_payments','job_costs','job_quote_lines'] loop
    execute format('drop trigger if exists %I on %I', t || '_touch_change', t);
    execute format('create trigger %I after insert or update on %I for each row execute function touch_job_change()', t || '_touch_change', t);
  end loop;
end $$;

alter publication supabase_realtime add table job_changes;
