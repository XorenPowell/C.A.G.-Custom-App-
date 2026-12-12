import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { getSavedAddresses } from "@/lib/customer-ticket";
import { signOut } from "@/app/actions/auth";
import { phoneDisplay } from "@/lib/format";
import ProfilePhotoForm from "./ProfilePhotoForm";
import ProfileTasks from "@/components/ProfileTasks";
import ProfilePaperwork from "@/components/ProfilePaperwork";
import ListRow from "@/ui/ListRow";
import CustomerCard from "@/components/customer/CustomerCard";

type Row = { href: string; title: string; note?: string };

function Rows({ rows, children }: { rows: Row[]; children?: React.ReactNode }) {
  return (
    <CustomerCard className="gap-0 px-4 py-1">
      <ul>
        {rows.map((r, i) => (
          <ListRow key={r.href} as="li" href={r.href} last={i === rows.length - 1 && !children}>
            <span className="min-w-0">
              <span className="block text-[16px] font-bold">{r.title}</span>
              {r.note && <span className="block text-[14px] text-[var(--c-muted)]">{r.note}</span>}
            </span>
          </ListRow>
        ))}
        {children}
      </ul>
    </CustomerCard>
  );
}

// My account: who I am (name, phone, photo), the settings pages, and sign out.
export default async function CustomerAccountPage() {
  const me = await getMyProfile();
  if (!me) redirect("/login");

  const supabase = await createClient();
  const [profile, saved] = await Promise.all([
    supabase.from("profiles").select("full_name, phone, photo_path").eq("id", me.id).maybeSingle(),
    getSavedAddresses(),
  ]);
  const { data, error } = profile;

  let photoUrl: string | null = null;
  let photoError: string | null = null;
  if (data?.photo_path) {
    const res = await supabase.storage.from("profile-photos").createSignedUrl(data.photo_path, 600);
    photoUrl = res.data?.signedUrl ?? null;
    photoError = res.error?.message ?? null;
  }
  const initial = (data?.full_name || "?").trim().charAt(0).toUpperCase();

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-4">
      <h1 className="cust-title">Account</h1>

      {error ? (
        <p role="alert" className="cust-card text-sm font-semibold text-[var(--c-danger)]">
          Could not load your account: {error.message}
        </p>
      ) : (
        <CustomerCard>
          <div className="flex items-center gap-4">
            {photoUrl ? (
              // A signed, short-lived URL from private storage; next/image would need the host configured.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photoUrl} alt="Your profile photo" className="size-16 shrink-0 rounded-full object-cover" />
            ) : (
              <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-[var(--c-pill-on)] text-[24px] font-bold text-white">
                {initial}
              </span>
            )}
            <div className="min-w-0">
              <p className="text-[18px] font-bold">{data?.full_name || "No name yet"}</p>
              <p className="text-[14px] text-[var(--c-muted)]">{data?.phone ? phoneDisplay(data.phone) : "No phone"}</p>
            </div>
          </div>
          <ProfilePhotoForm hasPhoto={!!photoUrl} />
          {photoError && (
            <p role="alert" className="text-sm text-[var(--c-danger)]">
              Could not show your photo: {photoError}
            </p>
          )}
          <p className="text-[14px] text-[var(--c-muted)]">To change your phone or email, contact support.</p>
        </CustomerCard>
      )}

      {/* Tasks stay here until they are done; each one opens its own page. */}
      <ProfileTasks />
      <ProfilePaperwork />

      <Rows
        rows={[
          { href: "/c/account/addresses", title: "Saved addresses", note: saved.rows.map((a) => a.label).join(", ") || undefined },
          { href: "/c/notifications/settings", title: "Notifications" },
          { href: "/account/sms", title: "Text messages" },
          { href: "/account/agreements", title: "Customer agreement" },
          { href: "/account/profile", title: "Your details" },
          { href: "/account/password", title: "Password" },
        ]}
      />
      <Rows
        rows={[
          { href: "/support", title: "Help & support" },
          { href: "/terms", title: "Terms" },
          { href: "/privacy", title: "Privacy" },
        ]}
      >
        <li className="border-b border-[var(--c-border)]">
          <form action={signOut}>
            <button type="submit" className="flex min-h-14 w-full items-center text-left text-[16px] font-bold">
              Sign out
            </button>
          </form>
        </li>
        <ListRow as="li" href="/account/delete" last>
          <span className="text-[16px] font-bold">Delete account</span>
        </ListRow>
      </Rows>
    </div>
  );
}
