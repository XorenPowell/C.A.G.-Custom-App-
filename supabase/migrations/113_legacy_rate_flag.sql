-- Additive only: flags seats whose stored rates have no Square catalog match,
-- and links seats whose regular rate matches exactly one active catalog item.
-- No amounts, pay or totals are written. Idempotent.

alter table job_workers add column if not exists legacy_rate boolean;
comment on column job_workers.legacy_rate is
  'True when the seat rate has no Square catalog match (kept as stored). Filter only; never recalculated.';

update job_workers
   set legacy_rate = true
 where legacy_rate is distinct from true
   and (regular_rate in (28.80, 42.75, 35, 31, 40, 28, 200, 0)
        or travel_rate in (60, 30, 20));

with one_price as (
  select round(price_cents / 100.0, 2) as price, min(variation_id) as variation_id
  from catalog_items
  where active and price_cents is not null
  group by 1
  having count(*) = 1
)
update job_workers jw
   set catalog_variation_id = op.variation_id
  from one_price op
 where jw.catalog_variation_id is null
   and jw.legacy_rate is not true
   and jw.regular_rate = op.price;
