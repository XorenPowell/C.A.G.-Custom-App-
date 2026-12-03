import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";

// Sends queued texts and emails. Called every minute by the database (pg_cron
// through pg_net) with the shared secret in x-cron-secret.

type Row = {
  id: string;
  channel: "text" | "email" | "push";
  to_address: string | null;
  attempts: number;
  notifications: { title: string; body: string | null; link: string | null } | null;
};

const MAX_ATTEMPTS = 3;

function fullLink(link: string | null): string | null {
  if (!link) return null;
  if (/^https?:\/\//i.test(link)) return link;
  const base = (process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "");
  return base ? base + link : null;
}

function toE164(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (raw.trim().startsWith("+")) return "+" + digits;
  if (digits.length === 10) return "+1" + digits;
  if (digits.length === 11 && digits.startsWith("1")) return "+" + digits;
  return "+" + digits;
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function sendText(to: string, title: string, body: string | null, link: string | null) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const service = process.env.TWILIO_MESSAGING_SERVICE_SID;
  if (!sid || !token || !service) return { skip: "Text is not set up (Twilio keys missing)." };
  const url = fullLink(link);
  const message = [title, body, url].filter(Boolean).join("\n");
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: {
      Authorization: "Basic " + Buffer.from(`${sid}:${token}`).toString("base64"),
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({ To: toE164(to), MessagingServiceSid: service, Body: message }),
  });
  if (!res.ok) return { error: `Twilio ${res.status}: ${(await res.text()).slice(0, 300)}` };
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
    .select("id, channel, to_address, attempts, notifications(title, body, link)")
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
      if (!n || !row.to_address) result = { skip: "No address or notification." };
      else if (row.channel === "text") result = await sendText(row.to_address, n.title, n.body, n.link);
      else if (row.channel === "email") result = await sendEmail(row.to_address, n.title, n.body, n.link);
      else result = { skip: "Push is not available yet." };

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

  return NextResponse.json({ picked: rows.length, sent, failed, skipped });
}
