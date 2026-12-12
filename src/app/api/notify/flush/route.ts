import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { brandedText, sendSms } from "@/lib/twilio";
import { sendPush } from "@/lib/web-push";
import { syncCatalog } from "@/lib/square";
import { reconcileSquarePayments, refreshBalanceLinks, retryMissingDepositLinks } from "@/lib/payments";

// Sends queued texts, emails and push notifications. Called every minute by the database (pg_cron
// through pg_net) with the shared secret in x-cron-secret.

type Row = {
  id: string;
  channel: "text" | "email" | "push";
  to_address: string | null;
  attempts: number;
  notifications: { profile_id: string; title: string; body: string | null; link: string | null } | null;
};

const MAX_ATTEMPTS = 3;

function fullLink(link: string | null): string | null {
  if (!link) return null;
  if (/^https?:\/\//i.test(link)) return link;
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  return base ? base + link : null;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** A queued notice as a text: business name first, "Reply STOP to opt out." last. */
async function sendText(to: string, title: string, body: string | null, link: string | null) {
  const res = await sendSms(to, brandedText(title, body, fullLink(link)));
  if ("error" in res) return { error: res.error };
  if ("skip" in res) return { skip: res.skip };
  return {};
}

async function sendEmail(to: string, title: string, body: string | null, link: string | null) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return { skip: "Email is not set up (Resend keys missing)." };
  const url = fullLink(link);
  const text = [body, url].filter(Boolean).join("\n\n");
  const html =
    (body ? `<p>${escapeHtml(body)}</p>` : "") +
    (url ? `<p><a href="${escapeHtml(url)}">Open in the app</a></p>` : "");
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from, to: [to], subject: title, text, html }),
  });
  if (!res.ok) return { error: `Resend ${res.status}: ${(await res.text()).slice(0, 300)}` };
  return {};
}

export async function POST(request: Request) {
  const secret = process.env.NOTIFY_CRON_SECRET;
  if (!secret || request.headers.get("x-cron-secret") !== secret) {
    return NextResponse.json({ error: "Not allowed" }, { status: 401 });
  }

  const db = createAdminClient();
  const { data, error } = await db
    .from("notification_outbox")
    .select("id, channel, to_address, attempts, notifications(profile_id, title, body, link)")
    .eq("status", "pending")
    .order("created_at")
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  const rows = (data ?? []) as unknown as Row[];
  let sent = 0;
  let failed = 0;
  let skipped = 0;

  for (const row of rows) {
    try {
      const n = row.notifications;
      let result: { skip?: string; error?: string } = {};
      if (!n) result = { skip: "No notification." };
      else if (row.channel === "push") result = await sendPush(db, n.profile_id, n);
      else if (!row.to_address) result = { skip: "No address." };
      else if (row.channel === "text") result = await sendText(row.to_address, n.title, n.body, n.link);
      else result = await sendEmail(row.to_address, n.title, n.body, n.link);

      if (result.skip) {
        skipped++;
        await db.from("notification_outbox").update({ status: "skipped", last_error: result.skip }).eq("id", row.id);
      } else if (result.error) {
        throw new Error(result.error);
      } else {
        sent++;
        await db
          .from("notification_outbox")
          .update({ status: "sent", sent_at: new Date().toISOString(), attempts: row.attempts + 1, last_error: null })
          .eq("id", row.id);
      }
    } catch (e) {
      failed++;
      const attempts = row.attempts + 1;
      await db
        .from("notification_outbox")
        .update({
          status: attempts >= MAX_ATTEMPTS ? "failed" : "pending",
          attempts,
          last_error: e instanceof Error ? e.message : String(e),
        })
        .eq("id", row.id);
    }
  }

  // Safety net: deposit links that did not get made when the job reached Pending deposit.
  const depositRetries = await retryMissingDepositLinks().catch(() => 0);

  // Balance links: made while the crew works, moved every 15 minutes, sent when the crew finishes.
  const balanceJobs = await refreshBalanceLinks().catch(() => 0);

  // Safety net for a missed Square webhook: ask Square about unpaid links.
  const paymentsReconciled = await reconcileSquarePayments().catch(() => 0);

  // Keep the Square catalog from sitting empty or stale: sync when empty or older than 24 hours.
  let catalogSynced = false;
  try {
    const { data: newest } = await db
      .from("catalog_items")
      .select("updated_at")
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const age = newest?.updated_at ? Date.now() - new Date(newest.updated_at).getTime() : Infinity;
    if (age > 24 * 60 * 60 * 1000) {
      await syncCatalog();
      catalogSynced = true;
    }
  } catch (e) {
    console.error("Catalog auto-sync failed", e);
  }

  return NextResponse.json({ catalogSynced, picked: rows.length, sent, failed, skipped, depositRetries, balanceJobs, paymentsReconciled });
}
