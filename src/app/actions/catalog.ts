"use server";

import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { isHourlyName } from "@/lib/square";

export type CatalogHit = {
  variation_id: string;
  name: string;
  item: string;
  variation: string;
  price_cents: number;
  hourly: boolean;
};

/** Staff only. Items with a price; the built-in CAG overhead is never a seat item. */
export async function searchCatalog(q: string): Promise<CatalogHit[]> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) return [];
  const term = q.trim().replace(/[%,()]/g, " ");
  const supabase = await createClient();
  let query = supabase
    .from("catalog_items")
    .select("variation_id, item_name, variation_name, price_cents, unit")
    .eq("active", true)
    .not("price_cents", "is", null)
    .not("item_name", "ilike", "%overhead%")
    .order("item_name")
    .order("variation_name")
    .limit(20);
  if (term) query = query.or(`item_name.ilike.%${term}%,variation_name.ilike.%${term}%`);
  const { data } = await query;
  return (data ?? []).map((r) => {
    const name =
      r.variation_name && r.variation_name !== r.item_name ? `${r.item_name} - ${r.variation_name}` : r.item_name;
    return {
      variation_id: r.variation_id,
      name,
      item: r.item_name as string,
      variation: r.variation_name && r.variation_name !== r.item_name ? (r.variation_name as string) : "",
      price_cents: Number(r.price_cents),
      hourly: r.unit === "hour" || isHourlyName(`${r.item_name} ${r.variation_name ?? ""}`),
    };
  });
}
