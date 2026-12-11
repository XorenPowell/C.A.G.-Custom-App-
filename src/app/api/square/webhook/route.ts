import { createHmac, timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";
import { syncCatalog } from "@/lib/square";

type SquarePayment = {
  status?: string;
  order_id?: string;
  amount_money?: { amount?: number };
  tip_money?: { amount?: number };
};

type SquareEvent = {
  event_id: string;
  type: string;
  data?: {
    object?: {
      payment?: SquarePayment;
      invoice?: {
        id: string;
        status?: string;
        payment_requests?: {
          total_completed_amount_money?: { amount?: number };
        }[];
      };
    };
  };
};

/** Square sends HMAC-SHA256(notification URL + raw body), base64, in x-square-hmacsha256-signature. */
function validSignature(rawBody: string, header: string | null) {
  const key = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
  const url = process.env.SQUARE_WEBHOOK_URL;
  if (!key || !url || !header) return false;
  const expected = createHmac("sha256", key).update(url + rawBody).digest();
  const given = Buffer.from(header, "base64");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// Square invoice status -> customer_payments.status. Statuses not listed
// (DRAFT, UNPAID, SCHEDULED, FAILED...) leave the payment status as it is.
const STATUS: Record<string, string> = {
  PAID: "paid",
  PARTIALLY_PAID: "partly_paid",
  CANCELED: "cancelled",
  REFUNDED: "refunded",
  PARTIALLY_REFUNDED: "refunded",
};

/**
 * A completed Square payment marks its link's row paid (the payment carries no
 * metadata, so it is found by order id) and moves the job on: a deposit books
 * it, a balance completes it. Every step is safe to repeat.
 */
async function recordPayment(db: ReturnType<typeof createAdminClient>, payment?: SquarePayment) {
  if (payment?.status !== "COMPLETED" || !payment.order_id) return;
  const { data: row, error } = await db
    .from("customer_payments")
    .select("id, job_id, payment_kind")
    .eq("square_order_id", payment.order_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return;

  const { error: updateError } = await db
    .from("customer_payments")
    .update({
      status: "paid",
      amount_paid: (payment.amount_money?.amount ?? 0) / 100,
      tip: (payment.tip_money?.amount ?? 0) / 100,
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (updateError) throw new Error(updateError.message);

  const action = row.payment_kind === "deposit" ? "deposit_paid" : row.payment_kind === "balance" ? "balance_paid" : null;
  if (action) {
    const { error: moveError } = await db.rpc("system_job_status", { p_job: row.job_id, p_action: action });
    if (moveError) throw new Error(moveError.message);
  }
}

export async function POST(request: Request) {
  const rawBody = await request.text();
  if (!validSignature(rawBody, request.headers.get("x-square-hmacsha256-signature"))) {
    return new Response("Forbidden", { status: 403 });
  }

  const event = JSON.parse(rawBody) as SquareEvent;
  const db = createAdminClient();

  // The primary key makes a repeat delivery fail the insert; that is the dedupe.
  const { error: dupe } = await db
    .from("square_events")
    .insert({ event_id: event.event_id, type: event.type });
  if (dupe) return new Response("ok");

  try {
    if (event.type === "catalog.version.updated") {
      await syncCatalog();
    } else if (event.type === "payment.created" || event.type === "payment.updated") {
      await recordPayment(db, event.data?.object?.payment);
    } else if (event.type.startsWith("invoice.")) {
      const invoice = event.data?.object?.invoice;
      if (invoice) {
        const patch: Record<string, unknown> = {
          last_synced_at: new Date().toISOString(),
        };
        const status = invoice.status && STATUS[invoice.status];
        if (status) patch.status = status;
        const paidCents = invoice.payment_requests?.reduce(
          (sum, r) => sum + (r.total_completed_amount_money?.amount ?? 0),
          0,
        );
        if (paidCents !== undefined) patch.amount_paid = paidCents / 100;
        const { error } = await db
          .from("customer_payments")
          .update(patch)
          .eq("square_invoice_id", invoice.id);
        if (error) throw new Error(error.message);
      }
    }
  } catch (e) {
    // Forget the event so Square's retry is processed instead of skipped.
    await db.from("square_events").delete().eq("event_id", event.event_id);
    console.error("Square webhook failed", event.type, e);
    return new Response("Error", { status: 500 });
  }
  return new Response("ok");
}
