// The job questionnaire on the website: its questions, options and wording.
// The Local Admin can change them in the app (stored in settings.request_form,
// migration 058). When nothing is stored, these defaults are used.
//
// The question ids are fixed. The server reads answers by id, so the Local
// Admin can change wording, options and required-ness, but not the ids.

export type QuestionType =
  | "text"
  | "longtext"
  | "choice"
  | "schedule"
  | "datetime"
  | "addresses"
  | "fields";

export type ChoiceOption = { label: string; doneMessage?: string };
export type FieldSpec = { id: string; label: string; type: "text" | "phone"; placeholder?: string };
export type ShowIf = { question: string; answer: string };

export type RequestQuestion = {
  id: string;
  type: QuestionType;
  question: string;
  hint?: string;
  placeholder?: string;
  addLabel?: string;
  required?: boolean;
  options?: ChoiceOption[];
  fields?: FieldSpec[];
  showIf?: ShowIf;
};

export type RequestForm = {
  submitLabel: string;
  doneTitle: string;
  doneMessage: string;
  questions: RequestQuestion[];
};

// Keys the server reads answers by. Each must appear in the saved list.
export const REQUIRED_IDS = ["job", "arrival", "addresses", "book_by", "contact"] as const;

export const DEFAULT_REQUEST_FORM: RequestForm = {
  submitLabel: "Send request",
  doneTitle: "Got it, {name}.",
  doneMessage: "Your request is in. We'll reach out shortly.",
  questions: [
    {
      id: "job",
      type: "longtext",
      question: "What do you need done?",
      hint: "A sentence or two is plenty.",
      placeholder: "e.g. Help moving a couch and a bed out of a 3rd-floor walk-up",
    },
    {
      id: "arrival",
      type: "schedule",
      question: "When would you like the worker(s) to arrive?",
      hint: "Pick a day and an arrival window. Add more days if you're flexible.",
      addLabel: "Add another day",
    },
    {
      id: "addresses",
      type: "addresses",
      question: "Where is the work?",
      hint: "Add one line for each stop. The first address decides which dispatcher gets your request.",
      placeholder: "Street address, city",
      addLabel: "Add another address",
    },
    {
      id: "book_by",
      type: "choice",
      question: "Would you rather book through text or call?",
      options: [
        { label: "Text", doneMessage: "Great, your local dispatcher will be reaching out shortly." },
        { label: "Call", doneMessage: "Great, your local dispatcher will call you at the time you picked." },
      ],
    },
    {
      id: "call_time",
      type: "datetime",
      question: "When would you be free for a call?",
      hint: "The call is usually no longer than 5 minutes.",
      showIf: { question: "book_by", answer: "Call" },
    },
    {
      id: "contact",
      type: "fields",
      question: "Just one more thing",
      fields: [
        { id: "name", label: "First name", type: "text" },
        { id: "phone", label: "Phone", type: "phone", placeholder: "(312) 555-0142" },
      ],
    },
  ],
};

/** Reads the saved form, or the defaults when nothing usable is stored. */
export function parseRequestForm(raw: unknown): RequestForm {
  if (!raw || typeof raw !== "object") return DEFAULT_REQUEST_FORM;
  const f = raw as Partial<RequestForm>;
  if (!Array.isArray(f.questions)) return DEFAULT_REQUEST_FORM;
  return {
    submitLabel: f.submitLabel || DEFAULT_REQUEST_FORM.submitLabel,
    doneTitle: f.doneTitle || DEFAULT_REQUEST_FORM.doneTitle,
    doneMessage: f.doneMessage || DEFAULT_REQUEST_FORM.doneMessage,
    questions: f.questions as RequestQuestion[],
  };
}
