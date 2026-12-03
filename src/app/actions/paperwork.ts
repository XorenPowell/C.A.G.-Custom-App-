"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// Paperwork for signature. The Local Admin sends a PDF to an account; the
// account signs it by typing its full name. Errors are returned as the
// database's own message so nothing is hidden.

const MAX_BYTES = 10 * 1024 * 1024;

export type PaperworkResult = { error: string | null };

function refreshTasks(requestId?: string) {
  if (requestId) revalidatePath(`/paperwork/${requestId}`);
  revalidatePath("/admin/paperwork");
  // The account pages show the task list and the signed list.
  revalidatePath("/c");
  revalidatePath("/w");
  revalidatePath("/");
}

export async function sendPaperwork(formData: FormData): Promise<PaperworkResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only the Local Admin can send paperwork." };
  }

  const profileId = String(formData.get("profile_id") ?? "").trim();
  const title = String(formData.get("title") ?? "").trim();
  const file = formData.get("file");

  if (!profileId) return { error: "Choose who to send it to." };
  if (!title) return { error: "Type a title for the document." };
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a PDF file." };
  if (file.type !== "application/pdf") return { error: `${file.name} is not a PDF.` };
  if (file.size > MAX_BYTES) return { error: `${file.name} is larger than 10 MB.` };

  const supabase = await createClient();

  // Only accounts other than the Local Admin can be sent paperwork.
  const { data: target, error: targetError } = await supabase
    .from("profiles")
    .select("id, role, status")
    .eq("id", profileId)
    .maybeSingle();
  if (targetError) return { error: targetError.message };
  if (!target || target.status !== "active" || target.role === "local_admin") {
    return { error: "Choose an active account to send it to." };
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const path = `${profileId}/${crypto.randomUUID()}-${safeName}`;

  const { error: uploadError } = await supabase.storage
    .from("paperwork")
    .upload(path, file, { contentType: "application/pdf", upsert: false });
  if (uploadError) return { error: uploadError.message };

  const { error: rowError } = await supabase.from("paperwork_requests").insert({
    profile_id: profileId,
    title,
    storage_path: path,
    sent_by: me.id,
  });
  if (rowError) {
    // Do not leave an orphan file behind. If the cleanup fails, say so too.
    const { error: removeError } = await supabase.storage.from("paperwork").remove([path]);
    const cleanup = removeError ? ` The file was not removed: ${removeError.message}` : "";
    return { error: `${rowError.message}${cleanup}` };
  }

  refreshTasks();
  return { error: null };
}

export async function signPaperwork(requestId: string, signedName: string): Promise<PaperworkResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active") return { error: "Sign in to sign this document." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("sign_paperwork", {
    p_request: requestId,
    p_signed_name: signedName,
  });
  if (error) return { error: error.message };

  refreshTasks(requestId);
  return { error: null };
}
