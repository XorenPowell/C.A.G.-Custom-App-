"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { getMyBackground } from "@/lib/background";

// Dispatchers, Local Admins and workers set their own background. The file
// goes in the account's own folder of the backgrounds bucket; set_my_background
// (migration 114) records the URL and brightness.

const MAX_BYTES = 5 * 1024 * 1024;

export type BackgroundResult = { error: string | null };

async function staffOrWorker() {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role === "customer") return null;
  return me;
}

export async function uploadBackground(formData: FormData): Promise<BackgroundResult> {
  const me = await staffOrWorker();
  if (!me) return { error: "Sign in first." };

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo first." };
  if (!file.type.startsWith("image/")) return { error: `${file.name} is not an image.` };
  if (file.size > MAX_BYTES) return { error: "Photo must be 5 MB or smaller." };

  const supabase = await createClient();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const path = `${me.id}/${crypto.randomUUID()}-${safeName}`;
  const { error: uploadError } = await supabase.storage
    .from("backgrounds")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return { error: uploadError.message };

  const url = supabase.storage.from("backgrounds").getPublicUrl(path).data.publicUrl;
  const { brightness } = await getMyBackground();
  const { error } = await supabase.rpc("set_my_background", { p_url: url, p_brightness: brightness });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return { error: null };
}

export async function saveBackgroundBrightness(value: number): Promise<BackgroundResult> {
  const me = await staffOrWorker();
  if (!me) return { error: "Sign in first." };
  if (!Number.isInteger(value) || value < -100 || value > 100) {
    return { error: "Brightness must be between -100 and 100." };
  }

  const supabase = await createClient();
  const { url } = await getMyBackground();
  const { error } = await supabase.rpc("set_my_background", { p_url: url, p_brightness: value });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return { error: null };
}

export async function resetBackground(): Promise<BackgroundResult> {
  const me = await staffOrWorker();
  if (!me) return { error: "Sign in first." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_background", { p_url: null, p_brightness: 0 });
  if (error) return { error: error.message };

  revalidatePath("/", "layout");
  return { error: null };
}
