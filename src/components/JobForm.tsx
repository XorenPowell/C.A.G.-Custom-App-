"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import Link from "next/link";
import SaveBar from "@/components/SaveBar";
import { TIME_STEP_SECONDS } from "@/lib/dates";
import {
  AddButton,
  MoneyInput,
  NumberInput,
  Section as FormSection,
  Select,
  TextArea,
  TextInput,
} from "@/components/Form";
import { saveJob, type JobPayload } from "@/app/actions/jobs";
import { addSeat, deleteSeat } from "@/app/actions/crew";
import SeatItemPicker from "@/components/SeatItemPicker";
import type { CatalogHit } from "@/app/actions/catalog";
import { NO_TRAVEL_ITEM } from "@/lib/travel";
import { optionsFor, type Lists } from "@/lib/lists";
import { calculatedWorkerPay, effectiveWorkerPay, jobTotals, netWorkerPay } from "@/lib/calc";
import { dateLongDisplayNoYear, money, timeDisplay } from "@/lib/format";
import {
  CUSTOMER_TYPES,
  isJobOpen,
  type CustomerType,
  type EntityFull,
  type JobFull,
  type JobStatus,
  type JobWorker,
  type Settings,
} from "@/lib/types";

type FeeState = { description: string; amount: string };

type WindowState = { date: string; start_time: string; end_time: string };

type WorkerState = {
  key: string;
  /** The seat's row id. */
  id: string;
  entity_id: string | null;
  entity_name: string;
  regular_hours: string;
  regular_rate: string;
  travel_hours: string;
  travel_rate: string;
  other_hours: string;
  other_rate: string;
  total_pay_override: string;
  pay_type: "hourly" | "flat";
  flat_pay: string;
  is_leader: boolean;
  /** What the seat is for, e.g. Driver or Helper. */
  role: string;
  /** Hourly seats are paid at least this many hours. */
  min_hours: string;
  /** The catalog item the seat is paid by; its price is the rate or flat pay. */
  catalog_variation_id: string;
  catalog_item_name: string;
  /** Someone is in the seat (an entity). False = an open seat. */
  filled: boolean;
  fees: FeeState[];
};

const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));

/** travelRate: the catalog Travel rate for an open job; null keeps the rate the seat was stored with. */
function toWorkerState(w: JobWorker, entities: EntityFull[], travelRate: number | null): WorkerState {
  return {
    key: w.id,
    id: w.id,
    entity_id: w.entity_id,
    entity_name: w.entity_id
      ? `${entities.find((e) => e.id === w.entity_id)?.entity_name ?? "Removed entity"}${w.crew_member_id ? " (crew member)" : ""}`
      : "Open seat",
    role: w.role ?? "",
    min_hours: str(w.min_hours),
    catalog_variation_id: str(w.catalog_variation_id),
    catalog_item_name: str(w.catalog_item_name),
    filled: !!w.entity_id,
    regular_hours: str(w.regular_hours),
    regular_rate: str(w.regular_rate),
    travel_hours: str(w.travel_hours),
    travel_rate: travelRate === null ? str(w.travel_rate) : String(travelRate),
    other_hours: str(w.other_hours),
    other_rate: str(w.other_rate),
    total_pay_override: str(w.total_pay_override),
    pay_type: w.pay_type ?? "hourly",
    flat_pay: str(w.flat_pay),
    is_leader: w.is_leader,
    fees: (w.job_worker_fees ?? [])
      .slice()
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((f) => ({ description: f.description ?? "", amount: str(f.amount) })),
  };
}

/** Collapsed-summary text for an arrival window's <summary>, e.g. "Thu, Sep 24, 6:00 AM – 8:00 AM". */
function windowSummary(w: WindowState): string {
  const range = w.start_time
    ? w.end_time
      ? `${timeDisplay(w.start_time)} – ${timeDisplay(w.end_time)}`
      : timeDisplay(w.start_time)
    : "";
  return [dateLongDisplayNoYear(w.date), range].filter(Boolean).join(", ");
}

/** Every section of the job ticket is a drop-down. */
function Section(props: Omit<React.ComponentProps<typeof FormSection>, "collapsible">) {
  return <FormSection collapsible {...props} />;
}

/**
 * A section body that is read-only until the dispatcher taps Edit details.
 * The form saves from state (saveJob(payload)), not from a posted <form>, so
 * disabled fields are never dropped or blanked on save.
 */
function Lockable({ locked, children }: { locked: boolean; children: React.ReactNode }) {
  return (
    <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0 disabled:opacity-70">
      {children}
    </fieldset>
  );
}

type SectionKey = "customer" | "details" | "classification" | "scheduling" | "pay" | "costs" | "money" | "summary";

/**
 * Which sections open on their own, by status: the ones the current step
 * needs. Everything else stays on the page, closed, one click away.
 */
const OPEN_FOR: Record<string, SectionKey[]> = {
  "Pending review": ["customer", "details", "classification", "scheduling", "pay", "summary"],
  "Being reviewed": ["customer", "details", "classification", "scheduling", "pay", "summary"],
  Quoted: ["pay", "summary"],
  "Quote accepted": ["scheduling", "pay"],
  Assigned: ["scheduling"],
  "Pending deposit": ["money"],
  Booked: ["scheduling"],
  "Pending balance": ["pay", "costs", "money", "summary"],
};

export default function JobForm({
  job,
  lists,
  entities,
  partnerships,
  settings,
  partnershipReferralId,
  travelRate,
}: {
  job: JobFull | null;
  lists: Lists;
  entities: EntityFull[];
  partnerships: { id: string; business_name: string }[];
  settings: Settings;
  partnershipReferralId: string | null;
  /** Catalog Travel item, per hour. Null = no such item. */
  travelRate: number | null;
}) {
  const router = useRouter();
  const [pending, start] = useGlobalTransition();
  const [error, setError] = useState<string | null>(null);
  const [status, setStatusMsg] = useState<string | null>(null);

  const [form, setForm] = useState({
    customer_name: job?.customer_name ?? "",
    customer_phone: job?.customer_phone ?? "",
    customer_email: job?.customer_email ?? "",
    customer_type: (job?.customer_type ?? "") as CustomerType | "",
    direct_to_worker: job?.direct_to_worker ?? false,
    service_category_id: job?.service_category_id ?? "",
    inquiry_source_id: job?.inquiry_source_id ?? "",
    partnership_id: job?.partnership_id ?? "",
    zone_id: job?.zone_id ?? "",
    status: (job?.status ?? "Pending review") as JobStatus,
    date_of_invoice: job?.date_of_invoice ?? "",
    confirmed_arrival_date: job?.confirmed_arrival_date ?? "",
    confirmed_arrival_time: job?.confirmed_arrival_time?.slice(0, 5) ?? "",
    estimated_duration_minutes: str(job?.estimated_duration_minutes),
    total_invoice_paid: str(job?.total_invoice_paid ?? 0),
    pos_fee_percent: str(job?.pos_fee_percent ?? settings.default_pos_fee_percent),
    total_worker_payout_override: str(job?.total_worker_payout_override),
    invoice_ref: job?.invoice_ref ?? "",
    notes: job?.notes ?? "",
    details: job?.details ?? "",
  });

  const [addresses, setAddresses] = useState<string[]>(
    job?.addresses?.length ? job.addresses : [""],
  );

  const [windows, setWindows] = useState<WindowState[]>(
    [0, 1, 2].map((i) => {
      const w = job?.job_arrival_windows.find((x) => x.sort_order === i);
      return {
        date: w?.date ?? "",
        start_time: w?.start_time?.slice(0, 5) ?? "",
        end_time: w?.end_time?.slice(0, 5) ?? "",
      };
    }),
  );

  // How many of the 3 window slots are shown — starts at 1 (or however many
  // the job already has filled in), with "+ add another" revealing more.
  const [windowCount, setWindowCount] = useState(
    Math.max(1, ...job?.job_arrival_windows.map((w) => w.sort_order + 1) ?? [0]),
  );

  function patchWindow(index: number, next: Partial<WindowState>) {
    setWindows((prev) => prev.map((w, i) => (i === index ? { ...w, ...next } : w)));
    setStatusMsg(null);
  }

  /**
   * Drops a window and closes the gap, so removing the first of three leaves
   * two consecutively numbered windows rather than a blank slot followed by
   * data. The backing array stays three long; the vacated slot moves to the
   * end as a blank.
   *
   * Removing the last remaining window clears it rather than hiding it —
   * there is always one slot on screen to type into. A window with no date is
   * dropped on save, so clearing it is what deletes it from the job.
   */
  function removeWindow(index: number) {
    setWindows((prev) => [
      ...prev.filter((_, i) => i !== index),
      { date: "", start_time: "", end_time: "" },
    ]);
    setWindowCount((n) => Math.max(1, n - 1));
    setStatusMsg(null);
  }

  // Open jobs pay travel at the catalog rate (none = $0); finished ones keep their stored rate.
  const seatTravelRate = isJobOpen(job?.status ?? "Pending review") ? (travelRate ?? 0) : null;

  // Seats still on the job, in order. A seat given back (released) is not shown.
  const [workers, setWorkers] = useState<WorkerState[]>(
    (job?.job_workers ?? [])
      .filter((w) => !w.released_at)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((w) => toWorkerState(w, entities, seatTravelRate)),
  );

  // Seats are added and removed in the Crew panel. When that changes the
  // crew, bring the list here in line and keep any unsaved pay edits.
  const liveSeats = job?.job_workers;
  useEffect(() => {
    if (!liveSeats) return;
    setWorkers((prev) =>
      liveSeats
        .filter((w) => !w.released_at)
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((w) => {
          const fresh = toWorkerState(w, entities, seatTravelRate);
          const kept = prev.find((p) => p.id === w.id);
          // Keep unsaved pay edits; who is in the seat always comes from the server.
          return kept
            ? { ...kept, entity_id: fresh.entity_id, entity_name: fresh.entity_name, filled: fresh.filled }
            : fresh;
        }),
    );
  }, [liveSeats, entities]);

  const [otherCosts, setOtherCosts] = useState<FeeState[]>(
    (job?.job_costs ?? []).map((c) => ({
      description: c.description ?? "",
      amount: str(c.amount),
    })),
  );

  function patch(next: Partial<typeof form>) {
    setForm((f) => ({ ...f, ...next }));
    setStatusMsg(null);
  }

  /** Partnership only applies to the Partnership Referral inquiry source. */
  const showPartnership =
    !!partnershipReferralId && form.inquiry_source_id === partnershipReferralId;

  /** Pre-fills Details from the category's template — but never over existing text. */
  function setServiceCategory(id: string) {
    const template = lists.service_category.find((c) => c.id === id)?.details_template;
    patch({
      service_category_id: id,
      ...(template && !form.details.trim() ? { details: template } : {}),
    });
  }

  function setInquirySource(id: string) {
    patch({
      inquiry_source_id: id,
      partnership_id: id === partnershipReferralId ? form.partnership_id : "",
    });
  }

  /** Adds an open seat (starts like the last one). Saved straight away, not on Save. */
  function addSeatRow() {
    if (!job) return;
    start(async () => {
      setError(null);
      const res = await addSeat(job.id);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }

  function deleteSeatRow(seatId: string) {
    if (!job) return;
    start(async () => {
      setError(null);
      const res = await deleteSeat(job.id, seatId);
      if (res.error) setError(res.error);
      else router.refresh();
    });
  }

  function patchWorker(index: number, next: Partial<WorkerState>) {
    setWorkers((prev) => prev.map((w, i) => (i === index ? { ...w, ...next } : w)));
    setStatusMsg(null);
  }

  /** The item's price is the worker's pay: rate for an hourly item, flat pay for a flat one. */
  function pickItem(index: number, hit: CatalogHit) {
    const price = String(hit.price_cents / 100);
    patchWorker(index, {
      catalog_variation_id: hit.variation_id,
      catalog_item_name: hit.name,
      pay_type: hit.hourly ? "hourly" : "flat",
      regular_rate: hit.hourly ? price : "0",
      flat_pay: hit.hourly ? "" : price,
      min_hours: hit.hourly ? workers[index].min_hours : "",
    });
  }

  /** At most one leader per job — checking one clears the others. */
  function setLeader(index: number, isLeader: boolean) {
    setWorkers((prev) => prev.map((w, i) => ({ ...w, is_leader: i === index && isLeader })));
    setStatusMsg(null);
  }

  function patchOtherCost(index: number, next: Partial<FeeState>) {
    setOtherCosts((prev) => prev.map((c, i) => (i === index ? { ...c, ...next } : c)));
    setStatusMsg(null);
  }

  // The job's own % (its dispatcher's, migration 076); a new job uses the company default.
  const commissionPercent = Number(job?.commission_percent_snapshot ?? settings.default_commission_percent);

  const totals = useMemo(
    () =>
      jobTotals(
        {
          total_invoice_paid: form.total_invoice_paid,
          pos_fee_percent: form.pos_fee_percent,
          total_worker_payout_override: form.total_worker_payout_override,
        },
        workers.map((w) => ({ ...w, fees: w.fees })),
        otherCosts,
        {
          default_commission_percent: commissionPercent,
          deposit_fee_percent: settings.deposit_fee_percent,
        },
      ),
    [form, workers, otherCosts, commissionPercent, settings.deposit_fee_percent],
  );

  // Total Invoice Paid follows the calculated target until money is due: up to
  // Pending balance it always shows the calculation (a number saved earlier
  // was only the calculation at that time, e.g. $5.50 before any pay was set).
  // From Pending balance on, the saved number is Square's real one and is kept
  // until the dispatcher types over it or presses Reset to calculated.
  const [totalInvoicePaidTouched, setTotalInvoicePaidTouched] = useState(
    !!job && ["Pending balance", "Completed"].includes(job.status) && Number(job.total_invoice_paid) !== 0,
  );
  useEffect(() => {
    if (totalInvoicePaidTouched) return;
    setForm((f) => ({ ...f, total_invoice_paid: str(totals.targetTotalInvoice) }));
  }, [totalInvoicePaidTouched, totals.targetTotalInvoice]);

  // Once a job is Booked, its confirmed arrival is fixed and stays fixed
  // through Completed/Cancelled/Lost — candidate windows only make sense
  // pre-Booked (Inquiry, Quoted).
  const isBookedOrLater = !["Pending review", "Being reviewed", "Quoted", "Quote accepted", "Assigned", "Pending deposit"].includes(form.status);

  const payoutOverridden = form.total_worker_payout_override.trim() !== "";
  const netTotalWorkerPayout = netWorkerPay(totals.totalWorkerPayout, settings.transfer_fee_percent);

  function save() {
    start(async () => {
      setError(null);
      setStatusMsg(null);

      const payload: JobPayload = {
        id: job?.id ?? null,
        customer_name: form.customer_name,
        customer_phone: form.customer_phone,
        customer_email: form.customer_email,
        customer_type: form.customer_type || null,
        direct_to_worker: form.direct_to_worker,
        service_category_id: form.service_category_id || null,
        inquiry_source_id: form.inquiry_source_id || null,
        partnership_id: showPartnership ? form.partnership_id || null : null,
        zone_id: form.zone_id || null,
        date_of_invoice: form.date_of_invoice || null,
        arrival_windows: windows.map((w) => ({
          date: w.date || null,
          start_time: w.start_time || null,
          end_time: w.end_time || null,
        })),
        confirmed_arrival_date: form.confirmed_arrival_date || null,
        confirmed_arrival_time: form.confirmed_arrival_time || null,
        estimated_duration_minutes: form.estimated_duration_minutes || null,
        addresses,
        total_invoice_paid: form.total_invoice_paid,
        pos_fee_percent: form.pos_fee_percent,
        total_worker_payout_override: form.total_worker_payout_override || null,
        invoice_ref: form.invoice_ref,
        notes: form.notes,
        details: form.details,
        workers: workers.map((w) => ({
          id: w.id,
          entity_id: w.entity_id,
          regular_hours: w.regular_hours,
          regular_rate: w.regular_rate,
          travel_hours: w.travel_hours,
          travel_rate: w.travel_rate,
          other_hours: w.other_hours,
          other_rate: w.other_rate,
          total_pay_override: w.total_pay_override || null,
          pay_type: w.pay_type,
          flat_pay: w.flat_pay || null,
          is_leader: w.is_leader,
          role: w.role || null,
          min_hours: w.min_hours || null,
          catalog_variation_id: w.catalog_variation_id || null,
          catalog_item_name: w.catalog_item_name || null,
          fees: w.fees,
        })),
        other_costs: otherCosts,
      };

      const res = await saveJob(payload);
      if (!res.ok) {
        setError(res.error ?? "Save failed.");
        return;
      }
      setStatusMsg("Saved.");

      if (!job) {
        router.push(`/jobs/${res.id}`);
      }
      router.refresh();
    });
  }

  const seatsFilled = workers.filter((w) => w.filled).length;
  // From Pending balance on, a seat's hours are what was worked, not the estimate.
  const isDone = ["Pending balance", "Completed"].includes(job?.status ?? "");
  const openNow = OPEN_FOR[job?.status ?? "Pending review"] ?? [];
  const open = (k: SectionKey) => openNow.includes(k);
  // Sections this step doesn't need are read-only until Edit details is tapped.
  // A new job has nothing to protect, so it is never locked.
  const [editAll, setEditAll] = useState(false);
  const lockedFor = (k: SectionKey) => !!job && !editAll && !open(k);
  const anyLocked = !!job && (["customer", "details", "classification", "scheduling", "pay", "costs", "money", "summary"] as SectionKey[]).some((k) => !open(k));

  const addressList = (
    <>
      <span className="label">Addresses / stops</span>
    {addresses.map((a, i) => (
      <div key={i} className="mb-2 flex gap-2">
        <input
          className="input"
          value={a}
          placeholder={i === 0 ? "First stop" : `Stop ${i + 1}`}
          onChange={(e) =>
            setAddresses((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))
          }
        />
        <button
          type="button"
          className="btn btn-sm btn-danger shrink-0"
          onClick={() => setAddresses((prev) => prev.filter((_, j) => j !== i))}
        >
          Remove
        </button>
      </div>
    ))}
    <AddButton onClick={() => setAddresses((p) => [...p, ""])}>Add stop</AddButton>
    </>
  );

  // A new job is only the inquiry: who, where and what. Everything else is set on the ticket.
  if (!job) {
    return (
      <>
        <Section title="Customer" defaultOpen>
          <div className="grid-form">
            <TextInput label="Name" value={form.customer_name} onChange={(e) => patch({ customer_name: e.target.value })} />
            <TextInput
              label="Phone"
              type="tel"
              inputMode="tel"
              value={form.customer_phone}
              onChange={(e) => patch({ customer_phone: e.target.value })}
            />
            <TextInput
              label="Email"
              type="email"
              inputMode="email"
              value={form.customer_email}
              onChange={(e) => patch({ customer_email: e.target.value })}
            />
          </div>
        </Section>
        <Section title="Addresses / stops" defaultOpen>
          {addressList}
        </Section>
        <Section title="Details" defaultOpen>
          <TextArea
            value={form.details}
            onChange={(e) => patch({ details: e.target.value })}
            placeholder="Parking, gate codes, access instructions — anything worth texting to the customer or worker."
          />
        </Section>
        <SaveBar onSave={save} pending={pending} status={status} error={error} label="Create job" />
      </>
    );
  }

  return (
    <>
      {anyLocked && (
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="min-w-0 text-[13px] text-[var(--c-muted)]">
            {editAll ? "Every section is open to edit." : "Sections this step doesn't need are read-only."}
          </p>
          <button type="button" className="btn btn-sm shrink-0" onClick={() => setEditAll((v) => !v)}>
            {editAll ? "Lock details" : "Edit details"}
          </button>
        </div>
      )}

      {/* ---------- customer ---------- */}
      <Section title="Customer" defaultOpen={open("customer")}>
<Lockable locked={lockedFor("customer")}>
        <div className="grid-form">
          <TextInput
            label="Name"
            value={form.customer_name}
            onChange={(e) => patch({ customer_name: e.target.value })}
          />
          <TextInput
            label="Phone"
            type="tel"
            inputMode="tel"
            value={form.customer_phone}
            onChange={(e) => patch({ customer_phone: e.target.value })}
          />
          <TextInput
            label="Email"
            type="email"
            inputMode="email"
            value={form.customer_email}
            onChange={(e) => patch({ customer_email: e.target.value })}
          />
          <Select
            label="Type"
            value={form.customer_type}
            onChange={(e) => patch({ customer_type: e.target.value as CustomerType | "" })}
          >
            <option value="">— select —</option>
            {CUSTOMER_TYPES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
        </div>
      </Lockable>
      </Section>

      {/* ---------- details ---------- */}
      <Section title="Details" defaultOpen={open("details")}>
<Lockable locked={lockedFor("details")}>
        <TextArea
          value={form.details}
          onChange={(e) => patch({ details: e.target.value })}
          placeholder="Parking, gate codes, access instructions — anything worth texting to the customer or worker."
        />
      </Lockable>
      </Section>

      {/* ---------- classification ---------- */}
      <Section title="Classification" defaultOpen={open("classification")}>
<Lockable locked={lockedFor("classification")}>
        <div className="grid-form">
          <Select
            label="Service category"
            value={form.service_category_id}
            onChange={(e) => setServiceCategory(e.target.value)}
          >
            <option value="">— select —</option>
            {optionsFor(lists.service_category, form.service_category_id || null).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          <Select
            label="Inquiry source"
            value={form.inquiry_source_id}
            onChange={(e) => setInquirySource(e.target.value)}
          >
            <option value="">— select —</option>
            {optionsFor(lists.inquiry_source, form.inquiry_source_id || null).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>

          {showPartnership && (
            <Select
              label="Partnership"
              value={form.partnership_id}
              onChange={(e) => patch({ partnership_id: e.target.value })}
              hint="Shown because the inquiry source is Partnership Referral."
            >
              <option value="">— select —</option>
              {partnerships.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.business_name}
                </option>
              ))}
            </Select>
          )}

          <Select
            label="Zone"
            value={form.zone_id}
            onChange={(e) => patch({ zone_id: e.target.value })}
          >
            <option value="">— select —</option>
            {optionsFor(lists.zone, form.zone_id || null).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>


        </div>

        <label className="flex cursor-pointer items-start gap-2">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--color-accent)]"
            checked={form.direct_to_worker}
            onChange={(e) => patch({ direct_to_worker: e.target.checked })}
          />
          <span>
            <span className="text-sm font-semibold">Direct to worker</span>
            <span className="muted block text-xs">
              Passed straight to a worker, so no money runs through you. Invoice, payout,
              fees and commission all read zero. The job still moves through the pipeline
              and still needs following up.
            </span>
          </span>
        </label>
      </Lockable>
      </Section>

      {/* ---------- scheduling ---------- */}
      <Section title="Scheduling" defaultOpen={open("scheduling")}>
<Lockable locked={lockedFor("scheduling")}>
        <div className="grid-form">
          <NumberInput
            label="Estimated duration (minutes)"
            step="15"
            min={0}
            value={form.estimated_duration_minutes}
            onChange={(e) => patch({ estimated_duration_minutes: e.target.value })}
          />
        </div>

        {(isBookedOrLater || form.status === "Assigned" || form.status === "Pending deposit") && (
          <>
            <p className="muted mb-2 text-xs">
              {isBookedOrLater
                ? "Job is Booked — this is the confirmed schedule, not a candidate window."
                : "Set the confirmed arrival from the crew's availability (Crew panel) before booking."}
            </p>
            <div className="grid-form">
              <TextInput
                label="Confirmed arrival date"
                type="date"
                value={form.confirmed_arrival_date}
                onChange={(e) => patch({ confirmed_arrival_date: e.target.value })}
              />
              <TextInput
                label="Confirmed arrival time"
                type="time" step={TIME_STEP_SECONDS}
                value={form.confirmed_arrival_time}
                onChange={(e) => patch({ confirmed_arrival_time: e.target.value })}
              />
            </div>
          </>
        )}
        {!isBookedOrLater && (
          <>
            <p className="muted mb-2 text-xs">
              Up to three optional arrival windows — fill in what you know.
            </p>
            <div className="flex flex-col gap-2">
              {windows.slice(0, windowCount).map((w, i) => (
                <details key={i} className="border border-[var(--color-line)]">
                  <summary className="label flex cursor-pointer list-none items-center justify-between gap-2 p-2">
                    <span className="min-w-0 truncate">
                      Arrival window {i + 1}
                      {w.date ? ` — ${windowSummary(w)}` : ""}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm btn-danger shrink-0"
                      aria-label={`Remove arrival window ${i + 1}`}
                      onClick={(e) => {
                        // The click would otherwise bubble to <summary> and
                        // toggle the panel open as it is being removed.
                        e.preventDefault();
                        e.stopPropagation();
                        removeWindow(i);
                      }}
                    >
                      Remove
                    </button>
                  </summary>
                  <div className="grid-form p-2 pt-0">
                    <TextInput
                      label="Date"
                      type="date"
                      value={w.date}
                      onChange={(e) => patchWindow(i, { date: e.target.value })}
                    />
                    <TextInput
                      label="Start time"
                      type="time" step={TIME_STEP_SECONDS}
                      value={w.start_time}
                      onChange={(e) => patchWindow(i, { start_time: e.target.value })}
                    />
                    <TextInput
                      label="End time"
                      type="time" step={TIME_STEP_SECONDS}
                      value={w.end_time}
                      onChange={(e) => patchWindow(i, { end_time: e.target.value })}
                    />
                  </div>
                </details>
              ))}
              {windowCount < 3 && (
                <button
                  type="button"
                  className="btn btn-sm self-start"
                  onClick={() => setWindowCount((n) => n + 1)}
                >
                  + Add another arrival window
                </button>
              )}
            </div>
          </>
        )}

        {addressList}
      </Lockable>
      </Section>

      {/* ---------- workers ---------- */}
      <Section
        title={`Seats (${seatsFilled} of ${workers.length} filled)`}
        defaultOpen={open("pay")}
        action={
          job ? (
            <button type="button" className="btn btn-sm" disabled={pending} onClick={addSeatRow}>
              + Add seat
            </button>
          ) : undefined
        }
      >
<Lockable locked={lockedFor("pay")}>
        <p className="muted mb-2 text-xs">
          Each seat has its own role and pay; the quote is the sum of the seats. Until the job
          is done these figures are the estimate. At Pending balance they are corrected to what
          actually happened. Each worker sees only their own pay. Workers go into seats in the
          Crew panel above.
        </p>

        {travelRate === null && <p className="mb-2 text-sm font-bold text-[var(--c-danger)]">{NO_TRAVEL_ITEM} Travel is $0 until then.</p>}

        {workers.map((w, i) => {
          const calc = calculatedWorkerPay(w);
          const eff = effectiveWorkerPay(w);
          const overridden = w.total_pay_override.trim() !== "";
          // Pay fields appear once an item is chosen, or at once on a seat already priced by hand.
          const showPay =
            !!w.catalog_variation_id ||
            [w.regular_hours, w.regular_rate, w.flat_pay, w.travel_hours, w.other_hours, w.total_pay_override].some(
              (v) => Number(v) !== 0,
            ) ||
            w.fees.length > 0;

          return (
            <div key={w.key} className="row-repeat mb-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="font-bold">
                  Seat {i + 1}
                  {" · "}
                  {w.entity_id ? (
                    <Link href={`/roster/${w.entity_id}`} className="link">
                      {w.entity_name}
                    </Link>
                  ) : (
                    <span className="muted font-normal">{w.entity_name}</span>
                  )}
                </span>
                {!w.filled && workers.length > 1 && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={pending}
                    onClick={() => deleteSeatRow(w.id)}
                  >
                    Delete seat
                  </button>
                )}
              </div>

              <TextInput
                label="Role"
                placeholder="Driver, Helper…"
                value={w.role}
                onChange={(e) => patchWorker(i, { role: e.target.value })}
              />

              {w.filled && (
                <label className="mb-2 flex items-center gap-1.5 text-sm">
                  <input
                    type="checkbox"
                    checked={w.is_leader}
                    onChange={(e) => setLeader(i, e.target.checked)}
                    className="size-4 accent-[var(--color-accent)]"
                  />
                  Leader
                </label>
              )}

              <SeatItemPicker
                name={w.catalog_item_name}
                price={w.catalog_variation_id ? Number(w.pay_type === "flat" ? w.flat_pay : w.regular_rate) : null}
                hourly={w.pay_type === "hourly"}
                onPick={(hit) => pickItem(i, hit)}
              />

              {showPay && (
              <>
              {!w.catalog_variation_id && (
                <Select
                  label="Pay type"
                  value={w.pay_type}
                  onChange={(e) => patchWorker(i, { pay_type: e.target.value as "hourly" | "flat" })}
                >
                  <option value="hourly">Hourly</option>
                  <option value="flat">Flat</option>
                </Select>
              )}

              {w.pay_type === "flat" && !w.catalog_variation_id && (
                <MoneyInput
                  label="Flat pay"
                  value={w.flat_pay}
                  onChange={(e) => patchWorker(i, { flat_pay: e.target.value })}
                />
              )}

              {w.pay_type === "hourly" && (
              <div className="grid grid-cols-2 gap-x-3">
                {!w.catalog_variation_id && (
                  <>
                    <MoneyInput
                      label="Hourly rate"
                      value={w.regular_rate}
                      onChange={(e) => patchWorker(i, { regular_rate: e.target.value })}
                    />
                    <span />
                  </>
                )}
                <NumberInput
                  label={isDone ? "Hours worked" : "Estimated hrs"}
                  step="0.25"
                  value={w.regular_hours}
                  onChange={(e) => patchWorker(i, { regular_hours: e.target.value })}
                />
                <NumberInput
                  label="Minimum hrs"
                  step="0.25"
                  value={w.min_hours}
                  onChange={(e) => patchWorker(i, { min_hours: e.target.value })}
                />
                <NumberInput
                  label="Travel hrs"
                  step="0.25"
                  value={w.travel_hours}
                  onChange={(e) => patchWorker(i, { travel_hours: e.target.value })}
                />
                <p className="muted self-end pb-2 text-xs">
                  {travelRate === null ? "No Travel item" : `Travel ${money(travelRate)}/hr`}
                </p>
                <NumberInput
                  label="Other hrs"
                  step="0.25"
                  value={w.other_hours}
                  onChange={(e) => patchWorker(i, { other_hours: e.target.value })}
                />
                <MoneyInput
                  label="Other rate"
                  value={w.other_rate}
                  onChange={(e) => patchWorker(i, { other_rate: e.target.value })}
                />
              </div>
              )}

              <span className="label">Fees</span>
              {w.fees.map((f, fi) => (
                <div key={fi} className="mb-1 flex gap-1">
                  <input
                    className="input"
                    placeholder="Description"
                    value={f.description}
                    onChange={(e) =>
                      patchWorker(i, {
                        fees: w.fees.map((x, j) =>
                          j === fi ? { ...x, description: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <input
                    className="input w-28 shrink-0"
                    type="number"
                    step="0.01"
                    inputMode="decimal"
                    placeholder="0.00"
                    value={f.amount}
                    onChange={(e) =>
                      patchWorker(i, {
                        fees: w.fees.map((x, j) =>
                          j === fi ? { ...x, amount: e.target.value } : x,
                        ),
                      })
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-sm btn-danger shrink-0"
                    onClick={() =>
                      patchWorker(i, { fees: w.fees.filter((_, j) => j !== fi) })
                    }
                  >
                    ✕
                  </button>
                </div>
              ))}
              <AddButton
                onClick={() =>
                  patchWorker(i, { fees: [...w.fees, { description: "", amount: "" }] })
                }
              >
                Add fee
              </AddButton>

              {/* worker_total_pay — calculated, with an editable override */}
              <div className="mt-3 border-t border-[var(--color-line)] pt-2">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="font-semibold">Worker pay (billed)</span>
                  <span className="mono text-base font-bold">{money(eff)}</span>
                </div>
                <div className="muted text-xs">
                  Calculated: {money(calc)}
                  {overridden && " — overridden below"}
                </div>
                <div className="mt-1 flex items-center justify-between gap-2 text-sm">
                  <span>Net after {settings.transfer_fee_percent}% transfer fee</span>
                  <span className="mono">{money(netWorkerPay(eff, settings.transfer_fee_percent))}</span>
                </div>
                <div className="mt-1 flex items-end gap-2">
                  <div className="flex-1">
                    <MoneyInput
                      label="Override"
                      placeholder="auto"
                      value={w.total_pay_override}
                      onChange={(e) => patchWorker(i, { total_pay_override: e.target.value })}
                      className="mb-0"
                    />
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm mb-3"
                    disabled={!overridden}
                    onClick={() => patchWorker(i, { total_pay_override: "" })}
                  >
                    Reset to auto
                  </button>
                </div>
              </div>
              </>
              )}
            </div>
          );
        })}
      </Lockable>
      </Section>

      {/* ---------- other job costs ---------- */}
      <Section title="Other job costs" defaultOpen={open("costs")}>
<Lockable locked={lockedFor("costs")}>
        <p className="muted mb-2 text-xs">
          Ad-hoc costs (parking, supplies, etc.) — added to worker pay and CAG before
          commission % and POS fee % are calculated.
        </p>
        {otherCosts.map((c, i) => (
          <div key={i} className="mb-1 flex gap-1">
            <input
              className="input"
              placeholder="Description"
              value={c.description}
              onChange={(e) => patchOtherCost(i, { description: e.target.value })}
            />
            <input
              className="input w-28 shrink-0"
              type="number"
              step="0.01"
              inputMode="decimal"
              placeholder="0.00"
              value={c.amount}
              onChange={(e) => patchOtherCost(i, { amount: e.target.value })}
            />
            <button
              type="button"
              className="btn btn-sm btn-danger shrink-0"
              onClick={() => setOtherCosts((prev) => prev.filter((_, j) => j !== i))}
            >
              Remove
            </button>
          </div>
        ))}
        <AddButton
          onClick={() => setOtherCosts((prev) => [...prev, { description: "", amount: "" }])}
        >
          Add cost
        </AddButton>
      </Lockable>
      </Section>

      {/* ---------- money ---------- */}
      <Section title="Money" defaultOpen={open("money")}>
<Lockable locked={lockedFor("money")}>
        <div className="grid-form">
          <div className="field">
            <span className="label">Invoice date</span>
            <div className="flex items-center gap-2">
              <input
                type="date"
                className="input"
                value={form.date_of_invoice}
                onChange={(e) => patch({ date_of_invoice: e.target.value })}
              />
              <button
                type="button"
                className="btn btn-sm shrink-0"
                disabled={!form.date_of_invoice}
                onClick={() => patch({ date_of_invoice: "" })}
              >
                Clear
              </button>
            </div>
            <p className="mt-1 text-xs text-[var(--color-muted)]">
              Drives week/month grouping and the dashboard date range.
            </p>
          </div>

          <NumberInput
            label="POS fee %"
            step="0.1"
            value={form.pos_fee_percent}
            onChange={(e) => patch({ pos_fee_percent: e.target.value })}
            hint={`Default is ${settings.default_pos_fee_percent}% — editable per job.`}
          />
          <TextInput
            label="Invoice ref (Square)"
            value={form.invoice_ref}
            onChange={(e) => patch({ invoice_ref: e.target.value })}
            hint="Optional — Square invoice number or link."
          />
        </div>
        <div className="mt-2 flex items-end gap-2">
          <div className="flex-1">
            <MoneyInput
              label="Total invoice paid"
              value={form.total_invoice_paid}
              onChange={(e) => {
                setTotalInvoicePaidTouched(true);
                patch({ total_invoice_paid: e.target.value });
              }}
              className="mb-0"
              hint={
                totalInvoicePaidTouched
                  ? `Calculated: ${money(totals.targetTotalInvoice)}`
                  : "Auto-filled from the calculation below — type over it if Square's real number differs."
              }
            />
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!totalInvoicePaidTouched}
            onClick={() => setTotalInvoicePaidTouched(false)}
          >
            Reset to calculated
          </button>
        </div>
      </Lockable>
      </Section>

      {/* ---------- financial summary ---------- */}
      <Section title="Financial summary" defaultOpen={open("summary")}>
<Lockable locked={lockedFor("summary")}>
        <dl className="text-sm">
          <SummaryRow
            label="Worker pay (billed)"
            value={money(totals.totalWorkerPayout)}
            note={
              payoutOverridden
                ? `overridden — calculated ${money(totals.calculatedWorkerPayout)}`
                : undefined
            }
          />
          {totals.otherCostsTotal !== 0 && (
            <SummaryRow label="Other job costs" value={money(totals.otherCostsTotal)} />
          )}
          <SummaryRow
            label={`Commission (${commissionPercent}%)`}
            value={money(totals.commissionTarget)}
          />
          <SummaryRow
            label={`POS fee (${form.pos_fee_percent || 0}%)`}
            value={money(totals.posFeeAmount)}
          />
          <SummaryRow label="CAG" value={money(totals.cagTarget)} />
          <SummaryRow label="Target invoice" value={money(totals.targetTotalInvoice)} strong />
        </dl>

        <p className="muted mb-1 mt-3 text-xs">Real take, from the actual Total Invoice Paid above:</p>
        <dl className="text-sm">
          <SummaryRow label="Total invoice paid" value={money(Number(form.total_invoice_paid) || 0)} />
          <SummaryRow
            label="Commission"
            value={money(totals.commissionAmount)}
            strong
            tone={totals.commissionAmount < 0 ? "bad" : "good"}
          />
          <SummaryRow label="CAG" value={money(totals.cagAmount)} strong tone="good" />
          <SummaryRow
            label={`Total worker payout (${settings.transfer_fee_percent}% adjusted)`}
            value={money(netTotalWorkerPayout)}
          />
        </dl>

        <div className="mt-3 flex items-end gap-2 border-t border-[var(--color-line)] pt-2">
          <div className="flex-1">
            <MoneyInput
              label="Override total worker payout"
              placeholder="auto"
              value={form.total_worker_payout_override}
              onChange={(e) => patch({ total_worker_payout_override: e.target.value })}
              className="mb-0"
            />
          </div>
          <button
            type="button"
            className="btn btn-sm mb-3"
            disabled={!payoutOverridden}
            onClick={() => patch({ total_worker_payout_override: "" })}
          >
            Reset to auto
          </button>
        </div>
      </Lockable>
      </Section>

      {/* ---------- notes ---------- */}
      <Section title="Notes">
        <TextArea
          value={form.notes}
          onChange={(e) => patch({ notes: e.target.value })}
          placeholder="Anything the dispatcher needs on this job."
        />
      </Section>

      <SaveBar onSave={save} pending={pending} status={status} error={error} label="Save job" />
    </>
  );
}

function SummaryRow({
  label,
  value,
  note,
  strong,
  tone,
}: {
  label: string;
  value: string;
  note?: string;
  strong?: boolean;
  tone?: "good" | "bad";
}) {
  const color =
    tone === "bad"
      ? "text-[var(--color-danger)]"
      : tone === "good"
        ? "text-[var(--color-good)]"
        : "";
  return (
    <div
      className={`flex items-baseline justify-between gap-2 border-b border-[var(--color-line-soft)] py-1.5 last:border-0 ${
        strong ? "font-bold" : ""
      }`}
    >
      <dt>
        {label}
        {note && <span className="muted block text-xs font-normal">{note}</span>}
      </dt>
      <dd className={`mono shrink-0 ${color}`}>{value}</dd>
    </div>
  );
}
