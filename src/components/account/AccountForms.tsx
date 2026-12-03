"use client";

import { useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  changeEmail,
  changePassword,
  deleteMyAccount,
  saveHomeAddress,
  saveProfileBasics,
  type FormState,
} from "@/app/actions/account";
import Button from "@/ui/Button";

const INIT: FormState = { error: null };

function Msg({ state }: { state: FormState }) {
  if (state.error)
    return (
      <p role="alert" className="rounded-[12px] bg-[var(--c-panel)] px-3 py-2 text-sm text-[var(--c-danger)]">
        {state.error}
      </p>
    );
  if (state.ok && state.ok !== "first" && state.ok !== "deleted")
    return (
      <p role="status" className="text-sm text-[var(--c-muted)]">
        {state.ok}
      </p>
    );
  return null;
}

function Input({
  label,
  name,
  defaultValue,
  type = "text",
  autoComplete,
  required,
}: {
  label: string;
  name: string;
  defaultValue?: string | null;
  type?: string;
  autoComplete?: string;
  required?: boolean;
}) {
  return (
    <div className="field !mb-0">
      <label className="label" htmlFor={`f_${name}`}>
        {label}
      </label>
      <input
        id={`f_${name}`}
        name={name}
        type={type}
        defaultValue={defaultValue ?? ""}
        autoComplete={autoComplete}
        required={required}
        className="input h-[52px]"
      />
    </div>
  );
}

export function ProfileBasicsForm({ name, phone }: { name: string; phone: string | null }) {
  const [state, action, pending] = useActionState(saveProfileBasics, INIT);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Input label="Name" name="full_name" defaultValue={name} autoComplete="name" required />
      <Input label="Phone" name="phone" type="tel" defaultValue={phone} autoComplete="tel" />
      <Msg state={state} />
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}

export function EmailForm({ email }: { email: string | null }) {
  const [state, action, pending] = useActionState(changeEmail, INIT);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Input label="Email" name="email" type="email" defaultValue={email} autoComplete="email" required />
      <Msg state={state} />
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Change email"}
      </Button>
    </form>
  );
}

export function AddressForm(a: {
  line1: string | null;
  line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
}) {
  const [state, action, pending] = useActionState(saveHomeAddress, INIT);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Input label="Street address" name="line1" defaultValue={a.line1} autoComplete="address-line1" />
      <Input label="Apt, suite (optional)" name="line2" defaultValue={a.line2} autoComplete="address-line2" />
      <Input label="City" name="city" defaultValue={a.city ?? "Chicago"} autoComplete="address-level2" />
      <div className="grid grid-cols-2 gap-3">
        <Input label="State" name="state" defaultValue={a.state ?? "IL"} autoComplete="address-level1" />
        <Input label="ZIP" name="zip" defaultValue={a.zip} autoComplete="postal-code" />
      </div>
      <Msg state={state} />
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Save address"}
      </Button>
    </form>
  );
}

export function PasswordForm({ first, home }: { first: boolean; home: string }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(changePassword, INIT);
  useEffect(() => {
    if (state.ok === "first") {
      router.push(home);
      router.refresh();
    }
  }, [state.ok, home, router]);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="first" value={first ? "1" : "0"} />
      <Input label="New password" name="password" type="password" autoComplete="new-password" required />
      <Input label="New password again" name="again" type="password" autoComplete="new-password" required />
      <p className="text-sm text-[var(--c-muted)]">At least 8 characters.</p>
      <Msg state={state} />
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Set password"}
      </Button>
    </form>
  );
}

export function DeleteAccountForm() {
  const [state, action, pending] = useActionState(deleteMyAccount, INIT);
  useEffect(() => {
    if (state.ok === "deleted") window.location.assign("/login");
  }, [state.ok]);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Input label='Type DELETE to confirm' name="confirm" required />
      <Msg state={state} />
      <Button type="submit" variant="danger" size="lg" disabled={pending}>
        {pending ? "Deleting…" : "Delete my account"}
      </Button>
    </form>
  );
}
