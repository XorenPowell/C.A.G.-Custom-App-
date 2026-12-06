import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import AccountsBrowser from "./AccountsBrowser";

export default async function AccountsPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, status, full_name, email, phone, created_at")
    .order("full_name");

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">Accounts</h1>
        <Link href="/admin" className="btn btn-sm">
          Admin
        </Link>
      </div>

      {error ? (
        <div className="card card-pad border-[var(--color-danger)]">
          <p className="text-sm text-[var(--color-danger)]">
            Could not load accounts: {error.message}
          </p>
          <Link href="/admin/accounts" className="btn btn-sm mt-3">
            Try again
          </Link>
        </div>
      ) : (
        <AccountsBrowser profiles={data ?? []} meId={me.id} />
      )}
    </section>
  );
}
