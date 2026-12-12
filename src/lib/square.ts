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
  if (!res.ok) {
    const text = await res.text();
    let first: { code?: string; detail?: string } = {};
    try {
      first = (JSON.parse(text) as { errors?: { code?: string; detail?: string }[] }).errors?.[0] ?? {};
    } catch {}
    console.error(`Square ${init?.method ?? "GET"} ${path} failed: ${res.status} ${first.code ?? ""} ${first.detail ?? text.slice(0, 300)}`);
    throw new Error(`Square ${res.status}: ${text}`);
  }
  return (await res.json()) as T;
}

/** The location id, checked: real ones are short uppercase letters and digits, never an application id. */
function locationId(): string {
  const id = (process.env.SQUARE_LOCATION_ID ?? "").trim();
  if (/^sq0id|^sandbox-sq0id/i.test(id)) throw new Error("SQUARE_LOCATION_ID looks like an application ID. Use the Location ID from Square (Locations).");
  if (!/^[A-Z0-9]{8,20}$/.test(id)) throw new Error("SQUARE_LOCATION_ID is missing or not a Square location ID (short uppercase letters and digits).");
  return id;
}

type CatalogObject = {
  type: string;
  id: string;
  is_deleted?: boolean;
  item_data?: { name?: string };
  measurement_unit_data?: {
    measurement_unit?: { type?: string; time_unit?: string; custom_unit?: { name?: string; abbreviation?: string } };
  };
  item_variation_data?: {
    item_id: string;
    name?: string;
    pricing_type?: string;
    measurement_unit_id?: string;
    price_money?: { amount?: number; currency?: string };
  };
};

type CatalogPage = {
  objects?: CatalogObject[];
  related_objects?: CatalogObject[];
  cursor?: string;
};

/** Per-hour items are often marked in the name: "DRIVING /HR", "Labor Hour", "Hourly", "per hour". */
export const isHourlyName = (name: string) => /(\/\s*(hr|hour)|\bhour(ly)?\b|per hour)/i.test(name);

/** Pulls every item and variation from Square and upserts them into catalog_items. Returns the count written. */
export async function syncCatalog(): Promise<number> {
  const objects: CatalogObject[] = [];
  let cursor: string | undefined;
  do {
    const qs = new URLSearchParams({ types: "ITEM,ITEM_VARIATION,MEASUREMENT_UNIT" });
    if (cursor) qs.set("cursor", cursor);
    const page = await square<CatalogPage>(`/v2/catalog/list?${qs}`);
    objects.push(...(page.objects ?? []));
    cursor = page.cursor;
  } while (cursor);

  const itemNames = new Map<string, string>();
  for (const o of objects) {
    if (o.type === "ITEM") itemNames.set(o.id, o.item_data?.name ?? "");
  }

  // Units measured in hours, by id (Square: type TYPE_TIME, time_unit GENERIC_HOUR). An item is per hour
  // when its variation uses one, or when its item/variation name says so (Square often leaves the unit unattached).
  const hourUnits = new Set<string>();
  for (const o of objects) {
    const u = o.type === "MEASUREMENT_UNIT" ? o.measurement_unit_data?.measurement_unit : undefined;
    const custom = `${u?.custom_unit?.name ?? ""} ${u?.custom_unit?.abbreviation ?? ""}`;
    if (u && (/HOUR/i.test(u.time_unit ?? "") || /\b(hr|hrs|hour|hours)\b/i.test(custom))) hourUnits.add(o.id);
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
        unit:
          (v.measurement_unit_id && hourUnits.has(v.measurement_unit_id)) ||
          isHourlyName(`${itemNames.get(v.item_id) ?? ""} ${v.name ?? ""}`)
            ? "hour"
            : null,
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
    // Items no longer in Square (deleted, or left over from another environment) stop being offered.
    await createAdminClient().from("catalog_items").update({ active: false }).lt("updated_at", now);
  }
  return rows.length;
}

/** Sets the price of an unpaid link's single line item; the link then shows the new total. */
export async function updateOrderAmount(orderId: string, cents: number): Promise<void> {
  const { order } = await square<{
    order: { location_id: string; version: number; line_items: { uid: string }[] };
  }>(`/v2/orders/${orderId}`);
  await square(`/v2/orders/${orderId}`, {
    method: "PUT",
    body: JSON.stringify({
      idempotency_key: crypto.randomUUID(),
      order: {
        location_id: order.location_id,
        version: order.version,
        line_items: [{ uid: order.line_items[0].uid, base_price_money: { amount: cents, currency: "USD" } }],
      },
    }),
  });
}

export type PaymentKind = "deposit" | "balance";

/** Square's tip prompt is on for the balance only; a deposit never takes a tip. */
export async function createPaymentLink(args: {
  jobId: string;
  kind: PaymentKind;
  /** The one line item the customer sees, e.g. "Deposit (50% of quote)". */
  name: string;
  cents: number;
  buyerEmail?: string | null;
}): Promise<{ url: string; linkId: string; orderId: string; version: number }> {
  const { jobId, kind, name, cents, buyerEmail } = args;
  const site = (process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/+$/, "");
  const location = locationId();
  const res = await square<{
    payment_link: { id: string; version: number; order_id: string; url: string };
  }>("/v2/online-checkout/payment-links", {
    method: "POST",
    body: JSON.stringify({
      idempotency_key: crypto.randomUUID(),
      order: {
        location_id: location,
        reference_id: jobId,
        metadata: { job_id: jobId, kind },
        line_items: [
          {
            name,
            quantity: "1",
            base_price_money: { amount: cents, currency: "USD" },
          },
        ],
      },
      checkout_options: {
        allow_tipping: kind === "balance",
        redirect_url: `${site}/c/jobs/${jobId}`,
      },
      ...(buyerEmail ? { pre_populated_data: { buyer_email: buyerEmail } } : {}),
    }),
  });
  const l = res.payment_link;
  return { url: l.url, linkId: l.id, orderId: l.order_id, version: l.version };
}

export type SquarePayment = {
  status?: string;
  order_id?: string;
  amount_money?: { amount?: number };
  tip_money?: { amount?: number };
};

/** Payments on an order (read from its tenders; a tender's payment id is the payment's id). */
export async function getOrderPayments(orderId: string): Promise<SquarePayment[]> {
  const { order } = await square<{ order?: { tenders?: { id: string; payment_id?: string }[] } }>(`/v2/orders/${encodeURIComponent(orderId)}`);
  const out: SquarePayment[] = [];
  for (const t of order?.tenders ?? []) {
    const { payment } = await square<{ payment?: SquarePayment }>(`/v2/payments/${encodeURIComponent(t.payment_id ?? t.id)}`);
    if (payment) out.push(payment);
  }
  return out;
}
