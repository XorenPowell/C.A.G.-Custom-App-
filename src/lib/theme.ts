/**
 * The editable theme tokens (Appearance settings). This file owns which
 * tokens are user-editable, their labels and their grouping in the
 * Appearance screen — globals.css's token block (`:root, [data-theme="bright"]`)
 * still owns the tokens themselves and is what actually renders app-wide.
 *
 * The `default` value on each token is a plain duplicate of that token's
 * value in globals.css, needed here only so the Appearance screen has
 * something to show/reset to before an override exists. **If you change a
 * default in globals.css, change it here too.**
 *
 * Font family and radius tokens are deliberately not here — only colours
 * are user-editable.
 *
 * Saved appearance from the earlier dark theme (keys such as --bg, --panel)
 * is no longer in THEME_TOKEN_KEYS, so sanitizeThemeOverrides drops it and
 * the Bright defaults apply.
 */

export type ThemeToken = { key: string; label: string; default: string };
export type ThemeTokenGroup = { group: string; tokens: ThemeToken[] };

export const THEME_TOKEN_GROUPS: ThemeTokenGroup[] = [
  {
    group: "Background & cards",
    tokens: [
      { key: "--c-bg", label: "Page background", default: "#fbf8f0" },
      { key: "--c-panel", label: "Cards", default: "#ffffff" },
      { key: "--c-raised", label: "Raised panels", default: "#f4efe2" },
      { key: "--c-border", label: "Borders", default: "#e2d9c3" },
    ],
  },
  {
    group: "Text",
    tokens: [
      { key: "--c-text", label: "Text", default: "#0b1628" },
      { key: "--c-muted", label: "Text (muted)", default: "#3d4757" },
      { key: "--c-faint", label: "Text (faint)", default: "#5f6878" },
    ],
  },
  {
    group: "Brand & buttons",
    tokens: [
      { key: "--c-brand", label: "Primary button fill", default: "#0f1b2e" },
      { key: "--c-brand-ink", label: "Primary button text", default: "#ffffff" },
      { key: "--c-ring-a", label: "Button ring (start)", default: "#2a7de1" },
      { key: "--c-ring-b", label: "Button ring (middle)", default: "#7cc8ee" },
      { key: "--c-ring-c", label: "Button ring (end)", default: "#e8cfa6" },
      { key: "--c-press-a", label: "Press fill (start)", default: "#2a7de1" },
      { key: "--c-press-b", label: "Press fill (end)", default: "#4fa3ea" },
    ],
  },
  {
    group: "Meaning colours",
    tokens: [
      { key: "--c-accent", label: "Accent", default: "#1a5fbf" },
      { key: "--c-good", label: "Good", default: "#136b3a" },
      { key: "--c-warn", label: "Warning", default: "#9a5800" },
      { key: "--c-danger", label: "Danger", default: "#b8291f" },
      { key: "--c-live", label: "Live indicator", default: "#ff6b2c" },
    ],
  },
  {
    group: "Background glow",
    tokens: [
      { key: "--c-blob-a", label: "Glow 1", default: "#a9c1dd" },
      { key: "--c-blob-b", label: "Glow 2", default: "#e6cfae" },
    ],
  },
];

export const THEME_TOKEN_KEYS: ReadonlySet<string> = new Set(
  THEME_TOKEN_GROUPS.flatMap((g) => g.tokens.map((t) => t.key)),
);

export const THEME_DEFAULTS: Record<string, string> = Object.fromEntries(
  THEME_TOKEN_GROUPS.flatMap((g) => g.tokens.map((t) => [t.key, t.default])),
);

/** Native `<input type="color">` only round-trips 6-digit hex reliably. */
export function isValidColorValue(v: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(v.trim());
}

export type Preset = { id: string; label: string; hint: string };

export const SURFACE_PRESETS: Preset[] = [
  { id: "glow-drift", label: "Glow, drifting", hint: "Soft colour glow behind the app, slowly moving. The default." },
  { id: "glow-still", label: "Glow, still", hint: "The same glow, not moving." },
  { id: "plain", label: "Plain cream", hint: "Plain background. Nothing behind the data." },
];

export const ELEVATION_PRESETS: Preset[] = [
  { id: "none", label: "None", hint: "Borders only." },
  { id: "soft", label: "Soft", hint: "The card shadow. Just enough to lift a card off the page." },
  { id: "lifted", label: "Lifted", hint: "A clear step up. Cards read as raised." },
  { id: "deep", label: "Deep", hint: "Strong separation." },
];

export const DEFAULT_SURFACE = "glow-drift";
export const DEFAULT_ELEVATION = "soft";

const SURFACE_IDS = new Set(SURFACE_PRESETS.map((p) => p.id));
const ELEVATION_IDS = new Set(ELEVATION_PRESETS.map((p) => p.id));

/** Only known tokens with valid hex values survive — silently drops the rest. */
export function sanitizeThemeOverrides(overrides: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(overrides)) {
    if (THEME_TOKEN_KEYS.has(key) && isValidColorValue(value)) {
      clean[key] = value.trim().toLowerCase();
    }
  }
  // Surface and elevation are preset ids, not colours. An unrecognised id
  // (including every value saved under the old dark theme) is dropped, so a
  // stale value falls back to the Bright default.
  if (overrides.surface && SURFACE_IDS.has(overrides.surface)) {
    clean.surface = overrides.surface;
  }
  if (overrides.elevation && ELEVATION_IDS.has(overrides.elevation)) {
    clean.elevation = overrides.elevation;
  }
  return clean;
}

/** Builds the `:root { --token: value; ... }` CSS text for the current overrides. */
export function buildOverrideCss(overrides: Record<string, string>): string {
  const clean = sanitizeThemeOverrides(overrides);
  // Only real custom properties belong in :root; surface/elevation are
  // applied as data attributes on <body> instead.
  const entries = Object.entries(clean).filter(([k]) => k.startsWith("--"));
  if (entries.length === 0) return "";
  const body = entries.map(([k, v]) => `${k}:${v};`).join("");
  return `:root{${body}}`;
}

/* ---------------------------------------------------------------------
 * Surface and elevation
 *
 * These are presets, not free values: the background CSS lives in
 * globals.css behind a data attribute, so a saved setting can never inject
 * arbitrary CSS.
 * ------------------------------------------------------------------- */

export const SURFACE_KEY = "surface";
export const ELEVATION_KEY = "elevation";

export function readSurface(overrides: Record<string, string> | null | undefined): string {
  const v = overrides?.[SURFACE_KEY];
  return v && SURFACE_IDS.has(v) ? v : DEFAULT_SURFACE;
}

export function readElevation(overrides: Record<string, string> | null | undefined): string {
  const v = overrides?.[ELEVATION_KEY];
  return v && ELEVATION_IDS.has(v) ? v : DEFAULT_ELEVATION;
}
