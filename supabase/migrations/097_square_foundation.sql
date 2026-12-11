-- =====================================================================
-- 097 — Square foundation
-- The Square catalog mirrored locally, a log of webhook events already
-- handled (so a retry is ignored), and the Square order on a payment.
-- Safe to re-run.
-- =====================================================================

create table if not exists catalog_items (
  variation_id   text primary key,
  item_id        text not null,
  item_name      text not null,
  variation_name text,
  price_cents    bigint,
  currency       text,
  active         boolean not null default true,
  updated_at     timestamptz not null default now()
);
comment on table catalog_items is 'Square catalog items and variations, copied by the sync. Staff read; only the server (service role) writes.';
alter table catalog_items enable row level security;
drop policy if exists catalog_items_staff_read on catalog_items;
create policy catalog_items_staff_read on catalog_items
  for select to authenticated using (is_staff());

create table if not exists square_events (
  event_id    text primary key,
  type        text not null,
  received_at timestamptz not null default now()
);
comment on table square_events is 'Square webhook events already handled, so a repeat delivery is ignored. Service role only.';
alter table square_events enable row level security;

alter table customer_payments add column if not exists square_order_id text;
