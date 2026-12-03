"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

/** A worker's answer to a new time (migration 084). A "no" says what time works. */
export async function answerTimeChange(
  jobId: string,
  yes: boolean,
  alt: string,
): Promise<{ error: string | null }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("answer_time_change", {
    p_job: jobId,
    p_yes: yes,
    p_alt: yes ? null : alt.trim() === "" ? null : alt.trim(),
  });
  if (error) return { error: error.message };
  revalidatePath(`/w/jobs/${jobId}`);
  revalidatePath("/w");
  return { error: null };
}
