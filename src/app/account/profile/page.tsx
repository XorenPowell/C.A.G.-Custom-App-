import AccountShell, { ErrorCard } from "@/components/account/AccountShell";
import { ContactInfo, ProfileBasicsForm } from "@/components/account/AccountForms";
import ProfilePhotoForm from "@/app/c/account/ProfilePhotoForm";
import { createClient } from "@/lib/supabase/server";
import { getAccount } from "@/lib/account";

export default async function AccountProfilePage() {
  const { account, error } = await getAccount();
  let photoUrl: string | null = null;
  if (account?.photo_path) {
    const supabase = await createClient();
    const res = await supabase.storage.from("profile-photos").createSignedUrl(account.photo_path, 600);
    photoUrl = res.data?.signedUrl ?? null;
  }
  return (
    <AccountShell title="Your details">
      {error || !account ? (
        <ErrorCard what="your details" message={error ?? "no profile found"} />
      ) : (
        <>
          <section className="card card-pad flex items-center gap-4">
            {photoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt="Your profile photo" className="size-20 rounded-full border border-[var(--color-line)] object-cover" />
            ) : (
              <div className="muted flex size-20 items-center justify-center rounded-full border border-[var(--color-line)] text-xs">
                No photo
              </div>
            )}
            <ProfilePhotoForm hasPhoto={!!photoUrl} />
          </section>
          <section className="card card-pad">
            <ProfileBasicsForm name={account.full_name} />
          </section>
          <section className="card card-pad">
            <ContactInfo phone={account.phone} email={account.email} />
          </section>
        </>
      )}
    </AccountShell>
  );
}
