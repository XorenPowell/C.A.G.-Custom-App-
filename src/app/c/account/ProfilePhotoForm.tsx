"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadProfilePhoto } from "@/app/actions/profile-photo";

/** Picks a photo and makes it the account's profile photo. */
export default function ProfilePhotoForm({ hasPhoto }: { hasPhoto: boolean }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const formRef = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={formRef}
      className="flex flex-col gap-2"
      action={(fd) => {
        if (!fileRef.current?.files?.length) {
          setError("Choose a photo first.");
          return;
        }
        start(async () => {
          setError(null);
          const res = await uploadProfilePhoto(fd);
          if (res.error) {
            setError(res.error);
            return;
          }
          if (fileRef.current) fileRef.current.value = "";
          router.refresh();
        });
      }}
    >
      {/* The picker opens from the button; picking a photo saves it straight away. */}
      <input
        ref={fileRef}
        name="photo"
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        disabled={pending}
        onChange={() => formRef.current?.requestSubmit()}
      />
      <button type="button" className="btn btn-sm self-start" disabled={pending} onClick={() => fileRef.current?.click()}>
        {pending ? "Saving…" : hasPhoto ? "Change photo" : "Add photo"}
      </button>
      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          {error}
        </p>
      )}
    </form>
  );
}
