import AdminToolRow from "./AdminToolRow";

// Every /admin page sits under one row of tool filters, so the Local Admin
// can move between the tools from anywhere in the module.
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div>
      <div className="mx-auto max-w-6xl px-4 pt-4">
        <AdminToolRow />
      </div>
      {children}
    </div>
  );
}
