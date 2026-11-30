// Role routing rules. Pure functions with no server imports, so both the
// proxy (src/proxy.ts) and pages can use them. The database is still the
// real guard: RLS decides what each role can read or write. These rules only
// decide which screens a role is sent to and which routes it may open.

export type Role = "customer" | "worker" | "dispatcher" | "local_admin";

/** The screen each role lands on after sign-in. */
export function homeFor(role: Role): string {
  if (role === "worker") return "/w";
  if (role === "customer") return "/c";
  return "/"; // dispatcher and local_admin: the staff app
}

function under(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(prefix + "/");
}

/**
 * Whether a role may open this path.
 * - /w/... is the worker side only.
 * - /c/... is the customer side only.
 * - /admin/... is the Local Admin only.
 * - Everything else is the staff app: dispatcher and local admin.
 */
export function canReach(role: Role, pathname: string): boolean {
  if (under(pathname, "/w")) return role === "worker";
  if (under(pathname, "/c")) return role === "customer";
  if (under(pathname, "/admin")) return role === "local_admin";
  return role === "dispatcher" || role === "local_admin";
}
