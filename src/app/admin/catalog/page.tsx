import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";
import SyncButton from "./SyncButton";

type Row = {
  variation_id: string;
  item_id: string;
  item_name: string;
  variation_name: string | null;
  price_cents: number | null;
  currency: string | null;
  active: boolean;
  updated_at: string;
};

function price(r: Row): string {
  if (r.price_cents == null) return "Variable";
  const amount = (r.price_cents / 100).toLocaleString("en-US", {
    style: "currency",
    currency: r.currency ?? "USD",
  });
  return amount;
}

export default async function AdminCatalogPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("catalog_items")
    .select("variation_id, item_id, item_name, variation_name, price_cents, currency, active, updated_at")
    .order("item_name")
    .order("variation_name");

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold">Catalog</h1>
        <p role="alert" className="card card-pad mt-4 text-sm text-[var(--color-danger)]">
          Could not load the catalog: {error.message}
        </p>
      </main>
    );
  }

  const rows = (data ?? []) as Row[];
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const g = groups.get(r.item_id) ?? [];
    g.push(r);
    groups.set(r.item_id, g);
  }
  const last = rows.reduce<string | null>((m, r) => (!m || r.updated_at > m ? r.updated_at : m), null);

  return (
    <main className="mx-auto max-w-3xl px-4 pb-12 pt-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h1 className="font-heading text-2xl font-bold">Catalog</h1>
          <p className="muted text-sm">
            {last ? `Last synced ${instantDisplay(last)}` : "Not synced yet"}
          </p>
        </div>
        <SyncButton />
      </div>
      {groups.size === 0 ? (
        <p className="muted text-sm">No items yet.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {[...groups.entries()].map(([itemId, vars]) => (
            <li key={itemId} className="card card-pad text-sm">
              <h2 className="font-semibold">{vars[0].item_name || "Unnamed item"}</h2>
              <ul className="mt-2 divide-y divide-[var(--c-border)]">
                {vars.map((v) => (
                  <li key={v.variation_id} className="flex items-center justify-between gap-2 py-2">
                    <span>
                      {v.variation_name || "Regular"}
                      {!v.active && <span className="muted ml-2 text-xs">Inactive</span>}
                    </span>
                    <span className="font-semibold">{price(v)}</span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
