"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { REQUIRED_IDS, type RequestForm } from "@/lib/request-form";

export type SaveResult = { error: string | null };

// Saves the website questionnaire. Local Admin only: save_request_form checks
// the role again in the database.
export async function saveRequestForm(form: RequestForm): Promise<SaveResult> {
  const ids = new Set(form.questions.map((q) => q.id));
  for (const id of REQUIRED_IDS) {
    if (!ids.has(id)) return { error: `The question "${id}" must stay in the form.` };
  }
  for (const q of form.questions) {
    if (!q.question.trim()) return { error: "Every question needs its wording." };
    if (q.type === "choice") {
      if (!q.options || q.options.length === 0) return { error: `"${q.question}" needs at least one option.` };
    }
  }
  if (!form.submitLabel.trim() || !form.doneTitle.trim()) {
    return { error: "The button text and the thank-you title cannot be empty." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("save_request_form", { p_form: form });
  if (error) return { error: error.message };

  revalidatePath("/admin/request-form");
  return { error: null };
}
