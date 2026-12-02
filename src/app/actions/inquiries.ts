"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// The Local Admin sends an unassigned website request to a dispatcher's book.
// Only a Local Admin may do it, and only while the request has no book yet.
// The database policy (jobs_book_all) also allows this for a Local Admin only.

export type AssignResult = { error: string | null };

export async function assignInquiry(jobId: string, bookId: string): Promise<AssignResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can assign a request." };
  }
  if (!bookId) return { error: "Choose a dispatcher first." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("jobs")
    .update({ book_id: bookId })
    .eq("id", jobId)
    .is("book_id", null)
    .select("id");
  if (error) return { error: error.message };
  if (!data || data.length === 0) {
    return { error: "That request was already assigned. Refresh the page." };
  }

  revalidatePath("/");
  return { error: null };
}
