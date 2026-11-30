import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import PresetsBrowser from "./PresetsBrowser";

export default async function PresetsPage() {
  const profile = await getMyProfile();
  if (!profile) redirect("/login");
  if (profile.role !== "local_admin") redirect("/");

  const supabase = await createClient();
  const [modulesRes, presetsRes, rolesRes, groupsRes] = await Promise.all([
    supabase.from("app_modules").select("key, label, sort_order, group_key").order("sort_order"),
    supabase
      .from("permission_presets")
      .select("id, name, description, permission_preset_modules(module_key)")
      .order("name"),
    supabase.from("role_presets").select("role, preset_id"),
    supabase.from("module_groups").select("key, label, sort_order, roles").order("sort_order"),
  ]);
  const failure = modulesRes.error ?? presetsRes.error ?? rolesRes.error ?? groupsRes.error;

  return (
    <section className="mx-auto max-w-6xl px-4 pt-5">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="font-heading text-2xl font-bold md:text-3xl">Presets</h1>
        <Link href="/admin" className="btn btn-sm">
          Admin
        </Link>
      </div>
      <p className="muted mb-4 text-sm">
        Modules a role can use. Each account gets its role&apos;s preset.
      </p>

      {failure ? (
        <div className="card card-pad border-[var(--color-danger)]">
          <p className="text-sm text-[var(--color-danger)]">
            Could not load presets: {failure.message}
          </p>
          <Link href="/admin/presets" className="btn btn-sm mt-3">
            Try again
          </Link>
        </div>
      ) : (
        <PresetsBrowser
          modules={modulesRes.data ?? []}
          groups={groupsRes.data ?? []}
          presets={(presetsRes.data ?? []).map((p) => ({
            id: p.id,
            name: p.name,
            description: p.description,
            moduleKeys: (p.permission_preset_modules ?? []).map((m) => m.module_key),
          }))}
          rolePresets={rolesRes.data ?? []}
        />
      )}
    </section>
  );
}
