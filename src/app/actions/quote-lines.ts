"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { getMyProfile } from "@/lib/profile";
import { fail, ok, type ActionResult } from "@/lib/persist";

export type QuoteLine = {
  id: string;
  catalog_variation_id: string | null;
  name: string;
  qty: number;
  unit_price_cents: number;
  note: string | null;
  sort: number;
};

export type CatalogHit = { variation_id: string; label: string; price_cents: number | null };

export type LineInput = {
  name: string;
  qty: number;
  unit_price_cents: number;
  note: string | null;
  catalog_variation_id?: string | null;
};

async function staffClient() {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || (me.role !== "dispatcher" && me.role !== "local_admin")) return null;
  return createClient();
}

function check(l: LineInput): string | null {
  if (!l.name.trim()) return "Give the line a name.";
  if (!(l.qty > 0)) return "Quantity must be more than zero.";
  if (!Number.isInteger(l.unit_price_cents) || l.unit_price_cents < 0) return "Enter a price of zero or more.";
  return null;
}

const done = (jobId: string) => {
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath(`/c/jobs/${jobId}`);
};

export async function searchCatalog(q: string): Promise<CatalogHit[]> {
  const supabase = await staffClient();
  const term = q.trim().replace(/[%,()]/g, " ");
  if (!supabase || !term) return [];
  const { data } = await supabase
    .from("catalog_items")
    .select("variation_id, item_name, variation_name, price_cents")
    .eq("active", true)
    .or(`item_name.ilike.%${term}%,variation_name.ilike.%${term}%`)
    .order("item_name")
    .limit(8);
  return (data ?? []).map((r) => ({
    variation_id: r.variation_id,
    label: r.variation_name && r.variation_name !== r.item_name ? `${r.item_name} (${r.variation_name})` : r.item_name,
    price_cents: r.price_cents == null ? null : Number(r.price_cents),
  }));
}

export async function addQuoteLine(jobId: string, line: LineInput): Promise<ActionResult> {
  const supabase = await staffClient();
  if (!supabase) return fail("Only staff can edit a quote.");
  const bad = check(line);
  if (bad) return fail(bad);
  const { data: last } = await supabase
    .from("job_quote_lines")
    .select("sort")
    .eq("job_id", jobId)
    .order("sort", { ascending: false })
    .limit(1)
    .maybeSingle();
  const { data, error } = await supabase
    .from("job_quote_lines")
    .insert({
      job_id: jobId,
      catalog_variation_id: line.catalog_variation_id ?? null,
      name: line.name.trim(),
      qty: line.qty,
      unit_price_cents: line.unit_price_cents,
      note: line.note?.trim() || null,
      sort: (last?.sort ?? -1) + 1,
    })
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("The line was not added. The quote may already be sent.");
  done(jobId);
  return ok(data[0].id);
}

export async function updateQuoteLine(jobId: string, id: string, line: LineInput): Promise<ActionResult> {
  const supabase = await staffClient();
  if (!supabase) return fail("Only staff can edit a quote.");
  const bad = check(line);
  if (bad) return fail(bad);
  const { data, error } = await supabase
    .from("job_quote_lines")
    .update({
      name: line.name.trim(),
      qty: line.qty,
      unit_price_cents: line.unit_price_cents,
      note: line.note?.trim() || null,
    })
    .eq("id", id)
    .eq("job_id", jobId)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("The line was not saved. The quote may already be sent.");
  done(jobId);
  return ok(id);
}

export async function deleteQuoteLine(jobId: string, id: string): Promise<ActionResult> {
  const supabase = await staffClient();
  if (!supabase) return fail("Only staff can edit a quote.");
  const { data, error } = await supabase
    .from("job_quote_lines")
    .delete()
    .eq("id", id)
    .eq("job_id", jobId)
    .select("id");
  if (error) return fail(error.message);
  if (!data?.length) return fail("The line was not removed. The quote may already be sent.");
  done(jobId);
  return ok();
}
