import "server-only";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { changeResetsQuote } from "@/lib/types";

type Db = Awaited<ReturnType<typeof createClient>>;

/** The job's quote total in cents. job_quote_total is service role only, so it is read with the admin client. */
export async function quoteCentsOf(jobId: string): Promise<{ cents: number; error: string | null }> {
  const { data, error } = await createAdminClient().rpc("job_quote_total", { p_job: jobId });
  if (error) return { cents: 0, error: error.message };
  return { cents: Math.round(Number(data ?? 0) * 100), error: null };
}

/**
 * Call after a change that may have moved the quote. If the quote total differs
 * from totalBeforeCents and the job is one where the customer accepted but has
 * not paid a deposit, the job goes back to Quoted so they accept again.
 */
export async function resetQuoteIfPriceChanged(
  db: Db,
  jobId: string,
  totalBeforeCents: number,
): Promise<{ error: string | null }> {
  const { data: job, error: readError } = await db.from("jobs").select("status").eq("id", jobId).maybeSingle();
  if (readError) return { error: readError.message };
  if (!changeResetsQuote(job?.status)) return { error: null };

  const { cents, error } = await quoteCentsOf(jobId);
  if (error) return { error };
  if (cents === totalBeforeCents) return { error: null };

  const { error: resetError } = await db.rpc("quote_price_changed", { p_job: jobId });
  return { error: resetError?.message ?? null };
}
