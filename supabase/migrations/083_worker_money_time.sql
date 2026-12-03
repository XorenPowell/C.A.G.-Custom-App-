-- =====================================================================
-- 083 - worker money, time and history
--
-- Adds:
--   * worker_payout_methods: how a worker wants to be paid (Zelle, Cash App,
--     Venmo, bank transfer, other). Bank account and routing numbers live in
--     Supabase Vault; the table keeps only the last 4 digits and the secret ids.
--     The app has no insert/update/delete on the table: workers go through
--     save_payout_method, set_preferred_payout and remove_payout_method.
--   * payout_reveal_log + reveal_payout_account(method): the Local Admin only
--     can read the full bank numbers, and every reveal is logged.
--   * entity_unavailability: a trigger stamps the roster's "availability last
--     updated" clock when a worker (or staff) edits blocks. The table and the
--     worker's own-rows policy already exist (038).
--   * my_earnings(): the signed-in worker's pay per finished job, worked out
--     with the same math as job_worker_pay (069), net of the transfer fee.
--   * my_past_jobs(): completed jobs the worker was on, newest first.
--   * job_workers.released_reason + my_removed_jobs(): jobs the worker was on
--     and was then taken off, with the reason.
-- Requires 038, 067, 069, 079, 080. Needs the supabase_vault extension.
-- Safe to re-run.
-- =====================================================================

-- ---------- payout methods -------------------------------------------------
create table if not exists worker_payout_methods (
  id                    uuid primary key default gen_random_uuid(),
  entity_id             uuid not null references entities(id) on delete cascade,
  kind                  text not null check (kind in ('zelle','cashapp','venmo','ach','other')),
  handle                text,
  label                 text,
  is_preferred          boolean not null default false,
  ach_holder            text,
  ach_bank              text,
  ach_account_last4     text,
  ach_routing_last4     text,
  ach_account_secret_id uuid,
  ach_routing_secret_id uuid,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
comment on table worker_payout_methods is 'How a worker is paid. Bank numbers are in Supabase Vault; only the last 4 digits are kept here.';
create unique index if not exists worker_payout_one_per_kind
  on worker_payout_methods (entity_id, kind) where kind <> 'other';
create unique index if not exists worker_payout_one_preferred
  on worker_payout_methods (entity_id) where is_preferred;
drop trigger if exists worker_payout_methods_updated_at on worker_payout_methods;
create trigger worker_payout_methods_updated_at before update on worker_payout_methods
  for each row execute function set_updated_at();

alter table worker_payout_methods enable row level security;
drop policy if exists worker_payout_own_read on worker_payout_methods;
create policy worker_payout_own_read on worker_payout_methods
  for select to authenticated
  using (entity_id = my_entity_id() or is_staff());
-- No insert/update/delete policy: the functions below write here.

-- The Vault secret ids never leave the database through a plain select.
revoke select on worker_payout_methods from authenticated, anon;
grant select (id, entity_id, kind, handle, label, is_preferred, ach_holder, ach_bank,
              ach_account_last4, ach_routing_last4, created_at, updated_at)
  on worker_payout_methods to authenticated;

create table if not exists payout_reveal_log (
  id          uuid primary key default gen_random_uuid(),
  method_id   uuid references worker_payout_methods(id) on delete set null,
  entity_id   uuid references entities(id) on delete set null,
  kind        text not null,
  revealed_by uuid references profiles(id) on delete set null,
  revealed_at timestamptz not null default now()
);
comment on table payout_reveal_log is 'Every time the Local Admin read full bank numbers: who, when, and which payout method.';
alter table payout_reveal_log enable row level security;
drop policy if exists payout_reveal_log_admin_read on payout_reveal_log;
create policy payout_reveal_log_admin_read on payout_reveal_log
  for select to authenticated using (is_local_admin());

-- Add or change a payout method for the signed-in worker. For bank transfer,
-- p_account and p_routing are the full numbers: they go to Vault, and only the
-- last 4 are kept. Leave them empty on an edit to keep the saved numbers.
create or replace function save_payout_method(
  p_kind text,
  p_handle text default null,
  p_id uuid default null,
  p_label text default null,
  p_holder text default null,
  p_bank text default null,
  p_account text default null,
  p_routing text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_id uuid;
  v_row worker_payout_methods%rowtype;
  v_acct text := nullif(regexp_replace(coalesce(p_account, ''), '\D', '', 'g'), '');
  v_rout text := nullif(regexp_replace(coalesce(p_routing, ''), '\D', '', 'g'), '');
  v_acct_secret uuid;
  v_rout_secret uuid;
begin
  if me is null then raise exception 'Only a worker can save pay details'; end if;
  if p_kind not in ('zelle','cashapp','venmo','ach','other') then
    raise exception 'Pick a pay method';
  end if;

  if p_id is not null then
    select * into v_row from worker_payout_methods where id = p_id and entity_id = me;
    if not found then raise exception 'That pay method is not yours'; end if;
  elsif p_kind <> 'other' then
    select * into v_row from worker_payout_methods where entity_id = me and kind = p_kind;
  end if;

  if p_kind = 'ach' then
    if coalesce(btrim(p_holder), '') = '' or coalesce(btrim(p_bank), '') = '' then
      raise exception 'Add the account holder name and the bank name';
    end if;
    if v_row.id is null and (v_acct is null or v_rout is null) then
      raise exception 'Add the account number and the routing number';
    end if;
    if v_acct is not null and (length(v_acct) < 4 or length(v_acct) > 17) then
      raise exception 'Check the account number';
    end if;
    if v_rout is not null and length(v_rout) <> 9 then
      raise exception 'A routing number is 9 digits';
    end if;
  else
    if coalesce(btrim(p_handle), '') = '' then
      raise exception 'Add your %', case p_kind when 'zelle' then 'Zelle phone or email'
        when 'cashapp' then 'Cash App $cashtag' when 'venmo' then 'Venmo username' else 'pay details' end;
    end if;
  end if;

  if v_row.id is null then
    insert into worker_payout_methods (entity_id, kind, handle, label, is_preferred)
    values (me, p_kind, nullif(btrim(coalesce(p_handle, '')), ''), nullif(btrim(coalesce(p_label, '')), ''),
            not exists (select 1 from worker_payout_methods where entity_id = me))
    returning id into v_id;
    v_row.id := null;
  else
    v_id := v_row.id;
    update worker_payout_methods
       set handle = nullif(btrim(coalesce(p_handle, '')), ''),
           label  = nullif(btrim(coalesce(p_label, '')), '')
     where id = v_id;
  end if;

  if p_kind = 'ach' then
    if v_acct is not null then
      if v_row.ach_account_secret_id is not null then
        perform vault.update_secret(v_row.ach_account_secret_id, v_acct);
        v_acct_secret := v_row.ach_account_secret_id;
      else
        v_acct_secret := vault.create_secret(v_acct, 'payout_account_' || v_id::text,
                                             'Bank account number for a worker payout method');
      end if;
    end if;
    if v_rout is not null then
      if v_row.ach_routing_secret_id is not null then
        perform vault.update_secret(v_row.ach_routing_secret_id, v_rout);
        v_rout_secret := v_row.ach_routing_secret_id;
      else
        v_rout_secret := vault.create_secret(v_rout, 'payout_routing_' || v_id::text,
                                             'Bank routing number for a worker payout method');
      end if;
    end if;
    update worker_payout_methods
       set ach_holder = btrim(p_holder),
           ach_bank = btrim(p_bank),
           ach_account_last4 = coalesce(right(v_acct, 4), ach_account_last4),
           ach_routing_last4 = coalesce(right(v_rout, 4), ach_routing_last4),
           ach_account_secret_id = coalesce(v_acct_secret, ach_account_secret_id),
           ach_routing_secret_id = coalesce(v_rout_secret, ach_routing_secret_id)
     where id = v_id;
  end if;
  return v_id;
end $$;
comment on function save_payout_method(text, text, uuid, text, text, text, text, text) is 'A worker adds or edits a pay method. Bank numbers go to Vault; only the last 4 are kept in the table.';
revoke execute on function save_payout_method(text, text, uuid, text, text, text, text, text) from public, anon;
grant execute on function save_payout_method(text, text, uuid, text, text, text, text, text) to authenticated;

create or replace function set_preferred_payout(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_entity_id();
begin
  if me is null or not exists (select 1 from worker_payout_methods where id = p_id and entity_id = me) then
    raise exception 'That pay method is not yours';
  end if;
  update worker_payout_methods set is_preferred = false where entity_id = me and is_preferred and id <> p_id;
  update worker_payout_methods set is_preferred = true where id = p_id;
end $$;
revoke execute on function set_preferred_payout(uuid) from public, anon;
grant execute on function set_preferred_payout(uuid) to authenticated;

create or replace function remove_payout_method(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  me uuid := my_entity_id();
  v_row worker_payout_methods%rowtype;
  v_next uuid;
begin
  select * into v_row from worker_payout_methods where id = p_id and entity_id = me and me is not null;
  if not found then raise exception 'That pay method is not yours'; end if;
  delete from worker_payout_methods where id = p_id;
  if v_row.ach_account_secret_id is not null then
    delete from vault.secrets where id = v_row.ach_account_secret_id;
  end if;
  if v_row.ach_routing_secret_id is not null then
    delete from vault.secrets where id = v_row.ach_routing_secret_id;
  end if;
  if v_row.is_preferred then
    select id into v_next from worker_payout_methods where entity_id = me order by created_at limit 1;
    if v_next is not null then
      update worker_payout_methods set is_preferred = true where id = v_next;
    end if;
  end if;
end $$;
revoke execute on function remove_payout_method(uuid) from public, anon;
grant execute on function remove_payout_method(uuid) to authenticated;

-- Local Admin only. Logs first, so a reveal cannot happen without a record.
create or replace function reveal_payout_account(p_method uuid)
returns table (account_number text, routing_number text, holder text, bank text)
language plpgsql security definer set search_path = public as $$
declare v_row worker_payout_methods%rowtype;
begin
  if not is_local_admin() then
    raise exception 'Only the Local Admin can see full bank numbers';
  end if;
  select * into v_row from worker_payout_methods where id = p_method;
  if not found or v_row.kind <> 'ach' then
    raise exception 'That is not a bank transfer method';
  end if;
  insert into payout_reveal_log (method_id, entity_id, kind, revealed_by)
  values (v_row.id, v_row.entity_id, v_row.kind, auth.uid());
  return query
    select (select ds.decrypted_secret from vault.decrypted_secrets ds where ds.id = v_row.ach_account_secret_id),
           (select ds.decrypted_secret from vault.decrypted_secrets ds where ds.id = v_row.ach_routing_secret_id),
           v_row.ach_holder, v_row.ach_bank;
end $$;
comment on function reveal_payout_account(uuid) is 'Local Admin only. Returns the full bank numbers and writes a payout_reveal_log row.';
revoke execute on function reveal_payout_account(uuid) from public, anon;
grant execute on function reveal_payout_account(uuid) to authenticated;

-- ---------- unavailable times: stamp the roster clock ----------------------
create or replace function touch_entity_unavailability() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update entities set availability_updated_at = now()
   where id = coalesce(new.entity_id, old.entity_id);
  return null;
end $$;
drop trigger if exists entity_unavailability_touch on entity_unavailability;
create trigger entity_unavailability_touch
  after insert or update or delete on entity_unavailability
  for each row execute function touch_entity_unavailability();

-- ---------- earnings -------------------------------------------------------
-- One row per seat the worker has on a finished job. Same math as
-- job_worker_pay (069): override, else flat or hours x rate, plus fees.
-- net_pay takes off the transfer fee, as the job page does.
create or replace function my_earnings()
returns table (
  job_worker_id uuid, job_id uuid, job_number text, title text, job_date date,
  pay_type text, hours numeric, gross_pay numeric, net_pay numeric,
  job_status text, pay_status text
)
language sql stable security definer set search_path = public as $$
  select
    w.id, j.id, j.job_id, coalesce(j.title, sc.name),
    coalesce(j.confirmed_arrival_date, j.arrival_date),
    w.pay_type,
    case when w.pay_type = 'flat' then null
         else coalesce(w.regular_hours, 0) + coalesce(w.travel_hours, 0) + coalesce(w.other_hours, 0) end,
    p.gross,
    round(p.gross * (1 - s.transfer_fee_percent / 100.0), 2),
    j.status,
    'Owed'::text
  from job_workers w
  join jobs j on j.id = w.job_id
  cross join settings s
  left join list_items sc on sc.id = j.service_category_id
  cross join lateral (
    select coalesce(w.total_pay_override,
      case when w.pay_type = 'flat' then coalesce(w.flat_pay, 0)
           else w.regular_hours * w.regular_rate + w.travel_hours * w.travel_rate
              + w.other_hours * w.other_rate end
      + coalesce((select sum(f.amount) from job_worker_fees f where f.job_worker_id = w.id), 0)) as gross
  ) p
  where s.id = true
    and my_entity_id() is not null
    and w.entity_id = my_entity_id()
    and w.released_at is null
    and j.status in ('Pending balance', 'Completed')
  order by coalesce(j.confirmed_arrival_date, j.arrival_date) desc nulls last, w.created_at desc;
$$;
comment on function my_earnings() is 'The signed-in worker''s pay on finished jobs, net of the transfer fee. pay_status is Owed until payouts are tracked.';
revoke execute on function my_earnings() from public, anon;
grant execute on function my_earnings() to authenticated;

-- ---------- past jobs ------------------------------------------------------
create or replace function my_past_jobs()
returns table (job_id uuid, job_number text, title text, service text, job_date date, status text)
language sql stable security definer set search_path = public as $$
  select j.id, j.job_id, coalesce(j.title, sc.name), sc.name,
         coalesce(j.confirmed_arrival_date, j.arrival_date), j.status
    from jobs j
    left join list_items sc on sc.id = j.service_category_id
   where my_entity_id() is not null
     and j.status in ('Completed', 'Archived')
     and exists (select 1 from job_workers w
                  where w.job_id = j.id and w.entity_id = my_entity_id() and w.released_at is null)
   order by coalesce(j.confirmed_arrival_date, j.arrival_date) desc nulls last, j.created_at desc;
$$;
comment on function my_past_jobs() is 'Finished jobs the signed-in worker worked, newest first.';
revoke execute on function my_past_jobs() from public, anon;
grant execute on function my_past_jobs() to authenticated;

-- ---------- taken off a job ------------------------------------------------
alter table job_workers add column if not exists released_reason text;
comment on column job_workers.released_reason is 'Why the worker was taken off or gave the seat back. Shown to that worker.';

-- Jobs the worker was on and then left: a released seat, or a "taken off"
-- notification (a seat that was never started is deleted, so the notification
-- is the record). The note is the reason, or the latest worker-visible note.
create or replace function my_removed_jobs()
returns table (job_id uuid, job_number text, title text, job_date date, removed_at timestamptz, reason text)
language sql stable security definer set search_path = public as $$
  with gone as (
    select w.job_id, w.released_at as at, w.released_reason as reason
      from job_workers w
     where my_entity_id() is not null and w.entity_id = my_entity_id() and w.released_at is not null
    union all
    select n.job_id, n.created_at, nullif(n.body, '')
      from notifications n
     where n.profile_id = auth.uid() and n.kind = 'removed_from_job' and n.job_id is not null
  ), latest as (
    select distinct on (g.job_id) g.job_id, g.at, g.reason
      from gone g order by g.job_id, g.at desc
  )
  select j.id, j.job_id, coalesce(j.title, sc.name),
         coalesce(j.confirmed_arrival_date, j.arrival_date),
         l.at,
         coalesce(l.reason,
           (select c.note from job_changes c
             where c.job_id = j.id and c.note is not null and c.visible_to in ('worker', 'both')
             order by c.note_at desc nulls last, c.changed_at desc limit 1))
    from latest l
    join jobs j on j.id = l.job_id
    left join list_items sc on sc.id = j.service_category_id
   where l.at > now() - interval '30 days'
     and not exists (select 1 from job_workers w2
                      where w2.job_id = j.id and w2.entity_id = my_entity_id() and w2.released_at is null)
   order by l.at desc;
$$;
comment on function my_removed_jobs() is 'Jobs the signed-in worker was on and was then taken off in the last 30 days, with the reason.';
revoke execute on function my_removed_jobs() from public, anon;
grant execute on function my_removed_jobs() to authenticated;
