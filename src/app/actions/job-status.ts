"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// Moves a job to its next status. The database checks the move, the role and
// the reason (set_job_status, migration 062). This only passes them on.

export type StatusResult = { error: string | null };

export async function setJobStatus(
  jobId: string,
  actionKey: string,
  reason: string,
): Promise<StatusResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) {
    return { error: "Only staff can change a job's status." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_job_status", {
    p_job: jobId,
    p_action: actionKey,
    p_reason: reason.trim() === "" ? null : reason.trim(),
  });
  if (error) return { error: error.message };

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/");
  return { error: null };
}
