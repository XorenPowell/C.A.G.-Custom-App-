"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// Saves a dispatch zone. The shape and the overlap check are done in the
// database (save_zone, migration 056), which also refuses anyone who is not a
// Local Admin. This action only passes the four points on.

export type ZoneResult = { error: string | null; ok?: string };

export async function saveZone(
  bookId: string,
  label: string,
  points: { lat: number; lng: number }[],
): Promise<ZoneResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can draw zones." };
  }
  if (points.length !== 4) return { error: "A zone needs exactly four points." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_zone", {
    p_book: bookId,
    p_label: label,
    p_points: points,
  });
  if (error) return { error: error.message };

  revalidatePath("/admin/zones");
  return { error: null, ok: `Saved zone ${label.trim()}.` };
}

/** Deletes a zone. Local Admin only (checked in the database). */
export async function deleteZone(zoneId: string): Promise<ZoneResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can delete zones." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("delete_zone", { p_zone: zoneId });
  if (error) return { error: error.message };

  revalidatePath("/admin/zones");
  return { error: null, ok: "Zone deleted." };
}

/** Moves a zone to another dispatcher. Refuses when that dispatcher already has a zone. */
export async function reassignZone(zoneId: string, bookId: string): Promise<ZoneResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can move zones." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("reassign_zone", { p_zone: zoneId, p_book: bookId });
  if (error) return { error: error.message };

  revalidatePath("/admin/zones");
  return { error: null, ok: "Zone moved to the new dispatcher." };
}
