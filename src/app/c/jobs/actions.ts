"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ensureDepositLinkIfDue } from "@/lib/payments";

// Saves the first name a customer types when a linked job has none.
export async function saveFirstName(formData: FormData) {
  const name = String(formData.get("first_name") ?? "").trim();
  if (!name) redirect("/c/jobs?error=" + encodeURIComponent("Enter your first name."));

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_first_name", { p_name: name });
  if (error) redirect("/c/jobs?error=" + encodeURIComponent(error.message));

  revalidatePath("/c/jobs");
  redirect("/c/jobs");
}

// The customer accepts a quote. The database checks the job is theirs and is
// Quoted, and asks for a signature when the customer agreement is not signed yet.
export async function acceptQuote(formData: FormData) {
  const jobId = String(formData.get("job_id") ?? "");
  const signedName = String(formData.get("signed_name") ?? "").trim();
  // Accepting from a job's own page returns there; anything else goes to the list.
  const rt = String(formData.get("return_to") ?? "");
  const back = /^\/c\/jobs\/[0-9a-f-]{36}$/i.test(rt) ? rt : "/c/jobs";

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login?next=" + back);

  const { data, error } = await supabase.rpc("accept_quote", {
    p_job: jobId,
    p_signed_name: signedName || null,
  });
  if (error) redirect(back + "?error=" + encodeURIComponent(error.message));
  if (data === "agreement_required") {
    redirect(
      back + "?error=" +
        encodeURIComponent("Type your full name to sign the customer agreement, then accept."),
    );
  }

  // The crew may already be full: the database then moves on to Pending deposit.
  await ensureDepositLinkIfDue(jobId);

  revalidatePath("/c/jobs");
  revalidatePath(back);
  redirect(back);
}
