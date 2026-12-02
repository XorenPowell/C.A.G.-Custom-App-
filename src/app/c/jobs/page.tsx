import { createClient } from "@/lib/supabase/server";
import { dateLongDisplayNoYear, timeDisplay } from "@/lib/format";
import { saveFirstName } from "./actions";

type CustomerJob = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  status_label: string;
  job_date: string | null;
  arrival_time: string | null;
};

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
    .select("job_id, job_number, title, service, status_label, job_date, arrival_time")
    .order("job_date", { ascending: false, nullsFirst: false });

  const failure = linkError ?? error;
  if (failure) {
    return (
      <div className="space-y-4">
        <h1 className="font-heading text-2xl font-bold">My jobs</h1>
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your jobs: {failure.message}
        </p>
      </div>
    );
  }

  const jobs = (data ?? []) as CustomerJob[];

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-2xl font-bold">My jobs</h1>
      {needsName === true ? (
        <form action={saveFirstName} className="card card-pad space-y-3">
          <p className="text-sm">Your job needs your first name before we can send it on.</p>
          <div className="field">
            <label className="label" htmlFor="first_name">First name</label>
            <input id="first_name" name="first_name" required className="input" autoComplete="given-name" />
          </div>
          {pageError ? (
            <p role="alert" className="text-sm text-[var(--color-danger)]">{pageError}</p>
          ) : null}
          <button type="submit" className="btn btn-primary w-full">Save name</button>
        </form>
      ) : null}
      {jobs.length === 0 ? (
        <p className="muted text-sm">No jobs yet.</p>
      ) : (
        <ul className="space-y-3">
          {jobs.map((j) => (
            <li key={j.job_id} className="card card-pad">
              <div className="flex items-baseline justify-between gap-3">
                <span className="font-heading font-semibold">{j.title || j.service || j.job_number}</span>
                <span className="shrink-0 text-xs text-[var(--text-faint)]">{j.job_number}</span>
              </div>
              <div className="mt-1 text-sm">{j.status_label}</div>
              {j.job_date ? (
                <div className="muted mt-1 text-sm">
                  {dateLongDisplayNoYear(j.job_date)}
                  {j.arrival_time ? ` · ${timeDisplay(j.arrival_time)}` : ""}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
