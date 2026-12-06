"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { cleanEmail, toE164 } from "@/lib/contact";
import { createLogin } from "@/lib/create-login";

// Local Admin: give a roster entry (a worker or a crew) a login.
//
// The login is the entry's POC phone and/or POC email, made by the shared
// createLogin. Nobody passes a password around: on first sign-in the worker
// enters the phone or email, gets a code, and chooses their own password.
// The entry's jobs are already on it, so the worker sees them as soon as the
// login is linked.

export type WorkerAccountResult = { error: string | null; ok?: string };

export async function createWorkerAccount(entityId: string): Promise<WorkerAccountResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can create worker accounts." };
  }

  const admin = createAdminClient();
  const { data: entity, error: readError } = await admin
    .from("entities")
    .select("id, entity_name, poc_name, poc_phone, poc_email, profile_id")
    .eq("id", entityId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (!entity) return { error: "Roster entry not found." };
  if (entity.profile_id) return { error: "This roster entry already has a login." };

  const phone = toE164(entity.poc_phone);
  const email = cleanEmail(entity.poc_email);
  if (!phone && !email) {
    return { error: "Add a 10-digit POC phone or a POC email to this roster entry first (Edit)." };
  }

  const res = await createLogin({
    role: "worker",
    fullName: entity.poc_name || entity.entity_name,
    email,
    phone,
    createdBy: me.id,
  });
  if ("error" in res) return { error: res.error };

  const { error: linkError } = await admin.from("entities").update({ profile_id: res.userId }).eq("id", entityId);
  if (linkError) {
    await admin.auth.admin.deleteUser(res.userId);
    return { error: `The login was not created: ${linkError.message}` };
  }

  revalidatePath(`/roster/${entityId}`);
  const how = [phone ? "POC phone" : null, email ? "POC email" : null].filter(Boolean).join(" or ");
  return {
    error: null,
    ok: `Login created for ${entity.entity_name}. They sign in with the ${how}, verify it with a code, and choose a password.`,
  };
}
