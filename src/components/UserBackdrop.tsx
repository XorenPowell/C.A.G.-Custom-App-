import { brightnessOverlay } from "@/lib/background-overlay";

/**
 * The full-screen background for staff and workers: the account's own photo
 * (or the couch photo when none is set), blurred, with the brightness overlay.
 * Uses the same .cust-bg layer as the customer backdrop.
 */
export default function UserBackdrop({ photoUrl, brightness }: { photoUrl: string | null; brightness: number }) {
  return (
    <div aria-hidden className="cust-bg">
      <div
        className="cust-bg-photo"
        style={{ backgroundImage: `url("${photoUrl ?? "/brand/bg-couch.png"}")` }}
      />
      <div className="cust-bg-dark" style={{ background: brightnessOverlay(brightness) }} />
    </div>
  );
}
