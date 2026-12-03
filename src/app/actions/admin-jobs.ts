"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// The Local Admin sends a job to a dispatcher's book, or moves it to another
// one. Unassigned requests (no zone matched) and assigned jobs use the same
// action. The database policy (jobs_book_all) also lets only a Local Admin
// change a job's book to one they do not own.

export type ReassignResult = { error: string | null };

export async function reassignJob(jobId: string, bookId: string): Promise<ReassignResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can move a job to another dispatcher." };
  }
  if (!bookId) return { error: "Choose a dispatcher first." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .update({ book_id: bookId })
    .eq("id", jobId)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) {
    return { error: "That job was not found, so nothing was moved." };
  }

  revalidatePath("/jobs");
  revalidatePath("/admin");
  revalidatePath("/");
  return { error: null };
}
