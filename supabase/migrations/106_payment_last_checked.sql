-- When the polling fallback last asked Square about a payment row. Additive. Safe to re-run.
alter table customer_payments add column if not exists last_checked_at timestamptz;
