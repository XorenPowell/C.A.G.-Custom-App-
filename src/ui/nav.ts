/**
 * Display config for the worker and customer navigation. One line per
 * item. Adding or removing a module means editing one entry here, and the
 * screens and their permission checks are not touched.
 *
 * Staff nav stays in AppNav: its `module` keys are permission checks and
 * must stay with the code that enforces them.
 */
export type TabItem = { href: string; label: string; icon?: "home" | "list" | "user" };

export const WORKER_TABS: readonly TabItem[] = [
  { href: "/w", label: "Jobs", icon: "list" },
  { href: "/w/crew", label: "My crew", icon: "user" },
];

/** Worker job pages have their own sticky action bar, so the tab bar steps aside there. */
export const WORKER_TABS_HIDDEN_ON: readonly string[] = ["/w/jobs/"];

export const CUSTOMER_TABS: readonly TabItem[] = [
  { href: "/c", label: "Home", icon: "home" },
  { href: "/c/jobs", label: "My jobs", icon: "list" },
  { href: "/c/account", label: "Account", icon: "user" },
];

/** The Accounts & permissions tools. Shared by the admin page row and the phone title. */
export const ADMIN_TOOLS: readonly TabItem[] = [
  { href: "/admin/accounts", label: "Accounts" },
  { href: "/admin/presets", label: "Presets" },
  { href: "/admin/zones", label: "Zones" },
  { href: "/admin/dispatch", label: "Dispatch" },
  { href: "/admin/request-form", label: "Request form" },
  { href: "/admin/paperwork", label: "Paperwork" },
];
