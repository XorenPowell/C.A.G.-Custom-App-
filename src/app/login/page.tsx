import LoginForm from "./LoginForm";
import PhoneSignIn from "./PhoneSignIn";

// Customers sign in with their phone number. Staff use email (?mode=email).
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; mode?: string }>;
}) {
  const { next, mode } = await searchParams;
  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      {mode === "email" ? <LoginForm next={next ?? "/"} /> : <PhoneSignIn />}
    </main>
  );
}
