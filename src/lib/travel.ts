import type { SupabaseClient } from "@supabase/supabase-js";

export const NO_TRAVEL_ITEM = 'Add a "Travel" item in the Square catalog and sync.';

/** The one travel rate for every seat: the synced catalog item named Travel (item or variation). Null when none. */
export async function getTravelRate(supabase: SupabaseClient): Promise<number | null> {
  const { data } = await supabase
    .from("catalog_items")
    .select("price_cents")
    .eq("active", true)
    .not("price_cents", "is", null)
    .or("item_name.ilike.travel,variation_name.ilike.travel")
    .order("variation_id")
    .limit(1);
  return data?.length ? Number(data[0].price_cents) / 100 : null;
}
