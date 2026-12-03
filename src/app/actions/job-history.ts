"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/persist";
import type { HistoryVisibility } from "@/lib/job-history";

const VISIBILITY = ["staff", "customer", "worker", "both"];

/** Adds a note to one change, and chooses who may see it. Staff only (the database checks). */
export async function annotateJobChange(
  changeId: string,
  note: string,
  visibleTo: HistoryVisibility,
): Promise<ActionResult> {
  if (!VISIBILITY.includes(visibleTo)) return fail("Pick who can see this note.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("annotate_job_change", {
    p_change: changeId,
    p_note: note,
    p_visible_to: visibleTo,
  });
  if (error) return fail(error.message);
  revalidatePath("/jobs/[id]", "page");
  return ok();
}

/** A note on the job with no field change behind it. */
export async function addJobNote(
  jobId: string,
  note: string,
  visibleTo: HistoryVisibility,
): Promise<ActionResult> {
  if (!note.trim()) return fail("Write the note first.");
  if (!VISIBILITY.includes(visibleTo)) return fail("Pick who can see this note.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("add_job_note", {
    p_job: jobId,
    p_note: note,
    p_visible_to: visibleTo,
  });
  if (error) return fail(error.message);
  revalidatePath("/jobs/[id]", "page");
  return ok(typeof data === "string" ? data : undefined);
}

/** The customer asks to adjust a quote that is waiting for them. */
export async function requestQuoteChange(jobId: string, message: string): Promise<ActionResult> {
  if (!message.trim()) return fail("Tell us what you would like changed.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_quote_change", {
    p_job: jobId,
    p_message: message,
  });
  if (error) return fail(error.message);
  revalidatePath("/", "layout");
  return ok();
}
