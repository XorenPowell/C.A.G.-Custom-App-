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
