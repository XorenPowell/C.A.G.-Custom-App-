"use client";

import { useActionState, useState } from "react";
import SmsOptIn from "@/components/SmsOptIn";
import { saveSmsConsent, type SmsFormState } from "@/app/actions/sms-consent";

/** The opt-in box: unchecked unless already agreed, saved with the exact words shown. */
export default function SmsConsentForm({ optedIn, text }: { optedIn: boolean; text: string }) {
  const [state, action, pending] = useActionState<SmsFormState, FormData>(saveSmsConsent, {});
  const [checked, setChecked] = useState(optedIn);

  return (
    <form action={action} className="flex flex-col gap-4">
      <div className="rounded-xl border border-[var(--c-border)] p-4">
        <SmsOptIn name="agree" title="Yes, send me automated text messages" text={text} checked={checked} onChange={setChecked} />
      </div>
      <button type="submit" className="btn btn-primary min-h-12 w-full" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </button>
      {state.error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-[var(--c-muted)]">
          {checked ? "Saved. You will get text messages." : "Saved. We will not send you automated text messages."}
        </p>
      )}
    </form>
  );
}
