"use client";

import { useActionState } from "react";
import { saveLegalPage, type FormState } from "@/app/actions/account";
import Button from "@/ui/Button";

export default function LegalEditor({ pageKey, body }: { pageKey: string; body: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveLegalPage, { error: null });
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="key" value={pageKey} />
      <p className="text-sm text-[var(--c-muted)]">
        Start a line with ## for a heading. A blank line starts a new paragraph.
      </p>
      <textarea name="body" defaultValue={body} rows={24} className="input min-h-96 font-mono text-sm" required />
      {state.error && (
        <p role="alert" className="text-sm text-[var(--c-danger)]">
          {state.error}
        </p>
      )}
      {state.ok && <p role="status" className="text-sm text-[var(--c-muted)]">{state.ok}</p>}
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
