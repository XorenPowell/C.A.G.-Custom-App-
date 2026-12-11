import "server-only";
import * as webpush from "web-push";
import type { SupabaseClient } from "@supabase/supabase-js";

type Notice = { title: string; body: string | null; link: string | null };

let configured = false;
function configure(): boolean {
  const pub = process.env.VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT;
  if (!pub || !priv || !subject) return false;
  if (!configured) {
    webpush.setVapidDetails(subject, pub, priv);
    configured = true;
  }
  return true;
}

/**
 * Sends one notice to every web device the profile has subscribed.
 * Subscriptions the push service reports gone (404/410) are deleted.
 * Returns skip when there is nothing to send to, error when every send failed.
 */
export async function sendPush(
  db: SupabaseClient,
  profileId: string,
  n: Notice,
): Promise<{ skip?: string; error?: string }> {
  if (!configure()) return { skip: "Push is not set up (VAPID keys missing)." };
  const { data, error } = await db
    .from("push_subscriptions")
    .select("id, endpoint, p256dh, auth")
    .eq("profile_id", profileId)
    .eq("kind", "web");
  if (error) return { error: error.message };
  if (!data?.length) return { skip: "No device is subscribed to push." };

  const payload = JSON.stringify({ title: n.title, body: n.body, link: n.link ?? "/" });
  let ok = 0;
  let lastError = "";
  for (const s of data) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload);
      ok++;
    } catch (e) {
      const status = (e as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
      else lastError = e instanceof Error ? e.message : String(e);
    }
  }
  return ok === 0 && lastError ? { error: lastError } : {};
}
