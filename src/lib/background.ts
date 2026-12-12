import "server-only";
import { createClient } from "@/lib/supabase/server";

export type MyBackground = { url: string | null; brightness: number };

/**
 * The signed-in account's background photo and brightness (migration 114).
 * A null url means the default. Empty when signed out.
 */
export async function getMyBackground(): Promise<MyBackground> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { url: null, brightness: 0 };

  const { data, error } = await supabase
    .from("profiles")
    .select("background_url, background_brightness")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw new Error(`Could not read background: ${error.message}`);
  return { url: data?.background_url ?? null, brightness: data?.background_brightness ?? 0 };
}
