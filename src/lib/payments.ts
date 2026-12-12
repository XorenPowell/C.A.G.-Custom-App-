import "server-only";
import { createAdminClient } from "@/lib/supabase/server";
import { createPaymentLink, getOrderPayments, updateOrderAmount, type SquarePayment } from "@/lib/square";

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

/** Moves an unpaid deposit link to the quote's new deposit and notifies the customer. */
async function repriceDeposit(
  db: Db,
  jobId: string,
  profileId: string | null,
  link: { id: string; orderId: string; url: string },
  cents: number,
): Promise<{ error: string | null }> {
  try {
    await updateOrderAmount(link.orderId, cents);
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
  const now = new Date().toISOString();
  const { error } = await db
    .from("customer_payments")
    .update({ amount_invoiced: cents / 100, link_updated_at: now, last_synced_at: now })
    .eq("id", link.id)
    .eq("status", "unpaid");
  if (error) return { error: error.message };
  if (profileId) {
    const { data: title } = await db.rpc("job_title_text", { p_job: jobId });
    await db.rpc("notify", {
      p_profile: profileId,
      p_kind: "pay_link",
      p_title: `Deposit changed: ${title}`,
      p_body: `Your deposit is now $${(cents / 100).toFixed(2)}.`,
      p_job: jobId,
      p_link: link.url,
    });
  }
  return { error: null };
}

/**
 * Makes the deposit's Square pay link for a job and notifies the customer (by
 * their notification choices). Safe to call twice: the first call claims the
 * (job, deposit) row, so only one link is ever made. An unpaid link is re-priced
 * when the quote's deposit has changed; a paid one is never touched.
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

  const { data: row } = await db
    .from("customer_payments")
    .select("id, status, amount_invoiced, square_order_id, pay_url")
    .eq("job_id", jobId)
    .eq("payment_kind", "deposit")
    .maybeSingle();
  if (row) {
    // Paid, or its link is still being made by another call.
    if (row.status !== "unpaid" || !row.square_order_id || !row.pay_url) return { error: null };
    if (Math.round(Number(row.amount_invoiced ?? 0) * 100) === cents) return { error: null };
    return repriceDeposit(
      db,
      jobId,
      job.customer_profile_id,
      { id: row.id, orderId: row.square_order_id, url: row.pay_url },
      cents,
    );
  }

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

/**
 * After any step that can finish the quote-accepted + crew-full pair: makes the
 * link if the job just reached Pending deposit. A deposit already paid on a
 * link made while the job was Quoted books the job instead.
 */
export async function ensureDepositLinkIfDue(jobId: string): Promise<void> {
  const db = createAdminClient();
  const { data } = await db.from("jobs").select("status").eq("id", jobId).maybeSingle();
  if (data?.status !== "Pending deposit") return;
  const { data: deposit } = await db
    .from("customer_payments")
    .select("status")
    .eq("job_id", jobId)
    .eq("payment_kind", "deposit")
    .maybeSingle();
  if (deposit?.status === "paid") await db.rpc("system_job_status", { p_job: jobId, p_action: "deposit_paid" });
  else await ensureDepositLink(jobId);
}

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
 * Makes the balance's Square link once the whole crew has finished (Pending
 * balance), keeps its amount in step with the hours, and sends it to the
 * customer once. A job already paid in full is closed. Safe to call any time and twice.
 */
export async function syncBalanceLink(jobId: string): Promise<{ error: string | null }> {
  const db = createAdminClient();
  const { data: job } = await db.from("jobs").select("status, customer_profile_id").eq("id", jobId).maybeSingle();
  if (job?.status !== "Pending balance") return { error: null };

  const { data: row } = await db
    .from("customer_payments")
    .select("id, status, amount_invoiced, square_order_id, pay_url")
    .eq("job_id", jobId)
    .eq("payment_kind", "balance")
    .maybeSingle();

  if (row?.status === "paid") {
    // Paid before the crew finished: the webhook could not move the job then, so close it now.
    await db.rpc("system_job_status", { p_job: jobId, p_action: "balance_paid" });
    return { error: null };
  }

  const { data: due, error: dueError } = await db.rpc("job_balance_due", { p_job: jobId });
  if (dueError) return { error: dueError.message };
  const cents = Math.round(Number(due ?? 0) * 100);
  if (cents <= 0) return closeWithoutBalance(db, jobId, row?.id, cents);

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

  if (!url || !job.customer_profile_id) return { error: null };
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

/** Run every minute: makes and sends the balance link for each job awaiting its balance. */
export async function refreshBalanceLinks(): Promise<number> {
  const db = createAdminClient();
  const { data } = await db.from("jobs").select("id").eq("status", "Pending balance").limit(50);
  const ids = (data ?? []).map((j) => j.id as string);
  const { data: have } = ids.length
    ? await db.from("customer_payments").select("job_id").eq("payment_kind", "balance").in("job_id", ids)
    : { data: [] };
  const hasRow = new Set((have ?? []).map((r) => r.job_id));
  for (const id of ids) {
    // No link yet: back off after failures instead of asking Square every minute.
    if (!hasRow.has(id) && !(await retryDue(db, id, "balance"))) continue;
    await syncBalanceLink(id);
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

/**
 * A completed Square payment marks its link's row paid (the payment carries no
 * metadata, so it is found by order id) and moves the job on: a deposit books
 * it, a balance completes it. Every step is safe to repeat. Used by the webhook
 * and by reconcileSquarePayments.
 */
export async function recordSquarePayment(db: Db, payment?: SquarePayment) {
  if (payment?.status !== "COMPLETED" || !payment.order_id) return;
  const { data: row, error } = await db
    .from("customer_payments")
    .select("id, job_id, payment_kind")
    .eq("square_order_id", payment.order_id)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (!row) return;

  const { error: updateError } = await db
    .from("customer_payments")
    .update({
      status: "paid",
      amount_paid: (payment.amount_money?.amount ?? 0) / 100,
      tip: (payment.tip_money?.amount ?? 0) / 100,
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", row.id);
  if (updateError) throw new Error(updateError.message);

  const { error: syncError } = await db.rpc("sync_job_paid_total", { p_job: row.job_id });
  if (syncError) throw new Error(syncError.message);

  // system_job_status does nothing unless the job is at the action's starting status, so a
  // deposit paid on a stale link after a price change is recorded but does not book the job.
  const action = row.payment_kind === "deposit" ? "deposit_paid" : row.payment_kind === "balance" ? "balance_paid" : null;
  if (action) {
    const { error: moveError } = await db.rpc("system_job_status", { p_job: row.job_id, p_action: action });
    if (moveError) throw new Error(moveError.message);
  }
}

const RECONCILE_MAX = 20;

/**
 * Polling fallback for a missed webhook, run every minute: asks Square about
 * unpaid links made in the last 30 days (oldest-checked first; every minute for
 * the first hour of a link's life, then every 15 minutes) and applies any
 * completed payment through recordSquarePayment.
 */
export async function reconcileSquarePayments(): Promise<number> {
  const db = createAdminClient();
  const now = Date.now();
  const { data, error } = await db
    .from("customer_payments")
    .select("square_order_id, set_at, last_checked_at")
    .not("payment_kind", "is", null)
    .in("status", ["unpaid", "partly_paid"])
    .not("square_order_id", "is", null)
    .gte("set_at", new Date(now - 30 * 86_400_000).toISOString())
    .order("last_checked_at", { ascending: true, nullsFirst: true })
    .limit(100);
  if (error) {
    console.error("Square reconcile query failed:", error.message);
    return 0;
  }
  const due = (data ?? [])
    .filter((r) => {
      if (!r.last_checked_at || now - new Date(r.set_at).getTime() < 3_600_000) return true;
      return now - new Date(r.last_checked_at).getTime() >= SLOW_EVERY_MINUTES * 60_000;
    })
    .slice(0, RECONCILE_MAX);
  let applied = 0;
  for (const r of due) {
    const orderId = r.square_order_id as string;
    try {
      const done = (await getOrderPayments(orderId)).find((p) => p.status === "COMPLETED");
      if (done) {
        await recordSquarePayment(db, { ...done, order_id: done.order_id ?? orderId });
        applied++;
      }
    } catch (e) {
      console.error(`Square reconcile failed for order ${orderId}:`, e instanceof Error ? e.message : e);
    }
    await db.from("customer_payments").update({ last_checked_at: new Date().toISOString() }).eq("square_order_id", orderId);
  }
  return applied;
}
