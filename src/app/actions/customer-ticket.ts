"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { geocodeAddress } from "@/lib/geocode";
import { fail, ok, type ActionResult } from "@/lib/persist";

export type RatingInput = { job_worker_id: string; stars: number; tags: string[]; comment: string };

/** The customer rates the crew on a Completed job. The database checks everything. */
export async function submitRating(jobId: string, ratings: RatingInput[], tip: number | null): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_job_rating", {
    p_job: jobId,
    p_ratings: ratings.filter((r) => r.stars > 0),
    p_tip: tip && tip > 0 ? tip : null,
  });
  if (error) return fail(error.message);
  revalidatePath(`/c/jobs/${jobId}`);
  return ok();
}

/** Staff set the payment link, due date and receipt link for a job. */
export async function savePaymentLink(
  jobId: string,
  link: string,
  due: string,
  receipt: string,
): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_job_payment", {
    p_job: jobId,
    p_link: link,
    p_due: due || null,
    p_receipt: receipt,
  });
  if (error) return fail(error.message);
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/c/jobs/${jobId}`);
  return ok();
}

export type AddressState = { error: string | null; ok?: string };

/** Adds a saved address for the signed-in customer. */
export async function addSavedAddress(_prev: AddressState, formData: FormData): Promise<AddressState> {
  const s = (k: string) => String(formData.get(k) ?? "").trim();
  const label = s("label");
  const line1 = s("line1");
  if (!label) return { error: "Give it a name, like Home or Mom's." };
  if (!line1) return { error: "Enter the street address." };
  const row = { label, line1, line2: s("line2") || null, city: s("city") || null, state: s("state") || null, zip: s("zip") || null };

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Sign in again, then try once more." };
  const point = await geocodeAddress([row.line1, row.city, row.state, row.zip].filter(Boolean).join(", "));
  const { error } = await supabase.from("customer_addresses").insert({
    ...row,
    profile_id: auth.user.id,
    lat: point?.latitude ?? null,
    lng: point?.longitude ?? null,
  });
  if (error) return { error: error.message };
  revalidatePath("/c/account/addresses");
  return { error: null, ok: "Saved." };
}

export async function deleteSavedAddress(formData: FormData): Promise<void> {
  const id = String(formData.get("id") ?? "");
  if (!id) return;
  const supabase = await createClient();
  await supabase.from("customer_addresses").delete().eq("id", id);
  revalidatePath("/c/account/addresses");
}
