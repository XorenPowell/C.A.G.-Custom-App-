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
  { href: "/w", label: "My week", icon: "list" },
  { href: "/w/profile", label: "Profile", icon: "user" },
];

/**
 * Worker sub-pages with their own top bar (back arrow and title) and no tab
 * bar: job pages, the profile sub-pages and My crew. The layout bar and the
 * tab bar both step aside under these prefixes.
 */
export const WORKER_SUBPAGE_PREFIXES: readonly string[] = ["/w/jobs/", "/w/profile/", "/w/crew", "/w/notifications", "/w/earnings"];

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
  { href: "/admin/support", label: "Support" },
  { href: "/admin/catalog", label: "Catalog" },
];
