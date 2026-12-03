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
