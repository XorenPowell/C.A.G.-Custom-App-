import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { createPaymentLink, updateOrderAmount } from "@/lib/square";

/** The deposit is this share of the customer's quote total. */
export const DEPOSIT_PERCENT = 50;

type Db = ReturnType<typeof createAdminClient>;
type Kind = "deposit" | "balance";

/** Remembers a failed link attempt (for the cron's back-off) and logs it. */
async function noteFailure(db: Db, jobId: string, kind: Kind, message: string) {
  console.error(`Square ${kind} link failed for job ${jobId}: ${message.slice(0, 400)}`);
  const { data } = await db.from("payment_link_attempts").select("attempts").eq("job_id", jobId).eq("kind", kind).maybeSingle();
  await db.from("payment_link_attempts").upsert({
    job_id: jobId,
    kind,
    attempts: (data?.attempts ?? 0) + 1,
    last_attempt_at: new Date().toISOString(),
    last_error: message.slice(0, 500),
  });
}

const clearFailures = (db: Db, jobId: string, kind: Kind) =>
  db.from("payment_link_attempts").delete().eq("job_id", jobId).eq("kind", kind);

const FAST_TRIES = 5;
const SLOW_EVERY_MINUTES = 15;
const MAX_TRIES = 48; // About 11 hours, then the customer's button or the dispatcher's takes over.

/** Every minute for the first tries, then every 15 minutes, then stop. */
async function retryDue(db: Db, jobId: string, kind: Kind): Promise<boolean> {
  const { data } = await db.from("payment_link_attempts").select("attempts, last_attempt_at").eq("job_id", jobId).eq("kind", kind).maybeSingle();
  if (!data) return true;
  if (data.attempts >= MAX_TRIES) return false;
  if (data.attempts < FAST_TRIES) return true;
  return Date.now() - new Date(data.last_attempt_at).getTime() >= SLOW_EVERY_MINUTES * 60_000;
}

async function buyerEmailOf(db: ReturnType<typeof createAdminClient>, profileId: string | null): Promise<string | null> {
  if (!profileId) return null;
  const { data } = await db.auth.admin.getUserById(profileId);
  return data.user?.email ?? null;
}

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
    const link = await createPaymentLink({
      jobId,
      kind: "deposit",
      name: `Deposit (${DEPOSIT_PERCENT}% of quote)`,
      cents,
      buyerEmail: await buyerEmailOf(db, job.customer_profile_id),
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

    await clearFailures(db, jobId, "deposit");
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
    const message = e instanceof Error ? e.message : String(e);
    await noteFailure(db, jobId, "deposit", message);
    return { error: message };
  }
}

/** After any step that can finish the quote-accepted + crew-full pair: makes the link if the job just reached Pending deposit. */
export async function ensureDepositLinkIfDue(jobId: string): Promise<void> {
  const db = createAdminClient();
  const { data } = await db.from("jobs").select("status").eq("id", jobId).maybeSingle();
  if (data?.status === "Pending deposit") await ensureDepositLink(jobId);
}

const BALANCE_REFRESH_MINUTES = 15;

/** Nothing left to collect when the crew finishes: the deposit covers the job, so it closes. Any excess is flagged for a refund. */
async function closeWithoutBalance(db: ReturnType<typeof createAdminClient>, jobId: string, rowId: string | undefined, cents: number) {
  if (rowId) await db.from("customer_payments").update({ status: "cancelled" }).eq("id", rowId);
  if (cents < 0) {
    await db
      .from("jobs")
      .update({
        follow_up_at: new Date().toISOString(),
        follow_up_note: `Deposit is $${(-cents / 100).toFixed(2)} more than the final total: refund the difference`,
      })
      .eq("id", jobId);
  }
  const { error } = await db.rpc("system_job_status", { p_job: jobId, p_action: "balance_paid" });
  return { error: error?.message ?? null };
}

/**
 * Keeps the balance's Square link in step with the hours logged so far. While
 * the crew works it makes the link (silently) and, at most every minAgeMinutes,
 * moves its amount. Once the whole crew has finished it does a final update and
 * sends the link to the customer once. Safe to call any time and twice.
 */
export async function syncBalanceLink(jobId: string, minAgeMinutes = 0): Promise<{ error: string | null }> {
  const db = createAdminClient();
  const { data: job } = await db.from("jobs").select("status, customer_profile_id").eq("id", jobId).maybeSingle();
  if (!job || (job.status !== "Working" && job.status !== "Pending balance")) return { error: null };
  const finishing = job.status === "Pending balance";

  const { data: row } = await db
    .from("customer_payments")
    .select("id, status, amount_invoiced, square_order_id, pay_url, link_updated_at, link_sent_at")
    .eq("job_id", jobId)
    .eq("payment_kind", "balance")
    .maybeSingle();

  if (row?.status === "paid") {
    // Paid before the crew finished: the webhook could not move the job then, so close it now.
    if (finishing) await db.rpc("system_job_status", { p_job: jobId, p_action: "balance_paid" });
    return { error: null };
  }
  if (!finishing && row?.link_updated_at && Date.now() - new Date(row.link_updated_at).getTime() < minAgeMinutes * 60_000) {
    return { error: null };
  }

  const { data: due, error: dueError } = await db.rpc("job_balance_due", { p_job: jobId });
  if (dueError) return { error: dueError.message };
  const cents = Math.round(Number(due ?? 0) * 100);
  if (cents <= 0) return finishing ? closeWithoutBalance(db, jobId, row?.id, cents) : { error: null };

  const now = new Date().toISOString();
  let url = row?.pay_url ?? null;
  if (!row) {
    const { data: claimed, error: claimError } = await db
      .from("customer_payments")
      .upsert(
        { job_id: jobId, payment_kind: "balance", status: "unpaid", amount_invoiced: cents / 100 },
        { onConflict: "job_id,payment_kind", ignoreDuplicates: true },
      )
      .select("id");
    if (claimError) return { error: claimError.message };
    if (!claimed?.length) return { error: null };
    const rowId = claimed[0].id;
    try {
      const link = await createPaymentLink({
        jobId,
        kind: "balance",
        name: "Balance",
        cents,
        buyerEmail: await buyerEmailOf(db, job.customer_profile_id),
      });
      const { error } = await db
        .from("customer_payments")
        .update({
          pay_url: link.url,
          square_payment_link_id: link.linkId,
          square_order_id: link.orderId,
          link_updated_at: now,
          last_synced_at: now,
        })
        .eq("id", rowId);
      if (error) throw new Error(error.message);
      url = link.url;
      await clearFailures(db, jobId, "balance");
    } catch (e) {
      await db.from("customer_payments").delete().eq("id", rowId);
      const message = e instanceof Error ? e.message : String(e);
      await noteFailure(db, jobId, "balance", message);
      return { error: message };
    }
  } else if (row.pay_url && row.square_order_id) {
    const changed = Math.round(Number(row.amount_invoiced ?? 0) * 100) !== cents;
    try {
      if (changed) await updateOrderAmount(row.square_order_id, cents);
    } catch (e) {
      return { error: e instanceof Error ? e.message : String(e) };
    }
    const { error } = await db
      .from("customer_payments")
      .update(changed ? { amount_invoiced: cents / 100, link_updated_at: now, last_synced_at: now } : { link_updated_at: now })
      .eq("id", row.id);
    if (error) return { error: error.message };
  } else {
    return { error: null }; // Being made by another call.
  }

  if (!finishing || !url || !job.customer_profile_id) return { error: null };
  // Send once: whoever sets link_sent_at first sends.
  const { data: sendClaim } = await db
    .from("customer_payments")
    .update({ link_sent_at: now })
    .eq("job_id", jobId)
    .eq("payment_kind", "balance")
    .is("link_sent_at", null)
    .select("id");
  if (!sendClaim?.length) return { error: null };
  const { data: title } = await db.rpc("job_title_text", { p_job: jobId });
  const { error: notifyError } = await db.rpc("notify", {
    p_profile: job.customer_profile_id,
    p_kind: "pay_link",
    p_title: `Balance due: ${title}`,
    p_body: `Pay your $${(cents / 100).toFixed(2)} balance.`,
    p_job: jobId,
    p_link: url,
  });
  if (notifyError) {
    await db.from("customer_payments").update({ link_sent_at: null }).eq("id", sendClaim[0].id);
    return { error: notifyError.message };
  }
  return { error: null };
}

/** Run every minute: moves each working job's balance link every 15 minutes, and finishes the ones awaiting payment. */
export async function refreshBalanceLinks(): Promise<number> {
  const db = createAdminClient();
  const { data } = await db.from("jobs").select("id").in("status", ["Working", "Pending balance"]).limit(50);
  const ids = (data ?? []).map((j) => j.id as string);
  const { data: have } = ids.length
    ? await db.from("customer_payments").select("job_id").eq("payment_kind", "balance").in("job_id", ids)
    : { data: [] };
  const hasRow = new Set((have ?? []).map((r) => r.job_id));
  for (const id of ids) {
    // No link yet: back off after failures instead of asking Square every minute.
    if (!hasRow.has(id) && !(await retryDue(db, id, "balance"))) continue;
    await syncBalanceLink(id, BALANCE_REFRESH_MINUTES);
  }
  return ids.length;
}

/**
 * Safety net, run every minute: every job in Pending deposit with no deposit row
 * (Square failed, or another path moved it there) gets another try, backing off
 * after repeated failures (see retryDue).
 */
export async function retryMissingDepositLinks(): Promise<number> {
  const db = createAdminClient();
  const { data } = await db.from("jobs").select("id").eq("status", "Pending deposit").limit(100);
  const ids = (data ?? []).map((r) => r.id as string);
  if (!ids.length) return 0;
  const { data: have } = await db.from("customer_payments").select("job_id").eq("payment_kind", "deposit").in("job_id", ids);
  const done = new Set((have ?? []).map((r) => r.job_id));
  let tried = 0;
  for (const id of ids.filter((x) => !done.has(x))) {
    if (!(await retryDue(db, id, "deposit"))) continue;
    await ensureDepositLink(id);
    tried++;
  }
  return tried;
}
