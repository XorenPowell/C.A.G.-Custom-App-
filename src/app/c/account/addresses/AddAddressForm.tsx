"use client";

import { useActionState } from "react";
import { addSavedAddress, type AddressState } from "@/app/actions/customer-ticket";
import Button from "@/ui/Button";

const INIT: AddressState = { error: null };

function Input({ label, name, defaultValue, autoComplete }: { label: string; name: string; defaultValue?: string; autoComplete?: string }) {
  return (
    <div className="field !mb-0">
      <label className="label" htmlFor={`a_${name}`}>{label}</label>
      <input id={`a_${name}`} name={name} defaultValue={defaultValue} autoComplete={autoComplete} className="input h-[52px]" />
    </div>
  );
}

export default function AddAddressForm() {
  const [state, action, pending] = useActionState(addSavedAddress, INIT);
  return (
    <form action={action} className="flex flex-col gap-3">
      <Input label="Name (Home, Mom's, Storage...)" name="label" />
      <Input label="Street address" name="line1" autoComplete="address-line1" />
      <Input label="Apt, suite (optional)" name="line2" autoComplete="address-line2" />
      <Input label="City" name="city" defaultValue="Chicago" autoComplete="address-level2" />
      <div className="grid grid-cols-2 gap-3">
        <Input label="State" name="state" defaultValue="IL" autoComplete="address-level1" />
        <Input label="ZIP" name="zip" autoComplete="postal-code" />
      </div>
      {state.error && (
        <p role="alert" className="rounded-[12px] bg-[var(--c-panel)] px-3 py-2 text-sm text-[var(--c-danger)]">{state.error}</p>
      )}
      {state.ok && <p role="status" className="text-sm text-[var(--c-muted)]">{state.ok}</p>}
      <Button type="submit" variant="primary" size="lg" disabled={pending}>
        {pending ? "Saving…" : "Save address"}
      </Button>
    </form>
  );
}
