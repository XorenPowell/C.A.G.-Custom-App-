"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ensureDepositLinkIfDue } from "@/lib/payments";
import { getMyProfile } from "@/lib/profile";
import { quoteCentsOf, resetQuoteIfPriceChanged } from "@/lib/quote-change";
import type { JobWorker } from "@/lib/types";

// Staff change who is on a job. Every change goes through a database function
// (migration 067), which checks access, the seat count and the status.

export type CrewResult = { error: string | null };

async function staffOnly(): Promise<string | null> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) {
    return "Only staff can change the crew.";
  }
  return null;
}

function refresh(jobId: string) {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/");
}

/** Hand pick: puts the worker in a seat and returns the filled seat with its fees. */
export async function assignWorker(
  jobId: string,
  entityId: string,
  /** The seat to fill; null = the first open one. */
  intoSeat: string | null = null,
): Promise<{ error: string | null; seat: JobWorker | null }> {
  const denied = await staffOnly();
  if (denied) return { error: denied, seat: null };

  const supabase = await createClient();
  const { data: seatId, error } = await supabase.rpc("assign_worker", {
    p_job: jobId,
    p_entity: entityId,
    p_seat: intoSeat,
  });
  if (error) return { error: error.message, seat: null };

  const { data: seat, error: readError } = await supabase
    .from("job_workers")
    .select("*, job_worker_fees(*)")
    .eq("id", seatId as string)
    .single();
  if (readError) return { error: readError.message, seat: null };

  await ensureDepositLinkIfDue(jobId);
  refresh(jobId);
  return { error: null, seat: seat as JobWorker };
}

export async function removeWorker(jobId: string, jobWorkerId: string, reason = ""): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_worker_with_reason", {
    p_job_worker: jobWorkerId,
    p_reason: reason.trim() === "" ? null : reason.trim(),
  });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

/** Adds an open seat, starting like the last one (migration 078). */
export async function addSeat(jobId: string): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const before = await quoteCentsOf(jobId);
  if (before.error) return { error: before.error };
  const { error } = await supabase.rpc("add_seat", { p_job: jobId });
  if (error) return { error: error.message };
  const reset = await resetQuoteIfPriceChanged(supabase, jobId, before.cents);
  refresh(jobId);
  return reset;
}

/** Deletes an open seat. */
export async function deleteSeat(jobId: string, seatId: string): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const before = await quoteCentsOf(jobId);
  if (before.error) return { error: before.error };
  const { error } = await supabase.rpc("delete_seat", { p_seat: seatId });
  if (error) return { error: error.message };
  const reset = await resetQuoteIfPriceChanged(supabase, jobId, before.cents);
  refresh(jobId);
  return reset;
}

/** Saves the offer list in order, then starts offering it one worker at a time. */
export async function startOffers(jobId: string, entityIds: string[]): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };
  if (entityIds.length === 0) return { error: "Add at least one worker to the offer list." };

  const supabase = await createClient();
  const { error: listError } = await supabase.rpc("set_offer_list", {
    p_job: jobId,
    p_entities: entityIds,
  });
  if (listError) return { error: listError.message };

  const { error } = await supabase.rpc("release_to_cascade", { p_job: jobId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

/** Passes the current offer to the next worker on the list. */
export async function skipOffer(jobId: string): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("advance_cascade", { p_job: jobId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

export async function sendToOpenBoard(jobId: string): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };

  const supabase = await createClient();
  const { error } = await supabase.rpc("send_to_open_board", { p_job: jobId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

/** Leader, point of contact and be-online lead for one seat (migration 084). */
export async function setSeatDetails(
  jobId: string,
  seatId: string,
  leader: boolean,
  poc: boolean,
  leadMinutes: number | null,
): Promise<CrewResult> {
  const denied = await staffOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_seat_details", {
    p_seat: seatId,
    p_leader: leader,
    p_poc: poc,
    p_lead: leadMinutes,
  });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}
