"use client";

import { useState } from "react";
import Link from "next/link";
import { submitRequest } from "./actions";
import { saveSmsConsent } from "@/app/actions/sms-consent";
import { SMS_CONSENT_TEXT_CUSTOMER } from "@/lib/sms-consent";
import SmsOptIn from "@/components/SmsOptIn";
import CustomerCard from "@/components/customer/CustomerCard";
import Icon from "@/components/customer/Icon";

// The customer's request form, on the couch-photo background (see the
// Customer screens block in globals.css). Five steps; the call time appears
// under "Call me" instead of on a screen of its own. Answers go to submit_request.

export type QuestionnaireService = { id: string; name: string };

type Book = "Text" | "Call" | "";
type Day = { date: string; from: string; to: string };
type StepKey = "job" | "arrival" | "addresses" | "book" | "contact";

export type SavedAddressOption = { id: string; label: string; address: string };
/** Book again: the service and addresses of an earlier job. */
export type QuestionnairePrefill = { serviceId: string | null; stops: string[]; description?: string };
/** What we already know about the signed-in customer. */
export type QuestionnaireContact = { name: string; phone: string; smsOptedIn: boolean };

const STEPS: StepKey[] = ["job", "arrival", "addresses", "book", "contact"];

const pad = (n: number) => String(n).padStart(2, "0");
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const toMin = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const timeLabel = (m: number) => {
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${pad(m % 60)} ${h < 12 ? "AM" : "PM"}`;
};
const dateLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
};

// Times from 6:00 AM to 10:00 PM, every 30 minutes, as "HH:MM" values.
const TIME_OPTIONS: { value: string; text: string }[] = [];
for (let m = 6 * 60; m <= 22 * 60; m += 30) {
  TIME_OPTIONS.push({ value: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, text: timeLabel(m) });
}

function TimeSelect({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="cust-input">
      <option value="" disabled>
        {placeholder}
      </option>
      {TIME_OPTIONS.map((o) => (
        <option key={o.value} value={o.value}>
          {o.text}
        </option>
      ))}
    </select>
  );
}

type Done = { first: string; message: string; service: string; when: string; stops: string[] };

export default function Questionnaire({
  services,
  savedAddresses = [],
  prefill,
  contact,
}: {
  services: QuestionnaireService[];
  /** The signed-in customer's saved addresses, offered as chips on the addresses step. */
  savedAddresses?: SavedAddressOption[];
  prefill?: QuestionnairePrefill;
  contact: QuestionnaireContact;
}) {
  const [job, setJob] = useState(prefill?.description ?? "");
  const [serviceId, setServiceId] = useState(prefill?.serviceId ?? "");
  const [days, setDays] = useState<Day[]>([{ date: "", from: "", to: "" }]);
  const [stops, setStops] = useState<string[]>(prefill?.stops?.length ? prefill.stops : [""]);
  const [book, setBook] = useState<Book>("");
  const [callDate, setCallDate] = useState("");
  const [callTime, setCallTime] = useState("");
  const [name, setName] = useState(contact.name);
  const [phone, setPhone] = useState(contact.phone);
  const [sms, setSms] = useState(contact.smsOptedIn);
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<"next" | "prev">("next");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);

  const key = STEPS[index];
  const today = todayISO();

  function updateDay(i: number, patch: Partial<Day>) {
    setDays((prev) => prev.map((d, n) => (n === i ? { ...d, ...patch } : d)));
  }
  function setStop(i: number, value: string) {
    setStops((prev) => prev.map((x, n) => (n === i ? value : x)));
  }
  function fillSaved(address: string) {
    setStops((prev) => {
      const empty = prev.findIndex((s) => !s.trim());
      return empty >= 0 ? prev.map((x, n) => (n === empty ? address : x)) : [...prev, address];
    });
  }

  // Returns an error message for the current step, or "" when it is fine.
  function check(step: StepKey): string {
    if (step === "job") return job.trim() ? "" : "Tell us what needs done.";
    if (step === "arrival") {
      for (let i = 0; i < days.length; i++) {
        const d = days[i];
        const pre = days.length > 1 ? `Day ${i + 1}: ` : "";
        if (!d.date) return `${pre}Pick a day.`;
        if (d.date < today) return `${pre}Pick a day that hasn't passed.`;
        if (!d.from || !d.to) return `${pre}Pick an earliest and latest arrival time.`;
        if (toMin(d.to) <= toMin(d.from)) return `${pre}The latest time needs to be after the earliest.`;
      }
      return "";
    }
    if (step === "addresses") return stops.some((s) => s.trim()) ? "" : "Add at least one address.";
    if (step === "book") {
      if (!book) return "Choose text or call.";
      if (book === "Call") {
        if (!callDate) return "Pick a day for the call.";
        if (callDate < today) return "Pick a day that hasn't passed.";
        if (!callTime) return "Pick a time for the call.";
      }
      return "";
    }
    if (!name.trim()) return "Enter your name.";
    if (phone.replace(/\D/g, "").length < 10) return "Enter a 10-digit phone number.";
    return "";
  }

  async function submit() {
    const service = services.find((x) => x.id === serviceId) ?? services[0];
    if (!service) {
      setError("No job type is set up yet. Ask the office to check the request form.");
      return;
    }
    const cleanStops = stops.map((s) => s.trim()).filter(Boolean);
    const windowsText = days
      .map((d) => `${dateLabel(d.date)}, ${timeLabel(toMin(d.from))} to ${timeLabel(toMin(d.to))}`)
      .join(" | ");
    const answers: Record<string, string> = {
      "When would you like the worker(s) to arrive?": windowsText,
      "Book by": book,
    };
    if (book === "Call") answers["Call time"] = `${dateLabel(callDate)} at ${timeLabel(toMin(callTime))}`;

    setBusy(true);
    setError("");
    const result = await submitRequest({
      name: name.trim(),
      phone: phone.trim(),
      email: "",
      serviceCategoryId: service.id,
      answers,
      stops: cleanStops,
      date: days[0].date,
      window: "Specific",
      time: days[0].from,
      parking: "",
      access: "",
      rules: "",
      gate: "",
      description: job.trim(),
      onsiteSame: true,
      onsiteName: "",
      onsitePhone: "",
    });

    if (result.error) {
      setBusy(false);
      setError(`That didn't go through: ${result.error}`);
      return;
    }
    // The opt-in is saved with the exact words shown. The request is already in,
    // so a failure here never undoes it (the account's Text messages page is the fallback).
    if (sms && !contact.smsOptedIn) {
      const fd = new FormData();
      fd.set("agree", "on");
      await saveSmsConsent({}, fd).catch(() => null);
    }
    setBusy(false);
    setDone({
      first: name.trim().split(" ")[0],
      message:
        book === "Call"
          ? "Your request is with your local dispatcher. They will call you at the time you picked."
          : "Your request is with your local dispatcher. We'll let you know the moment your quote is ready.",
      service: service.name,
      when: windowsText.split(" | ")[0],
      stops: cleanStops,
    });
  }

  function next() {
    const msg = check(key);
    if (msg) {
      setError(msg);
      return;
    }
    setError("");
    if (index === STEPS.length - 1) {
      void submit();
      return;
    }
    setDir("next");
    setIndex(index + 1);
  }

  function back() {
    setError("");
    setDir("prev");
    setIndex((i) => Math.max(0, i - 1));
  }

  if (done) {
    return (
      <div className="mx-auto flex w-full max-w-xl flex-col items-center gap-5 pt-10 text-center">
        <div className="rise-in flex flex-col items-center gap-5">
          <span
            aria-hidden
            className="flex size-[88px] items-center justify-center rounded-full bg-[var(--c-good)] text-white shadow-[0_0_28px_var(--c-good-soft)]"
          >
            <Icon name="check" size={44} />
          </span>
          <h1 className="cust-title">Got it, {done.first}.</h1>
          <p className="cust-sub">{done.message}</p>
        </div>
        <CustomerCard className="w-full text-left">
          <p className="cust-eyebrow">Your request</p>
          <p className="text-[17px] font-bold">{done.service}</p>
          <p className="text-[15px] text-[var(--c-muted)]">{done.when}</p>
          <div className="border-t border-[var(--c-border)] pt-3">
            <p className="text-[17px] font-bold">{done.stops.length === 1 ? "1 stop" : `${done.stops.length} stops`}</p>
            <p className="text-[15px] text-[var(--c-muted)]">{done.stops.join(" → ")}</p>
          </div>
        </CustomerCard>
        <Link href="/c/jobs" className="btn btn-primary ui-btn-lg w-full text-[17px]">
          See my job
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <div className="flex min-h-11 items-center justify-between gap-3 text-[14px] font-medium text-white/85">
        {index > 0 ? (
          <button type="button" onClick={back} disabled={busy} className="flex min-h-11 items-center pr-3">
            ‹ Back
          </button>
        ) : (
          <span />
        )}
        <span className="text-white/60">
          {index + 1} of {STEPS.length}
        </span>
      </div>
      <div className="flex gap-1.5" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={index + 1}>
        {STEPS.map((s, i) => (
          <span key={s} className={`h-1 flex-1 rounded-[2px] ${i <= index ? "bg-white" : "bg-white/30"}`} />
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
        noValidate
        className="flex min-w-0 flex-col gap-4"
      >
        <div key={key} className={`flex min-w-0 flex-col gap-4 ${dir === "next" ? "slide-next" : "slide-prev"}`}>
          {key === "job" && (
            <>
              <Heading title="What do you need help with?" hint="Free quote. You don't pay anything until you say yes." />
              <CustomerCard>
                <label className="cust-label" htmlFor="job">
                  Tell us in a sentence or two
                </label>
                <textarea
                  id="job"
                  rows={4}
                  value={job}
                  onChange={(e) => setJob(e.target.value)}
                  placeholder="e.g. Moving a couch and 2 dressers out of a 3rd-floor walk-up"
                  className="cust-input resize-y"
                />
                {services.length > 0 && (
                  <>
                    <p className="cust-label mb-0 mt-1">Or start from</p>
                    <div className="flex flex-wrap gap-2">
                      {services.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          aria-pressed={serviceId === s.id}
                          onClick={() => setServiceId(serviceId === s.id ? "" : s.id)}
                          className={`cust-chip ${serviceId === s.id ? "!bg-[var(--c-pill-on)] !text-white" : ""}`}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </CustomerCard>
            </>
          )}

          {key === "arrival" && (
            <>
              <Heading title="When should we arrive?" hint="Pick a day and an arrival window. Adding a backup day helps us book you faster." />
              {days.map((d, i) => (
                <CustomerCard key={i}>
                  <div className="flex min-h-9 items-center justify-between gap-3">
                    <p className="text-[15px] font-bold">Day {i + 1}</p>
                    {/* A job needs at least one day, so Day 1 has no Remove. */}
                    {i > 0 && (
                      <button
                        type="button"
                        onClick={() => setDays((prev) => prev.filter((_, n) => n !== i))}
                        className="flex min-h-11 items-center text-[14px] font-semibold text-[var(--c-muted)] underline"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  <div>
                    <label className="cust-label" htmlFor={`date-${i}`}>
                      Date
                    </label>
                    <input
                      id={`date-${i}`}
                      type="date"
                      min={today}
                      value={d.date}
                      onChange={(e) => updateDay(i, { date: e.target.value })}
                      className="cust-input"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="min-w-0">
                      <label className="cust-label" htmlFor={`from-${i}`}>
                        Earliest
                      </label>
                      <TimeSelect id={`from-${i}`} value={d.from} onChange={(v) => updateDay(i, { from: v })} placeholder="Earliest" />
                    </div>
                    <div className="min-w-0">
                      <label className="cust-label" htmlFor={`to-${i}`}>
                        Latest
                      </label>
                      <TimeSelect id={`to-${i}`} value={d.to} onChange={(v) => updateDay(i, { to: v })} placeholder="Latest" />
                    </div>
                  </div>
                </CustomerCard>
              ))}
              <button
                type="button"
                onClick={() => setDays((prev) => [...prev, { date: "", from: "", to: "" }])}
                className="btn ui-btn-md w-full"
              >
                + Add a backup day
              </button>
            </>
          )}

          {key === "addresses" && (
            <>
              <Heading title="Where are we going?" hint="Add each stop in order. Your first address connects you with your local dispatcher." />
              <CustomerCard>
                {stops.map((s, i) => {
                  const saved = savedAddresses.find((a) => a.address === s.trim());
                  return (
                    <div key={i} className="flex items-start gap-3">
                      <span
                        aria-hidden
                        className="mt-3 flex size-7 shrink-0 items-center justify-center rounded-full bg-[var(--c-pill-on)] text-[13px] font-bold text-white"
                      >
                        {i + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <input
                          aria-label={`Address ${i + 1}`}
                          value={s}
                          onChange={(e) => setStop(i, e.target.value)}
                          placeholder="Street address, city"
                          className="cust-input"
                        />
                        {saved && <p className="mt-1 text-[13px] text-[var(--c-muted)]">Saved · {saved.label}</p>}
                      </div>
                      {stops.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove address ${i + 1}`}
                          onClick={() => setStops((prev) => prev.filter((_, n) => n !== i))}
                          className="flex size-11 shrink-0 items-center justify-center text-[18px] text-[var(--c-muted)]"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setStops((prev) => [...prev, ""])}
                  className="flex min-h-11 items-center self-start text-[15px] font-semibold text-[var(--c-accent)]"
                >
                  + Add a stop
                </button>
              </CustomerCard>
              {savedAddresses.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[14px] text-white/80">Saved:</span>
                  {savedAddresses.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => fillSaved(a.address)}
                      className="inline-flex min-h-9 items-center rounded-full bg-white/20 px-3.5 text-[13px] font-semibold text-white"
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {key === "book" && (
            <>
              <Heading title="How should we finish booking?" />
              <div className="flex flex-col gap-3">
                {(
                  [
                    { value: "Text", icon: "chat", title: "Text me", note: "Fastest. Your quote arrives by text." },
                    { value: "Call", icon: "phone", title: "Call me", note: "A quick call, usually under 5 minutes." },
                  ] as const
                ).map((o) => {
                  const active = book === o.value;
                  return (
                    <button
                      key={o.value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setBook(o.value)}
                      className={`cust-card flex min-h-[72px] items-center gap-3 text-left ${active ? "!border-2 !border-[var(--c-text)]" : ""}`}
                    >
                      <span
                        className={`flex size-11 shrink-0 items-center justify-center rounded-full ${active ? "bg-[var(--c-pill-on)] text-white" : "bg-[var(--c-raised)]"}`}
                      >
                        <Icon name={o.icon} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[16px] font-bold">{o.title}</span>
                        <span className="block text-[14px] text-[var(--c-muted)]">{o.note}</span>
                      </span>
                      {active && <Icon name="check" />}
                    </button>
                  );
                })}
              </div>
              {book === "Call" && (
                <CustomerCard>
                  <p className="text-[15px] font-bold">Best time to call</p>
                  <div className="grid gap-2.5 sm:grid-cols-[1.35fr_1fr]">
                    <div className="min-w-0">
                      <label className="cust-label" htmlFor="call-date">
                        Day
                      </label>
                      <input
                        id="call-date"
                        type="date"
                        min={today}
                        value={callDate}
                        onChange={(e) => setCallDate(e.target.value)}
                        className="cust-input"
                      />
                    </div>
                    <div className="min-w-0">
                      <label className="cust-label" htmlFor="call-time">
                        Time
                      </label>
                      <TimeSelect id="call-time" value={callTime} onChange={setCallTime} placeholder="Pick a time" />
                    </div>
                  </div>
                </CustomerCard>
              )}
            </>
          )}

          {key === "contact" && (
            <>
              <Heading title="Last thing. Who are we helping?" />
              <CustomerCard>
                <div>
                  <label className="cust-label" htmlFor="name">
                    Full name
                  </label>
                  <input
                    id="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    autoComplete="name"
                    className="cust-input"
                  />
                </div>
                <div>
                  <label className="cust-label" htmlFor="phone">
                    Mobile number
                  </label>
                  <input
                    id="phone"
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(312) 555-0142"
                    className="cust-input"
                  />
                </div>
                <SmsOptIn title="Text me updates about this job" text={SMS_CONSENT_TEXT_CUSTOMER} checked={sms} onChange={setSms} />
              </CustomerCard>
            </>
          )}
        </div>

        {error && (
          <p role="alert" className="rounded-[12px] bg-white px-3 py-2 text-[14px] font-semibold text-[var(--c-danger)]">
            {error}
          </p>
        )}

        <button type="submit" disabled={busy} className="btn btn-primary ui-btn-lg w-full text-[17px]">
          {busy ? "Sending…" : index === STEPS.length - 1 ? "Send request" : "Next"}
        </button>
      </form>
    </div>
  );
}

function Heading({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 className="cust-title">{title}</h1>
      {hint && <p className="cust-sub">{hint}</p>}
    </div>
  );
}
