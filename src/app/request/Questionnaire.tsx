"use client";

import { useState } from "react";
import { submitRequest } from "./actions";

// The public job questionnaire (guest form at /request). Wix shows this page
// in an iframe, so it uses its own light look to match callaguychicago.com
// and does not rely on the app's dark theme. Answers go to submit_request.

export type QuestionnaireService = { id: string; name: string };

type Book = "Text" | "Call" | "";
type Day = { date: string; from: string; to: string };

const C = {
  ground: "#EAF0E6",
  card: "#FBFCF8",
  ink: "#0F2A12",
  soft: "#3E5641",
  line: "#0F2A12",
  lime: "#CDEB7B",
  limeSoft: "#EEF7D6",
  go: "#178A3E",
  error: "#A3261B",
};

const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: C.card,
  color: C.ink,
  border: `1.5px solid ${C.ink}55`,
  borderRadius: 6,
  padding: "12px",
  fontSize: 16,
  fontFamily: "inherit",
};

const label: React.CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 600,
  letterSpacing: ".08em",
  textTransform: "uppercase",
  color: C.soft,
  margin: "0 0 6px",
};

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
  const mm = m % 60;
  return `${h % 12 || 12}:${pad(mm)} ${h < 12 ? "AM" : "PM"}`;
};
const dateLabel = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
};

// Times from 6:00 AM to 10:00 PM, every 30 minutes, as "HH:MM" values.
const TIME_OPTIONS: { value: string; text: string }[] = [];
for (let m = 6 * 60; m <= 22 * 60; m += 30) {
  TIME_OPTIONS.push({ value: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`, text: timeLabel(m) });
}

function TimeSelect({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} style={field}>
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

type StepKey = "job" | "arrival" | "addresses" | "book" | "call" | "contact";

export type SavedAddressOption = { id: string; label: string; address: string };
/** Book again: the service and addresses of an earlier job. */
export type QuestionnairePrefill = { serviceId: string | null; stops: string[] };

export default function Questionnaire({
  services,
  savedAddresses = [],
  prefill,
}: {
  services: QuestionnaireService[];
  /** A signed-in customer's saved addresses, offered on the addresses step. */
  savedAddresses?: SavedAddressOption[];
  prefill?: QuestionnairePrefill;
}) {
  const [job, setJob] = useState("");
  const [days, setDays] = useState<Day[]>([{ date: "", from: "", to: "" }]);
  const [stops, setStops] = useState<string[]>(prefill?.stops?.length ? prefill.stops : [""]);
  const [book, setBook] = useState<Book>("");
  const [callDate, setCallDate] = useState("");
  const [callTime, setCallTime] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [index, setIndex] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ first: string; message: string } | null>(null);

  const steps: StepKey[] = [
    "job",
    "arrival",
    "addresses",
    "book",
    ...(book === "Call" ? (["call"] as StepKey[]) : []),
    "contact",
  ];
  const key = steps[index];
  const today = todayISO();

  function updateDay(i: number, patch: Partial<Day>) {
    setDays((prev) => prev.map((d, n) => (n === i ? { ...d, ...patch } : d)));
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
    if (step === "addresses") {
      return stops.some((s) => s.trim()) ? "" : "Add at least one address.";
    }
    if (step === "book") return book ? "" : "Choose text or call.";
    if (step === "call") {
      if (!callDate) return "Pick a day for the call.";
      if (callDate < today) return "Pick a day that hasn't passed.";
      if (!callTime) return "Pick a time for the call.";
      return "";
    }
    if (!name.trim()) return "Enter your first name.";
    if (phone.replace(/\D/g, "").length < 10) return "Enter a 10-digit phone number.";
    return "";
  }

  async function submit() {
    const service = services.find((x) => x.id === prefill?.serviceId) ?? services[0];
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
    if (book === "Call") {
      answers["Call time"] = `${dateLabel(callDate)} at ${timeLabel(toMin(callTime))}`;
    }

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
    setBusy(false);

    if (result.error) {
      setError(`That didn't go through: ${result.error}`);
      return;
    }
    const first = name.trim().split(" ")[0];
    setDone({
      first,
      message:
        book === "Call"
          ? "Great, your local dispatcher will call you at the time you picked."
          : "Great, your local dispatcher will be reaching out shortly.",
    });
  }

  function next() {
    const msg = check(key);
    if (msg) {
      setError(msg);
      return;
    }
    setError("");
    if (index === steps.length - 1) {
      void submit();
      return;
    }
    setIndex(index + 1);
  }

  function back() {
    setError("");
    setIndex((i) => Math.max(0, i - 1));
  }

  const button: React.CSSProperties = {
    background: C.go,
    color: "#fff",
    border: "none",
    borderRadius: 6,
    padding: "14px 22px",
    minHeight: 48,
    fontSize: 16,
    fontWeight: 600,
    cursor: busy ? "default" : "pointer",
    opacity: busy ? 0.7 : 1,
  };

  if (done) {
    return (
      <Shell>
        <div
          style={{
            width: 52,
            height: 52,
            borderRadius: "50%",
            background: C.lime,
            display: "grid",
            placeItems: "center",
            marginBottom: 18,
          }}
          aria-hidden="true"
        >
          ✓
        </div>
        <h2 style={{ fontSize: 28, margin: "0 0 10px", color: C.ink }}>Got it, {done.first}.</h2>
        <p style={{ color: C.soft, fontSize: 16, lineHeight: 1.5, margin: 0 }}>
          Your request is in. {done.message}
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
        <button
          type="button"
          onClick={back}
          disabled={index === 0 || busy}
          style={{
            background: "none",
            border: "none",
            color: C.ink,
            fontWeight: 600,
            fontSize: 14,
            padding: "10px 4px",
            visibility: index === 0 ? "hidden" : "visible",
          }}
        >
          ← Back
        </button>
        <span style={{ fontSize: 11, fontWeight: 600, letterSpacing: ".12em", textTransform: "uppercase", color: C.soft }}>
          Call A Guy Chicago
        </span>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
        noValidate
      >
        {key === "job" && (
          <Step title="What do you need done?" hint="A sentence or two is plenty.">
            <textarea
              aria-label="What do you need done?"
              rows={4}
              value={job}
              onChange={(e) => setJob(e.target.value)}
              placeholder="e.g. Help moving a couch and a bed out of a 3rd-floor walk-up"
              style={{ ...field, resize: "vertical" }}
            />
          </Step>
        )}

        {key === "arrival" && (
          <Step
            title="When would you like the worker(s) to arrive?"
            hint="Pick a day and an arrival window. Add more days if you're flexible."
          >
            {days.map((d, i) => (
              <div key={i} style={{ borderTop: i ? `1px dashed ${C.ink}40` : "none", padding: "14px 0" }}>
                {days.length > 1 && (
                  <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 8 }}>
                    <span style={label}>Day {i + 1}</span>
                    <button
                      type="button"
                      onClick={() => setDays((prev) => prev.filter((_, n) => n !== i))}
                      style={{ background: "none", border: "none", color: C.soft, textDecoration: "underline" }}
                    >
                      Remove
                    </button>
                  </div>
                )}
                <label style={label} htmlFor={`date-${i}`}>
                  Date
                </label>
                <input
                  id={`date-${i}`}
                  type="date"
                  min={today}
                  value={d.date}
                  onChange={(e) => updateDay(i, { date: e.target.value })}
                  style={{ ...field, marginBottom: 10 }}
                />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
                  <div>
                    <label style={label} htmlFor={`from-${i}`}>
                      Earliest
                    </label>
                    <TimeSelect id={`from-${i}`} value={d.from} onChange={(v) => updateDay(i, { from: v })} placeholder="Earliest" />
                  </div>
                  <div>
                    <label style={label} htmlFor={`to-${i}`}>
                      Latest
                    </label>
                    <TimeSelect id={`to-${i}`} value={d.to} onChange={(v) => updateDay(i, { to: v })} placeholder="Latest" />
                  </div>
                </div>
              </div>
            ))}
            <AddButton onClick={() => setDays((prev) => [...prev, { date: "", from: "", to: "" }])}>
              Add another day
            </AddButton>
          </Step>
        )}

        {key === "addresses" && (
          <Step title="Address(es)" hint="Add one line for each stop. The first address decides which dispatcher gets your request.">
            {stops.map((s, i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                {savedAddresses.length > 0 && (
                  <select
                    aria-label={`Use a saved address for address ${i + 1}`}
                    value=""
                    onChange={(e) => {
                      const a = savedAddresses.find((x) => x.id === e.target.value);
                      if (a) setStops((prev) => prev.map((x, n) => (n === i ? a.address : x)));
                    }}
                    style={{ ...field, width: 110, flex: "none" }}
                  >
                    <option value="">Saved</option>
                    {savedAddresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  aria-label={`Address ${i + 1}`}
                  value={s}
                  onChange={(e) => setStops((prev) => prev.map((x, n) => (n === i ? e.target.value : x)))}
                  placeholder="Street address, city"
                  style={{ ...field, flex: 1 }}
                />
                {stops.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setStops((prev) => prev.filter((_, n) => n !== i))}
                    style={{ background: "none", border: `1.5px solid ${C.ink}55`, borderRadius: 6, padding: "0 12px", color: C.ink }}
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
            <AddButton onClick={() => setStops((prev) => [...prev, ""])}>Add another address</AddButton>
          </Step>
        )}

        {key === "book" && (
          <Step title="Would you rather book through text or call?">
            <div style={{ display: "grid", gap: 10 }}>
              {(["Text", "Call"] as const).map((opt) => {
                const active = book === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBook(opt)}
                    style={{
                      textAlign: "left",
                      minHeight: 52,
                      padding: "10px 14px",
                      fontSize: 16,
                      fontWeight: 600,
                      borderRadius: 6,
                      background: active ? C.limeSoft : C.card,
                      border: `1.5px solid ${active ? C.ink : `${C.ink}55`}`,
                      color: C.ink,
                    }}
                  >
                    {opt}
                  </button>
                );
              })}
            </div>
          </Step>
        )}

        {key === "call" && (
          <Step title="When would you be free for a call?" hint="The call is usually no longer than 5 minutes.">
            <div style={{ display: "grid", gridTemplateColumns: "1.35fr 1fr", gap: 10 }}>
              <div>
                <label style={label} htmlFor="call-date">
                  Day
                </label>
                <input
                  id="call-date"
                  type="date"
                  min={today}
                  value={callDate}
                  onChange={(e) => setCallDate(e.target.value)}
                  style={field}
                />
              </div>
              <div>
                <label style={label} htmlFor="call-time">
                  Time
                </label>
                <TimeSelect id="call-time" value={callTime} onChange={setCallTime} placeholder="Pick a time" />
              </div>
            </div>
          </Step>
        )}

        {key === "contact" && (
          <Step title="Just one more thing">
            <div style={{ display: "grid", gap: 16 }}>
              <div>
                <label style={label} htmlFor="name">
                  First name
                </label>
                <input
                  id="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="given-name"
                  style={field}
                />
              </div>
              <div>
                <label style={label} htmlFor="phone">
                  Phone
                </label>
                <input
                  id="phone"
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(312) 555-0142"
                  style={field}
                />
              </div>
            </div>
          </Step>
        )}

        {error && (
          <p role="alert" style={{ color: C.error, fontSize: 14, fontWeight: 500, margin: "12px 0 0" }}>
            {error}
          </p>
        )}

        <div style={{ marginTop: 22 }}>
          <button type="submit" disabled={busy} style={{ ...button, width: "100%" }}>
            {busy ? "Sending…" : index === steps.length - 1 ? "Send request" : "OK"}
          </button>
        </div>
      </form>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        minHeight: "100dvh",
        background: C.ground,
        color: C.ink,
        padding: "24px 16px",
        boxSizing: "border-box",
        fontFamily: "Figtree, ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
      }}
    >
      <div
        style={{
          maxWidth: 560,
          margin: "0 auto",
          background: C.card,
          border: `1.5px solid ${C.line}`,
          borderRadius: 6,
          padding: "20px 20px 24px",
          boxSizing: "border-box",
        }}
      >
        {children}
      </div>
    </div>
  );
}

function Step({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 style={{ fontSize: 28, fontWeight: 800, lineHeight: 1.1, margin: "0 0 8px", letterSpacing: "-0.02em" }}>
        {title}
      </h2>
      {hint && <p style={{ margin: "0 0 18px", fontSize: 15, lineHeight: 1.45, color: C.soft }}>{hint}</p>}
      {children}
    </section>
  );
}

function AddButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        minHeight: 44,
        padding: "10px 14px",
        background: "none",
        color: C.ink,
        border: `1.5px dashed ${C.ink}66`,
        borderRadius: 6,
        fontWeight: 600,
        fontSize: 15,
      }}
    >
      + {children}
    </button>
  );
}
