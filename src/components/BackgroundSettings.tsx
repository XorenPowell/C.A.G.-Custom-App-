"use client";

import { useRef, useState, useTransition } from "react";
import {
  resetBackground,
  saveBackgroundBrightness,
  uploadBackground,
} from "@/app/actions/background";
import { brightnessOverlay, STAFF_DEFAULT_BACKDROP } from "@/lib/background-overlay";

const MAX_BYTES = 5 * 1024 * 1024;

/** The Background section: upload, live preview, brightness slider and reset. */
export default function BackgroundSettings({
  photoUrl,
  brightness: savedBrightness,
}: {
  photoUrl: string | null;
  brightness: number;
}) {
  const [brightness, setBrightness] = useState(savedBrightness);
  const [url, setUrl] = useState(photoUrl);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const input = useRef<HTMLInputElement>(null);

  const photo = url ?? (STAFF_DEFAULT_BACKDROP === "couch" ? "/brand/bg-couch.png" : null);

  function run(action: () => Promise<{ error: string | null }>) {
    setError(null);
    startTransition(async () => {
      const res = await action();
      if (res.error) setError(res.error);
    });
  }

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) return setError(`${file.name} is not an image.`);
    if (file.size > MAX_BYTES) return setError("Photo must be 5 MB or smaller.");
    const data = new FormData();
    data.append("photo", file);
    run(async () => {
      const res = await uploadBackground(data);
      if (!res.error) setUrl(URL.createObjectURL(file));
      return res;
    });
  }

  function onReset() {
    run(async () => {
      const res = await resetBackground();
      if (!res.error) {
        setUrl(null);
        setBrightness(0);
      }
      return res;
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-lg font-bold">Background</h2>

      <div className="relative h-40 overflow-hidden rounded-[var(--r-card)] bg-[var(--c-brand)]" aria-label="Background preview" role="img">
        {photo && (
          <div
            className="absolute inset-0 bg-center bg-cover"
            style={{ backgroundImage: `url("${photo}")`, filter: "blur(14px)" }}
          />
        )}
        <div className="absolute inset-0" style={{ background: brightnessOverlay(brightness) }} />
      </div>

      <input ref={input} type="file" accept="image/*" className="hidden" onChange={onFile} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={pending} onClick={() => input.current?.click()}>
          Upload photo
        </button>
        <button type="button" className="btn" disabled={pending} onClick={onReset}>
          Reset to default
        </button>
      </div>

      <label className="flex flex-col gap-1">
        <span className="flex items-center justify-between text-sm font-semibold">
          Brightness
          <span className="tabular-nums">{brightness > 0 ? `+${brightness}` : brightness}</span>
        </span>
        <input
          type="range"
          min={-100}
          max={100}
          step={1}
          value={brightness}
          disabled={pending}
          className="min-h-11 w-full"
          onChange={(e) => setBrightness(Number(e.target.value))}
          onPointerUp={(e) => run(() => saveBackgroundBrightness(e.currentTarget.valueAsNumber))}
          onKeyUp={(e) => run(() => saveBackgroundBrightness(e.currentTarget.valueAsNumber))}
        />
      </label>

      {error && (
        <p role="alert" className="text-sm text-[var(--color-danger,#b42318)]">
          {error}
        </p>
      )}
    </div>
  );
}
