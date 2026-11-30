"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getMyProfile, type MyProfile } from "@/lib/profile";
import type { Role } from "@/lib/roles";

// Server actions for the Accounts screen. Only an active Local Admin can call
// any of them. They use the service-role client, so the check here is the
// gate; RLS on profiles also allows only a Local Admin to write.

export type ActionResult = { error: string | null; ok?: string };

const ROLES: Role[] = ["customer", "worker", "dispatcher", "local_admin"];
const STATUSES = ["active", "deactivated"] as const;

/** The caller if they are an active Local Admin; otherwise an error message. */
async function localAdminOrError(): Promise<{ me: MyProfile } | { error: string }> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can manage accounts." };
  }
  return { me };
}

/** Creates a login with a temporary password and its profile row. */
export async function createAccount(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };

  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const role = String(formData.get("role") ?? "");
  const password = String(formData.get("password") ?? "");

  if (!email.includes("@")) return { error: "Enter a valid email address." };
  if (!fullName) return { error: "Enter the person's name." };
  if (!ROLES.includes(role as Role)) return { error: "Pick a role." };
  if (password.length < 8) return { error: "The temporary password needs at least 8 characters." };

  const admin = createAdminClient();
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error || !data.user) return { error: error?.message ?? "Could not create the login." };

  // Upsert, not insert: a sign-up trigger may already have made a profile row.
  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: data.user.id,
      role,
      status: "active",
      full_name: fullName,
      email,
      must_change_password: true,
      created_by: guard.me.id,
    },
    { onConflict: "id" },
  );
  if (profileError) {
    // Roll back the login so a retry does not hit "already exists".
    await admin.auth.admin.deleteUser(data.user.id);
    return { error: `Login was not created: ${profileError.message}` };
  }

  revalidatePath("/admin/accounts");
  return { error: null, ok: `Created ${email} as ${role}.` };
}

/** Changes an account's role. A Local Admin cannot remove their own admin role. */
export async function setRole(profileId: string, role: string): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };
  if (!ROLES.includes(role as Role)) return { error: "Unknown role." };
  if (profileId === guard.me.id && role !== "local_admin") {
    return { error: "You cannot remove your own Local Admin role." };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ role }).eq("id", profileId);
  if (error) return { error: error.message };

  revalidatePath("/admin/accounts");
  return { error: null, ok: `Role set to ${role}.` };
}

/** Deactivates or reactivates an account. A Local Admin cannot deactivate themself. */
export async function setStatus(profileId: string, status: string): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };
  if (!STATUSES.includes(status as (typeof STATUSES)[number])) return { error: "Unknown status." };
  if (profileId === guard.me.id && status === "deactivated") {
    return { error: "You cannot deactivate your own account." };
  }

  const admin = createAdminClient();
  const { error } = await admin.from("profiles").update({ status }).eq("id", profileId);
  if (error) return { error: error.message };

  revalidatePath("/admin/accounts");
  return { error: null, ok: status === "active" ? "Account reactivated." : "Account deactivated." };
}

/**
 * Permanently deletes a login. The profile row goes with it (cascade), along
 * with that person's signed agreements, customer details, push tokens and
 * module grants. Jobs and worker records stay; they only lose the link to
 * the login. The caller must type the account's email to confirm.
 */
export async function deleteAccount(profileId: string, typedEmail: string): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };
  if (profileId === guard.me.id) {
    return { error: "You cannot delete your own account." };
  }

  const admin = createAdminClient();
  const { data: target, error: readError } = await admin
    .from("profiles")
    .select("email, role")
    .eq("id", profileId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (!target) return { error: "Account not found." };

  if ((typedEmail ?? "").trim().toLowerCase() !== (target.email ?? "").toLowerCase()) {
    return { error: "The email you typed does not match this account." };
  }

  if (target.role === "local_admin") {
    const { count, error: countError } = await admin
      .from("profiles")
      .select("id", { count: "exact", head: true })
      .eq("role", "local_admin")
      .eq("status", "active");
    if (countError) return { error: countError.message };
    if ((count ?? 0) <= 1) {
      return { error: "This is the only active Local Admin. Make another Local Admin first." };
    }
  }

  const { error } = await admin.auth.admin.deleteUser(profileId);
  if (error) return { error: error.message };

  revalidatePath("/admin/accounts");
  return { error: null, ok: `Deleted ${target.email ?? "the account"}.` };
}
