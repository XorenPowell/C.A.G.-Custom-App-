import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { BookCommissionRow, OfferTimingForm, OnlineLeadForm, ReminderRulesForm } from "./DispatchForms";
import AutoRefresh from "@/ui/AutoRefresh";

// Dispatch settings the Local Admin owns: how long offers wait (and how much
// time a worker may ask for), and each dispatcher's commission %.
export default async function DispatchSettingsPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  const [settingsRes, booksRes, rulesRes] = await Promise.all([
    supabase
      .from("settings")
      .select("offer_open_seconds, offer_accept_seconds, need_time_default_minutes, need_time_max_minutes, default_commission_percent, online_lead_minutes_default")
      .eq("id", true)
      .maybeSingle(),
    supabase.from("dispatch_books").select("id, name, owner_id, commission_percent").order("name"),
    supabase.from("job_reminder_rules").select("key, label, minutes_before, at_local_time, enabled").order("sort_order"),
  ]);
  const ownerIds = (booksRes.data ?? []).map((b) => b.owner_id).filter((x): x is string => !!x);
  const ownersRes = ownerIds.length
    ? await supabase.from("profiles").select("id, full_name").in("id", ownerIds)
    : { data: [], error: null };

  const error = settingsRes.error ?? booksRes.error ?? ownersRes.error;
  if (error || !settingsRes.data) {
    return (
      <section className="mx-auto max-w-6xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold">Dispatch</h1>
        <p role="alert" className="card card-pad mt-4 text-sm text-[var(--color-danger)]">
          Could not load the dispatch settings: {error?.message ?? "settings row missing"}
        </p>
      </section>
    );
  }
  const s = settingsRes.data;
  const ownerName = new Map((ownersRes.data ?? []).map((o) => [o.id as string, o.full_name as string]));

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <AutoRefresh seconds={10} />
      <h1 className="font-heading text-2xl font-bold md:text-3xl">Dispatch</h1>
      <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 md:grid-cols-2">
        <div className="card">
          <div className="section-title">Offer timing</div>
          <div className="card-pad">
            <OfferTimingForm
              open={s.offer_open_seconds}
              accept={s.offer_accept_seconds}
              holdDefault={s.need_time_default_minutes}
              holdMax={s.need_time_max_minutes}
            />
          </div>
        </div>
        <div className="card">
          <div className="section-title">Be online by</div>
          <div className="card-pad">
            <OnlineLeadForm minutes={s.online_lead_minutes_default ?? 15} />
          </div>
        </div>
        <div className="card">
          <div className="section-title">Commission per dispatcher</div>
          <p className="muted card-pad pb-0 text-xs">
            Empty uses the company default ({s.default_commission_percent}%). A change applies to that
            dispatcher&apos;s jobs that are not finished yet.
          </p>
          <ul className="divide-y divide-[var(--color-line)]">
            {(booksRes.data ?? []).map((b) => (
              <BookCommissionRow
                key={b.id}
                bookId={b.id}
                name={(b.owner_id && ownerName.get(b.owner_id)) || b.name}
                percent={b.commission_percent === null ? null : Number(b.commission_percent)}
                defaultPercent={Number(s.default_commission_percent)}
              />
            ))}
          </ul>
        </div>
        <div className="card">
          <div className="section-title">Reminder notices</div>
          <div className="card-pad">
            {rulesRes.error ? (
              <p className="muted text-sm">Reminder settings appear once migration 094 is applied.</p>
            ) : (
              <ReminderRulesForm
                rules={(rulesRes.data ?? []).map((r) => ({
                  key: r.key,
                  label: r.label,
                  minutes_before: r.minutes_before,
                  at_local_time: r.at_local_time,
                  enabled: r.enabled,
                }))}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
