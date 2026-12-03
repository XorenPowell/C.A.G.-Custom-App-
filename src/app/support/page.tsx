import Link from "next/link";
import AccountShell, { ErrorCard } from "@/components/account/AccountShell";
import { SUPPORT_KIND_LABEL, SUPPORT_STATUS_LABEL, type SupportRow } from "@/lib/account";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";

// Contact support, for any role, plus the messages this account has sent and the answers.
export default async function SupportPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("support_requests")
    .select("id, kind, message, status, staff_reply, replied_at, created_at")
    .eq("profile_id", user?.id ?? "")
    .order("created_at", { ascending: false })
    .limit(50);
  const rows = (data ?? []) as SupportRow[];
  return (
    <AccountShell title="Contact support">
      <div className="grid gap-2 sm:grid-cols-2">
        <Link href="/support/new?kind=support" className="btn btn-primary ui-btn-lg">
          Send a message
        </Link>
        <Link href="/support/new?kind=problem" className="btn ui-btn-lg">
          Report a problem
        </Link>
      </div>
      <p className="muted text-sm">Or email support@callaguychicago.com.</p>
      {error ? (
        <ErrorCard what="your messages" message={error.message} />
      ) : rows.length === 0 ? (
        <p className="muted text-sm">You have not sent anything yet.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id} className="card card-pad space-y-1 text-sm">
              <div className="flex justify-between gap-2 font-semibold">
                <span>{SUPPORT_KIND_LABEL[r.kind]}</span>
                <span className="muted font-normal">{SUPPORT_STATUS_LABEL[r.status]}</span>
              </div>
              <p className="whitespace-pre-wrap">{r.message}</p>
              <p className="muted text-xs">{instantDisplay(r.created_at)}</p>
              {r.staff_reply && (
                <p className="mt-2 whitespace-pre-wrap rounded-[12px] bg-[var(--c-panel)] p-3">
                  <span className="font-semibold">Our reply: </span>
                  {r.staff_reply}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
    </AccountShell>
  );
}
