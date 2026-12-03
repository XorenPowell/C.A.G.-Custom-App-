import Image from "next/image";
import LoginForm from "./LoginForm";
import PhoneSignIn from "./PhoneSignIn";
import { signOut } from "@/app/actions/auth";

// Customers sign in with their phone number. Staff use email (?mode=email).
// ?error=no_access comes from the proxy: signed in, but the account has no
// active profile, so it cannot open any screen.
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; mode?: string; error?: string }>;
}) {
  const { next, mode, error } = await searchParams;
  return (
    <main className="login-bg relative min-h-dvh min-w-0 overflow-hidden">
      <div aria-hidden className="login-overlay absolute inset-0" />
      <div className="relative z-10 flex min-h-dvh min-w-0 flex-col items-center justify-between gap-6 px-5 pb-10 pt-16 md:pt-14">
        <Image
          src="/brand/logo.png"
          alt="Call A Guy Chicago"
          width={1000}
          height={323}
          priority
          className="login-logo h-auto w-[161px] md:w-[210px]"
        />
        <div className="flex w-full min-w-0 flex-col items-center gap-3">
          {error === "no_access" && (
            <div role="alert" className="w-[245px] space-y-2 rounded-[16px] bg-[var(--c-panel)] p-4 text-sm text-[var(--c-danger)] md:w-[294px]">
              <p>
                This account is signed in but has no access: it has no profile, or its profile is not
                Active. Ask the Local Admin to check it in Accounts.
              </p>
              <form action={signOut}>
                <button type="submit" className="btn btn-sm">
                  Sign out
                </button>
              </form>
            </div>
          )}
          {mode === "email" ? <LoginForm next={next ?? "/"} /> : <PhoneSignIn />}
        </div>
        <p className="text-center text-[13px] text-[var(--c-on-photo)]">
          Moving · Assembly · Junk haul · Cleaning · and more
        </p>
      </div>
    </main>
  );
}
