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
    <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-4">
      {error === "no_access" && (
        <div role="alert" className="card card-pad w-full max-w-sm space-y-2 text-sm text-[var(--color-danger)]">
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
    </main>
  );
}
