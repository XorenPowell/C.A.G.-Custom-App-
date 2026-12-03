"use client";

import { useActionState } from "react";
import { replySupport, type FormState } from "@/app/actions/account";
import Button from "@/ui/Button";

export default function SupportReplyForm({ id, status, reply }: { id: string; status: string; reply: string | null }) {
  const [state, action, pending] = useActionState<FormState, FormData>(replySupport, { error: null });
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <textarea name="reply" rows={3} defaultValue={reply ?? ""} placeholder="Your reply" className="input min-h-20" />
      <div className="flex gap-2">
        <select name="status" defaultValue={status} className="input h-11 flex-1" aria-label="Status">
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>
        </select>
        <Button type="submit" variant="primary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
      {state.error && <p role="alert" className="text-sm text-[var(--c-danger)]">{state.error}</p>}
      {state.ok && <p role="status" className="text-sm text-[var(--c-muted)]">{state.ok}</p>}
    </form>
  );
}
