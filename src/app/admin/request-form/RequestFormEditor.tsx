"use client";

import { useState, useTransition } from "react";
import { saveRequestForm } from "./actions";
import type { RequestForm, RequestQuestion } from "@/lib/request-form";

// Edits the website's job form. Question ids, types, the "Call" option and the
// show-if rule are fixed: the website and the server depend on them. What can
// change is the wording, hints, placeholders, required-ness, the button and
// thank-you text, and the message each option shows.

const TYPE_NAMES: Record<RequestQuestion["type"], string> = {
  longtext: "Long answer",
  text: "Short answer",
  choice: "Pick one",
  schedule: "Days and arrival times",
  datetime: "Day and time",
  addresses: "Addresses",
  fields: "Name and phone",
};

export default function RequestFormEditor({ initial }: { initial: RequestForm }) {
  const [form, setForm] = useState<RequestForm>(initial);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function setQuestion(i: number, patch: Partial<RequestQuestion>) {
    setForm((f) => ({
      ...f,
      questions: f.questions.map((q, n) => (n === i ? { ...q, ...patch } : q)),
    }));
  }

  function setOption(i: number, k: number, doneMessage: string) {
    setForm((f) => ({
      ...f,
      questions: f.questions.map((q, n) =>
        n === i
          ? { ...q, options: (q.options ?? []).map((o, m) => (m === k ? { ...o, doneMessage } : o)) }
          : q,
      ),
    }));
  }

  function setFieldLabel(i: number, k: number, label: string) {
    setForm((f) => ({
      ...f,
      questions: f.questions.map((q, n) =>
        n === i
          ? { ...q, fields: (q.fields ?? []).map((x, m) => (m === k ? { ...x, label } : x)) }
          : q,
      ),
    }));
  }

  function save() {
    setMessage(null);
    startTransition(async () => {
      const result = await saveRequestForm(form);
      setMessage(
        result.error
          ? { kind: "error", text: `Not saved: ${result.error}` }
          : { kind: "ok", text: "Saved. The website shows these questions the next time someone opens it." },
      );
    });
  }

  return (
    <div className="grid min-w-0 grid-cols-1 gap-3">
      <div className="card card-pad grid min-w-0 grid-cols-1 gap-3">
        <h2 className="font-heading text-base font-bold">Buttons and thank-you</h2>
        <div className="field">
          <label className="label" htmlFor="submit-label">Send button text</label>
          <input
            id="submit-label"
            className="input"
            value={form.submitLabel}
            onChange={(e) => setForm({ ...form, submitLabel: e.target.value })}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="done-title">Thank-you title</label>
          <input
            id="done-title"
            className="input"
            value={form.doneTitle}
            onChange={(e) => setForm({ ...form, doneTitle: e.target.value })}
          />
          <p className="muted mt-1 text-xs">Use {"{name}"} for the customer&apos;s first name.</p>
        </div>
        <div className="field">
          <label className="label" htmlFor="done-message">Thank-you message (when no option sets its own)</label>
          <input
            id="done-message"
            className="input"
            value={form.doneMessage}
            onChange={(e) => setForm({ ...form, doneMessage: e.target.value })}
          />
        </div>
      </div>

      {form.questions.map((q, i) => (
        <div key={q.id} className="card card-pad grid min-w-0 grid-cols-1 gap-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-heading text-base font-bold">
              {i + 1}. {TYPE_NAMES[q.type]}
            </h2>
            <span className="muted text-xs">Key: {q.id}</span>
          </div>

          <div className="field">
            <label className="label" htmlFor={`q-${i}`}>Question</label>
            <input
              id={`q-${i}`}
              className="input"
              value={q.question}
              onChange={(e) => setQuestion(i, { question: e.target.value })}
            />
          </div>

          <div className="field">
            <label className="label" htmlFor={`h-${i}`}>Hint under the question (optional)</label>
            <input
              id={`h-${i}`}
              className="input"
              value={q.hint ?? ""}
              onChange={(e) => setQuestion(i, { hint: e.target.value })}
            />
          </div>

          {(q.type === "text" || q.type === "longtext" || q.type === "addresses") && (
            <div className="field">
              <label className="label" htmlFor={`p-${i}`}>Grey example text (optional)</label>
              <input
                id={`p-${i}`}
                className="input"
                value={q.placeholder ?? ""}
                onChange={(e) => setQuestion(i, { placeholder: e.target.value })}
              />
            </div>
          )}

          {(q.type === "schedule" || q.type === "addresses") && (
            <div className="field">
              <label className="label" htmlFor={`a-${i}`}>Add-another button text</label>
              <input
                id={`a-${i}`}
                className="input"
                value={q.addLabel ?? ""}
                onChange={(e) => setQuestion(i, { addLabel: e.target.value })}
              />
            </div>
          )}

          {q.type === "fields" &&
            (q.fields ?? []).map((f, k) => (
              <div key={f.id} className="field">
                <label className="label" htmlFor={`f-${i}-${k}`}>Label for {f.id}</label>
                <input
                  id={`f-${i}-${k}`}
                  className="input"
                  value={f.label}
                  onChange={(e) => setFieldLabel(i, k, e.target.value)}
                />
              </div>
            ))}

          {q.type === "choice" &&
            (q.options ?? []).map((o, k) => (
              <div key={o.label} className="field">
                <label className="label" htmlFor={`o-${i}-${k}`}>
                  Message after &quot;{o.label}&quot;
                </label>
                <input
                  id={`o-${i}-${k}`}
                  className="input"
                  value={o.doneMessage ?? ""}
                  onChange={(e) => setOption(i, k, e.target.value)}
                />
              </div>
            ))}

          {q.id !== "job" && q.id !== "contact" && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={q.required !== false}
                onChange={(e) => setQuestion(i, { required: e.target.checked })}
              />
              Required
            </label>
          )}
        </div>
      ))}

      {message && (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={
            message.kind === "error"
              ? "font-semibold text-[var(--color-danger)]"
              : "font-semibold text-[var(--money)]"
          }
        >
          {message.text}
        </p>
      )}

      <div>
        <button type="button" className="btn btn-primary" onClick={save} disabled={pending}>
          {pending ? "Saving…" : "Save questions"}
        </button>
      </div>
    </div>
  );
}
