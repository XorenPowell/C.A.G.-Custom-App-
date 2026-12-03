import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Role } from "@/lib/roles";

export type AccountRow = {
  id: string;
  role: Role;
  full_name: string;
  email: string | null;
  phone: string | null;
  photo_path: string | null;
  home_line1: string | null;
  home_line2: string | null;
  home_city: string | null;
  home_state: string | null;
  home_zip: string | null;
  must_change_password: boolean;
};

/** The page an account's "back" arrow returns to: that role's own account page. */
export function accountHomeFor(role: Role): string {
  if (role === "customer") return "/c/account";
  if (role === "worker") return "/w/profile";
  return "/settings";
}

export async function getAccount(): Promise<{ account: AccountRow | null; error: string | null }> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { account: null, error: null };
  const { data, error } = await supabase
    .from("profiles")
    .select(
      "id, role, full_name, email, phone, photo_path, home_line1, home_line2, home_city, home_state, home_zip, must_change_password",
    )
    .eq("id", user.id)
    .maybeSingle();
  return { account: (data as AccountRow | null) ?? null, error: error?.message ?? null };
}

export type LegalKey = "about" | "terms" | "privacy";
export const LEGAL_KEYS: LegalKey[] = ["about", "terms", "privacy"];

export type LegalPage = { key: LegalKey; title: string; body: string; updated_at: string };

export async function getLegalPage(key: LegalKey): Promise<{ page: LegalPage | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("legal_pages")
    .select("key, title, body, updated_at")
    .eq("key", key)
    .maybeSingle();
  return { page: (data as LegalPage | null) ?? null, error: error?.message ?? null };
}

export type MyAgreements = {
  signed: { id: string; title: string; signed_name: string; signed_at: string; body: string }[];
  paperwork_signed: { id: string; title: string; signed_name: string; signed_at: string }[];
  paperwork_pending: { id: string; title: string; sent_at: string }[];
  customer_agreement_signed: boolean;
};

export async function getMyAgreements(): Promise<{ data: MyAgreements | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_agreements");
  return { data: (data as MyAgreements | null) ?? null, error: error?.message ?? null };
}

export type SupportRow = {
  id: string;
  profile_id: string;
  kind: "support" | "problem" | "damage_claim";
  job_id: string | null;
  message: string;
  photos: string[];
  status: "open" | "in_progress" | "resolved";
  staff_reply: string | null;
  replied_at: string | null;
  created_at: string;
};

export const SUPPORT_KIND_LABEL: Record<SupportRow["kind"], string> = {
  support: "Support",
  problem: "Problem",
  damage_claim: "Damage claim",
};
export const SUPPORT_STATUS_LABEL: Record<SupportRow["status"], string> = {
  open: "Open",
  in_progress: "In progress",
  resolved: "Resolved",
};
