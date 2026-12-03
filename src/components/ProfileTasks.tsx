import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";

// Tasks on the account page: paperwork sent to this person that is not signed
// yet. Stays here until it is signed. RLS limits the rows to the signed-in account.
/** hideWhenEmpty: on a home screen, show nothing unless there is a task. */
export default async function ProfileTasks({ hideWhenEmpty = false }: { hideWhenEmpty?: boolean } = {}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("paperwork_requests")
    .select("id, title, sent_at")
    .eq("profile_id", user.id)
    .eq("status", "pending")
    .order("sent_at", { ascending: false });

  if (hideWhenEmpty && !error && (!data || data.length === 0)) return null;

  return (
    <section className="card card-pad space-y-2">
      <h2 className="font-heading font-semibold">Tasks</h2>
      {error ? (
        <p role="alert" className="text-sm text-[var(--color-danger)]">
          Could not load tasks: {error.message}
        </p>
      ) : !data || data.length === 0 ? (
        <p className="muted text-sm">No tasks.</p>
      ) : (
        <ul className="space-y-2">
          {data.map((t) => (
            <li key={t.id}>
              <Link href={`/paperwork/${t.id}`} className="block text-sm font-semibold underline">
                Sign: {t.title}
              </Link>
              <div className="muted text-xs">Sent {instantDisplay(t.sent_at)}</div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
