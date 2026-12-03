"use client";

import { useState, useTransition } from "react";
import { savePaymentLink } from "@/app/actions/customer-ticket";
import Button from "@/ui/Button";

/**
 * Staff set the customer's Square payment link (and due date, receipt link) on
 * a job. Mount on the staff ticket: <PaymentLinkField jobId={...} link={...} due={...} receipt={...} />.
 */
export default function PaymentLinkField({
  jobId,
  link,
  due,
  receipt,
}: {
  jobId: string;
  link: string | null;
  due: string | null;
  receipt: string | null;
}) {
  const [l, setL] = useState(link ?? "");
  const [d, setD] = useState(due ?? "");
  const [r, setR] = useState(receipt ?? "");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await savePaymentLink(jobId, l, d, r);
          setMsg(res.ok ? { ok: true, text: "Saved." } : { ok: false, text: res.error ?? "Could not save." });
        });
      }}
    >
      <div className="field !mb-0">
        <label className="label" htmlFor="pay_link">Payment link (Square)</label>
        <input id="pay_link" type="url" inputMode="url" value={l} onChange={(e) => setL(e.target.value)} placeholder="https://" className="input h-[52px]" />
      </div>
      <div className="field !mb-0">
        <label className="label" htmlFor="pay_due">Due date</label>
        <input id="pay_due" type="date" value={d} onChange={(e) => setD(e.target.value)} className="input h-[52px]" />
      </div>
      <div className="field !mb-0">
        <label className="label" htmlFor="pay_receipt">Receipt link (once paid)</label>
        <input id="pay_receipt" type="url" inputMode="url" value={r} onChange={(e) => setR(e.target.value)} placeholder="https://" className="input h-[52px]" />
      </div>
      {msg && (
        <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--c-muted)]" : "text-[var(--c-danger)]"}`}>
          {msg.text}
        </p>
      )}
      <Button type="submit" variant="primary" disabled={pending}>
        {pending ? "Saving…" : "Save payment link"}
      </Button>
    </form>
  );
}
