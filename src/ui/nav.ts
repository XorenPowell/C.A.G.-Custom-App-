/**
 * Display config for the worker and customer navigation. One line per
 * item. Adding or removing a module means editing one entry here, and the
 * screens and their permission checks are not touched.
 *
 * Staff nav stays in AppNav: its `module` keys are permission checks and
 * must stay with the code that enforces them.
 */
export type TabItem = { href: string; label: string };

export const WORKER_TABS: readonly TabItem[] = [
  { href: "/w", label: "Jobs" },
  { href: "/w/crew", label: "My crew" },
];

export const CUSTOMER_TABS: readonly TabItem[] = [
  { href: "/c", label: "Home" },
  { href: "/c/jobs", label: "My jobs" },
  { href: "/c/account", label: "My account" },
];
