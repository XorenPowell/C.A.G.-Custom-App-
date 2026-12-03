import Link from "next/link";

// The Accounts & permissions tools, one click apart. Shown above every /admin
// page, so the Local Admin can move between them from anywhere in the module.
const TOOLS = [
  { href: "/admin/accounts", label: "Accounts" },
  { href: "/admin/presets", label: "Presets" },
  { href: "/admin/zones", label: "Zones" },
  { href: "/admin/dispatch", label: "Dispatch" },
  { href: "/admin/request-form", label: "Request form" },
  { href: "/admin/paperwork", label: "Paperwork" },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <nav
        aria-label="Accounts and permissions"
        className="mx-auto flex max-w-6xl gap-1 overflow-x-auto whitespace-nowrap px-4 pt-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {TOOLS.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className="rounded-[var(--radius-pill)] px-3 py-1.5 text-[13px] font-semibold text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            {t.label}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
