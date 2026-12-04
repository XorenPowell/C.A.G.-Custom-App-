import Card from "@/ui/Card";
import ListRow from "@/ui/ListRow";

const BASE_ROWS = [
  { href: "/account/profile", label: "Name, photo, email and phone" },
  { href: "/account/address", label: "Home address" },
  { href: "/account/password", label: "Change password" },
  { href: "/notifications/settings", label: "Notification settings" },
  { href: "/account/sms", label: "Text messages" },
  { href: "/account/agreements", label: "My agreements" },
  { href: "/support", label: "Contact support" },
  { href: "/about", label: "About" },
  { href: "/terms", label: "Terms" },
  { href: "/privacy", label: "Privacy" },
  { href: "/account/delete", label: "Delete my account" },
];

/** The account menu rows. Every role shows the same list; each row opens its own page. */
export default function AccountMenu({ only, exclude }: { only?: string[]; exclude?: string[] }) {
  const rows = (only ? BASE_ROWS.filter((r) => only.includes(r.href)) : BASE_ROWS).filter(
    (r) => !exclude?.includes(r.href),
  );
  return (
    <Card className="px-4">
      <ul>
        {rows.map((r, i) => (
          <ListRow key={r.href} as="li" href={r.href} last={i === rows.length - 1}>
            <span className="text-[16px] font-semibold">{r.label}</span>
          </ListRow>
        ))}
      </ul>
    </Card>
  );
}
