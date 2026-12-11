"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { makeDepositLink } from "@/app/actions/job-status";
import Button from "@/ui/Button";

/** Staff: copy the customer's deposit link, or make it when the first try failed. */
export default function DepositLinkControls({ jobId, url }: { jobId: string; url: string | null }) {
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
              const res = await makeDepositLink(jobId);
              setNote(res.error);
              if (!res.error) router.refresh();
            })
          }
        >
          {pending ? "Making…" : "Make deposit link"}
        </Button>
      )}
      {note && <p role="status" className="text-[13px] text-[var(--c-muted)]">{note}</p>}
    </div>
  );
}
