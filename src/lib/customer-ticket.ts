import { createClient } from "@/lib/supabase/server";

/** The customer's final bill: the customer's lines only (never worker pay or commission). */
export type CustomerBill = {
  crew: number;
  crew_hours: number;
  other_costs: number;
  fees: number;
  total: number;
  paid: number;
  balance: number;
  payment_status: string;
  payment_link: string | null;
  receipt_url: string | null;
  due_on: string | null;
};

/** One line of the quote or bill, derived from the seats. Flat lines carry no hours. */
export type CustomerLine = { label: string; amount: number; hours?: number | null; rate?: number | null };
export type CustomerLines = { itemized: boolean; lines: CustomerLine[] };

export type TicketCrew = {
  job_worker_id: string;
  first_name: string;
  photo_path: string | null;
  vehicles: string[] | null;
  photo_url?: string | null;
};

export type TicketPoc = { first_name: string; phone: string | null };

export type RatingRow = {
  job_worker_id: string;
  worker_name: string;
  stars: number;
  tags: string[];
  comment: string | null;
  tip: number | null;
  rated_at: string;
};

export type SavedAddress = {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
};

/** One line, e.g. "123 Main St, Apt 2, Chicago, IL 60601". */
export function addressLine(a: Pick<SavedAddress, "line1" | "line2" | "city" | "state" | "zip">): string {
  const tail = [a.state, a.zip].filter(Boolean).join(" ");
  return [a.line1, a.line2, a.city, tail].filter((p) => p && String(p).trim()).join(", ");
}

export async function getCustomerBill(jobId: string): Promise<{ bill: CustomerBill | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("customer_job_bill", { p_job: jobId });
  if (error) return { bill: null, error: error.message };
  return { bill: (data ?? null) as CustomerBill | null, error: null };
}

export async function getCustomerLines(jobId: string): Promise<CustomerLine[] | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("customer_job_lines", { p_job: jobId });
  const v = data as CustomerLines | null;
  return v?.itemized ? v.lines : null;
}

export async function getTicketCrew(jobId: string): Promise<{ crew: TicketCrew[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("job_crew_for_customer", { p_job: jobId });
  if (error) return { crew: [], error: error.message };
  const crew = (data ?? []) as TicketCrew[];
  // Photos sit in private storage; a failed link just shows initials.
  await Promise.all(
    crew.map(async (c) => {
      if (!c.photo_path) return;
      const res = await supabase.storage.from("profile-photos").createSignedUrl(c.photo_path, 600);
      c.photo_url = res.data?.signedUrl ?? null;
    }),
  );
  return { crew, error: null };
}

/** The point of contact's first name and phone; empty until close to arrival. */
export async function getTicketPoc(jobId: string): Promise<TicketPoc | null> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("my_job_poc", { p_job: jobId });
  const row = ((data ?? []) as TicketPoc[])[0];
  return row ?? null;
}

export async function getJobRatings(jobId: string): Promise<{ rows: RatingRow[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("job_ratings_for_me", { p_job: jobId });
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as RatingRow[], error: null };
}

export async function getSavedAddresses(): Promise<{ rows: SavedAddress[]; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("customer_addresses")
    .select("id, label, line1, line2, city, state, zip")
    .order("created_at");
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as SavedAddress[], error: null };
}
