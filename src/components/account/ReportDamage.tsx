import Link from "next/link";

/** A row for a job page that opens the damage claim form for that job. */
export default function ReportDamage({ jobId }: { jobId: string }) {
  return (
    <Link href={`/support/new?kind=damage_claim&job=${encodeURIComponent(jobId)}`} className="btn ui-btn-md w-full">
      Report damage
    </Link>
  );
}
