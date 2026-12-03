import AccountShell from "@/components/account/AccountShell";
import SupportForm from "@/components/account/SupportForm";

const TITLES = { support: "Send a message", problem: "Report a problem", damage_claim: "Report damage" } as const;

export default async function NewSupportPage({
  searchParams,
}: {
  searchParams: Promise<{ kind?: string; job?: string }>;
}) {
  const { kind, job } = await searchParams;
  const k = kind === "problem" || kind === "damage_claim" ? kind : "support";
  const jobId = job && /^[0-9a-f-]{36}$/i.test(job) ? job : null;
  return (
    <AccountShell title={TITLES[k]} back="/support">
      <SupportForm kind={k} jobId={jobId} />
    </AccountShell>
  );
}
