import Link from "next/link";
import { getLegalPage, type LegalKey } from "@/lib/account";
import LegalBody from "./LegalBody";

/** A public page (no sign-in): About, Terms or Privacy, with the text from legal_pages. */
export default async function LegalPageView({ pageKey }: { pageKey: LegalKey }) {
  const { page, error } = await getLegalPage(pageKey);
  return (
    <main className="mx-auto w-full min-w-0 max-w-2xl px-4 pb-16 pt-6">
      <nav className="mb-4 flex flex-wrap gap-x-4 text-sm font-semibold">
        <Link href="/about" className="flex min-h-11 items-center underline">About</Link>
        <Link href="/terms" className="flex min-h-11 items-center underline">Terms</Link>
        <Link href="/privacy" className="flex min-h-11 items-center underline">Privacy</Link>
      </nav>
      {error || !page ? (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load this page: {error ?? "it is not there yet"}
        </p>
      ) : (
        <>
          <h1 className="font-heading mb-3 text-2xl font-extrabold">{page.title}</h1>
          <LegalBody body={page.body} />
        </>
      )}
    </main>
  );
}
