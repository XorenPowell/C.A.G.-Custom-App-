/** The couch darken (matches .cust-bg-dark in globals.css): navy at 55%. */
const DARK = { r: 10, g: 18, b: 31, a: 0.55 };

/**
 * Staff and worker default when no photo is set. "glow" keeps the blue glow
 * (no photo layer); "couch" shows the couch photo. Set by the product owner.
 */
export const STAFF_DEFAULT_BACKDROP: "glow" | "couch" = "glow";

/**
 * The overlay colour for a brightness from -100 to +100. At 0 it is exactly
 * the couch darken. Below 0 it moves toward black, and above 0 toward white,
 * both linearly, reaching a fully opaque black or white at -100 or +100.
 */
export function brightnessOverlay(brightness: number): string {
  const t = Math.min(Math.abs(brightness), 100) / 100;
  const target = brightness >= 0 ? 255 : 0;
  const mix = (c: number) => Math.round(c + (target - c) * t);
  const a = DARK.a + (1 - DARK.a) * t;
  return `rgba(${mix(DARK.r)}, ${mix(DARK.g)}, ${mix(DARK.b)}, ${a.toFixed(3)})`;
}
