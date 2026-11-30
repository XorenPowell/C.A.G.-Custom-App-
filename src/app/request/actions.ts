"use server";

import { cookies } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { geocodeAddress } from "@/lib/geocode";
import { DEVICE_COOKIE } from "@/lib/device";

// Submits the customer request form for a signed-in customer or a guest.
// The database does the placing: submit_request (migration 056) puts the
// request in the zone that holds its first address, or leaves it for the
// Local Admin. This action only geocodes the first address and passes the
// device token, so a guest's request can be found again on that device.

export type RequestInput = {
  name: string;
  phone: string;
  email: string;
  serviceCategoryId: string;
  answers: Record<string, string>;
  stops: string[];
  date: string; // yyyy-mm-dd
  window: "Morning" | "Afternoon" | "Evening" | "Specific";
  time: string; // hh:mm, only for Specific
  parking: string;
  access: string;
  rules: string;
  gate: string;
  description: string;
  onsiteSame: boolean;
  onsiteName: string;
  onsitePhone: string;
};

export type RequestResult = { error: string | null; jobNumber?: string };

export async function submitRequest(input: RequestInput): Promise<RequestResult> {
  const token = (await cookies()).get(DEVICE_COOKIE)?.value ?? null;
  if (!token) {
    return { error: "Refresh the page and send the request again." };
  }

  const firstAddress = input.stops.find((s) => s.trim() !== "") ?? "";
  if (!firstAddress.trim()) return { error: "Enter at least one address." };

  // Geocode the first address only. It decides the zone. Null is fine: the
  // request then waits for the Local Admin.
  const point = await geocodeAddress(firstAddress);

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("submit_request", {
    p_name: input.name,
    p_phone: input.phone,
    p_email: input.email,
    p_service_category_id: input.serviceCategoryId,
    p_answers: input.answers,
    p_stops: input.stops,
    p_date: input.date,
    p_window: input.window,
    p_time: input.window === "Specific" ? input.time : null,
    p_parking: input.parking,
    p_access: input.access,
    p_rules: input.rules,
    p_flags: input.gate.trim() ? { gate: input.gate.trim() } : {},
    p_description: input.description,
    p_onsite_same: input.onsiteSame,
    p_onsite_name: input.onsiteName,
    p_onsite_phone: input.onsitePhone,
    p_guest_token: token,
    p_lat: point ? point.latitude : null,
    p_lng: point ? point.longitude : null,
  });

  if (error) return { error: error.message };
  const result = data as { job_number?: string } | null;
  return { error: null, jobNumber: result?.job_number };
}
