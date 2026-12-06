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
