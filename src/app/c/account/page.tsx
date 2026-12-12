import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { signOut } from "@/app/actions/auth";
import { phoneDisplay } from "@/lib/format";
import ProfilePhotoForm from "./ProfilePhotoForm";
import ProfileTasks from "@/components/ProfileTasks";
import ProfilePaperwork from "@/components/ProfilePaperwork";
import Card from "@/ui/Card";
import ListRow from "@/ui/ListRow";
import AccountMenu from "@/components/account/AccountMenu";

// My account: who I am (name, phone, photo), and sign out.
export default async function CustomerAccountPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("full_name, phone, photo_path")
    .eq("id", me.id)
    .maybeSingle();

  let photoUrl: string | null = null;
  let photoError: string | null = null;
  if (data?.photo_path) {
    const res = await supabase.storage.from("profile-photos").createSignedUrl(data.photo_path, 600);
    photoUrl = res.data?.signedUrl ?? null;
    photoError = res.error?.message ?? null;
  }

  return (
    <div className="space-y-4">
      <h1 className="font-heading text-2xl font-bold">My account</h1>

      {error ? (
        <p role="alert" className="card card-pad text-sm text-[var(--color-danger)]">
          Could not load your account: {error.message}
        </p>
      ) : (
        <div className="card card-pad flex gap-4">
          <div className="shrink-0">
            {photoUrl ? (
              // A signed, short-lived URL from private storage; next/image would need the host configured.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt="Your profile photo" className="size-20 border border-[var(--color-line)] object-cover" />
            ) : (
              <div className="muted flex size-20 items-center justify-center border border-[var(--color-line)] text-xs">
                No photo
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1 space-y-1 text-sm">
            <div className="font-semibold">{data?.full_name || "No name yet"}</div>
            <div>{data?.phone ? phoneDisplay(data.phone) : <span className="muted">No phone</span>}</div>
            <ProfilePhotoForm hasPhoto={!!photoUrl} />
            {photoError && (
              <p role="alert" className="text-[var(--color-danger)]">
                Could not show your photo: {photoError}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Tasks stay here until they are done; each one opens its own page. */}
      <ProfileTasks />
      <ProfilePaperwork />

      <Card className="px-4">
        <ListRow href="/c/account/addresses" last>
          <span className="text-[16px] font-semibold">Saved addresses</span>
        </ListRow>
      </Card>

      <AccountMenu />

      <form action={signOut}>
        <button type="submit" className="btn w-full">
          Sign out
        </button>
      </form>
    </div>
  );
}
