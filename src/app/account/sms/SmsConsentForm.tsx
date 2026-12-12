"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveSmsConsent, type SmsFormState } from "@/app/actions/sms-consent";

/** The opt-in box: unchecked unless already agreed, saved with the exact words shown. */
export default function SmsConsentForm({ optedIn, text }: { optedIn: boolean; text: string }) {
  const [state, action, pending] = useActionState<SmsFormState, FormData>(saveSmsConsent, {});
  const [checked, setChecked] = useState(optedIn);
  const body = text.replace(" See our Terms and Privacy Policy.", "");

  return (
    <form action={action} className="flex flex-col gap-4">
      <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-[var(--c-border)] p-4">
        <input
          type="checkbox"
          name="agree"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
          className="mt-0.5 h-6 w-6 flex-none accent-[var(--c-brand)]"
        />
        <span className="text-sm leading-relaxed text-[var(--c-muted)]">
          <strong className="mb-1 block text-[15px] text-[var(--c-text)]">Yes, send me automated text messages</strong>
          {body} See our{" "}
          <Link href="/terms#text-messages" className="font-semibold text-[var(--c-text)] underline">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy#text-messages" className="font-semibold text-[var(--c-text)] underline">
            Privacy Policy
          </Link>
          .
        </span>
      </label>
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
