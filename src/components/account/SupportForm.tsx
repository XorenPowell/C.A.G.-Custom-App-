"use client";

import { useActionState } from "react";
import { createSupportRequest, type FormState } from "@/app/actions/account";
import Button from "@/ui/Button";

const INIT: FormState = { error: null };

/**
 * One form for Contact support, Report a problem and Report damage.
 * Damage claims need at least one photo (checked here, in the action and in the database).
 */
export default function SupportForm({
  kind,
  jobId,
}: {
  kind: "support" | "problem" | "damage_claim";
  jobId?: string | null;
}) {
  const [state, action, pending] = useActionState(createSupportRequest, INIT);
  const damage = kind === "damage_claim";
  if (state.ok) {
    return (
      <p role="status" className="card card-pad text-[15px]">
        {state.ok}
      </p>
    );
  }
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="kind" value={kind} />
      {jobId && <input type="hidden" name="job_id" value={jobId} />}
      <div className="field !mb-0">
        <label className="label" htmlFor="support_message">
          {damage ? "What was damaged?" : kind === "problem" ? "What went wrong?" : "How can we help?"}
        </label>
        <textarea id="support_message" name="message" required rows={5} className="input min-h-32" />
      </div>
      <div className="field !mb-0">
        <label className="label" htmlFor="support_photos">
          {damage ? "Photos (at least one)" : "Photos (optional)"}
        </label>
        <input id="support_photos" name="photos" type="file" accept="image/*" multiple required={damage} className="text-sm" />
      </div>
      {state.error && (
        <p role="alert" className="rounded-[12px] bg-[var(--c-panel)] px-3 py-2 text-sm text-[var(--c-danger)]">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Sending…" : damage ? "Send claim" : "Send"}
      </Button>
    </form>
  );
}
