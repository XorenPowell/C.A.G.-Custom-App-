"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";

// Photos on a job ticket. The file goes in the job-photos bucket, one folder
// per job; the row in job_photos records it. Staff only, and the database
// checks the job is in the caller's book.

const MAX_BYTES = 10 * 1024 * 1024;
const KINDS = ["before", "stop", "after", "damage", "other"] as const;

export type PhotoResult = { error: string | null; added?: number };

export async function uploadJobPhotos(jobId: string, formData: FormData): Promise<PhotoResult> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) {
    return { error: "Only staff can add photos to a job." };
  }

  const kindRaw = String(formData.get("kind") ?? "other");
  const kind = (KINDS as readonly string[]).includes(kindRaw) ? kindRaw : "other";

  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { error: "Choose at least one photo." };

  for (const f of files) {
    if (!f.type.startsWith("image/")) return { error: `${f.name} is not an image.` };
    if (f.size > MAX_BYTES) return { error: `${f.name} is larger than 10 MB.` };
  }

  const supabase = await createClient();
  let added = 0;
  for (const f of files) {
    const safeName = f.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const path = `${jobId}/${crypto.randomUUID()}-${safeName}`;

    const { error: uploadError } = await supabase.storage
      .from("job-photos")
      .upload(path, f, { contentType: f.type, upsert: false });
    if (uploadError) return { error: `${f.name}: ${uploadError.message}`, added };

    const { error: rowError } = await supabase.from("job_photos").insert({
      job_id: jobId,
      kind,
      storage_path: path,
    });
    if (rowError) return { error: `${f.name}: ${rowError.message}`, added };
    added += 1;
  }

  revalidatePath(`/jobs/${jobId}`);
  return { error: null, added };
}
