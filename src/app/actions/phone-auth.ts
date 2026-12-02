"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { homeFor } from "@/lib/roles";
import { DEVICE_COOKIE, FLASH_COOKIE } from "@/lib/device";

// Phone-first sign-in for customers. The screen asks for a phone number, then
// either a password (existing account) or a new password and a code texted to
// the phone (new account). Verifying the phone links the customer's jobs.

export type PhoneStep = { error: string | null; phone?: string; exists?: boolean; sent?: boolean };

/** US numbers only for now: 10 digits, or 1 followed by 10 digits. Returns E.164 or null. */
function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 10) return `+1${digits}`;
  if (digits.length === 11 && digits.startsWith("1")) return `+${digits}`;
  return null;
}

/** Step 1: is this phone already an account? */
export async function checkPhone(_prev: PhoneStep, formData: FormData): Promise<PhoneStep> {
  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  if (!phone) return { error: "Enter a 10-digit phone number." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("phone_has_account", { p_phone: phone });
  if (error) return { error: error.message };
  return { error: null, phone, exists: data === true };
}

/** Existing account: sign in with the password. */
export async function signInWithPhone(_prev: PhoneStep, formData: FormData): Promise<PhoneStep> {
  const phone = String(formData.get("phone") ?? "");
  const password = String(formData.get("password") ?? "");
  if (!phone || !password) return { error: "Enter your password.", phone, exists: true };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ phone, password });
  if (error) return { error: error.message, phone, exists: true };

  await afterSignIn();
  await routeAfterSignIn();
  return { error: null };
}

/** New account, step 1: save the password and text a code to the phone. */
export async function createPhoneAccount(_prev: PhoneStep, formData: FormData): Promise<PhoneStep> {
  const phone = String(formData.get("phone") ?? "");
  const password = String(formData.get("password") ?? "");
  if (password.length < 8) {
    return { error: "Use at least 8 characters for the password.", phone, exists: false };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signUp({ phone, password });
  if (error) return { error: error.message, phone, exists: false };
  return { error: null, phone, exists: false, sent: true };
}

/** New account, step 2: check the code texted to the phone. */
export async function verifyPhoneCode(_prev: PhoneStep, formData: FormData): Promise<PhoneStep> {
  const phone = String(formData.get("phone") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  if (code.length !== 6) return { error: "Enter the 6-digit code.", phone, exists: false, sent: true };

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ phone, token: code, type: "sms" });
  if (error) return { error: error.message, phone, exists: false, sent: true };

  // Verifying the phone links the jobs that already use it.
  const { error: linkError } = await supabase.rpc("link_my_jobs");
  if (linkError) console.error("link_my_jobs failed:", linkError.message);

  await afterSignIn();
  await routeAfterSignIn();
  return { error: null };
}

/** Forgot password, step 1: text a code to a phone that already has an account. */
export async function requestPhoneReset(_prev: PhoneStep, formData: FormData): Promise<PhoneStep> {
  const phone = normalizePhone(String(formData.get("phone") ?? ""));
  if (!phone) return { error: "Enter the phone number on your account." };

  const supabase = await createClient();
  const { data: exists, error: lookupError } = await supabase.rpc("phone_has_account", { p_phone: phone });
  if (lookupError) return { error: lookupError.message };
  if (exists !== true) return { error: "No account uses that phone number." };

  // shouldCreateUser: false, so this only ever texts an existing account.
  const { error } = await supabase.auth.signInWithOtp({
    phone,
    options: { shouldCreateUser: false },
  });
  if (error) return { error: error.message, phone };
  return { error: null, phone, sent: true };
}

/** Forgot password, step 2: check the code, then save the new password. */
export async function confirmPhoneReset(_prev: PhoneStep, formData: FormData): Promise<PhoneStep> {
  const phone = String(formData.get("phone") ?? "");
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  const password = String(formData.get("password") ?? "");
  if (code.length !== 6) return { error: "Enter the 6-digit code.", phone, sent: true };
  if (password.length < 8) {
    return { error: "Use at least 8 characters for the new password.", phone, sent: true };
  }

  const supabase = await createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({ phone, token: code, type: "sms" });
  if (verifyError) return { error: verifyError.message, phone, sent: true };

  const { error: updateError } = await supabase.auth.updateUser({ password });
  if (updateError) return { error: updateError.message, phone, sent: true };

  await afterSignIn();
  await routeAfterSignIn();
  return { error: null };
}

/** Requests sent from this device as a guest now belong to this account. */
async function afterSignIn() {
  const supabase = await createClient();
  const jar = await cookies();
  const token = jar.get(DEVICE_COOKIE)?.value ?? null;
  if (token) {
    const { error: claimError } = await supabase.rpc("claim_guest_requests", { p_token: token });
    if (claimError) {
      console.error("claim_guest_requests failed:", claimError.message);
      jar.set(FLASH_COOKIE, "claim_failed", {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        maxAge: 30,
      });
    }
  }
  revalidatePath("/", "layout");
}

async function routeAfterSignIn() {
  const me = await getMyProfile();
  redirect(me ? homeFor(me.role) : "/");
}
