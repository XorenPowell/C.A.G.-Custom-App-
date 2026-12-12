import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { dateLongDisplayNoYear, timeDisplay } from "@/lib/format";
import NotificationBell from "@/ui/NotificationBell";
import AutoRefresh from "@/ui/AutoRefresh";
import CustomerCard from "@/components/customer/CustomerCard";
import { ENDED_STATUSES } from "@/ui/display";

type NowJob = {
  job_id: string;
  title: string | null;
  service: string | null;
  status: string;
  status_label: string;
  job_date: string | null;
  arrival_time: string | null;
};

// Home: the job in progress (if any) and the way to request a new one.
export default async function CustomerHomePage() {
  const supabase = await createClient();
  const me = await getMyProfile();
  const { data, error } = await supabase
    .from("v_customer_jobs")
    .select("job_id, title, service, status, status_label, job_date, arrival_time")
    .order("job_date", { ascending: false, nullsFirst: true });

  const now = ((data ?? []) as NowJob[]).find((j) => j.status !== "Completed" && !ENDED_STATUSES.includes(j.status));
  const first = me?.full_name.trim().split(" ")[0];

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <AutoRefresh seconds={15} />
      <div className="flex items-start justify-between gap-3">
        <h1 className="cust-title">{first ? `Hi, ${first}` : "Welcome"}</h1>
        <span className="rounded-full bg-white/90">
          <NotificationBell href="/c/notifications" />
        </span>
      </div>
      {error && (
        <p role="alert" className="cust-card text-[14px] font-semibold text-[var(--c-danger)]">
          Could not load your jobs: {error.message}
        </p>
      )}
      {now ? (
        <CustomerCard hero tone={now.status === "On the way" || now.status === "Working" ? "live" : undefined}>
          <p className="cust-eyebrow">{now.status_label}</p>
          <h2 className="font-heading text-[24px] font-extrabold leading-[1.2] tracking-[-0.3px]">{now.title || now.service || "Your job"}</h2>
          {now.job_date && (
            <p className="text-[15px] text-[var(--c-muted)]">
              {dateLongDisplayNoYear(now.job_date)}
              {now.arrival_time ? ` · ${timeDisplay(now.arrival_time)}` : ""}
            </p>
          )}
          <Link href={`/c/jobs/${now.job_id}`} className="btn btn-primary ui-btn-lg w-full text-[17px]">
            See my job
          </Link>
        </CustomerCard>
      ) : null}
      <CustomerCard hero={!now}>
        <h2 className="font-heading text-[24px] font-extrabold leading-[1.2] tracking-[-0.3px]">Need a hand?</h2>
        <p className="text-[15px] text-[var(--c-muted)]">Free quote. You don&apos;t pay anything until you say yes.</p>
        <Link href="/c/request" className={`btn ui-btn-lg w-full text-[17px] ${now ? "" : "btn-primary"}`}>
          Request a job
        </Link>
      </CustomerCard>
    </div>
  );
}
