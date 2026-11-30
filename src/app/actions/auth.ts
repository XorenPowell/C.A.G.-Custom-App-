"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { DEVICE_COOKIE, FLASH_COOKIE } from "@/lib/device";

export type AuthState = { error: string | null };

export async function signIn(_prev: AuthState, formData: FormData): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const next = String(formData.get("next") ?? "/");

  if (!email || !password) return { error: "Email and password are required." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: error.message };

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
