import { createAdminClient } from "@/lib/supabase/server";

// Pinned so Square changing its defaults never changes our behaviour.
const SQUARE_VERSION = "2026-11-18";

const BASE =
  process.env.SQUARE_ENV === "production"
    ? "https://connect.squareup.com"
    : "https://connect.squareupsandbox.com";

async function square<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${process.env.SQUARE_ACCESS_TOKEN}`,
      "Square-Version": SQUARE_VERSION,
      "Content-Type": "application/json",
    },
  });
  if (!res.ok) throw new Error(`Square ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

type CatalogObject = {
  type: string;
  id: string;
  is_deleted?: boolean;
  item_data?: { name?: string };
  item_variation_data?: {
    item_id: string;
    name?: string;
    pricing_type?: string;
    price_money?: { amount?: number; currency?: string };
  };
};

type CatalogPage = {
  objects?: CatalogObject[];
  related_objects?: CatalogObject[];
  cursor?: string;
};

/** Pulls every item and variation from Square and upserts them into catalog_items. Returns the count written. */
export async function syncCatalog(): Promise<number> {
  const objects: CatalogObject[] = [];
  let cursor: string | undefined;
  do {
    const qs = new URLSearchParams({ types: "ITEM,ITEM_VARIATION" });
    if (cursor) qs.set("cursor", cursor);
    const page = await square<CatalogPage>(`/v2/catalog/list?${qs}`);
    objects.push(...(page.objects ?? []));
    cursor = page.cursor;
  } while (cursor);

  const itemNames = new Map<string, string>();
  for (const o of objects) {
    if (o.type === "ITEM") itemNames.set(o.id, o.item_data?.name ?? "");
  }

  const now = new Date().toISOString();
  const rows = objects
    .filter((o) => o.type === "ITEM_VARIATION" && o.item_variation_data)
    .map((o) => {
      const v = o.item_variation_data!;
      return {
        variation_id: o.id,
        item_id: v.item_id,
        item_name: itemNames.get(v.item_id) ?? "",
        variation_name: v.name ?? null,
        price_cents: v.price_money?.amount ?? null,
        currency: v.price_money?.currency ?? null,
        active: !o.is_deleted,
        updated_at: now,
      };
    });

  if (rows.length) {
    const { error } = await createAdminClient()
      .from("catalog_items")
      .upsert(rows, { onConflict: "variation_id" });
    if (error) throw new Error(error.message);
  }
  return rows.length;
}
