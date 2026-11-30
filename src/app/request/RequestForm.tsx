"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { submitRequest, type RequestInput, type RequestResult } from "./actions";

export type RequestService = { id: string; name: string };

export type RequestQuestion = {
  id: string;
  service_category_id: string;
  label: string;
  answer_type: "text" | "checkbox" | "number" | "choice";
  choices: string[];
  required: boolean;
  sort_order: number;
};

type WindowName = RequestInput["window"];

const WINDOWS: WindowName[] = ["Morning", "Afternoon", "Evening", "Specific"];
const TITLES = [
  "Service",
  "Where",
  "When",
  "Site details",
  "What needs doing",
  "Who will be there",
  "Your details",
  "Review",
];
const TOTAL = 8;

type Props = {
  services: RequestService[];
  questions: RequestQuestion[];
  isCustomer: boolean;
};

type FormState = {
  serviceId: string;
  answers: Record<string, string>;
  stops: string[];
  date: string;
  window: WindowName | "";
  time: string;
  parking: string;
  access: string;
  rules: string;
  gate: string;
  description: string;
  onsiteSame: boolean;
  onsiteName: string;
  onsitePhone: string;
  name: string;
  phone: string;
  email: string;
};

const EMPTY: FormState = {
  serviceId: "",
  answers: {},
  stops: [""],
  date: "",
  window: "",
  time: "",
  parking: "",
  access: "",
  rules: "",
  gate: "",
  description: "",
  onsiteSame: true,
  onsiteName: "",
  onsitePhone: "",
  name: "",
  phone: "",
  email: "",
};

const filled = (s: string) => s.trim() !== "";

function answerFilled(q: RequestQuestion, answers: Record<string, string>): boolean {
  const v = answers[q.id];
  return v !== undefined && v.trim() !== "";
}

/** The labels still missing for one step. An empty list means the step is valid. */
function stepProblems(step: number, f: FormState, questions: RequestQuestion[]): string[] {
  switch (step) {
    case 1: {
      if (!f.serviceId) return ["Choose a service"];
      return questions
        .filter((q) => q.service_category_id === f.serviceId && q.required)
        .filter((q) => !answerFilled(q, f.answers))
        .map((q) => q.label);
    }
    case 2:
      return filled(f.stops[0] ?? "") ? [] : ["Address (first stop)"];
    case 3: {
      const out: string[] = [];
      if (!filled(f.date)) out.push("Date");
      if (!f.window) out.push("Window");
      if (f.window === "Specific" && !filled(f.time)) out.push("Time");
      return out;
    }
    case 4: {
      const out: string[] = [];
      if (!filled(f.parking)) out.push("Parking and loading");
      if (!filled(f.access)) out.push("Floor and access");
      if (!filled(f.rules)) out.push("Building rules");
      return out;
    }
    case 5:
      return filled(f.description) ? [] : ["Job description"];
    case 6: {
      if (f.onsiteSame) return [];
      const out: string[] = [];
      if (!filled(f.onsiteName)) out.push("On-site contact name");
      if (!filled(f.onsitePhone)) out.push("On-site contact phone");
      return out;
    }
    case 7: {
      const out: string[] = [];
      if (!filled(f.name)) out.push("Name");
      if (!filled(f.phone)) out.push("Phone");
      return out;
    }
    default:
      return [];
  }
}

const pillClass = (on: boolean) => `pill shrink-0 min-h-12 px-4 text-sm ${on ? "pill-active" : ""}`;

export default function RequestForm({ services, questions, isCustomer }: Props) {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState<FormState>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ jobNumber?: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const serviceQuestions = questions.filter((q) => q.service_category_id === form.serviceId);
  const problems = stepProblems(step, form, questions);

  function chooseService(id: string) {
    // Answers belong to one service's questions, so a new service starts clean.
    setForm((f) => (f.serviceId === id ? f : { ...f, serviceId: id, answers: {} }));
  }

  function setAnswer(id: string, value: string) {
    setForm((f) => ({ ...f, answers: { ...f.answers, [id]: value } }));
  }

  function setStop(index: number, value: string) {
    setForm((f) => ({ ...f, stops: f.stops.map((s, i) => (i === index ? value : s)) }));
  }

  function addStop() {
    setForm((f) => ({ ...f, stops: [...f.stops, ""] }));
  }

  function removeStop(index: number) {
    setForm((f) => ({ ...f, stops: f.stops.filter((_, i) => i !== index) }));
  }

  function next() {
    setError(null);
    setStep((s) => Math.min(TOTAL, s + 1));
  }

  function back() {
    setError(null);
    setStep((s) => Math.max(1, s - 1));
  }

  function send() {
    setError(null);
    const everyProblem = [1, 2, 3, 4, 5, 6, 7].flatMap((s) => stepProblems(s, form, questions));
    if (everyProblem.length > 0) {
      setError(`Still needed: ${everyProblem.join(", ")}. Go back and fill it in.`);
      return;
    }

    const answers: Record<string, string> = {};
    for (const q of serviceQuestions) {
      const v = form.answers[q.id];
      if (v !== undefined && v.trim() !== "") answers[q.id] = v.trim();
    }

    const input: RequestInput = {
      name: form.name.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      serviceCategoryId: form.serviceId,
      answers,
      stops: form.stops.map((s) => s.trim()).filter(filled),
      date: form.date,
      window: form.window as WindowName,
      time: form.window === "Specific" ? form.time : "",
      parking: form.parking.trim(),
      access: form.access.trim(),
      rules: form.rules.trim(),
      gate: form.gate.trim(),
      description: form.description.trim(),
      onsiteSame: form.onsiteSame,
      onsiteName: form.onsiteSame ? "" : form.onsiteName.trim(),
      onsitePhone: form.onsiteSame ? "" : form.onsitePhone.trim(),
    };

    startTransition(async () => {
      try {
        const res: RequestResult = await submitRequest(input);
        if (res.error) {
          setError(res.error);
        } else {
          setDone({ jobNumber: res.jobNumber });
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not send the request. Try again.");
      }
    });
  }

  if (done) {
    return (
      <section className="card card-pad">
        <h2 className="font-heading text-xl font-bold">Request sent</h2>
        {done.jobNumber ? (
          <p className="mt-2 text-base">
            Job number <span className="mono font-bold">{done.jobNumber}</span>
          </p>
        ) : null}
        {isCustomer ? (
          <Link href="/c" className="btn btn-primary mt-5 min-h-12 w-full">
            Back to home
          </Link>
        ) : (
          <p className="muted mt-4 text-base">
            We have your request. Keep using this device to see it.
          </p>
        )}
      </section>
    );
  }

  let body: React.ReactNode;

  if (step === 1) {
    body = (
      <>
        {services.length === 0 ? (
          <p className="muted">No services are open for requests right now.</p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {services.map((sv) => (
              <button
                key={sv.id}
                type="button"
                aria-pressed={form.serviceId === sv.id}
                className={pillClass(form.serviceId === sv.id)}
                onClick={() => chooseService(sv.id)}
              >
                {sv.name}
              </button>
            ))}
          </div>
        )}

        {form.serviceId ? (
          <div className="mt-5">
            {serviceQuestions.length === 0 ? (
              <p className="muted">No questions for this service.</p>
            ) : null}
            {serviceQuestions.map((q) => (
              <QuestionField
                key={q.id}
                q={q}
                value={form.answers[q.id]}
                onChange={(v) => setAnswer(q.id, v)}
              />
            ))}
          </div>
        ) : null}
      </>
    );
  } else if (step === 2) {
    body = (
      <>
        <div className="field">
          <label className="label" htmlFor="stop-0">
            Address (first stop) *
          </label>
          <input
            id="stop-0"
            className="input min-h-12 text-base"
            placeholder="Street, unit, city"
            value={form.stops[0] ?? ""}
            onChange={(e) => setStop(0, e.target.value)}
          />
        </div>
        {form.stops.map((s, idx) =>
          idx === 0 ? null : (
            <div key={idx} className="field">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <label className="label mb-0" htmlFor={`stop-${idx}`}>
                  Stop {idx + 1}
                </label>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => removeStop(idx)}
                >
                  Remove
                </button>
              </div>
              <input
                id={`stop-${idx}`}
                className="input min-h-12 text-base"
                placeholder="Street, unit, city"
                value={s}
                onChange={(e) => setStop(idx, e.target.value)}
              />
            </div>
          ),
        )}
        <button type="button" className="btn min-h-12 w-full" onClick={addStop}>
          + Add a stop
        </button>
      </>
    );
  } else if (step === 3) {
    body = (
      <>
        <div className="field">
          <label className="label" htmlFor="date">
            Date *
          </label>
          <input
            id="date"
            type="date"
            className="input min-h-12 text-base"
            value={form.date}
            onChange={(e) => set("date", e.target.value)}
          />
        </div>
        <span className="label">Window *</span>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {WINDOWS.map((w) => (
            <button
              key={w}
              type="button"
              aria-pressed={form.window === w}
              className={pillClass(form.window === w)}
              onClick={() => set("window", w)}
            >
              {w}
            </button>
          ))}
        </div>
        {form.window === "Specific" ? (
          <div className="field mt-4">
            <label className="label" htmlFor="time">
              Time *
            </label>
            <input
              id="time"
              type="time"
              className="input min-h-12 text-base"
              value={form.time}
              onChange={(e) => set("time", e.target.value)}
            />
          </div>
        ) : null}
      </>
    );
  } else if (step === 4) {
    body = (
      <>
        <TextField id="parking" label="Parking and loading *" value={form.parking} onChange={(v) => set("parking", v)} />
        <TextField id="access" label="Floor and access *" value={form.access} onChange={(v) => set("access", v)} />
        <TextField id="rules" label="Building rules *" value={form.rules} onChange={(v) => set("rules", v)} />
        <TextField id="gate" label="Gate or door code (optional)" value={form.gate} onChange={(v) => set("gate", v)} />
      </>
    );
  } else if (step === 5) {
    body = (
      <div className="field">
        <label className="label" htmlFor="description">
          Describe the job *
        </label>
        <textarea
          id="description"
          rows={6}
          className="textarea min-h-32 text-base"
          value={form.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </div>
    );
  } else if (step === 6) {
    body = (
      <>
        <label className="flex min-h-12 items-center gap-3">
          <input
            type="checkbox"
            className="size-5"
            checked={form.onsiteSame}
            onChange={(e) => set("onsiteSame", e.target.checked)}
          />
          <span className="text-base">I&apos;ll be there on the day</span>
        </label>
        {form.onsiteSame ? null : (
          <div className="mt-3">
            <TextField id="onsite-name" label="On-site contact name *" value={form.onsiteName} onChange={(v) => set("onsiteName", v)} />
            <TextField id="onsite-phone" label="On-site contact phone *" value={form.onsitePhone} onChange={(v) => set("onsitePhone", v)} type="tel" />
          </div>
        )}
      </>
    );
  } else if (step === 7) {
    body = (
      <>
        <TextField id="name" label="Name *" value={form.name} onChange={(v) => set("name", v)} />
        <TextField id="phone" label="Phone *" value={form.phone} onChange={(v) => set("phone", v)} type="tel" />
        <TextField id="email" label="Email (optional)" value={form.email} onChange={(v) => set("email", v)} type="email" />
      </>
    );
  } else {
    body = <Review form={form} services={services} questions={questions} />;
  }

  return (
    <section className="card card-pad">
      <p className="muted text-[13px] font-semibold">Step {step} of {TOTAL}</p>
      <div className="mt-2 flex gap-1" aria-hidden="true">
        {Array.from({ length: TOTAL }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-sm ${i < step ? "bg-[var(--color-accent)]" : "bg-[var(--panel-raised)]"}`}
          />
        ))}
      </div>
      <h2 className="font-heading mt-4 text-xl font-bold">{TITLES[step - 1]}</h2>

      <div className="mt-4">{body}</div>

      {step < TOTAL && problems.length > 0 ? (
        <p className="muted mt-4 text-sm">Still needed: {problems.join(", ")}</p>
      ) : null}

      {error ? (
        <p role="alert" className="mt-4 rounded-[var(--radius-input)] border border-[var(--color-danger)] px-3 py-2 text-sm font-semibold text-[var(--color-danger)]">
          {error}
        </p>
      ) : null}

      <div className="mt-6 flex gap-3">
        <button
          type="button"
          className="btn min-h-12 flex-1"
          disabled={step === 1 || pending}
          onClick={back}
        >
          Back
        </button>
        {step < TOTAL ? (
          <button
            type="button"
            className="btn btn-primary min-h-12 flex-1"
            disabled={problems.length > 0}
            onClick={next}
          >
            Next
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-primary min-h-12 flex-1"
            disabled={pending}
            onClick={send}
          >
            {pending ? "Sending..." : "Send request"}
          </button>
        )}
      </div>
    </section>
  );
}

function QuestionField({
  q,
  value,
  onChange,
}: {
  q: RequestQuestion;
  value: string | undefined;
  onChange: (v: string) => void;
}) {
  const label = `${q.label}${q.required ? " *" : ""}`;

  if (q.answer_type === "checkbox") {
    return (
      <label className="flex min-h-12 items-center gap-3 py-1">
        <input
          type="checkbox"
          className="size-5"
          checked={value === "Yes"}
          onChange={(e) => onChange(e.target.checked ? "Yes" : "No")}
        />
        <span className="text-base">{label}</span>
      </label>
    );
  }

  if (q.answer_type === "choice") {
    return (
      <div className="field">
        <span className="label">{label}</span>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {(q.choices ?? []).map((c) => (
            <button
              key={c}
              type="button"
              aria-pressed={value === c}
              className={pillClass(value === c)}
              onClick={() => onChange(value === c ? "" : c)}
            >
              {c}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <TextField
      id={`q-${q.id}`}
      label={label}
      value={value ?? ""}
      onChange={onChange}
      type={q.answer_type === "number" ? "number" : "text"}
    />
  );
}

function TextField({
  id,
  label,
  value,
  onChange,
  type = "text",
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: string;
}) {
  return (
    <div className="field">
      <label className="label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type={type}
        className="input min-h-12 text-base"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_1fr] gap-2 border-b border-[var(--color-line-soft)] py-2">
      <dt className="muted text-[13px]">{k}</dt>
      <dd className="min-w-0 break-words text-base">{v}</dd>
    </div>
  );
}

function Review({
  form,
  services,
  questions,
}: {
  form: FormState;
  services: RequestService[];
  questions: RequestQuestion[];
}) {
  const service = services.find((s) => s.id === form.serviceId);
  const answered = questions.filter(
    (q) => q.service_category_id === form.serviceId && answerFilled(q, form.answers),
  );
  const stops = form.stops.map((s) => s.trim()).filter(filled);

  return (
    <dl>
      <Row k="Service" v={service?.name ?? "-"} />
      {answered.map((q) => (
        <Row key={q.id} k={q.label} v={form.answers[q.id]} />
      ))}
      <Row
        k={stops.length > 1 ? "Stops" : "Address"}
        v={stops.map((s, i) => (
          <span key={i} className="block">
            {stops.length > 1 ? `${i + 1}. ` : ""}
            {s}
          </span>
        ))}
      />
      <Row
        k="When"
        v={`${form.date}, ${form.window}${form.window === "Specific" ? ` ${form.time}` : ""}`}
      />
      <Row k="Parking and loading" v={form.parking.trim()} />
      <Row k="Floor and access" v={form.access.trim()} />
      <Row k="Building rules" v={form.rules.trim()} />
      {filled(form.gate) ? <Row k="Gate or door code" v={form.gate.trim()} /> : null}
      <Row k="Job" v={form.description.trim()} />
      <Row
        k="On site"
        v={
          form.onsiteSame
            ? "I'll be there on the day"
            : `${form.onsiteName.trim()}, ${form.onsitePhone.trim()}`
        }
      />
      <Row k="Name" v={form.name.trim()} />
      <Row k="Phone" v={form.phone.trim()} />
      {filled(form.email) ? <Row k="Email" v={form.email.trim()} /> : null}
    </dl>
  );
}
