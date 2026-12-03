"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// The signed-in person clears their own alerts (migration 074 checks it is theirs).

export type AlertResult = { error: string | null };

async function signedIn(): Promise<string | null> {
  const me = await getMyProfile();
  if (!me || me.status !== "active") return "Sign in first.";
  return null;
}

export async function markAlertRead(alertId: string): Promise<AlertResult> {
  const denied = await signedIn();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_alert_read", { p_alert: alertId });
  if (error) return { error: error.message };
  revalidatePath("/");
  revalidatePath("/admin");
  return { error: null };
}

export async function markAllAlertsRead(): Promise<AlertResult> {
  const denied = await signedIn();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_all_alerts_read");
  if (error) return { error: error.message };
  revalidatePath("/");
  revalidatePath("/admin");
  return { error: null };
}
