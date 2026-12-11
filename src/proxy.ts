import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { canReach, homeFor, moduleFor, type Role } from "@/lib/roles";
import { DEVICE_COOKIE, DEVICE_COOKIE_MAX_AGE } from "@/lib/device";

/**
 * Refreshes the Supabase session on every request, then routes by role.
 * - Signed out: everything except /login and /api/version goes to /login.
 * - Signed in, no active profile: sent to /login.
 * - Signed in with a role: sent to that role's home, and any route the role
 *   may not open is redirected there. RLS is the real guard; this is for
 *   usability.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          response = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // The Google callback lands in the same browser, so it keeps the session
  // cookie and stays behind auth like everything else. Only the login page and
  // the version probe are public — the probe has to be reachable without a
  // session to be useful for checking what is deployed.
  const path = request.nextUrl.pathname;
  // /api/request-form takes the website's HTML request form, from anyone.
  const isPublic =
    path === "/login" ||
    path === "/api/version" ||
    path === "/api/request-form" ||
    // Company pages anyone can read, signed in or not.
    path === "/about" ||
    path === "/terms" ||
    path === "/privacy" ||
    // The database calls this with a shared secret; the route checks it.
    path === "/api/notify/flush" ||
    // Square calls this; the route checks the signature.
    path === "/api/square/webhook";

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", path);
    return NextResponse.redirect(url);
  }

  // Look up the role. The profile row is readable by its own owner (RLS).
  let role: Role | null = null;
  let mustChangePassword = false;
  if (user) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("role, status, must_change_password")
      .eq("id", user.id)
      .maybeSingle();
    if (profile && profile.status === "active") {
      role = profile.role as Role;
      mustChangePassword = profile.must_change_password === true;
    }
  }

  // Signed in, but no active profile: stay on /login (it is public, so this
  // cannot loop) and let the person see they have no access.
  if (user && !isPublic && !role) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "?error=no_access";
    return NextResponse.redirect(url);
  }

  // A new account must choose its own password first. Only that page opens until then.
  if (user && role && mustChangePassword && !isPublic && path !== "/account/password") {
    const url = request.nextUrl.clone();
    url.pathname = "/account/password";
    url.search = "?first=1";
    return NextResponse.redirect(url);
  }

  // Already signed in with a role: /login goes straight to the role's home.
  if (user && role && path === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = homeFor(role);
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Signed in with a role, on a route this role may not open: send it home.
  if (role && !isPublic && !canReach(role, path)) {
    const url = request.nextUrl.clone();
    url.pathname = homeFor(role);
    url.search = "";
    return NextResponse.redirect(url);
  }

  // Staff routes behind a module (Jobs, Roster, Reports...): a dispatcher
  // whose preset lacks the module is sent home. Local Admin has every module.
  if (role && role === "dispatcher" && !isPublic) {
    const needed = moduleFor(path);
    if (needed) {
      const { data: modules } = await supabase.rpc("my_modules");
      const allowed = (modules as string[] | null) ?? [];
      if (!allowed.includes(needed)) {
        const url = request.nextUrl.clone();
        url.pathname = homeFor(role);
        url.search = "";
        return NextResponse.redirect(url);
      }
    }
  }

  // Every visitor gets a device token. It has no personal data; it lets a guest
  // find their own requests again on this device.
  if (!request.cookies.get(DEVICE_COOKIE)) {
    response.cookies.set(DEVICE_COOKIE, crypto.randomUUID(), {
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: DEVICE_COOKIE_MAX_AGE,
    });
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)"],
};
