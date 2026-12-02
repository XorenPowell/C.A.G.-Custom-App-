"use client";

import { useActionState } from "react";
import {
  checkPhone,
  confirmPhoneReset,
  createPhoneAccount,
  requestPhoneReset,
  signInWithPhone,
  verifyPhoneCode,
  type PhoneStep,
} from "@/app/actions/phone-auth";

const START: PhoneStep = { error: null };

/** Customer sign-in: phone first, then a password (existing) or a new password and a texted code. */
export default function PhoneSignIn() {
  const [phoneState, phoneAction, phonePending] = useActionState(checkPhone, START);
  const [passwordState, passwordAction, passwordPending] = useActionState(signInWithPhone, START);
  const [createState, createAction, createPending] = useActionState(createPhoneAccount, START);
  const [codeState, codeAction, codePending] = useActionState(verifyPhoneCode, START);
  const [resetState, resetAction, resetPending] = useActionState(requestPhoneReset, START);
  const [resetConfirmState, resetConfirmAction, resetConfirmPending] = useActionState(
    confirmPhoneReset,
    START,
  );

  // Steps: phone → password (existing) or create → code (new account).
  // A forgotten password goes: password → reset code → new password.
  const phone = phoneState.phone ?? "";
  let step: "phone" | "password" | "create" | "code" | "reset" = "phone";
  if (createState.sent || codeState.phone) step = "code";
  else if (resetState.sent || resetConfirmState.phone) step = "reset";
  else if (phoneState.exists === true) step = "password";
  else if (phoneState.exists === false) step = "create";

  const error =
    [phoneState, passwordState, createState, codeState, resetState, resetConfirmState].find(
      (s) => s.error,
    )?.error ?? null;

  return (
    <div className="card card-pad w-full max-w-sm">
      <h1 className="h1 mb-1">C.A.G.</h1>
      <p className="muted mb-4 text-sm">Call A Guy Chicago</p>

      {step === "phone" && (
        <form action={phoneAction}>
          <div className="field">
            <label className="label" htmlFor="phone">
              Phone number
            </label>
            <input
              id="phone"
              name="phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              required
              className="input"
            />
          </div>
          <Submit pending={phonePending} label="Continue" />
        </form>
      )}

      {step === "password" && (
        <form action={passwordAction}>
          <input type="hidden" name="phone" value={phone} />
          <p className="muted mb-3 text-sm">{phone}</p>
          <div className="field">
            <label className="label" htmlFor="password">
              Password
            </label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              className="input"
            />
          </div>
          <Submit pending={passwordPending} label="Sign in" />
          <button
            type="submit"
            formAction={resetAction}
            className="link mt-3 text-sm"
            disabled={resetPending}
          >
            {resetPending ? "Sending code…" : "Forgot password? Text me a code"}
          </button>
        </form>
      )}

      {step === "reset" && (
        <form action={resetConfirmAction}>
          <input type="hidden" name="phone" value={resetState.phone ?? resetConfirmState.phone ?? ""} />
          <p className="muted mb-3 text-sm">
            Enter the code we texted to your phone, then a new password.
          </p>
          <div className="field">
            <label className="label" htmlFor="reset-code">
              Code
            </label>
            <input
              id="reset-code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              className="input"
            />
          </div>
          <div className="field">
            <label className="label" htmlFor="reset-password">
              New password
            </label>
            <input
              id="reset-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="input"
            />
          </div>
          <Submit pending={resetConfirmPending} label="Save new password" />
        </form>
      )}

      {step === "create" && (
        <form action={createAction}>
          <input type="hidden" name="phone" value={phone} />
          <p className="muted mb-3 text-sm">
            New here? Create a password for {phone}. We will text you a code to confirm it.
          </p>
          <div className="field">
            <label className="label" htmlFor="new-password">
              Create a password
            </label>
            <input
              id="new-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="input"
            />
          </div>
          <Submit pending={createPending} label="Send code" />
        </form>
      )}

      {step === "code" && (
        <form action={codeAction}>
          <input type="hidden" name="phone" value={createState.phone ?? codeState.phone ?? ""} />
          <p className="muted mb-3 text-sm">Enter the 6-digit code we texted to your phone.</p>
          <div className="field">
            <label className="label" htmlFor="code">
              Code
            </label>
            <input
              id="code"
              name="code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              className="input"
            />
          </div>
          <Submit pending={codePending} label="Confirm" />
        </form>
      )}

      {error && (
        <p
          role="alert"
          className="mt-3 border border-[var(--color-danger)] bg-[var(--panel-raised)] px-2 py-2 text-sm text-[var(--color-danger)]"
        >
          {error}
        </p>
      )}

      <p className="muted mt-4 text-sm">
        <a className="link" href="/login?mode=email">
          Staff: sign in with email
        </a>
      </p>
    </div>
  );
}

function Submit({ pending, label }: { pending: boolean; label: string }) {
  return (
    <button type="submit" className="btn btn-primary mt-2 w-full" disabled={pending}>
      {pending ? "Please wait…" : label}
    </button>
  );
}
