"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { ensureDepositLink, ensureDepositLinkIfDue, syncBalanceLink } from "@/lib/payments";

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

  // Entering Pending deposit makes the deposit's pay link and sends it to the customer.
  const link = await (actionKey === "request_deposit"
    ? ensureDepositLink(jobId)
    : ensureDepositLinkIfDue(jobId).then(() => ({ error: null })));
  await syncBalanceLink(jobId);

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/");
  return { error: link.error && `Moved to Pending deposit, but the payment link failed: ${link.error}` };
}

/** Makes (or reuses) the deposit link for a job in Pending deposit, e.g. after a failed first try. */
export async function makeDepositLink(jobId: string): Promise<StatusResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) {
    return { error: "Only staff can do that." };
  }
  const supabase = await createClient();
  const { data: job } = await supabase.from("jobs").select("status").eq("id", jobId).maybeSingle();
  if (job?.status !== "Pending deposit") return { error: "This job is not waiting for a deposit." };
  const res = await ensureDepositLink(jobId);
  revalidatePath(`/jobs/${jobId}`);
  return res;
}

/** Makes (or updates) the balance link for a job that is working or waiting on its balance, and sends it once the crew has finished. */
export async function makeBalanceLink(jobId: string): Promise<StatusResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) {
    return { error: "Only staff can do that." };
  }
  const res = await syncBalanceLink(jobId);
  revalidatePath(`/jobs/${jobId}`);
  return res;
}

/**
 * A dispatcher opens a new request: it moves from Pending review to Being
 * reviewed. Called once when the job page opens. The database checks the move;
 * if the job has already moved on, nothing changes.
 */
export async function markJobBeingReviewed(jobId: string): Promise<StatusResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "dispatcher") {
    return { error: null };
  }

  const supabase = await createClient();
  const { data: current, error: readError } = await supabase
    .from("jobs")
    .select("status")
    .eq("id", jobId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (current?.status !== "Pending review") return { error: null };

  const { error } = await supabase.rpc("set_job_status", {
    p_job: jobId,
    p_action: "open_review",
    p_reason: null,
  });
  if (error) return { error: error.message };

  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/");
  return { error: null };
}

/** Carry on with a new time without waiting for every worker (migration 084). */
export async function resolveTimeChange(jobId: string): Promise<StatusResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) {
    return { error: "Only staff can do that." };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("resolve_time_change", { p_job: jobId });
  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/");
  return { error: null };
}

/**
 * Local Admin only: move a job back one step for a mistake (migration 095).
 * Also undoes the crew's matching slide, so their phones match the ticket.
 */
export async function stepBackJob(jobId: string, reason: string): Promise<StatusResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only the Local Admin can move a job back." };
  }
  if (reason.trim() === "") return { error: "Say why it is moving back." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("step_back_job", { p_job: jobId, p_reason: reason.trim() });
  if (error) return { error: error.message };
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/");
  revalidatePath("/w");
  revalidatePath(`/w/jobs/${jobId}`);
  return { error: null };
}
