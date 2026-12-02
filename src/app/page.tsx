import Link from "next/link";
import { getDashboard } from "@/lib/dashboard";
import { getBookedToday, getDispatchBookOptions, getNewRequests, getWorkQueue } from "@/lib/home";
import { getMyProfile } from "@/lib/profile";
import AssignInquiry from "@/components/AssignInquiry";
import WorkQueue from "@/components/WorkQueue";
import QueueDate from "@/components/QueueDate";
import type { QueueItem } from "@/lib/home";
import { getLists, getSettings, lookup, nameMap } from "@/lib/data";
import { getUser } from "@/lib/supabase/server";
import { chicagoTimeLabel, payPeriodRange, todayISO } from "@/lib/dates";
import { money, timeDisplay } from "@/lib/format";


const overdueSub = (items: QueueItem[]) => {
  const n = items.filter((i) => i.state === "overdue").length;
  return n ? `${n} overdue` : "on track";
};

/** One number and its state. The mockup's tiles, using the app's own tokens. */
function QueueTile({
  label,
  value,
  sub,
  alert,
}: {
  label: string;
  value: number;
  sub: string;
  alert: boolean;
}) {
  return (
    <div className="card card-pad">
      <div className="label">{label}</div>
      <div
        className={`font-heading text-[27px] font-extrabold leading-tight ${
          alert ? "text-[var(--color-danger)]" : ""
        }`}
      >
        {value}
      </div>
      <div className="text-xs text-[var(--text-faint)]">{sub}</div>
    </div>
  );
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const sp = await searchParams;
  const [lists, settings, user] = await Promise.all([getLists(), getSettings(), getUser()]);
  const names = nameMap(lists);

  const myProfile = await getMyProfile();
  const isAdmin = myProfile?.role === "local_admin";

  const [bookedToday, queue, newRequests, dispatchBooks] = await Promise.all([
    getBookedToday(),
    getWorkQueue(sp.due),
    // The Local Admin sees only requests no zone picked up; dispatchers see their own.
    getNewRequests({ unassignedOnly: isAdmin }),
    isAdmin ? getDispatchBookOptions() : Promise.resolve([]),
  ]);

  // Next payout survives the cull because it is a fixed weekly cycle, not a
  // range the Reports screen can show without being reconfigured each time.
  const payPeriod = payPeriodRange(settings.pay_period_start_day ?? 5);
  const payoutData = await getDashboard(payPeriod, names);

  const firstName = (user?.email ?? "there").split("@")[0].split(/[._-]/)[0];
  const todayLabel = new Date().toLocaleDateString("en-US", {
    timeZone: "America/Chicago",
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  return (
    <>
      {/* ---------- greeting ---------- */}
      <section className="mx-auto max-w-6xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">
          Welcome, {firstName}
        </h1>
        <p className="muted mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <span>{todayLabel}</span>
          <span>
            Next payout:{" "}
            <span className="font-heading font-semibold text-[var(--money)]">
              {money(payoutData.totalCommission)}
            </span>
          </span>
          <Link href="/reports" className="link">
            Reports
          </Link>
        </p>
      </section>

      {/* ---------- new requests and booked today, side by side on desktop ---------- */}
      <section className="mx-auto mt-4 grid max-w-6xl gap-4 px-4 md:grid-cols-2">
        <div className="card card-pad">
          <div className="mb-3 flex items-center gap-2">
            <h2 className="font-heading flex-1 text-sm font-semibold uppercase tracking-wide">
              {isAdmin ? "Unassigned inquiries" : "New requests"}
            </h2>
            <span className="badge border-[var(--pill-border)] bg-[var(--pill-bg)] text-[var(--text)]">
              {newRequests.length}
            </span>
          </div>

          {newRequests.length === 0 ? (
            <p className="muted text-sm">No new requests.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {newRequests.map((r) => {
                const summary = (
                  <>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="font-heading font-semibold">
                        {r.customer_name || r.job_id}
                      </span>
                      <span className="shrink-0 text-xs text-[var(--text-faint)]">
                        {chicagoTimeLabel(r.received_at)}
                      </span>
                    </div>
                    <div className="line-clamp-2 text-sm text-[var(--text-muted)]">
                      {r.description || lookup(names, r.service_category_id)}
                    </div>
                    <div className="truncate text-xs text-[var(--text-faint)]">
                      {r.address || "No address"}
                    </div>
                  </>
                );
                return (
                  <li key={r.id} className="py-2.5">
                    {isAdmin ? (
                      // The Local Admin does not work jobs: no link, just the assign control.
                      <div className="flex flex-col gap-0.5">
                        {summary}
                        <AssignInquiry jobId={r.id} books={dispatchBooks} />
                      </div>
                    ) : (
                      <Link href={`/jobs/${r.id}`} className="flex flex-col gap-0.5">
                        {summary}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* booked today: always today, ignores the range above */}
        <div className="card card-pad">
          <div className="mb-3 flex items-center gap-2">
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--live)] opacity-75" />
              <span className="relative inline-flex size-2.5 rounded-full bg-[var(--live)]" />
            </span>
            <h2 className="font-heading flex-1 text-sm font-semibold uppercase tracking-wide">
              Booked Today
            </h2>
            <span className="badge border-[var(--pill-border)] bg-[var(--pill-bg)] text-[var(--text)]">
              {bookedToday.length}
            </span>
          </div>

          {bookedToday.length === 0 ? (
            <p className="muted text-sm">No jobs booked for today yet.</p>
          ) : (
            <div className="scroll-x flex gap-3 pb-1">
              {bookedToday.map((t) => (
                <Link
                  key={t.id}
                  href={`/jobs/${t.id}`}
                  className="flex w-64 shrink-0 flex-col justify-between rounded-[var(--radius-card)] border border-[var(--border)] bg-[var(--panel-raised)] p-3"
                >
                  <div>
                    <div className="font-heading text-lg font-semibold">
                      {t.arrival_time ? timeDisplay(t.arrival_time) : "No time set"}
                    </div>
                    <div className="mt-0.5 text-sm text-[var(--text-muted)]">
                      {lookup(names, t.service_category_id)}
                    </div>
                    <div className="mt-1 truncate text-sm text-[var(--text-faint)]">
                      {t.address || "No address"}
                    </div>
                  </div>
                  <div className="mt-2 flex h-10 items-center border-t border-dashed border-[var(--ticket-divider)] text-sm font-medium">
                    {t.entityNames.length ? t.entityNames.join(", ") : "Unassigned"}
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* ---------- work queue: partnerships, jobs and restocks ---------- */}
      <section className="mx-auto mt-4 max-w-6xl px-4">
        <QueueDate asOf={queue.asOf} today={todayISO()} />

        <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          <QueueTile
            label="Calls due"
            value={queue.calls.length}
            sub={overdueSub(queue.calls)}
            alert={queue.calls.some((c) => c.state === "overdue")}
          />
          <QueueTile
            label="Visits due"
            value={queue.visits.length}
            sub={overdueSub(queue.visits)}
            alert={queue.visits.some((v) => v.state === "overdue")}
          />
          <QueueTile label="Booked today" value={bookedToday.length} sub="arrivals" alert={false} />
          <QueueTile
            label="No next action"
            value={queue.noAction.length}
            sub="nothing scheduled"
            alert={queue.noAction.length > 0}
          />
        </div>

        <WorkQueue
          calls={queue.calls}
          visits={queue.visits}
          noAction={queue.noAction}
          failure={queue.failure}
        />
      </section>

</>
  );
}
