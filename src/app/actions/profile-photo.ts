"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// Any account sets its own profile photo. The file goes in its own folder of
// the profile-photos bucket; set_my_photo (migration 072) records it.

const MAX_BYTES = 10 * 1024 * 1024;

export type ProfilePhotoResult = { error: string | null };

export async function uploadProfilePhoto(formData: FormData): Promise<ProfilePhotoResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active") return { error: "Sign in first." };

  const file = formData.get("photo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a photo first." };
  if (!file.type.startsWith("image/")) return { error: `${file.name} is not an image.` };
  if (file.size > MAX_BYTES) return { error: `${file.name} is larger than 10 MB.` };

  const supabase = await createClient();
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
  const path = `${me.id}/${crypto.randomUUID()}-${safeName}`;
  const { error: uploadError } = await supabase.storage
    .from("profile-photos")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) return { error: uploadError.message };

  const { error } = await supabase.rpc("set_my_photo", { p_path: path });
  if (error) return { error: error.message };

  revalidatePath("/c/account");
  return { error: null };
}
