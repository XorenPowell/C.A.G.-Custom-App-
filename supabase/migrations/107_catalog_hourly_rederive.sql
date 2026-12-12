-- 107 — Re-derive catalog_items.unit with the wider hourly rule (name says /hr, hour, hourly, per hour).
-- A synced Square hour unit is kept; the next catalog sync re-derives everything. Additive and safe to re-run.
update catalog_items set unit = 'hour'
 where unit is distinct from 'hour'
   and (coalesce(item_name, '') || ' ' || coalesce(variation_name, '')) ~* '(/\s*(hr|hour)|\mhour(ly)?\M|per hour)';
