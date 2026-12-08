"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// The Local Admin's dispatch settings: the offer clocks (migration 075) and
// each dispatcher's commission % (migration 076). The database checks the
// role again and the limits.

export type DispatchResult = { error: string | null; message?: string };

async function localAdminOnly(): Promise<string | null> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") return "Only the Local Admin can change this.";
  return null;
}

export async function saveOfferTiming(input: {
  open: number;
  accept: number;
  holdDefault: number;
  holdMax: number;
}): Promise<DispatchResult> {
  const denied = await localAdminOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_offer_timing", {
    p_open: Math.round(input.open),
    p_accept: Math.round(input.accept),
    p_hold_default: Math.round(input.holdDefault),
    p_hold_max: Math.round(input.holdMax),
  });
  if (error) return { error: error.message };
  revalidatePath("/admin/dispatch");
  return { error: null, message: "Saved." };
}

/** percent: a number, or "" for the company default. */
export async function saveBookCommission(bookId: string, percent: string): Promise<DispatchResult> {
  const denied = await localAdminOnly();
  if (denied) return { error: denied };
  const value = percent.trim() === "" ? null : Number(percent);
  if (value !== null && !Number.isFinite(value)) return { error: "Type a number, or leave it empty for the default." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_book_commission", { p_book: bookId, p_percent: value });
  if (error) return { error: error.message };
  revalidatePath("/admin/dispatch");
  return { error: null, message: `Saved. ${data ?? 0} open job${data === 1 ? "" : "s"} updated.` };
}

/** One reminder text rule (migration 094). Exactly one of minutes / at is set: minutes before start, or a local "HH:MM" time. */
export async function saveReminderRule(input: {
  key: string;
  enabled: boolean;
  minutes: number | null;
  at: string | null;
}): Promise<DispatchResult> {
  const denied = await localAdminOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_reminder_rule", {
    p_key: input.key,
    p_enabled: input.enabled,
    p_minutes: input.minutes === null ? null : Math.round(input.minutes),
    p_at: input.at,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin/dispatch");
  return { error: null, message: "Saved." };
}

/** The be-online minimum (minutes before arrival). Seats start here; dispatchers may only raise it. */
export async function saveOnlineLeadMin(minutes: number): Promise<DispatchResult> {
  const denied = await localAdminOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_online_lead_min", { p_minutes: Math.round(minutes) });
  if (error) return { error: error.message };
  revalidatePath("/admin/dispatch");
  return { error: null, message: "Saved." };
}
