"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { signPaperwork } from "@/app/actions/paperwork";

/** Types the full name and signs. The server records the name and the time. */
export default function SignForm({ requestId }: { requestId: string }) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function sign() {
    setError(null);
    startTransition(async () => {
      const result = await signPaperwork(requestId, name);
      if (result.error) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        sign();
      }}
    >
      <div className="field">
        <label className="label" htmlFor="signed_name">Full name (signs this document)</label>
        <input
          id="signed_name"
          name="signed_name"
          required
          className="input"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">{error}</p>
      ) : null}
      <button type="submit" className="btn btn-primary w-full" disabled={pending}>
        {pending ? "Signing..." : "Sign"}
      </button>
    </form>
  );
}
