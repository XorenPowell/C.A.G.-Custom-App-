"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { SMS_CONSENT_VERSION, smsConsentTextFor } from "@/lib/sms-consent";
import { SMS_OPT_IN_CONFIRMATION, sendSms } from "@/lib/twilio";

export type SmsFormState = { error?: string; saved?: boolean };

/** Turns automated texts on or off for the signed-in account, recording the exact words shown. */
export async function saveSmsConsent(_prev: SmsFormState, formData: FormData): Promise<SmsFormState> {
  const me = await getMyProfile();
  if (!me) return { error: "Sign in first." };
  const agree = formData.get("agree") === "on";
  const supabase = await createClient();
  const { data: before } = await supabase
    .rpc("my_sms_consent")
    .maybeSingle<{ opted_in: boolean; phone: string | null }>();
  const { error } = await supabase.rpc("set_my_sms_consent", {
    p_agree: agree,
    p_text: smsConsentTextFor(me.role),
    p_version: SMS_CONSENT_VERSION,
  });
  if (error) return { error: error.message };
  // Turning texts on sends one confirmation (carriers expect it). A failed send
  // never undoes the opt-in.
  if (agree && !before?.opted_in && before?.phone) {
    const sent = await sendSms(before.phone, SMS_OPT_IN_CONFIRMATION).catch((e) => ({ error: String(e) }));
    if ("error" in sent) console.error("opt-in confirmation text failed:", sent.error);
  }
  revalidatePath("/account/sms");
  return { saved: true };
}
