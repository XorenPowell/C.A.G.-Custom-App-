"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useGlobalTransition } from "@/lib/useGlobalTransition";
import SaveBar from "@/components/SaveBar";
import { resetThemeOverrides, saveThemeOverrides } from "@/app/actions/settings";
import {
  DEFAULT_ELEVATION,
  DEFAULT_SURFACE,
  ELEVATION_KEY,
  ELEVATION_PRESETS,
  SURFACE_KEY,
  SURFACE_PRESETS,
  THEME_DEFAULTS,
  THEME_TOKEN_GROUPS,
} from "@/lib/theme";
import Card from "@/ui/Card";
import { Grid2, Stack } from "@/ui/Layout";

// Preview shadows mirror the elevation steps in globals.css.
const ELEVATION_SHADOW: Record<string, string> = {
  none: "none",
  soft: "0 1px 3px rgba(0,0,0,.06), 0 6px 16px rgba(0,0,0,.05)",
  lifted: "0 1px 2px rgba(0,0,0,.12), 0 3px 8px -2px rgba(0,0,0,.18)",
  deep: "0 1px 2px rgba(0,0,0,.12), 0 10px 26px -8px rgba(0,0,0,.25)",
};

export default function AppearanceEditor({ overrides }: { overrides: Record<string, string> }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({
    ...THEME_DEFAULTS,
    [SURFACE_KEY]: DEFAULT_SURFACE,
    [ELEVATION_KEY]: DEFAULT_ELEVATION,
    ...overrides,
  });

  // The whole document re-skins on pick, so the choice is judged against the
  // real app rather than a swatch. Saving only persists what is already
  // on screen.
  function preview(key: string, value: string) {
    patch(key, value);
    const attr = key === SURFACE_KEY ? "data-surface" : "data-elevation";
    document.body.setAttribute(attr, value);
  }
  const [pending, start] = useGlobalTransition();
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function patch(key: string, value: string) {
    setValues((v) => ({ ...v, [key]: value }));
    setStatus(null);
  }

  function save() {
    start(async () => {
      setError(null);
      const res = await saveThemeOverrides(values);
      if (!res.ok) {
        setError(res.error ?? "Save failed.");
        return;
      }
      setStatus("Saved.");
      router.refresh();
    });
  }

  function reset() {
    start(async () => {
      setError(null);
      const res = await resetThemeOverrides();
      if (!res.ok) {
        setError(res.error ?? "Reset failed.");
        return;
      }
      setValues({
        ...THEME_DEFAULTS,
        [SURFACE_KEY]: DEFAULT_SURFACE,
        [ELEVATION_KEY]: DEFAULT_ELEVATION,
      });
      document.body.setAttribute("data-surface", DEFAULT_SURFACE);
      document.body.setAttribute("data-elevation", DEFAULT_ELEVATION);
      setStatus("Reset to default.");
      router.refresh();
    });
  }

  return (
    <Stack>
      <p className="text-sm text-[var(--c-muted)]">
        Background and elevation preview immediately as you pick them. Colours apply everywhere once saved.
      </p>

      <Grid2>
        <Card className="!p-0">
          <div className="border-b border-[var(--c-border)] px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.9px] text-[var(--c-muted)]">
            Background
          </div>
          <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-3 md:grid-cols-1">
            {SURFACE_PRESETS.map((s) => {
              const on = (values[SURFACE_KEY] ?? DEFAULT_SURFACE) === s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => preview(SURFACE_KEY, s.id)}
                  aria-pressed={on}
                  className={`ui-press flex min-h-11 w-full items-center gap-3 rounded-[var(--r-input)] border p-2 text-left ${
                    on ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)]" : "border-[var(--c-border)] bg-[var(--c-panel)]"
                  }`}
                >
                  <span
                    aria-hidden
                    className="block h-12 w-16 shrink-0 rounded-[8px] border border-[var(--c-border)]"
                    style={{
                      background:
                        s.id === "plain"
                          ? "var(--c-bg)"
                          : "radial-gradient(circle at 25% 30%, var(--c-blob-a), transparent 60%), radial-gradient(circle at 80% 80%, var(--c-blob-b), transparent 60%), var(--c-bg)",
                    }}
                  />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-[var(--c-text)]">{s.label}</span>
                    <span className="block text-[12px] leading-snug text-[var(--c-faint)]">{s.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>

        <Card className="!p-0">
          <div className="border-b border-[var(--c-border)] px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.9px] text-[var(--c-muted)]">
            Elevation
          </div>
          <div className="grid grid-cols-1 gap-2 p-3 sm:grid-cols-2">
            {ELEVATION_PRESETS.map((e) => {
              const on = (values[ELEVATION_KEY] ?? DEFAULT_ELEVATION) === e.id;
              return (
                <button
                  key={e.id}
                  type="button"
                  onClick={() => preview(ELEVATION_KEY, e.id)}
                  aria-pressed={on}
                  className={`ui-press flex min-h-11 w-full items-center gap-3 rounded-[var(--r-input)] border p-2 text-left ${
                    on ? "border-[var(--c-accent)] bg-[var(--c-accent-soft)]" : "border-[var(--c-border)] bg-[var(--c-panel)]"
                  }`}
                >
                  <span
                    aria-hidden
                    className="block h-12 w-16 shrink-0 rounded-[10px] bg-[var(--c-panel)]"
                    style={{ boxShadow: ELEVATION_SHADOW[e.id] ?? "none" }}
                  />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-[var(--c-text)]">{e.label}</span>
                    <span className="block text-[12px] leading-snug text-[var(--c-faint)]">{e.hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </Card>
      </Grid2>

      <Grid2>
        {THEME_TOKEN_GROUPS.map((g) => (
          <Card key={g.group} className="!p-0">
            <div className="border-b border-[var(--c-border)] px-4 py-2.5 text-[11px] font-bold uppercase tracking-[0.9px] text-[var(--c-muted)]">
              {g.group}
            </div>
            <div className="grid grid-cols-1 gap-3 p-4">
              {g.tokens.map((t) => (
                <label key={t.key} className="flex min-h-11 items-center justify-between gap-3">
                  <span className="text-[15px] text-[var(--c-text)]">{t.label}</span>
                  <span className="flex items-center gap-2">
                    <input
                      type="color"
                      value={values[t.key] ?? t.default}
                      onChange={(e) => patch(t.key, e.target.value)}
                      className="h-9 w-12 shrink-0 cursor-pointer rounded-[8px] border border-[var(--c-border)] bg-transparent p-0.5"
                    />
                    <span className="mono text-xs text-[var(--c-muted)]">{values[t.key] ?? t.default}</span>
                  </span>
                </label>
              ))}
            </div>
          </Card>
        ))}
      </Grid2>

      <SaveBar onSave={save} pending={pending} status={status} error={error}>
        <button type="button" className="btn shrink-0" onClick={reset} disabled={pending}>
          Reset to default
        </button>
      </SaveBar>
    </Stack>
  );
}
