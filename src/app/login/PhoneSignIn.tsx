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
import Button from "@/ui/Button";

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
  else if (resetState.sent || resetConfirmState.phone || phoneState.setup) step = "reset";
  else if (phoneState.exists === true) step = "password";
  else if (phoneState.exists === false) step = "create";

  const error =
    [phoneState, passwordState, createState, codeState, resetState, resetConfirmState].find(
      (s) => s.error,
    )?.error ?? null;

  return (
    <div className="login-card flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-[28px] font-extrabold leading-[1.2] tracking-[-0.42px] text-[var(--c-text)]">
          Sign in
        </h1>
        {step === "phone" && (
          <p className="text-[15px] leading-snug text-[var(--c-muted)]">
            Use the phone number you gave us. We&apos;ll text you if it&apos;s your first time.
          </p>
        )}
        {step === "password" && <p className="text-[15px] leading-snug text-[var(--c-muted)]">{phone}</p>}
        {step === "create" && (
          <p className="text-[15px] leading-snug text-[var(--c-muted)]">
            New here? Create a password for {phone}. We will text you a code to confirm it.
          </p>
        )}
        {step === "reset" && (
          <p className="text-[15px] leading-snug text-[var(--c-muted)]">
            {phoneState.setup && !resetState.sent
              ? "Your account was set up for you. Enter the code we texted to your phone, then choose a password."
              : "Enter the code we texted to your phone, then a new password."}
          </p>
        )}
        {step === "code" && (
          <p className="text-[15px] leading-snug text-[var(--c-muted)]">
            Enter the 6-digit code we texted to your phone.
          </p>
        )}
      </div>

      {step === "phone" && (
        <form action={phoneAction} className="flex flex-col gap-3">
          <div className="field !mb-0">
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
              placeholder="(312) 555-0142"
              className="input h-[52px]"
            />
          </div>
          <Submit pending={phonePending} label="Continue" />
        </form>
      )}

      {step === "password" && (
        <form action={passwordAction} className="flex flex-col gap-3">
          <input type="hidden" name="phone" value={phone} />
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
          <Submit pending={passwordPending} label="Sign in" />
          <button
            type="submit"
            formNoValidate
            formAction={resetAction}
            className="link text-center text-[15px] font-semibold"
            disabled={resetPending}
          >
            {resetPending ? "Sending code…" : "Forgot password? Text me a code"}
          </button>
        </form>
      )}

      {step === "reset" && (
        <form action={resetConfirmAction} className="flex flex-col gap-3">
          <input type="hidden" name="phone" value={resetState.phone ?? resetConfirmState.phone ?? phoneState.phone ?? ""} />
          <div className="field !mb-0">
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
              className="input h-[52px]"
            />
          </div>
          <div className="field !mb-0">
            <label className="label" htmlFor="reset-password">
              {phoneState.setup && !resetState.sent ? "Choose a password" : "New password"}
            </label>
            <input
              id="reset-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              className="input h-[52px]"
            />
          </div>
          <Submit pending={resetConfirmPending} label="Save new password" />
        </form>
      )}

      {step === "create" && (
        <form action={createAction} className="flex flex-col gap-3">
          <input type="hidden" name="phone" value={phone} />
          <div className="field !mb-0">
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
              className="input h-[52px]"
            />
          </div>
          <Submit pending={createPending} label="Send code" />
        </form>
      )}

      {step === "code" && (
        <form action={codeAction} className="flex flex-col gap-3">
          <input type="hidden" name="phone" value={createState.phone ?? codeState.phone ?? ""} />
          <div className="field !mb-0">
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
              className="input h-[52px]"
            />
          </div>
          <Submit pending={codePending} label="Confirm" />
        </form>
      )}

      {error && (
        <p role="alert" className="rounded-[12px] bg-[var(--c-panel)] px-3 py-2 text-sm text-[var(--c-danger)]">
          {error}
        </p>
      )}

      <p className="text-center text-[15px] font-semibold">
        <a className="link" href="/login?mode=email">
          Staff? Sign in with email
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
