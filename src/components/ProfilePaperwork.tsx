import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";

// Paperwork on the account page: documents this person has already signed.
// RLS limits the rows to the signed-in account.
export default async function ProfilePaperwork() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("paperwork_requests")
    .select("id, title, signed_at")
    .eq("profile_id", user.id)
    .eq("status", "signed")
    .order("signed_at", { ascending: false });

  return (
    <section className="card card-pad space-y-2">
      <h2 className="font-heading font-semibold">Paperwork</h2>
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          Could not load paperwork: {error.message}
        </p>
      ) : !data || data.length === 0 ? (
        <p className="muted text-sm">No signed paperwork yet.</p>
      ) : (
        <ul className="space-y-2">
          {data.map((p) => (
            <li key={p.id}>
              <Link href={`/paperwork/${p.id}`} className="block text-sm font-semibold underline">
                {p.title}
              </Link>
              <div className="muted text-xs">Signed {instantDisplay(p.signed_at)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
