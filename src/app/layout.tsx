import type { Metadata, Viewport } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { getSettings } from "@/lib/data";
import { buildOverrideCss, readElevation, readSurface } from "@/lib/theme";
import { GlobalLoadingProvider } from "@/components/GlobalLoadingProvider";
import AppHeader from "@/components/AppHeader";
import { getMyModules, getMyProfile } from "@/lib/profile";
import { FLASH_COOKIE } from "@/lib/device";
import ServiceWorkerRegister from "@/components/ServiceWorkerRegister";
import BackgroundGlow from "@/ui/BackgroundGlow";
import UserBackdrop from "@/components/UserBackdrop";
import { getMyBackground } from "@/lib/background";
import { STAFF_DEFAULT_BACKDROP } from "@/lib/background-overlay";
import { cookies } from "next/headers";
import "./globals.css";

// Plus Jakarta Sans drives headings and numeric stats; Inter is body text.
// Both are exposed as CSS variables consumed by --font-sans / --font-heading
// in globals.css — that token block is the only place a font-family should
// be referenced from.
const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-inter",
});
const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-jakarta",
});

export const metadata: Metadata = {
  title: "C.A.G. Dispatch",
  description: "Call A Guy Chicago — internal dispatch",
  appleWebApp: { capable: true, title: "Call A Guy", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  // Mirrors --c-bg in globals.css (Bright). A literal value is unavoidable
  // here — this meta tag can't reference a CSS custom property — so keep the
  // two in sync by hand if the background token ever changes.
  themeColor: "#fbf8f0",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Applied as a server-rendered <style> tag — not a client script — so the
  // overridden colors are in the very first paint with no flash of the
  // shipped defaults and no JS required. Settings -> Appearance edits this
  // via saveThemeOverrides(), which revalidates this layout so the change
  // shows up immediately without a manual reload.
  const settings = await getSettings();
  const overrideCss = buildOverrideCss(settings.theme_overrides ?? {});
  const surface = readSurface(settings.theme_overrides);
  const elevation = readElevation(settings.theme_overrides);
  // Only a Local Admin sees the Admin link in the top nav.
  const me = await getMyProfile();
  const isLocalAdmin = me?.status === "active" && me.role === "local_admin";
  // The staff phone bars belong to the staff app only. Worker and customer
  // layouts draw their own single top bar and tab bar.
  const staff = me?.status === "active" && (me.role === "dispatcher" || me.role === "local_admin");
  // Staff and workers get their own background photo and brightness (migration 114).
  const background = me?.status === "active" && me.role !== "customer" ? await getMyBackground() : null;
  // The modules this account may use. Drives which top-nav items appear.
  const modules = me?.status === "active" ? await getMyModules() : [];
  // Set by signIn when guest requests could not be linked. Cannot be cleared
  // from here, so it expires on its own after about 30 seconds.
  const flash = (await cookies()).get(FLASH_COOKIE)?.value ?? null;

  return (
    <html lang="en" data-theme="bright" className={`${inter.variable} ${jakarta.variable}`}>
      {/* Surface and elevation are data attributes rather than inline CSS:
          the texture rules live in globals.css where they can be read and
          edited, and a stored setting can never inject styles. */}
      <body data-surface={surface} data-elevation={elevation}>
        {overrideCss && <style>{overrideCss}</style>}
        {/* The glow sits behind the locked shell; the shell is the only scroll container. */}
        {background && (background.url || STAFF_DEFAULT_BACKDROP === "couch") && (
          <UserBackdrop photoUrl={background.url} brightness={background.brightness} />
        )}
        <BackgroundGlow />
        <ServiceWorkerRegister />
        <div className="app-shell">
          <GlobalLoadingProvider>
            {/* AppHeader renders the top bar, the scrolling content area and the
                bottom tab bar, in that order. AppNav hides itself on /login. */}
            <AppHeader isLocalAdmin={isLocalAdmin} modules={modules} staff={staff}>
              {flash === "claim_failed" && (
                <div className="mx-auto mt-4 max-w-6xl px-4">
                  <p
                    role="alert"
                    className="border border-[var(--color-danger)] bg-[var(--panel-raised)] px-3 py-2 text-sm text-[var(--color-danger)]"
                  >
                    You are signed in, but your guest requests from this device could not be linked
                    to your account. Ask the office to check, or try signing in again.
                  </p>
                </div>
              )}
              {children}
            </AppHeader>
          </GlobalLoadingProvider>
        </div>
      </body>
    </html>
  );
}
