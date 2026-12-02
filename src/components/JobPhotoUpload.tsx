"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadJobPhotos } from "@/app/actions/job-photos";

const KIND_LABELS: Record<string, string> = {
  before: "Before",
  stop: "Stop",
  after: "After",
  damage: "Damage",
  other: "Other",
};

/** Picks one or more photos and adds them to the job. */
export default function JobPhotoUpload({ jobId }: { jobId: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [kind, setKind] = useState("other");
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function upload(formData: FormData) {
    setMessage(null);
    startTransition(async () => {
      const result = await uploadJobPhotos(jobId, formData);
      if (result.error) {
        setMessage({ kind: "error", text: result.error });
      } else {
        setMessage({ kind: "ok", text: `Added ${result.added} photo${result.added === 1 ? "" : "s"}.` });
        if (inputRef.current) inputRef.current.value = "";
        router.refresh();
      }
    });
  }

  return (
    <form
      action={upload}
      className="flex flex-col gap-2 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        // Let the action read the files from the form; nothing else to do here.
        if (!inputRef.current?.files?.length) {
          e.preventDefault();
          setMessage({ kind: "error", text: "Choose at least one photo." });
        }
      }}
    >
      <div className="field flex-1">
        <label className="label" htmlFor="photos">
          Add photos
        </label>
        <input
          id="photos"
          ref={inputRef}
          name="photos"
          type="file"
          accept="image/*"
          multiple
          className="text-sm"
          disabled={pending}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="photo-kind">
          Type
        </label>
        <select
          id="photo-kind"
          name="kind"
          className="select"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          disabled={pending}
        >
          {Object.entries(KIND_LABELS).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </div>
      <button type="submit" className="btn btn-primary btn-sm" disabled={pending}>
        {pending ? "Uploading…" : "Upload"}
      </button>
      {message ? (
        <p
          role={message.kind === "error" ? "alert" : "status"}
          className={`text-sm ${message.kind === "error" ? "text-[var(--color-danger)]" : "text-[var(--color-good)]"}`}
        >
          {message.text}
        </p>
      ) : null}
    </form>
  );
}
