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

  return (
    <form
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
      <input ref={fileRef} name="photo" type="file" accept="image/*" className="text-sm" disabled={pending} />
      <button type="submit" className="btn btn-sm self-start" disabled={pending}>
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
