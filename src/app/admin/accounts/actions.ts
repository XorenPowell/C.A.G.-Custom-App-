"use server";

import { revalidatePath } from "next/cache";
import { createAdminClient } from "@/lib/supabase/server";
import { getMyProfile, type MyProfile } from "@/lib/profile";
import type { Role } from "@/lib/roles";
import { cleanEmail, toE164 } from "@/lib/contact";
import { createLogin, mirrorLoginContacts } from "@/lib/create-login";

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

/**
 * Creates a login (email and/or phone). With a temporary password the person
 * must change it at first sign-in; with none, they verify their email or phone
 * by code and choose their own. Uses the shared createLogin.
 */
export async function createAccount(_prev: ActionResult, formData: FormData): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };

  const rawEmail = String(formData.get("email") ?? "").trim();
  const rawPhone = String(formData.get("phone") ?? "").trim();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const role = String(formData.get("role") ?? "");
  const password = String(formData.get("password") ?? "");

  const email = cleanEmail(rawEmail);
  const phone = toE164(rawPhone);
  if (rawEmail && !email) return { error: "Enter a valid email address." };
  if (rawPhone && !phone) return { error: "Enter a 10-digit phone number." };
  if (!email && !phone) return { error: "Enter an email or a phone number." };
  if (!fullName) return { error: "Enter the person's name." };
  if (!ROLES.includes(role as Role)) return { error: "Pick a role." };
  if (password && password.length < 8) return { error: "The temporary password needs at least 8 characters." };

  const res = await createLogin({
    role: role as Role,
    fullName,
    email,
    phone,
    tempPassword: password || null,
    createdBy: guard.me.id,
  });
  if ("error" in res) return { error: res.error };

  revalidatePath("/admin/accounts");
  const who = email ?? rawPhone;
  return {
    error: null,
    ok: password
      ? `Created ${who} as ${role}. They sign in with the temporary password.`
      : `Created ${who} as ${role}. They sign in with ${email ? "that email" : "that phone"}, verify it by code, and choose a password.`,
  };
}

/** Changes the phone and/or email an account signs in with. A blank field is left as it is. */
export async function changeLoginContacts(profileId: string, rawPhone: string, rawEmail: string): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };
  const phone = rawPhone.trim() ? toE164(rawPhone) : null;
  const email = rawEmail.trim() ? cleanEmail(rawEmail) : null;
  if (rawPhone.trim() && !phone) return { error: "Enter a 10-digit phone number." };
  if (rawEmail.trim() && !email) return { error: "Enter a valid email address." };
  const { error } = await mirrorLoginContacts(profileId, { phone, email });
  if (error) return { error };
  revalidatePath("/admin/accounts");
  return { error: null, ok: "Saved." };
}

const last10 = (raw: string | null | undefined) => (raw ?? "").replace(/\D/g, "").slice(-10);

/**
 * "Link data": connects an account to the records that belong to it. What that
 * means depends on the role.
 *  - worker: finds the roster entry whose POC phone or email matches the login
 *    and links it (entities.profile_id). Their jobs follow, because a worker
 *    sees the jobs their roster entry is crewing.
 *  - customer: links past jobs that use the account's verified phone or email.
 *  - dispatcher / local admin: they see everything already, so nothing to link.
 */
export async function linkAccountData(profileId: string): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };

  const admin = createAdminClient();
  const { data: profile, error: readError } = await admin
    .from("profiles")
    .select("id, role, email, phone")
    .eq("id", profileId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (!profile) return { error: "Account not found." };

  if (profile.role === "customer") {
    const { data, error } = await admin.rpc("link_verified_jobs", { p_user: profileId });
    if (error) return { error: error.message };
    const n = Number(data ?? 0);
    revalidatePath("/admin/accounts");
    return {
      error: null,
      ok: n > 0 ? `Linked ${n} job${n === 1 ? "" : "s"} to this customer.` : "No new jobs to link. Jobs match on this account's verified phone or email.",
    };
  }

  if (profile.role !== "worker") {
    return { error: null, ok: "Nothing to link: this role already sees what it needs." };
  }

  // Worker: the roster entry may already be linked.
  const { data: mine, error: mineError } = await admin
    .from("entities")
    .select("id, entity_name")
    .eq("profile_id", profileId)
    .maybeSingle();
  if (mineError) return { error: mineError.message };

  let entity = mine;
  let justLinked = false;
  if (!entity) {
    const { data: authUser } = await admin.auth.admin.getUserById(profileId);
    const email = (profile.email ?? authUser?.user?.email ?? "").trim().toLowerCase();
    const phone = last10(profile.phone ?? authUser?.user?.phone);
    if (!email && phone.length !== 10) return { error: "This account has no email or phone to match a roster entry with." };

    const { data: open, error: openError } = await admin
      .from("entities")
      .select("id, entity_name, poc_phone, poc_email")
      .is("profile_id", null);
    if (openError) return { error: openError.message };
    const matches = (open ?? []).filter(
      (e) =>
        (email && (e.poc_email ?? "").trim().toLowerCase() === email) ||
        (phone.length === 10 && last10(e.poc_phone) === phone),
    );
    if (matches.length === 0) {
      return { error: "No unlinked roster entry has this email or phone as its POC. Add it on the roster entry (Edit), then try again." };
    }
    if (matches.length > 1) {
      return { error: `${matches.length} roster entries match (${matches.map((m) => m.entity_name).join(", ")}). Fix the duplicates first.` };
    }
    const { error: linkError } = await admin.from("entities").update({ profile_id: profileId }).eq("id", matches[0].id);
    if (linkError) return { error: linkError.message };
    entity = matches[0];
    justLinked = true;
  }

  const { count } = await admin
    .from("job_workers")
    .select("id", { count: "exact", head: true })
    .eq("entity_id", entity.id);
  revalidatePath("/admin/accounts");
  revalidatePath(`/roster/${entity.id}`);
  const jobs = count ?? 0;
  return {
    error: null,
    ok: `${justLinked ? "Linked to" : "Already linked to"} roster entry ${entity.entity_name}. They see its ${jobs} job assignment${jobs === 1 ? "" : "s"}.`,
  };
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
    .select("email, phone, role")
    .eq("id", profileId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (!target) return { error: "Account not found." };

  const ident = (target.email ?? target.phone ?? "").toLowerCase();
  if (!ident || (typedEmail ?? "").trim().toLowerCase() !== ident) {
    return { error: "What you typed does not match this account's email or phone." };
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
  return { error: null, ok: `Deleted ${target.email ?? target.phone ?? "the account"}.` };
}
