import { redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";
import { SUPPORT_KIND_LABEL, type SupportRow } from "@/lib/account";
import SupportReplyForm from "@/components/account/SupportReplyForm";

// Every support message, problem and damage claim, open ones first.
type Row = SupportRow & { profiles: { full_name: string; role: string } | null };

export default async function AdminSupportPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (me.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("support_requests")
    .select("id, profile_id, kind, job_id, message, photos, status, staff_reply, replied_at, created_at, profiles!support_requests_profile_id_fkey(full_name, role)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold">Support</h1>
        <p role="alert" className="card card-pad mt-4 text-sm text-[var(--color-danger)]">
          Could not load support requests: {error.message}
        </p>
      </main>
    );
  }
  const rows = ((data ?? []) as unknown as Row[]).sort(
    (a, b) => Number(a.status === "resolved") - Number(b.status === "resolved"),
  );

  // Signed links for the photos, so staff can look at them.
  const urls = new Map<string, string>();
  const paths = rows.flatMap((r) => r.photos);
  if (paths.length > 0) {
    const { data: signed } = await supabase.storage.from("claims").createSignedUrls(paths, 600);
    for (const s of signed ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }

  return (
    <main className="mx-auto max-w-3xl px-4 pb-12 pt-5">
      <h1 className="font-heading mb-4 text-2xl font-bold">Support</h1>
      {rows.length === 0 ? (
        <p className="muted text-sm">Nothing here yet.</p>
      ) : (
        <ul className="grid gap-3 md:grid-cols-2">
          {rows.map((r) => (
            <li key={r.id} className="card card-pad flex flex-col gap-2 text-sm">
              <div className="flex justify-between gap-2 font-semibold">
                <span>
                  {SUPPORT_KIND_LABEL[r.kind]} from {r.profiles?.full_name ?? "unknown"}
                  {r.profiles ? ` (${r.profiles.role})` : ""}
                </span>
              </div>
              <p className="muted text-xs">{instantDisplay(r.created_at)}</p>
              <p className="whitespace-pre-wrap">{r.message}</p>
              {r.job_id && (
                <a href={`/jobs/${r.job_id}`} className="flex min-h-11 items-center underline">
                  Open the job
                </a>
              )}
              {r.photos.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {r.photos.map((p) =>
                    urls.get(p) ? (
                      <a key={p} href={urls.get(p)} target="_blank" rel="noreferrer">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={urls.get(p)} alt="Photo sent with the request" className="size-20 border border-[var(--color-line)] object-cover" />
                      </a>
                    ) : null,
                  )}
                </div>
              )}
              <SupportReplyForm id={r.id} status={r.status} reply={r.staff_reply} />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
