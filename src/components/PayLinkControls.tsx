"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { makeBalanceLink, makeDepositLink } from "@/app/actions/job-status";
import Button from "@/ui/Button";

/** Staff: copy the customer's deposit or balance link, or make it when the first try failed. */
export default function PayLinkControls({ jobId, url, kind }: { jobId: string; url: string | null; kind: "deposit" | "balance" }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-2">
      {url ? (
        <Button
          size="sm"
          onClick={() => navigator.clipboard.writeText(url).then(() => setNote("Link copied."), () => setNote("Could not copy."))}
        >
          Copy link
        </Button>
      ) : (
        <Button
          size="sm"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const res = await (kind === "deposit" ? makeDepositLink : makeBalanceLink)(jobId);
              setNote(res.error);
              if (!res.error) router.refresh();
            })
          }
        >
          {pending ? "Making…" : `Make ${kind} link`}
        </Button>
      )}
      {note && <p role="status" className="text-[13px] text-[var(--c-muted)]">{note}</p>}
    </div>
  );
}
