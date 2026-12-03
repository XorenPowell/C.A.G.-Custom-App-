"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Card from "@/ui/Card";
import Field from "@/ui/Field";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import { removePayMethod, savePayMethod, setPreferredPayMethod } from "@/app/actions/worker-money";
import type { PayMethod } from "@/lib/worker-money";

export default function PayMethodForm({
  kind,
  handleLabel,
  method,
}: {
  kind: PayMethod["kind"];
  handleLabel: string;
  method: PayMethod | null;
}) {
  const router = useRouter();
  const [pending, start] = useGlobalTransition();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [handle, setHandle] = useState(method?.handle ?? "");
  const [label, setLabel] = useState(method?.label ?? "");
  const [holder, setHolder] = useState(method?.ach_holder ?? "");
  const [bank, setBank] = useState(method?.ach_bank ?? "");
  const [account, setAccount] = useState("");
  const [routing, setRouting] = useState("");
  const id = method?.id ?? "new";
  const isAch = kind === "ach";

  function run(fn: () => Promise<{ ok: boolean; error?: string }>, after?: () => void) {
    setError(null);
    setSaved(false);
    start(async () => {
      const r = await fn();
      if (!r.ok) {
        setError(r.error ?? "That didn't save. Try again.");
        return;
      }
      after?.();
      router.refresh();
    });
  }

  return (
    <Card className="flex flex-col gap-3 p-4">
      {kind === "other" && (
        <Field label="Name for this method" htmlFor={`label-${id}`}>
          <input id={`label-${id}`} className="input" value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
      )}
      {isAch ? (
        <>
          <Field label="Account holder name" htmlFor={`holder-${id}`}>
            <input id={`holder-${id}`} className="input" autoComplete="off" value={holder} onChange={(e) => setHolder(e.target.value)} />
          </Field>
          <Field label="Bank name" htmlFor={`bank-${id}`}>
            <input id={`bank-${id}`} className="input" autoComplete="off" value={bank} onChange={(e) => setBank(e.target.value)} />
          </Field>
          <Field
            label="Account number"
            htmlFor={`acct-${id}`}
            hint={method ? `Saved: •••• ${method.ach_account_last4}. Leave empty to keep it.` : undefined}
          >
            <input id={`acct-${id}`} className="input" inputMode="numeric" autoComplete="off" value={account} onChange={(e) => setAccount(e.target.value)} />
          </Field>
          <Field
            label="Routing number"
            htmlFor={`rout-${id}`}
            hint={method ? `Saved: •••• ${method.ach_routing_last4}. Leave empty to keep it.` : "9 digits"}
          >
            <input id={`rout-${id}`} className="input" inputMode="numeric" autoComplete="off" value={routing} onChange={(e) => setRouting(e.target.value)} />
          </Field>
        </>
      ) : (
        <Field label={handleLabel} htmlFor={`handle-${id}`}>
          <input id={`handle-${id}`} className="input" autoComplete="off" value={handle} onChange={(e) => setHandle(e.target.value)} />
        </Field>
      )}

      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
      {saved && <p className="text-sm">Saved.</p>}

      <button
        type="button"
        disabled={pending}
        className="btn btn-primary ui-btn-md w-full"
        onClick={() =>
          run(
            () => savePayMethod({ kind, id: method?.id ?? null, handle, label, holder, bank, account, routing }),
            () => {
              setAccount("");
              setRouting("");
              setSaved(true);
              if (!method && kind === "other") {
                setHandle("");
                setLabel("");
              }
            },
          )
        }
      >
        {method ? "Save changes" : "Add"}
      </button>
      {method && !method.is_preferred && (
        <button type="button" disabled={pending} className="btn ui-btn-md w-full" onClick={() => run(() => setPreferredPayMethod(method.id))}>
          Make this my preferred method
        </button>
      )}
      {method?.is_preferred && <p className="muted text-sm">This is your preferred method.</p>}
      {method && (
        <button
          type="button"
          disabled={pending}
          className="btn ui-btn-md w-full text-[var(--color-danger)]"
          onClick={() => {
            if (window.confirm("Remove this pay method?")) run(() => removePayMethod(method.id));
          }}
        >
          Remove
        </button>
      )}
    </Card>
  );
}
