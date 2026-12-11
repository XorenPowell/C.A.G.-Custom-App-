"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

export type NotificationResult = { error: string | null };

export async function markNotificationRead(id: string): Promise<NotificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_notification_read", { p_id: id });
  return { error: error?.message ?? null };
}

export async function markAllNotificationsRead(): Promise<NotificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_all_notifications_read");
  if (error) return { error: error.message };
  revalidatePath("/notifications");
  revalidatePath("/c/notifications");
  revalidatePath("/w/notifications");
  return { error: null };
}

export async function setNotificationPref(
  kind: string,
  inApp: boolean,
  text: boolean,
  email: boolean,
  push = false,
): Promise<NotificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_notification_pref", {
    p_kind: kind,
    p_in_app: inApp,
    p_text: text,
    p_email: email,
    p_push: push,
  });
  return { error: error?.message ?? null };
}

export type PrefUpdate = { kind: string; in_app: boolean; send_text: boolean; send_email: boolean; send_push: boolean };

/** Saves several kinds at once (the master switches). */
export async function setNotificationPrefs(updates: PrefUpdate[]): Promise<NotificationResult> {
  for (const u of updates) {
    const res = await setNotificationPref(u.kind, u.in_app, u.send_text, u.send_email, u.send_push);
    if (res.error) return res;
  }
  return { error: null };
}

export async function savePushSubscription(
  endpoint: string,
  p256dh: string,
  auth: string,
  userAgent: string,
): Promise<NotificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: endpoint,
    p_p256dh: p256dh,
    p_auth: auth,
    p_user_agent: userAgent,
  });
  return { error: error?.message ?? null };
}

export async function deletePushSubscription(endpoint: string): Promise<NotificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_push_subscription", { p_endpoint: endpoint });
  return { error: error?.message ?? null };
}

/** Sends the signed-in user a test notice through their own channel choices. */
export async function sendTestNotification(): Promise<NotificationResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_test_notification");
  if (error) return { error: error.message };
  revalidatePath("/notifications");
  revalidatePath("/c/notifications");
  revalidatePath("/w/notifications");
  return { error: null };
}
