"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { DEVICE_COOKIE, FLASH_COOKIE } from "@/lib/device";

export type AuthState = {
  error: string | null;
  email?: string;
  /** A login a Local Admin made with no password: a code was emailed; they set a password with it. */
  setup?: boolean;
};

/** Step 1 of staff sign-in: ask the database what this email needs next. */
export async function checkEmail(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email.includes("@")) return { error: "Enter your email address." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("login_state", { p_phone: null, p_email: email });
  if (error) return { error: error.message };
  if (data === "none") return { error: "No account uses that email. Ask a Local Admin to create one.", email };
  if (data === "setup") {
    const { error: sendError } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false },
    });
    if (sendError) return { error: sendError.message, email };
    return { error: null, email, setup: true };
  }
  return { error: null, email };
}

/** First sign-in (or forgotten password): check the emailed code, then save the new password. */
export async function confirmEmailSetup(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const code = String(formData.get("code") ?? "").replace(/\D/g, "");
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/");
  if (code.length < 6) return { error: "Enter the code from the email.", email, setup: true };
  if (password.length < 8) return { error: "Use at least 8 characters for the password.", email, setup: true };

  const supabase = await createClient();
  const { error: verifyError } = await supabase.auth.verifyOtp({ email, token: code, type: "email" });
  if (verifyError) return { error: verifyError.message, email, setup: true };
  const { error: updateError } = await supabase.auth.updateUser({ password });
  if (updateError) return { error: updateError.message, email, setup: true };

  const { error: setupError } = await supabase.rpc("finish_account_setup");
  if (setupError) console.error("finish_account_setup failed:", setupError.message);
  const { error: linkError } = await supabase.rpc("link_my_jobs");
  if (linkError) console.error("link_my_jobs failed:", linkError.message);

  revalidatePath("/", "layout");
  redirect(next.startsWith("/") ? next : "/");
}

/** Forgotten password: email a code to an account that exists. */
export async function requestEmailReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("login_state", { p_phone: null, p_email: email });
  if (error) return { error: error.message, email };
  if (data === "none") return { error: "No account uses that email.", email };
  const { error: sendError } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
  if (sendError) return { error: sendError.message, email };
  return { error: null, email, setup: true };
}

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/");

  if (!email || !password) return { error: "Email and password are required.", email };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message, email };

  // Requests sent from this device as a guest now belong to this account.
  // A failed claim must not stop the sign-in. The requests stay on the device
  // and can be claimed next time, and the next page shows a warning through a
  // short-lived cookie (read in the root layout).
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
  redirect(next.startsWith("/") ? next : "/");
}

export async function signOut() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/login");
}
