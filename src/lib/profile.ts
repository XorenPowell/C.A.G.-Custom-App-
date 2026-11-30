import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/roles";

export type MyProfile = {
  id: string;
  role: Role;
  status: "active" | "deactivated";
  full_name: string;
};

/**
 * The signed-in account's profile row, or null when signed out or when no
 * row exists. Reads through RLS: a user can always read their own row.
 */
export async function getMyProfile(): Promise<MyProfile | null> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data, error } = await supabase
    .from("profiles")
    .select("id, role, status, full_name")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Could not read profile: ${error.message}`);
  return (data as MyProfile | null) ?? null;
}

/**
 * The module keys the signed-in account may use, from the database (my_modules,
 * migration 050). A Local Admin gets every module. Empty when signed out.
 */
export async function getMyModules(): Promise<string[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_modules");
  if (error) throw new Error(`Could not read modules: ${error.message}`);
  return (data as string[] | null) ?? [];
}
