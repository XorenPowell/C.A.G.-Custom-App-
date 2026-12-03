import TopBar from "@/components/TopBar";
import ListRow from "@/ui/ListRow";
import Card from "@/ui/Card";

export default function LegalSettingsPage() {
  const rows = [
    { href: "/settings/legal/about", label: "About" },
    { href: "/settings/legal/terms", label: "Terms" },
    { href: "/settings/legal/privacy", label: "Privacy" },
  ];
  return (
    <>
      <TopBar title="Legal pages" back="/settings" backLabel="Settings" />
      <main className="page max-w-2xl">
        <Card className="px-4">
          <ul>
            {rows.map((r, i) => (
              <ListRow key={r.href} as="li" href={r.href} last={i === rows.length - 1}>
                <span className="text-[16px] font-semibold">{r.label}</span>
              </ListRow>
            ))}
          </ul>
        </Card>
      </main>
    </>
  );
}
