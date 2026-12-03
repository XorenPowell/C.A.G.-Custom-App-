"use client";

import { useActionState } from "react";
import { signIn, type AuthState } from "@/app/actions/auth";
import Button from "@/ui/Button";

export default function LoginForm({ next }: { next: string }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(signIn, {
    error: null,
  });

  return (
    <form action={action} className="login-card flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] font-extrabold leading-[1.2] tracking-[-0.42px] text-[var(--c-text)]">
          Sign in
        </h1>
        <p className="text-[15px] leading-snug text-[var(--c-muted)]">C.A.G. Dispatch · Call A Guy Chicago</p>
      </div>

      <input type="hidden" name="next" value={next} />

      <div className="field !mb-0">
        <label className="label" htmlFor="email">
          Email
        </label>
        <input id="email" name="email" type="email" autoComplete="username" required className="input h-[52px]" />
      </div>

      <div className="field !mb-0">
        <label className="label" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="input h-[52px]"
        />
      </div>

      {state.error && (
        <p role="alert" className="rounded-[12px] bg-[var(--c-panel)] px-3 py-2 text-sm text-[var(--c-danger)]">
          {state.error}
        </p>
      )}

      <Button type="submit" variant="primary" size="lg" className="w-full text-[17px]" disabled={pending}>
        {pending ? "Signing in…" : "Sign in"}
      </Button>

      <p className="text-center text-[15px] font-semibold">
        <a className="link" href="/login">
          Customer: sign in with phone number
        </a>
      </p>
    </form>
  );
}
