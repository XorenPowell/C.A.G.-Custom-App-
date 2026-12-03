import Link from "next/link";
import AccountShell, { ErrorCard } from "@/components/account/AccountShell";
import { getMyAgreements } from "@/lib/account";
import { instantDisplay } from "@/lib/format";

// Everything this account has signed, and what is still waiting to be signed.
export default async function AccountAgreementsPage() {
  const { data, error } = await getMyAgreements();
  return (
    <AccountShell title="My agreements">
      {error || !data ? (
        <ErrorCard what="your agreements" message={error ?? "nothing came back"} />
      ) : (
        <>
          {data.paperwork_pending.length > 0 && (
            <section className="card card-pad space-y-2">
              <h2 className="font-heading font-semibold">To sign</h2>
              <ul className="space-y-1">
                {data.paperwork_pending.map((p) => (
                  <li key={p.id}>
                    <Link href={`/paperwork/${p.id}`} className="flex min-h-11 items-center font-semibold underline">
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <section className="card card-pad space-y-3">
            <h2 className="font-heading font-semibold">Signed</h2>
            {data.signed.length === 0 && data.paperwork_signed.length === 0 && (
              <p className="muted text-sm">Nothing signed yet.</p>
            )}
            {data.signed.map((a) => (
              <details key={a.id}>
                <summary className="min-h-11 cursor-pointer py-2 font-semibold">
                  {a.title}
                  <span className="muted block text-xs font-normal">
                    Signed by {a.signed_name}, {instantDisplay(a.signed_at)}
                  </span>
                </summary>
                <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--c-muted)]">{a.body}</p>
              </details>
            ))}
            {data.paperwork_signed.map((p) => (
              <Link key={p.id} href={`/paperwork/${p.id}`} className="block min-h-11 py-2 font-semibold underline">
                {p.title}
                <span className="muted block text-xs font-normal no-underline">
                  Signed by {p.signed_name}, {instantDisplay(p.signed_at)}
                </span>
              </Link>
            ))}
          </section>
        </>
      )}
    </AccountShell>
  );
}
