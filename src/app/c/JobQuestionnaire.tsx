"use client";

import { useState } from "react";

// The customer's job questionnaire. Nothing is saved yet: a valid submit only
// shows a summary on screen. Connecting it to the database (as a pending
// inquiry) comes later.

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

type DayWindow = { on: boolean; earliest: string; latest: string };
type BookBy = "text" | "call";

const field: React.CSSProperties = {
  width: "100%",
  boxSizing: "border-box",
  background: "#17191c",
  color: "#f5f7fa",
  border: "1px solid #2a2e36",
  borderRadius: "10px",
  padding: "12px",
  fontSize: "16px",
};

const label: React.CSSProperties = {
  display: "block",
  fontWeight: 600,
  margin: "0 0 6px",
};

const section: React.CSSProperties = {
  background: "#17191c",
  border: "1px solid #2a2e36",
  borderRadius: "14px",
  padding: "16px",
  marginBottom: "14px",
};

const lime = "#ccff00";

export default function JobQuestionnaire() {
  const [work, setWork] = useState("");
  const [days, setDays] = useState<DayWindow[]>(
    DAYS.map(() => ({ on: false, earliest: "", latest: "" })),
  );
  const [stops, setStops] = useState<string[]>([""]);
  const [bookBy, setBookBy] = useState<BookBy | "">("");
  const [errors, setErrors] = useState<string[]>([]);
  const [sent, setSent] = useState<null | {
    work: string;
    days: string[];
    stops: string[];
    bookBy: BookBy;
  }>(null);

  function updateDay(i: number, patch: Partial<DayWindow>) {
    setDays((prev) => prev.map((d, idx) => (idx === i ? { ...d, ...patch } : d)));
  }

  function updateStop(i: number, value: string) {
    setStops((prev) => prev.map((s, idx) => (idx === i ? value : s)));
  }

  function removeStop(i: number) {
    setStops((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== i) : prev));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problems: string[] = [];

    if (!work.trim()) problems.push("Tell us what needs done.");

    const dayLines: string[] = [];
    days.forEach((d, i) => {
      if (!d.on) return;
      if (!d.earliest || !d.latest) {
        problems.push(`${DAYS[i]}: set both an earliest and a latest arrival time.`);
      } else if (d.latest < d.earliest) {
        problems.push(`${DAYS[i]}: the latest time is before the earliest.`);
      } else {
        dayLines.push(`${DAYS[i]}: ${d.earliest} to ${d.latest}`);
      }
    });
    if (!days.some((d) => d.on)) problems.push("Pick at least one day.");

    const cleanStops = stops.map((s) => s.trim()).filter(Boolean);
    if (cleanStops.length === 0) problems.push("Add at least one address.");

    if (!bookBy) problems.push("Choose how you want to book: text or call.");

    setErrors(problems);
    if (problems.length > 0 || !bookBy) {
      setSent(null);
      return;
    }
    setSent({ work: work.trim(), days: dayLines, stops: cleanStops, bookBy });
  }

  return (
    <form onSubmit={submit} noValidate>
      {errors.length > 0 && (
        <div
          role="alert"
          style={{
            border: "1px solid #ff5c5c",
            borderRadius: "12px",
            padding: "12px",
            marginBottom: "14px",
            color: "#ff8a8a",
          }}
        >
          <strong>Please fix these:</strong>
          <ul style={{ margin: "6px 0 0", paddingLeft: "20px" }}>
            {errors.map((msg) => (
              <li key={msg}>{msg}</li>
            ))}
          </ul>
        </div>
      )}

      <section style={section}>
        <label htmlFor="work" style={label}>
          What do you need done?
        </label>
        <textarea
          id="work"
          rows={4}
          value={work}
          onChange={(e) => setWork(e.target.value)}
          style={{ ...field, resize: "vertical" }}
        />
      </section>

      <section style={section}>
        <div style={label}>When do you need it?</div>
        <p style={{ color: "#99a1ad", margin: "0 0 10px", fontSize: "14px" }}>
          Pick the days and the earliest and latest arrival time for each.
        </p>
        {DAYS.map((name, i) => {
          const d = days[i];
          return (
            <div
              key={name}
              style={{
                display: "grid",
                gridTemplateColumns: "1fr",
                gap: "8px",
                padding: "10px 0",
                borderTop: i === 0 ? "none" : "1px solid #2a2e36",
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: "10px", fontWeight: 600 }}>
                <input
                  type="checkbox"
                  checked={d.on}
                  onChange={(e) => updateDay(i, { on: e.target.checked })}
                  style={{ width: "20px", height: "20px" }}
                />
                {name}
              </label>
              {d.on && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <div>
                    <label htmlFor={`early-${i}`} style={{ ...label, fontSize: "14px", color: "#99a1ad" }}>
                      Earliest
                    </label>
                    <input
                      id={`early-${i}`}
                      type="time"
                      value={d.earliest}
                      onChange={(e) => updateDay(i, { earliest: e.target.value })}
                      style={field}
                    />
                  </div>
                  <div>
                    <label htmlFor={`late-${i}`} style={{ ...label, fontSize: "14px", color: "#99a1ad" }}>
                      Latest
                    </label>
                    <input
                      id={`late-${i}`}
                      type="time"
                      value={d.latest}
                      onChange={(e) => updateDay(i, { latest: e.target.value })}
                      style={field}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      <section style={section}>
        <div style={label}>Address(es)</div>
        <p style={{ color: "#99a1ad", margin: "0 0 10px", fontSize: "14px" }}>
          Add one line for each stop.
        </p>
        {stops.map((s, i) => (
          <div key={i} style={{ display: "flex", gap: "8px", marginBottom: "8px" }}>
            <input
              aria-label={`Address ${i + 1}`}
              value={s}
              onChange={(e) => updateStop(i, e.target.value)}
              style={{ ...field, flex: 1 }}
            />
            {stops.length > 1 && (
              <button
                type="button"
                onClick={() => removeStop(i)}
                aria-label={`Remove address ${i + 1}`}
                style={{
                  background: "transparent",
                  color: "#f5f7fa",
                  border: "1px solid #2a2e36",
                  borderRadius: "10px",
                  padding: "0 14px",
                  fontSize: "16px",
                }}
              >
                Remove
              </button>
            )}
          </div>
        ))}
        <button
          type="button"
          onClick={() => setStops((prev) => [...prev, ""])}
          style={{
            background: "transparent",
            color: lime,
            border: `1px solid ${lime}`,
            borderRadius: "10px",
            padding: "10px 14px",
            fontSize: "16px",
            fontWeight: 600,
          }}
        >
          Add another address
        </button>
      </section>

      <section style={section}>
        <div style={label}>How would you like to book?</div>
        <div style={{ display: "flex", gap: "8px" }}>
          {(
            [
              ["text", "Text"],
              ["call", "Call"],
            ] as const
          ).map(([value, text]) => {
            const active = bookBy === value;
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => setBookBy(value)}
                style={{
                  flex: 1,
                  height: "48px",
                  borderRadius: "12px",
                  fontSize: "16px",
                  fontWeight: 600,
                  background: active ? lime : "transparent",
                  color: active ? "#0e0f12" : "#f5f7fa",
                  border: `1px solid ${active ? lime : "#2a2e36"}`,
                }}
              >
                {text}
              </button>
            );
          })}
        </div>
      </section>

      <button
        type="submit"
        style={{
          display: "block",
          width: "100%",
          height: "48px",
          background: lime,
          color: "#0e0f12",
          border: "none",
          borderRadius: "12px",
          fontWeight: 600,
          fontSize: "16px",
          cursor: "pointer",
        }}
      >
        Check my request
      </button>

      {sent && (
        <section style={{ ...section, marginTop: "14px", borderColor: lime }}>
          <div style={label}>Your request (not sent yet)</div>
          <p style={{ margin: "0 0 8px" }}>{sent.work}</p>
          <p style={{ margin: "0 0 4px", color: "#99a1ad" }}>Days</p>
          <ul style={{ margin: "0 0 8px", paddingLeft: "20px" }}>
            {sent.days.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p style={{ margin: "0 0 4px", color: "#99a1ad" }}>Addresses</p>
          <ul style={{ margin: "0 0 8px", paddingLeft: "20px" }}>
            {sent.stops.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <p style={{ margin: 0 }}>
            Book by: <strong>{sent.bookBy === "text" ? "Text" : "Call"}</strong>
          </p>
          <p style={{ margin: "10px 0 0", color: "#99a1ad", fontSize: "14px" }}>
            Sending is not connected yet. Nothing has been saved.
          </p>
        </section>
      )}
    </form>
  );
}
