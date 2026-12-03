import { notFound } from "next/navigation";
import TopBar from "@/components/TopBar";
import LegalEditor from "@/components/account/LegalEditor";
import { getLegalPage, LEGAL_KEYS, type LegalKey } from "@/lib/account";
import { getMyProfile } from "@/lib/profile";

export default async function LegalEditPage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!LEGAL_KEYS.includes(key as LegalKey)) notFound();
  const me = await getMyProfile();
  const { page, error } = await getLegalPage(key as LegalKey);
  return (
    <>
      <TopBar title={page?.title ?? "Legal page"} back="/settings/legal" backLabel="Legal pages" />
      <main className="page max-w-2xl">
        {error || !page ? (
          <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
            Could not load this page: {error ?? "not found"}
          </p>
        ) : me?.role !== "local_admin" ? (
          <p className="card card-pad text-sm">Only a Local Admin can edit this page.</p>
        ) : (
          <LegalEditor pageKey={page.key} body={page.body} />
        )}
      </main>
    </>
  );
}
