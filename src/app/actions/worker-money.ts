"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { fail, ok, type ActionResult } from "@/lib/persist";

export type PayMethodInput = {
  kind: "zelle" | "cashapp" | "venmo" | "ach" | "other";
  id?: string | null;
  handle?: string;
  label?: string;
  holder?: string;
  bank?: string;
  account?: string;
  routing?: string;
};

/** Add or change a pay method. Bank numbers go straight to Vault in the database function. */
export async function savePayMethod(input: PayMethodInput): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_payout_method", {
    p_kind: input.kind,
    p_handle: input.handle ?? null,
    p_id: input.id ?? null,
    p_label: input.label ?? null,
    p_holder: input.holder ?? null,
    p_bank: input.bank ?? null,
    p_account: input.account ?? null,
    p_routing: input.routing ?? null,
  });
  if (error) return fail(error.message);
  revalidatePath("/w/profile/pay");
  return ok(data as string);
}

export async function setPreferredPayMethod(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_preferred_payout", { p_id: id });
  if (error) return fail(error.message);
  revalidatePath("/w/profile/pay");
  return ok();
}

export async function removePayMethod(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_payout_method", { p_id: id });
  if (error) return fail(error.message);
  revalidatePath("/w/profile/pay");
  return ok();
}

export type UnavailableInput = {
  /** A single day, or leave empty and give a weekday (0 = Sunday) to repeat every week. */
  on_date?: string | null;
  end_date?: string | null;
  weekday?: number | null;
  /** Empty start and end mean the whole day. */
  start_time?: string | null;
  end_time?: string | null;
  label?: string | null;
};

/** The worker blocks out a time. RLS keeps the row on their own record. */
export async function addUnavailable(input: UnavailableInput): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: eid } = await supabase.rpc("my_entity_id");
  if (!eid) return fail("Only a worker account can block out times.");

  const onDate = input.on_date || null;
  const weekday = input.weekday ?? null;
  if (!onDate && weekday === null) return fail("Pick a date, or a day of the week that repeats.");
  if (onDate && weekday !== null) return fail("Pick a date or a repeating day, not both.");
  const start = input.start_time || null;
  const end = input.end_time || null;
  if ((start && !end) || (!start && end)) return fail("Give both a from and a to time, or neither for the whole day.");
  if (start && end && end <= start) return fail("The to time has to be after the from time.");
  const endDate = onDate ? input.end_date || null : null;
  if (endDate && onDate && endDate < onDate) return fail("The last day can't be before the first.");

  const { error } = await supabase.from("entity_unavailability").insert({
    entity_id: eid,
    on_date: onDate,
    end_date: endDate,
    weekday,
    start_time: start,
    end_time: end,
    label: input.label?.trim() || null,
  });
  if (error) return fail(error.message);
  revalidatePath("/w/profile/availability");
  return ok();
}

export async function removeUnavailable(id: string): Promise<ActionResult> {
  const supabase = await createClient();
  const { error } = await supabase.from("entity_unavailability").delete().eq("id", id);
  if (error) return fail(error.message);
  revalidatePath("/w/profile/availability");
  return ok();
}

export type RevealedAccount = { account: string | null; routing: string | null; holder: string | null; bank: string | null };

/**
 * Local Admin only: the full bank numbers for one ACH method. The database
 * checks the role and logs every reveal before returning anything.
 */
export async function revealPayoutAccount(
  methodId: string,
): Promise<{ ok: true; data: RevealedAccount } | { ok: false; error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reveal_payout_account", { p_method: methodId });
  if (error) return { ok: false, error: error.message };
  const row = (Array.isArray(data) ? data[0] : data) as
    | { account_number: string | null; routing_number: string | null; holder: string | null; bank: string | null }
    | undefined;
  if (!row) return { ok: false, error: "No bank details are saved for this method." };
  return {
    ok: true,
    data: { account: row.account_number, routing: row.routing_number, holder: row.holder, bank: row.bank },
  };
}
