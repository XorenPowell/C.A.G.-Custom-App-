import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { isCrewEntity } from "@/lib/format";
import { signOut } from "@/app/actions/auth";
import Card from "@/ui/Card";
import ListRow from "@/ui/ListRow";
import AccountMenu from "@/components/account/AccountMenu";
import BackgroundSettings from "@/components/BackgroundSettings";
import { getMyBackground } from "@/lib/background";

/** Up to two letters from the name: first and last word's initials. */
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const first = words[0][0] ?? "";
  const last = words.length > 1 ? (words[words.length - 1][0] ?? "") : "";
  return (first + last).toUpperCase();
}

// The worker's profile hub: who they are, then a list of the pages under it.
// The My crew row shows only when the worker's roster record is a crew account.
// Showing the row is display only; /w/crew decides who may open it.
export default async function WorkerProfilePage() {
  const me = await getMyProfile();
  if (!me) return null;

  const supabase = await createClient();
  const { data: entity } = await supabase
    .from("entities")
    .select("entity_kind, roster_size")
    .eq("profile_id", me.id)
    .maybeSingle();
  const isCrew = entity ? isCrewEntity(entity) : false;

  // Photo and home address live on the profile (082); the account pages edit them.
  const { data: prof } = await supabase
    .from("profiles")
    .select("photo_path, home_line1, home_city")
    .eq("id", me.id)
    .maybeSingle();
  let photoUrl: string | null = null;
  if (prof?.photo_path) {
    const res = await supabase.storage.from("profile-photos").createSignedUrl(prof.photo_path, 600);
    photoUrl = res.data?.signedUrl ?? null;
  }
  const address = [prof?.home_line1, prof?.home_city].filter(Boolean).join(", ");
  const background = await getMyBackground();

  const rows: { href: string; label: string }[] = [
    { href: "/w/profile/paperwork", label: "Paperwork" },
    { href: "/w/profile/tasks", label: "Tasks" },
    { href: "/w/profile/rates", label: "Rates & skills" },
    { href: "/w/profile/pay", label: "Pay details" },
    { href: "/w/profile/availability", label: "Times I can't work" },
    { href: "/w/earnings", label: "Earnings" },
    { href: "/w/jobs/past", label: "Past jobs" },
    ...(isCrew ? [{ href: "/w/crew", label: "My crew" }] : []),
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center gap-1 pt-2 text-center">
        {photoUrl ? (
          // A signed, short-lived URL from private storage.
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photoUrl} alt="Your profile photo" className="size-28 rounded-full object-cover" />
        ) : (
          <div
            aria-hidden
            className="font-heading flex size-28 items-center justify-center rounded-full bg-[var(--c-accent-soft)] text-[36px] font-extrabold text-[var(--c-accent)]"
          >
            {initialsOf(me.full_name)}
          </div>
        )}
        <h1 className="font-heading pt-2 text-[26px] font-extrabold leading-tight text-[var(--c-text)]">
          {me.full_name || "No name yet"}
        </h1>
        <a href="/account/profile" className="text-sm font-semibold text-[var(--c-accent)] underline">
          {photoUrl ? "Change photo" : "Add a photo"}
        </a>
      </div>

      <Card className="px-4">
        <ListRow last href="/account/address">
          <span className="text-[16px] font-semibold">Home address</span>
          <span className="muted ml-auto min-w-0 truncate pl-3 text-sm">{address || "Add"}</span>
        </ListRow>
      </Card>

      <Card className="p-4">
        <BackgroundSettings photoUrl={background.url} brightness={background.brightness} />
      </Card>

      <Card className="px-4">
        <ul>
          {rows.map((r, i) => (
            <ListRow key={r.href} as="li" href={r.href} last={i === rows.length - 1}>
              <span className="text-[16px] font-semibold">{r.label}</span>
            </ListRow>
          ))}
        </ul>
      </Card>

      {/* Account basics: details, address, password, notifications, agreements, support, legal, delete. */}
      <AccountMenu exclude={["/account/address"]} />

      <form action={signOut}>
        <button type="submit" className="btn ui-btn-md w-full">
          Sign out
        </button>
      </form>
    </div>
  );
}
