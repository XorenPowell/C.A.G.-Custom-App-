"use client";

import { useActionState } from "react";
import {
  checkEmail,
  confirmEmailSetup,
  requestEmailReset,
  signIn,
  type AuthState,
} from "@/app/actions/auth";
import Button from "@/ui/Button";

const START: AuthState = { error: null };

/** Email sign-in: email first, then a password, or (first time) a code and a new password. */
export default function LoginForm({ next }: { next: string }) {
  const [checkState, checkAction, checkPending] = useActionState(checkEmail, START);
  const [signInState, signInAction, signInPending] = useActionState(signIn, START);
  const [resetState, resetAction, resetPending] = useActionState(requestEmailReset, START);
  const [setupState, setupAction, setupPending] = useActionState(confirmEmailSetup, START);

  const email = setupState.email ?? resetState.email ?? checkState.email ?? "";
  let step: "email" | "password" | "code" = "email";
  if (checkState.setup || resetState.setup || setupState.setup) step = "code";
  else if (checkState.email && !checkState.error) step = "password";

  const error =
    [checkState, signInState, resetState, setupState].find((s) => s.error)?.error ?? null;

  return (
    <div className="login-card flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] font-extrabold leading-[1.2] tracking-[-0.42px] text-[var(--c-text)]">
          Sign in
        </h1>
        <p className="text-[15px] leading-snug text-[var(--c-muted)]">
          {step === "email" && "C.A.G. Dispatch · Call A Guy Chicago"}
          {step === "password" && email}
          {step === "code" &&
            `We emailed a code to ${email}. Enter it, then choose a password.`}
        </p>
      </div>

      {step === "email" && (
        <form action={checkAction} className="flex flex-col gap-3">
          <div className="field !mb-0">
            <label className="label" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              required
              defaultValue={checkState.email}
              className="input h-[52px]"
            />
          </div>
          <Submit pending={checkPending} label="Continue" />
        </form>
      )}

      {step === "password" && (
        <form action={signInAction} className="flex flex-col gap-3">
          <input type="hidden" name="next" value={next} />
          <input type="hidden" name="email" value={email} />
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
          <Submit pending={signInPending} label="Sign in" />
          <button
            type="submit"
            formNoValidate
            formAction={resetAction}
            className="link text-center text-[15px] font-semibold"
            disabled={resetPending}
          >
            {resetPending ? "Sending code…" : "Forgot password? Email me a code"}
          </button>
        </form>
      )}

      {step === "code" && (
        <form action={setupAction} className="flex flex-col gap-3">
          <input type="hidden" name="next" value={next} />
          <input type="hidden" name="email" value={email} />
          <div className="field !mb-0">
            <label className="label" htmlFor="code">
              Code
            </label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              required
              className="input h-[52px]"
            />
          </div>
          <div className="field !mb-0">
            <label className="label" htmlFor="new-password">
              Choose a password
            </label>
            <input
              id="new-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="input h-[52px]"
            />
          </div>
          <Submit pending={setupPending} label="Save password and sign in" />
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-[12px] bg-[var(--c-panel)] px-3 py-2 text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}

      <p className="text-center text-[15px] font-semibold">
        <a className="link" href="/login">
          Customer: sign in with phone number
        </a>
      </p>
    </div>
  );
}

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return (
    <Button type="submit" variant="primary" size="lg" className="w-full text-[17px]" disabled={pending}>
      {pending ? "Please wait…" : label}
    </Button>
  );
}
