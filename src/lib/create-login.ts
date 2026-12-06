import { randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/roles";

// The one place that creates a login. Accounts (Local Admin) and the roster's
// "Create worker account" both call it, so every account is made the same way.
//
//  * With a temporary password: the person signs in with it and must change it.
//  * Without one: the login gets a random password nobody knows and is marked
//    needs_setup. On first sign-in the person verifies their phone or email
//    with a code and chooses a password.
//
// Callers must already have checked that the caller is an active Local Admin.

export type NewLogin = {
  role: Role;
  fullName: string;
  email?: string | null; // already cleaned (see cleanEmail)
  phone?: string | null; // already E.164 (see toE164)
  tempPassword?: string | null;
  createdBy: string;
};

export type CreatedLogin = { userId: string } | { error: string };

export async function createLogin(input: NewLogin): Promise<CreatedLogin> {
  const { role, fullName, email, phone, tempPassword, createdBy } = input;
  if (!email && !phone) return { error: "A login needs an email or a phone number." };

  const admin = createAdminClient();

  // Refuse a phone or email that already belongs to a login, whatever its role.
  if (email) {
    const { data, error } = await admin.rpc("login_state", { p_phone: null, p_email: email });
    if (error) return { error: error.message };
    if (data !== "none") return { error: `A login already uses ${email}. It was not changed.` };
  }
  if (phone) {
    const { data, error } = await admin.rpc("login_state", { p_phone: phone, p_email: null });
    if (error) return { error: error.message };
    if (data !== "none") return { error: "A login already uses this phone number. It was not changed." };
  }

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    ...(email ? { email, email_confirm: true } : {}),
    ...(phone ? { phone, phone_confirm: true } : {}),
    password: tempPassword || randomBytes(24).toString("base64url"),
  });
  if (createError || !created.user) return { error: createError?.message ?? "Could not create the login." };
  const userId = created.user.id;

  async function undo(message: string): Promise<CreatedLogin> {
    await admin.auth.admin.deleteUser(userId);
    return { error: `The login was not created: ${message}` };
  }

  // Upsert, not insert: the sign-up trigger already made a customer profile.
  const { error: profileError } = await admin.from("profiles").upsert(
    {
      id: userId,
      role,
      status: "active",
      full_name: fullName,
      email: email ?? null,
      phone: phone ?? null,
      must_change_password: !!tempPassword,
      needs_setup: !tempPassword,
      created_by: createdBy,
    },
    { onConflict: "id" },
  );
  if (profileError) return undo(profileError.message);

  if (role !== "customer") {
    const { error: detailsError } = await admin.from("customer_details").delete().eq("profile_id", userId);
    if (detailsError) return undo(detailsError.message);
  }

  return { userId };
}

/**
 * The roster entry's POC email and phone are its login's contacts. This puts
 * them on the login and its profile when they differ. A blank contact leaves
 * the login's as is. If another login already uses one, nothing changes and
 * an error comes back. Callers must already have checked for a Local Admin.
 */
export async function mirrorLoginContacts(
  profileId: string,
  contact: { email?: string | null; phone?: string | null },
): Promise<{ error: string | null }> {
  const admin = createAdminClient();
  const { data, error: readError } = await admin.auth.admin.getUserById(profileId);
  if (readError || !data?.user) return { error: readError?.message ?? "Login not found." };
  const user = data.user;
  const last10 = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "").slice(-10);

  const attrs: { email?: string; email_confirm?: boolean; phone?: string; phone_confirm?: boolean } = {};
  const profilePatch: { email?: string; phone?: string } = {};

  if (contact.email && contact.email !== (user.email ?? "").toLowerCase()) {
    const { data: state } = await admin.rpc("login_state", { p_phone: null, p_email: contact.email });
    if (state !== "none") return { error: `Another login already uses ${contact.email}.` };
    Object.assign(attrs, { email: contact.email, email_confirm: true });
    profilePatch.email = contact.email;
  }
  if (contact.phone && last10(contact.phone) !== last10(user.phone)) {
    const { data: state } = await admin.rpc("login_state", { p_phone: contact.phone, p_email: null });
    if (state !== "none") return { error: "Another login already uses that phone number." };
    Object.assign(attrs, { phone: contact.phone, phone_confirm: true });
    profilePatch.phone = contact.phone;
  }
  if (!attrs.email && !attrs.phone) return { error: null };

  const { error: updateError } = await admin.auth.admin.updateUserById(profileId, attrs);
  if (updateError) return { error: updateError.message };
  const { error: profileError } = await admin.from("profiles").update(profilePatch).eq("id", profileId);
  return { error: profileError?.message ?? null };
}
