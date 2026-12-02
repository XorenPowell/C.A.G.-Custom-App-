"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";

// Saves the first name a customer types when a linked job has none.
export async function saveFirstName(formData: FormData) {
  const name = String(formData.get("first_name") ?? "").trim();
  if (!name) redirect("/c/jobs?error=" + encodeURIComponent("Enter your first name."));

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_my_first_name", { p_name: name });
  if (error) redirect("/c/jobs?error=" + encodeURIComponent(error.message));

  revalidatePath("/c/jobs");
  redirect("/c/jobs");
}
