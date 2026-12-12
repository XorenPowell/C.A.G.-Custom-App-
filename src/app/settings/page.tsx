import Link from "next/link";
import TopBar from "@/components/TopBar";
import { signOut } from "@/app/actions/auth";
import BackgroundSettings from "@/components/BackgroundSettings";
import { getMyBackground } from "@/lib/background";

const SECTIONS = [
  { href: "/account/profile", label: "My account" },
  { href: "/account/address", label: "Home address" },
  { href: "/account/password", label: "Change password" },
  { href: "/notifications/settings", label: "Notification settings" },
  { href: "/account/agreements", label: "My agreements" },
  { href: "/support", label: "Contact support" },
  { href: "/settings/legal", label: "About, Terms and Privacy text" },
  { href: "/account/delete", label: "Delete my account" },
  { href: "/settings/lists/service_category", label: "Service Categories" },
  { href: "/settings/lists/inquiry_source", label: "Inquiry Sources" },
  { href: "/settings/lists/zone", label: "Zones" },
  { href: "/settings/lists/vehicle_type", label: "Vehicle Types" },
  { href: "/settings/lists/partnership_status", label: "Partnership Statuses" },
  { href: "/settings/lists/partnership_tier", label: "Partnership Tiers" },
  { href: "/settings/lists/contact_role", label: "Contact Roles" },
  { href: "/settings/equipment", label: "Equipment Presets" },
  { href: "/settings/zones", label: "Zone Reference" },
  { href: "/settings/values", label: "Values & Goals" },
  { href: "/settings/templates", label: "Message Templates" },
  { href: "/settings/face-to-face", label: "Work Face to Face" },
  { href: "/settings/appearance", label: "Appearance" },
];

export default async function SettingsPage() {
  const background = await getMyBackground();
  return (
    <>
      <TopBar title="Settings" />
      <main className="page max-w-2xl">
        <nav className="flex flex-col gap-2">
          {SECTIONS.map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="card flex min-h-12 items-center justify-between gap-3 px-3 py-2 hover:bg-[var(--color-sunken)]"
            >
              <span className="font-semibold">{s.label}</span>
              <span aria-hidden className="text-[var(--color-muted)]">
                ›
              </span>
            </Link>
          ))}
        </nav>

        <section className="card card-pad mt-6">
          <BackgroundSettings photoUrl={background.url} brightness={background.brightness} />
        </section>

        <form action={signOut} className="mt-6">
          <button type="submit" className="btn w-full">
            Sign out
          </button>
        </form>
      </main>
    </>
  );
}
