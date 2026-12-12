-- Retry bookkeeping for Square pay links that failed to be made (server only; the cron backs off by attempts).
-- Additive. Safe to re-run.
create table if not exists payment_link_attempts (
  job_id uuid not null references jobs(id) on delete cascade,
  kind text not null check (kind in ('deposit', 'balance')),
  attempts int not null default 0,
  last_attempt_at timestamptz not null default now(),
  last_error text,
  primary key (job_id, kind)
);
comment on table payment_link_attempts is 'Failed Square link attempts per job and kind, so the cron can back off. Server (service role) only.';
alter table payment_link_attempts enable row level security;
revoke all on payment_link_attempts from public, anon, authenticated;
grant all on payment_link_attempts to service_role;
