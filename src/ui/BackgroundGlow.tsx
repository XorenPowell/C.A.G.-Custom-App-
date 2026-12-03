/**
 * Fixed glow behind the whole app. Shown or hidden by the surface preset on
 * <body data-surface>; the drift is CSS only (see .bg-glow in globals.css).
 */
export default function BackgroundGlow() {
  return (
    <div aria-hidden className="bg-glow">
      <span />
      <span />
      <span />
    </div>
  );
}
