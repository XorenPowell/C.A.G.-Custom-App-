import { createClient } from "@/lib/supabase/server";

export type HistoryVisibility = "staff" | "customer" | "worker" | "both";

/** One row of a job's history, as the caller is allowed to see it. */
export type JobHistoryRow = {
  id: string;
  changed_at: string;
  source: "job" | "stop" | "window" | "crew" | "status";
  field: string;
  old_value: string | null;
  new_value: string | null;
  note: string | null;
  note_at: string | null;
  visible_to: HistoryVisibility;
  /** Staff only; null for everyone else. */
  changed_by_name: string | null;
};

/**
 * What the signed-in person may see of a job's history. The database decides:
 * staff see everything, a customer or worker only what was shared with them.
 */
export async function getJobHistory(
  jobId: string,
): Promise<{ rows: JobHistoryRow[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("job_history_for_me", { p_job: jobId });
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as JobHistoryRow[], error: null };
}
