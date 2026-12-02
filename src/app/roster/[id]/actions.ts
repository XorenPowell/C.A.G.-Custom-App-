"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// Local Admin: give a roster entry (a worker or a crew) a login.
//
// The login is the entry's POC phone. The worker signs in on the phone
// screen and sets their own password with "Forgot password" (a texted code),
// so nobody has to pass a password around. The entry's jobs are already on
// it, so the worker sees them as soon as the login is linked.

export type WorkerAccountResult = { error: string | null; ok?: string };

function e164(raw: string | null): string | null {
  const digits = (raw ?? "").replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

export async function createWorkerAccount(entityId: string): Promise<WorkerAccountResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can create worker accounts." };
  }

  const admin = createAdminClient();
  const { data: entity, error: readError } = await admin
    .from("entities")
    .select("id, entity_name, poc_name, poc_phone, profile_id")
    .eq("id", entityId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (!entity) return { error: "Roster entry not found." };
  if (entity.profile_id) return { error: "This roster entry already has a login." };

  const phone = e164(entity.poc_phone);
  if (!phone) return { error: "Add a 10-digit POC phone to this roster entry first (Edit)." };

  const { data: taken, error: takenError } = await admin.rpc("phone_has_account", { p_phone: phone });
  if (takenError) return { error: takenError.message };
  if (taken === true) {
    return {
      error:
        "A login already uses this POC phone (for example as a customer). It was not changed. Ask Claude to link that login to this roster entry.",
    };
  }

  // A random password nobody knows; the worker sets their own by texted code.
  const { data: created, error: createError } = await admin.auth.admin.createUser({
    phone,
    phone_confirm: true,
    password: randomBytes(24).toString("base64url"),
  });
  if (createError || !created.user) return { error: createError?.message ?? "Could not create the login." };
  const userId = created.user.id;

  async function undo(message: string): Promise<WorkerAccountResult> {
    await admin.auth.admin.deleteUser(userId);
    return { error: `The login was not created: ${message}` };
  }

  // The sign-up trigger made a customer profile; make it the worker's.
  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: userId,
      role: "worker",
      status: "active",
      full_name: entity.poc_name || entity.entity_name,
      phone,
      created_by: me.id,
    },
    { onConflict: "id" },
  );
  if (profileError) return undo(profileError.message);

  const { error: detailsError } = await admin.from("customer_details").delete().eq("profile_id", userId);
  if (detailsError) return undo(detailsError.message);

  const { error: linkError } = await admin.from("entities").update({ profile_id: userId }).eq("id", entityId);
  if (linkError) return undo(linkError.message);

  revalidatePath(`/roster/${entityId}`);
  return {
    error: null,
    ok: `Login created for ${entity.entity_name}. They sign in with the POC phone and tap Forgot password to set a password by text.`,
  };
}
