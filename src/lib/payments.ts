import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { createPaymentLink } from "@/lib/square";

/** The deposit is this share of the customer's quote total. */
export const DEPOSIT_PERCENT = 50;

/**
 * Makes the deposit's Square pay link for a job and sends it to the customer
 * (text, email and in-app, by their notification choices). Safe to call twice:
 * the first call claims the (job, deposit) row, so only one link is ever made.
 */
export async function ensureDepositLink(jobId: string): Promise<{ error: string | null }> {
  const db = createAdminClient();

  const { data: job } = await db
    .from("jobs")
    .select("customer_profile_id")
    .eq("id", jobId)
    .maybeSingle();
  if (!job) return { error: "That job does not exist." };

  const { data: total, error: totalError } = await db.rpc("job_quote_total", { p_job: jobId });
  if (totalError) return { error: totalError.message };
  const cents = Math.round(Number(total ?? 0) * DEPOSIT_PERCENT);
  if (cents <= 0) return { error: "The quote total is zero, so there is no deposit to ask for." };

  const { data: claimed, error: claimError } = await db
    .from("customer_payments")
    .upsert(
      { job_id: jobId, payment_kind: "deposit", status: "unpaid", amount_invoiced: cents / 100 },
      { onConflict: "job_id,payment_kind", ignoreDuplicates: true },
    )
    .select("id");
  if (claimError) return { error: claimError.message };
  if (!claimed?.length) return { error: null }; // Already made.
  const rowId = claimed[0].id;

  try {
    let buyerEmail: string | null = null;
    if (job.customer_profile_id) {
      const { data } = await db.auth.admin.getUserById(job.customer_profile_id);
      buyerEmail = data.user?.email ?? null;
    }
    const link = await createPaymentLink({
      jobId,
      kind: "deposit",
      name: `Deposit (${DEPOSIT_PERCENT}% of quote)`,
      cents,
      buyerEmail,
    });
    const { error } = await db
      .from("customer_payments")
      .update({
        pay_url: link.url,
        square_payment_link_id: link.linkId,
        square_order_id: link.orderId,
        last_synced_at: new Date().toISOString(),
      })
      .eq("id", rowId);
    if (error) throw new Error(error.message);

    if (job.customer_profile_id) {
      const { data: title } = await db.rpc("job_title_text", { p_job: jobId });
      await db.rpc("notify", {
        p_profile: job.customer_profile_id,
        p_kind: "pay_link",
        p_title: `Deposit due: ${title}`,
        p_body: `Pay your $${(cents / 100).toFixed(2)} deposit to book your job.`,
        p_job: jobId,
        p_link: link.url,
      });
    }
    return { error: null };
  } catch (e) {
    // Free the claim so a retry can make the link.
    await db.from("customer_payments").delete().eq("id", rowId);
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** After any step that can finish the quote-accepted + crew-full pair: makes the link if the job just reached Pending deposit. */
export async function ensureDepositLinkIfDue(jobId: string): Promise<void> {
  const db = createAdminClient();
  const { data } = await db.from("jobs").select("status").eq("id", jobId).maybeSingle();
  if (data?.status === "Pending deposit") await ensureDepositLink(jobId);
}

const RETRY_WINDOW_MINUTES = 15;

/**
 * Safety net, run every minute: jobs that reached Pending deposit in the last
 * few minutes with no deposit row (Square failed, or another path moved them)
 * get another try. After the window the dispatcher's "Make deposit link" button covers it.
 */
export async function retryMissingDepositLinks(): Promise<number> {
  const db = createAdminClient();
  const since = new Date(Date.now() - RETRY_WINDOW_MINUTES * 60_000).toISOString();
  const { data } = await db
    .from("job_changes")
    .select("job_id, jobs!inner(status)")
    .eq("field", "status")
    .eq("new_value", "Pending deposit")
    .eq("jobs.status", "Pending deposit")
    .gte("changed_at", since)
    .limit(20);
  const ids = [...new Set((data ?? []).map((r) => r.job_id as string))];
  if (!ids.length) return 0;
  const { data: have } = await db
    .from("customer_payments")
    .select("job_id")
    .eq("payment_kind", "deposit")
    .in("job_id", ids);
  const done = new Set((have ?? []).map((r) => r.job_id));
  const todo = ids.filter((id) => !done.has(id));
  for (const id of todo) await ensureDepositLink(id);
  return todo.length;
}
