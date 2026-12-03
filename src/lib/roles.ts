// Role routing rules. Pure functions with no server imports, so both the
// proxy (src/proxy.ts) and pages can use them. The database is still the
// real guard: RLS decides what each role can read or write. These rules only
// decide which screens a role is sent to and which routes it may open.

export type Role = "customer" | "worker" | "dispatcher" | "local_admin";

/** The screen each role lands on after sign-in. */
export function homeFor(role: Role): string {
  if (role === "worker") return "/w";
  if (role === "customer") return "/c";
  if (role === "local_admin") return "/admin";
  return "/"; // dispatcher: the staff home
}

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/** Staff routes and the module each one needs. Home (/) needs no module. */
const MODULE_ROUTES: { prefix: string; module: string }[] = [
  { prefix: "/jobs", module: "jobs" },
  { prefix: "/partnerships", module: "partnerships" },
  { prefix: "/contacts", module: "contacts" },
  { prefix: "/visits", module: "visits" },
  { prefix: "/campaigns", module: "campaigns" },
  { prefix: "/cards", module: "cards" },
  { prefix: "/roster", module: "roster" },
  { prefix: "/face-to-face", module: "face_to_face" },
  { prefix: "/reports", module: "reports" },
  { prefix: "/time-clock", module: "time_clock" },
  { prefix: "/settings", module: "settings" },
];

/** The module key a path needs, or null when the path needs none. */
export function moduleFor(pathname: string): string | null {
  const hit = MODULE_ROUTES.find((r) => under(pathname, r.prefix));
  return hit ? hit.module : null;
}

/**
 * Whether a role may open this path.
 * - /w/... is the worker side only.
 * - /c/... is the customer side only.
 * - /admin/... is the Local Admin only.
 * - /paperwork/... is any account (its own paperwork to sign).
 * - Everything else is the staff app: dispatcher and local admin.
 */
export function canReach(role: Role, pathname: string): boolean {
  if (under(pathname, "/w")) return role === "worker";
  if (under(pathname, "/c")) return role === "customer";
  if (under(pathname, "/admin")) return role === "local_admin";
  // Paperwork to sign: any account, each sees only its own (RLS).
  if (under(pathname, "/paperwork")) return true;
  // The notification inbox and its settings: any account.
  if (under(pathname, "/notifications")) return true;
  // Account pages, contact support and the company pages: any account.
  if (under(pathname, "/account") || under(pathname, "/support")) return true;
  if (pathname === "/about" || pathname === "/terms" || pathname === "/privacy") return true;
  return role === "dispatcher" || role === "local_admin";
}
