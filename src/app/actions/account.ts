"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient, createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { geocodeAddress } from "@/lib/geocode";
import { LEGAL_KEYS, type LegalKey } from "@/lib/account";

export type FormState = { error: string | null; ok?: string };

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

export async function saveProfileBasics(_prev: FormState, formData: FormData): Promise<FormState> {
  const name = String(formData.get("full_name") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  if (!name) return { error: "Enter your name." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_profile", { p_full_name: name, p_phone: phone });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { error: null, ok: "Saved." };
}

export async function saveHomeAddress(_prev: FormState, formData: FormData): Promise<FormState> {
  const f = (k: string) => String(formData.get(k) ?? "").trim();
  const home = { line1: f("line1"), line2: f("line2"), city: f("city"), state: f("state"), zip: f("zip") };
  let lat: number | null = null;
  let lng: number | null = null;
  if (home.line1) {
    const point = await geocodeAddress(`${home.line1}, ${home.city} ${home.state} ${home.zip}`);
    if (point) {
      lat = point.latitude;
      lng = point.longitude;
    }
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("update_my_profile", { p_home: { ...home, lat, lng } });
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { error: null, ok: home.line1 && lat === null ? "Saved. We could not place it on the map yet." : "Saved." };
}

export async function changeEmail(_prev: FormState, formData: FormData): Promise<FormState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) return { error: "Enter a valid email address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ email });
  if (error) return { error: error.message };
  return { error: null, ok: "Check your new email for a link to confirm the change." };
}

/** Sets a new password (typed twice). With first=1 it also clears the first-sign-in flag. */
export async function changePassword(_prev: FormState, formData: FormData): Promise<FormState> {
  const password = String(formData.get("password") ?? "");
  const again = String(formData.get("again") ?? "");
  const first = formData.get("first") === "1";
  if (password.length < 8) return { error: "Use at least 8 characters." };
  if (password !== again) return { error: "The two passwords do not match." };
  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error) return { error: error.message };
  const { error: clearError } = await supabase.rpc("clear_must_change_password");
  if (clearError) return { error: clearError.message };
  revalidatePath("/", "layout");
  return { error: null, ok: first ? "first" : "Password changed." };
}

/**
 * Deletes the account. The RPC deactivates it and keeps the records; then the
 * service client soft-deletes the login so the profile (and every job that
 * points at it) stays. The session is ended too.
 */
export async function deleteMyAccount(_prev: FormState, formData: FormData): Promise<FormState> {
  if (String(formData.get("confirm") ?? "").trim() !== "DELETE") return { error: "Type DELETE to confirm." };
  const me = await getMyProfile();
  if (!me || me.status !== "active") return { error: "Sign in first." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_account_deletion");
  if (error) return { error: error.message };

  const admin = createAdminClient();
  const { error: authError } = await admin.auth.admin.deleteUser(me.id, true);
  if (authError) {
    return { error: `Your account is turned off, but the login was not removed: ${authError.message}. Tell support.` };
  }
  await supabase.auth.signOut();
  return { error: null, ok: "deleted" };
}

/** Contact support, report a problem or file a damage claim. Photos go in the claims bucket. */
export async function createSupportRequest(_prev: FormState, formData: FormData): Promise<FormState> {
  const me = await getMyProfile();
  if (!me || me.status !== "active") return { error: "Sign in first." };
  const kind = String(formData.get("kind") ?? "support");
  const message = String(formData.get("message") ?? "").trim();
  const jobId = String(formData.get("job_id") ?? "").trim() || null;
  if (!message) return { error: "Write a message first." };

  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (kind === "damage_claim" && files.length === 0) return { error: "Add at least one photo of the damage." };

  const supabase = await createClient();
  const paths: string[] = [];
  for (const file of files) {
    if (!file.type.startsWith("image/")) return { error: `${file.name} is not an image.` };
    if (file.size > MAX_PHOTO_BYTES) return { error: `${file.name} is larger than 10 MB.` };
    const safe = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const path = `${me.id}/${crypto.randomUUID()}-${safe}`;
    const { error: upErr } = await supabase.storage
      .from("claims")
      .upload(path, file, { contentType: file.type, upsert: false });
    if (upErr) return { error: upErr.message };
    paths.push(path);
  }

  const { error } = await supabase.rpc("create_support_request", {
    p_kind: kind,
    p_message: message,
    p_job: jobId,
    p_photos: paths,
  });
  if (error) return { error: error.message };
  revalidatePath("/support");
  return { error: null, ok: "Sent. We will answer here and tell you when we do." };
}

/** Staff reply and/or status change. */
export async function replySupport(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = String(formData.get("id") ?? "");
  const reply = String(formData.get("reply") ?? "").trim();
  const status = String(formData.get("status") ?? "") || null;
  const supabase = await createClient();
  const { error } = await supabase.rpc("reply_support_request", {
    p_id: id,
    p_reply: reply || null,
    p_status: status,
  });
  if (error) return { error: error.message };
  revalidatePath("/admin/support");
  return { error: null, ok: "Saved." };
}

export async function saveLegalPage(_prev: FormState, formData: FormData): Promise<FormState> {
  const key = String(formData.get("key") ?? "") as LegalKey;
  if (!LEGAL_KEYS.includes(key)) return { error: "Unknown page." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_legal_page", { p_key: key, p_body: String(formData.get("body") ?? "") });
  if (error) return { error: error.message };
  revalidatePath(`/${key}`);
  return { error: null, ok: "Saved." };
}
