import Link from "next/link";
import Card from "@/ui/Card";
import SubBar from "../SubBar";
import { dateLongDisplayNoYear, money } from "@/lib/format";
import { earningTotals, getMyEarnings, type EarningRow } from "@/lib/worker-money";

export default async function WorkerEarningsPage() {
  let rows: EarningRow[];
  try {
    rows = await getMyEarnings();
  } catch (e) {
    return (
      <div className="flex flex-col gap-4">
        <SubBar title="Earnings" back="/w" backLabel="Back to jobs" />
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your earnings: {e instanceof Error ? e.message : "try again"}
        </p>
      </div>
    );
  }
  const t = earningTotals(rows);
  const tiles = [
    { label: "This week", value: t.week },
    { label: "This month", value: t.month },
    { label: "This year", value: t.year },
  ];

  return (
    <div className="flex flex-col gap-4">
      <SubBar title="Earnings" back="/w" backLabel="Back to jobs" />
      <div className="grid grid-cols-3 gap-2">
        {tiles.map((x) => (
          <Card key={x.label} className="p-3 text-center">
            <div className="muted text-xs">{x.label}</div>
            <div className="mono pt-1 text-[17px] font-bold">{money(x.value)}</div>
          </Card>
        ))}
      </div>
      <p className="muted text-sm">After the transfer fee, the same as on each job.</p>

      {rows.length === 0 ? (
        <Card className="p-4">
          <p className="muted text-sm">No finished jobs yet. They show up here once a job is done.</p>
        </Card>
      ) : (
        <Card className="px-4">
          <ul>
            {rows.map((r, i) => (
              <li key={r.job_worker_id} className={i === rows.length - 1 ? "" : "border-b border-[var(--c-border)]"}>
                <Link href={`/w/jobs/${r.job_id}`} className="flex min-h-14 items-center gap-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[16px] font-semibold">{r.title || r.job_number}</span>
                    <span className="muted block text-sm">
                      {dateLongDisplayNoYear(r.job_date)} ·{" "}
                      {r.pay_type === "flat" ? "Flat" : `${r.hours ?? 0} hr${r.hours === 1 ? "" : "s"}`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="mono block text-[16px] font-bold">{money(r.net_pay)}</span>
                    <span className="muted block text-xs">{r.pay_status}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
