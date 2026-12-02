import "server-only";
import { createClient } from "@/lib/supabase/server";

// The one list of job statuses lives in the job_statuses table (migration 062).
// Every screen that shows or filters by status reads it from here.

export type JobStatusRow = {
  code: string;
  staff_label: string;
  customer_label: string;
  sort_order: number;
  is_ending: boolean;
  is_closed: boolean;
};

export async function getJobStatuses(): Promise<JobStatusRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_statuses")
    .select("code, staff_label, customer_label, sort_order, is_ending, is_closed")
    .order("sort_order");
  if (error) throw new Error(`Could not read job statuses: ${error.message}`);
  return (data ?? []) as JobStatusRow[];
}

export type StatusMove = {
  action_key: string;
  from_status: string;
  to_status: string;
  who: string[];
  needs_reason: boolean;
  description: string;
  button_label: string;
};

/** Every allowed status move (migration 062). The job page shows the ones valid from the job's status. */
export async function getStatusMoves(): Promise<StatusMove[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("job_status_moves")
    .select("action_key, from_status, to_status, who, needs_reason, description, button_label");
  if (error) throw new Error(`Could not read status moves: ${error.message}`);
  return (data ?? []) as StatusMove[];
}
