import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import NotificationBell from "@/ui/NotificationBell";
import AutoRefresh from "@/ui/AutoRefresh";
import CustomerCard from "@/components/customer/CustomerCard";
import Icon from "@/components/customer/Icon";
import { ENDED_STATUSES } from "@/ui/display";

type NowJob = { job_id: string; title: string | null; service: string | null; status: string; status_label: string };

/** "Morning", "Afternoon" or "Evening" in Chicago. */
function partOfDay(): string {
  const h = Number(new Date().toLocaleString("en-US", { timeZone: "America/Chicago", hour: "numeric", hour12: false }));
  return h < 12 ? "Morning" : h < 17 ? "Afternoon" : "Evening";
}

// Home: say what you need, in your own words. The text goes into the request form as the job description.
export default async function CustomerHomePage() {
  const supabase = await createClient();
  const me = await getMyProfile();
  const { data, error } = await supabase
    .from("v_customer_jobs")
    .select("job_id, title, service, status, status_label")
    .order("job_date", { ascending: false, nullsFirst: true });

  const now = ((data ?? []) as NowJob[]).find((j) => j.status !== "Completed" && !ENDED_STATUSES.includes(j.status));
  const first = me?.full_name.trim().split(" ")[0];

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-3">
      <AutoRefresh seconds={15} />
      <div className="flex items-center justify-between">
        <span className="font-heading flex size-11 items-center justify-center rounded-full bg-[var(--c-brand)] text-[13px] font-extrabold text-white">CAG</span>
        <span className="rounded-full bg-white/90">
          <NotificationBell href="/c/notifications" />
        </span>
      </div>
      <div>
        <p className="cust-sub">{`${partOfDay()}${first ? `, ${first}` : ""}.`}</p>
        <h1 className="cust-title">Need something done?</h1>
      </div>
      {error && (
        <p role="alert" className="cust-card text-[14px] font-semibold text-[var(--c-danger)]">
          Could not load your jobs: {error.message}
        </p>
      )}
      <CustomerCard>
        <form action="/c/request" className="flex flex-col gap-3">
          <label htmlFor="job-text" className="text-[15px] font-semibold">
            Tell us what you need, like you&apos;d text a friend.
          </label>
          <textarea
            id="job-text"
            name="text"
            rows={4}
            maxLength={1000}
            placeholder="Couch and a dresser from my place to my sister's in Pilsen, Saturday morning."
            className="cust-input min-h-[104px] resize-none"
          />
          <div className="flex items-center gap-2">
            {(["mic", "camera"] as const).map((n) => (
              <button
                key={n}
                type="button"
                disabled
                aria-label={`${n === "mic" ? "Voice" : "Photo"}, coming soon`}
                className="flex min-h-11 items-center gap-1.5 rounded-full bg-[var(--c-raised)] px-3 text-[13px] font-semibold text-[var(--c-faint)] opacity-70"
              >
                <Icon name={n} size={18} />
                soon
              </button>
            ))}
            <button type="submit" className="btn btn-primary ui-btn-md ml-auto px-6">
              Next
            </button>
          </div>
        </form>
      </CustomerCard>
      {now && (
        <Link href={`/c/jobs/${now.job_id}`} className="cust-card flex min-h-12 items-center gap-3 !py-2.5">
          <span aria-hidden className="size-2.5 shrink-0 rounded-full bg-[var(--c-live)]" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-bold">{now.title || now.service || "Your job"}</span>
            <span className="block text-[13px] text-[var(--c-muted)]">{now.status_label}</span>
          </span>
          <Icon name="chevron" />
        </Link>
      )}
      <Link href="/support/new" className="cust-link justify-center">
        Rather talk? Call or text us
      </Link>
    </div>
  );
}
