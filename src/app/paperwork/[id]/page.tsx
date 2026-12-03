import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getMyProfile } from "@/lib/profile";
import { createClient } from "@/lib/supabase/server";
import { instantDisplay } from "@/lib/format";
import SignForm from "./SignForm";

// One document to review and sign. The account sees only its own requests
// (RLS), so another person's id simply comes back as not found.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function PaperworkTaskPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const me = await getMyProfile();
  if (!me) redirect("/login");
  if (!UUID.test(id)) notFound();

  const supabase = await createClient();
  const { data: row, error } = await supabase
    .from("paperwork_requests")
    .select("id, title, storage_path, status, signed_name, signed_at")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    return (
      <section className="mx-auto max-w-3xl px-4 pt-5">
        <h1 className="font-heading text-2xl font-bold">Paperwork</h1>
        <p role="alert" className="card card-pad mt-4 text-sm text-[var(--color-danger)]">
          Could not load this document: {error.message}
        </p>
      </section>
    );
  }
  if (!row) notFound();

  // A short-lived link to the PDF. The bucket is private.
  const { data: signed, error: urlError } = await supabase.storage
    .from("paperwork")
    .createSignedUrl(row.storage_path, 600);

  const back = me.role === "customer" ? "/c/account" : me.role === "worker" ? "/w" : "/";

  return (
    <section className="mx-auto max-w-3xl space-y-4 px-4 pt-5">
      <div className="flex items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-bold">{row.title}</h1>
        <Link href={back} className="btn btn-sm">Back</Link>
      </div>

      {urlError ? (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not open the document: {urlError.message}
        </p>
      ) : (
        <div className="card card-pad space-y-3">
          <a href={signed?.signedUrl ?? "#"} target="_blank" rel="noreferrer" className="text-sm font-semibold underline">
            Open the document (PDF)
          </a>
          {signed?.signedUrl ? (
            <iframe src={signed.signedUrl} title={row.title} className="h-[70vh] w-full" />
          ) : null}
        </div>
      )}

      <div className="card card-pad">
        {row.status === "signed" ? (
          <p className="text-sm">
            Signed by {row.signed_name} on {instantDisplay(row.signed_at)}
          </p>
        ) : (
          <SignForm requestId={row.id} />
        )}
      </div>
    </section>
  );
}
