import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, money, timeDisplay } from "@/lib/format";
import { saveFirstName } from "./actions";
import Badge from "@/ui/Badge";
import Button from "@/ui/Button";
import AutoRefresh from "@/ui/AutoRefresh";
import CustomerCard from "@/components/customer/CustomerCard";
import { ENDED_STATUSES, statusTone } from "@/ui/display";

type CustomerJob = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  status: string;
  status_label: string;
  job_date: string | null;
  arrival_time: string | null;
  quote_type: "fixed" | "estimate" | null;
  quote_total: number | null;
  /** Once booked: each crew member's first name (v_customer_jobs). */
  crew: { first_name: string }[] | null;
};

const name = (j: CustomerJob) => j.title || j.service || j.job_number;
const isPast = (j: CustomerJob) => j.status === "Completed" || ENDED_STATUSES.includes(j.status);

function When({ j }: { j: CustomerJob }) {
  const parts = [
    j.job_date ? dateLongDisplayNoYear(j.job_date) : null,
    j.arrival_time ? timeDisplay(j.arrival_time) : null,
    j.crew?.length ? `${j.crew.map((c) => c.first_name).join(", ")}'s crew` : null,
  ].filter(Boolean);
  return parts.length ? <p className="text-[14px] text-[var(--c-muted)]">{parts.join(" · ")}</p> : null;
}

// My jobs: every job whose phone number matches this account's verified phone.
// Linking runs first, so a job sent after sign-in still shows up here.
export default async function CustomerJobsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const { error: pageError } = await searchParams;
  const supabase = await createClient();

  const { error: linkError } = await supabase.rpc("link_my_jobs");
  const { data: needsName } = await supabase.rpc("my_needs_first_name");
  const { data, error } = await supabase
    .from("v_customer_jobs")
    .select("job_id, job_number, title, service, status, status_label, job_date, arrival_time, quote_type, quote_total, crew")
    .order("job_date", { ascending: false, nullsFirst: true });

  const failure = linkError ?? error;
  if (failure) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
        <h1 className="cust-title">My jobs</h1>
        <p role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">
          Could not load your jobs: {failure.message}
        </p>
      </div>
    );
  }

  const jobs = (data ?? []) as unknown as CustomerJob[];
  const ready = jobs.find((j) => j.status === "Quoted");
  const upcoming = jobs.filter((j) => !isPast(j) && j !== ready);
  const past = jobs.filter(isPast);

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
      <AutoRefresh seconds={15} />
      <h1 className="cust-title">My jobs</h1>
      {pageError ? (
        <p role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">{pageError}</p>
      ) : null}
      {needsName === true ? (
        <CustomerCard>
          <p className="text-[15px]">Your job needs your first name before we can send it on.</p>
          <form action={saveFirstName} className="flex flex-col gap-3">
            <div>
              <label className="cust-label" htmlFor="first_name">First name</label>
              <input id="first_name" name="first_name" required className="cust-input" autoComplete="given-name" />
            </div>
            <Button type="submit" variant="primary" size="lg" className="w-full text-[17px]">
              Save name
            </Button>
          </form>
        </CustomerCard>
      ) : null}

      {ready && (
        <CustomerCard hero>
          <p className="cust-eyebrow">Quote ready</p>
          <h2 className="font-heading text-[24px] font-extrabold leading-[1.2] tracking-[-0.3px]">{name(ready)}</h2>
          <p className="text-[15px] text-[var(--c-muted)]">
            {[
              ready.quote_total != null ? `${money(ready.quote_total)} ${ready.quote_type === "fixed" ? "quote" : "estimate"}` : null,
              ready.job_date ? dateLongDisplayNoYear(ready.job_date) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <Link href={`/c/jobs/${ready.job_id}`} className="btn btn-primary ui-btn-lg w-full text-[17px]">
            Review &amp; accept
          </Link>
        </CustomerCard>
      )}

      {jobs.length === 0 && <p className="cust-sub">No jobs yet.</p>}

      {upcoming.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="cust-eyebrow !text-white/80">Upcoming</h2>
          <CustomerCard className="gap-0 py-1">
            {upcoming.map((j) => (
              <Link
                key={j.job_id}
                href={`/c/jobs/${j.job_id}`}
                className="flex min-h-12 items-center gap-3 border-b border-[var(--c-border)] py-2 last:border-b-0"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[16px] font-bold">{name(j)}</span>
                  <When j={j} />
                </span>
                <Badge tone={statusTone(j.status)}>{j.status_label}</Badge>
              </Link>
            ))}
          </CustomerCard>
        </section>
      )}

      {past.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="cust-eyebrow !text-white/80">Past</h2>
          <CustomerCard className="gap-0 py-1">
            {past.map((j) => (
              <div key={j.job_id} className="flex min-h-12 items-center gap-3 border-b border-[var(--c-border)] py-2 last:border-b-0">
                <Link href={`/c/jobs/${j.job_id}`} className="min-w-0 flex-1">
                  <span className="block text-[16px] font-bold">{name(j)}</span>
                  <p className="text-[14px] text-[var(--c-muted)]">
                    {[j.job_date ? dateLongDisplayNoYear(j.job_date) : null, j.status === "Completed" && j.quote_total != null ? money(j.quote_total) : j.status_label]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                </Link>
                <Link href={`/c/request?again=${j.job_id}`} className="flex min-h-11 shrink-0 items-center text-[15px] font-semibold text-[var(--c-accent)]">
                  Book again
                </Link>
              </div>
            ))}
          </CustomerCard>
        </section>
      )}

      <Link href="/c/request" className="btn ui-btn-md self-center">
        + Request a job
      </Link>
    </div>
  );
}
