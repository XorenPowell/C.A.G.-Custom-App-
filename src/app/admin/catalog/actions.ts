"use server";

import { revalidatePath } from "next/cache";
import { getMyProfile } from "@/lib/profile";
import { syncCatalog } from "@/lib/square";

export type SyncResult = { error: string | null; ok?: string };

export async function syncCatalogNow(): Promise<SyncResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can sync the catalog." };
  }
  if (!process.env.SQUARE_ACCESS_TOKEN) {
    return { error: "Square is not connected yet. Add SQUARE_ACCESS_TOKEN to the server settings, then try again." };
  }
  try {
    const n = await syncCatalog();
    revalidatePath("/admin/catalog");
    return { error: null, ok: `Synced ${n} ${n === 1 ? "variation" : "variations"}.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The sync failed." };
  }
}
