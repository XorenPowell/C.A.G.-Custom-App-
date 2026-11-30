"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile, type MyProfile } from "@/lib/profile";

// Server actions for permission presets. Only an active Local Admin may call
// them. They use the signed-in session, not the service-role key, so the
// row-level security on the preset tables (050) checks every write as well.

export type ActionResult = { error: string | null; ok?: string };

// Local Admin is not in this list: it always has every module.
const PRESET_ROLES = ["customer", "worker", "dispatcher"] as const;

async function localAdminOrError(): Promise<{ me: MyProfile } | { error: string }> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "local_admin") {
    return { error: "Only a Local Admin can manage permissions." };
  }
  return { me };
}

function cleanModules(moduleKeys: string[]): string[] {
  return [...new Set(moduleKeys.map((k) => k.trim()).filter(Boolean))];
}

/** Creates a preset and switches on the chosen modules. */
export async function createPreset(
  name: string,
  description: string,
  moduleKeys: string[],
): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };

  const cleanName = name.trim();
  if (!cleanName) return { error: "Name the preset." };
  const modules = cleanModules(moduleKeys);

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("permission_presets")
    .insert({ name: cleanName, description: description.trim() || null, created_by: guard.me.id })
    .select("id")
    .single();
  if (error || !data) {
    const duplicate = error?.code === "23505";
    return { error: duplicate ? "A preset with that name already exists." : error?.message ?? "Could not create the preset." };
  }

  if (modules.length > 0) {
    const { error: moduleError } = await supabase
      .from("permission_preset_modules")
      .insert(modules.map((module_key) => ({ preset_id: data.id, module_key })));
    if (moduleError) {
      // Do not leave a preset with no modules behind when the save half-failed.
      await supabase.from("permission_presets").delete().eq("id", data.id);
      return { error: `Preset was not saved: ${moduleError.message}` };
    }
  }

  revalidatePath("/admin/presets");
  return { error: null, ok: `Created ${cleanName}.` };
}

/** Renames a preset and replaces its module list. */
export async function updatePreset(
  presetId: string,
  name: string,
  description: string,
  moduleKeys: string[],
): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };

  const cleanName = name.trim();
  if (!cleanName) return { error: "Name the preset." };
  const modules = cleanModules(moduleKeys);

  const supabase = await createClient();
  const { error } = await supabase
    .from("permission_presets")
    .update({ name: cleanName, description: description.trim() || null })
    .eq("id", presetId);
  if (error) {
    const duplicate = error.code === "23505";
    return { error: duplicate ? "A preset with that name already exists." : error.message };
  }

  const { error: clearError } = await supabase
    .from("permission_preset_modules")
    .delete()
    .eq("preset_id", presetId);
  if (clearError) return { error: clearError.message };

  if (modules.length > 0) {
    const { error: insertError } = await supabase
      .from("permission_preset_modules")
      .insert(modules.map((module_key) => ({ preset_id: presetId, module_key })));
    if (insertError) return { error: `Modules were not saved: ${insertError.message}` };
  }

  revalidatePath("/admin/presets");
  return { error: null, ok: `Saved ${cleanName}.` };
}

/** Deletes a preset. Roles that used it are left with no modules. */
export async function deletePreset(presetId: string): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };

  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from("permission_presets")
    .select("name")
    .eq("id", presetId)
    .maybeSingle();
  if (readError) return { error: readError.message };
  if (!row) return { error: "Preset not found." };

  const { error } = await supabase.from("permission_presets").delete().eq("id", presetId);
  if (error) return { error: error.message };

  revalidatePath("/admin/presets");
  return { error: null, ok: `Deleted ${row.name}.` };
}

/** Attaches a preset to a role, or detaches it (null = no modules). */
export async function setRolePreset(role: string, presetId: string | null): Promise<ActionResult> {
  const guard = await localAdminOrError();
  if ("error" in guard) return { error: guard.error };
  if (!PRESET_ROLES.includes(role as (typeof PRESET_ROLES)[number])) {
    return { error: "Local Admin always has every module; it cannot be changed." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("role_presets")
    .update({ preset_id: presetId, updated_by: guard.me.id })
    .eq("role", role);
  if (error) return { error: error.message };

  revalidatePath("/admin/presets");
  revalidatePath("/", "layout");
  return { error: null, ok: presetId ? "Role updated." : "Role now has no modules." };
}
