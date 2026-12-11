import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { geocodeAddress } from "@/lib/geocode";
import { parseRequestForm, REQUIRED_IDS } from "@/lib/request-form";
import { SMS_OPT_IN_CONFIRMATION, sendSms } from "@/lib/twilio";

// The job questionnaire's API, used by the Wix block (wix/request-form.html).
// GET returns the questions the Local Admin set. POST saves a finished form.
//
// Anyone may call it. Requests made here are anonymous: no cookie is read or
// set, so a Wix page (which runs on its own domain) can use it. Accounts are
// linked to these requests later by phone number or email, not by a device.

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
  };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders() });
}

export async function GET() {
  const headers = corsHeaders();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_request_form");
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500, headers });
  }
  return NextResponse.json(parseRequestForm(data), { headers });
}

type Day = { date: string; from: string; to: string };

const isISODate = (s: unknown): s is string => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isClock = (s: unknown): s is string => typeof s === "string" && /^\d{2}:\d{2}$/.test(s);
const minutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + m;
};
const chicagoToday = () =>
  new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });

export async function POST(req: NextRequest) {
  const headers = corsHeaders();
  const fail = (message: string, status = 400) =>
    NextResponse.json({ error: message }, { status, headers });

  let body: { answers?: Record<string, unknown> };
  try {
    body = await req.json();
  } catch {
    return fail("The form data could not be read. Please try again.");
  }
  const a = body.answers ?? {};
  for (const id of REQUIRED_IDS) {
    if (a[id] === undefined) return fail(`Missing answer: ${id}.`);
  }

  // What needs done
  const job = typeof a.job === "string" ? a.job.trim() : "";
  if (!job) return fail("Tell us what needs done.");

  // When: at least one day, each with a date and a valid window
  const days = Array.isArray(a.arrival) ? (a.arrival as Day[]) : [];
  if (days.length === 0) return fail("Pick at least one day.");
  const today = chicagoToday();
  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const pre = days.length > 1 ? `Day ${i + 1}: ` : "";
    if (!isISODate(d?.date)) return fail(`${pre}Pick a day.`);
    if (d.date < today) return fail(`${pre}Pick a day that hasn't passed.`);
    if (!isClock(d.from) || !isClock(d.to)) return fail(`${pre}Pick an earliest and latest arrival time.`);
    if (minutes(d.to) <= minutes(d.from)) return fail(`${pre}The latest time needs to be after the earliest.`);
  }

  // Where: at least one address. The first one decides the dispatcher.
  const stops = Array.isArray(a.addresses)
    ? (a.addresses as unknown[]).filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean)
    : [];
  if (stops.length === 0) return fail("Add at least one address.");

  // How they want to book
  const book = typeof a.book_by === "string" ? a.book_by : "";
  if (!book) return fail("Choose text or call.");
  const call = a.call_time as { date?: string; time?: string } | undefined;
  if (book === "Call") {
    if (!call || !isISODate(call.date) || !isClock(call.time)) return fail("Pick a day and time for the call.");
    if (call.date < today) return fail("Pick a call day that hasn't passed.");
  }

  // Who: name and a 10-digit phone
  const contact = (a.contact ?? {}) as { name?: string; phone?: string };
  const name = (contact.name ?? "").trim();
  const phone = (contact.phone ?? "").trim();
  if (!name) return fail("Enter your first name.");
  if (phone.replace(/\D/g, "").length < 10) return fail("Enter a 10-digit phone number.");

  // The customer form's service category: the first one in the list.
  const supabase = await createClient();
  const { data: services, error: servicesError } = await supabase
    .from("list_items")
    .select("id")
    .eq("kind", "service_category")
    .order("sort_order")
    .limit(1);
  if (servicesError) return fail(servicesError.message, 500);
  const serviceId = services?.[0]?.id as string | undefined;
  if (!serviceId) return fail("No job type is set up yet. Ask the office to check the request form.", 500);

  const windowsText = days.map((d) => `${d.date} ${d.from} to ${d.to}`).join(" | ");
  const answers: Record<string, string> = {
    "Arrival windows": windowsText,
    "Book by": book,
    // Shown on the ticket so the dispatcher knows whether automated texts may go out.
    "Text messages": (body as { sms_consent?: { agreed?: unknown } }).sms_consent?.agreed === true ? "Opted in" : "Not opted in",
  };
  if (book === "Call" && call?.date && call?.time) {
    answers["Call time"] = `${call.date} ${call.time}`;
  }

  // Geocode the first address only: it decides the zone. Null is fine, and the
  // request then waits for the Local Admin.
  const point = await geocodeAddress(stops[0]);

  // No device token: the database needs one for a guest, so each anonymous
  // request gets its own random token that nothing else holds.
  const { data, error } = await supabase.rpc("submit_request", {
    p_name: name,
    p_phone: phone,
    p_email: "",
    p_service_category_id: serviceId,
    p_answers: answers,
    p_stops: stops,
    p_date: days[0].date,
    p_window: "Specific",
    p_time: days[0].from,
    p_parking: "",
    p_access: "",
    p_rules: "",
    p_flags: {},
    p_description: job,
    p_onsite_same: true,
    p_onsite_name: "",
    p_onsite_phone: "",
    p_guest_token: crypto.randomUUID(),
    p_lat: point ? point.latitude : null,
    p_lng: point ? point.longitude : null,
  });

  if (error) return fail(`That didn't go through: ${error.message}`, 500);
  const jobNumber = (data as { job_number?: string } | null)?.job_number ?? null;

  // Text message consent from the form's checkbox (A2P 10DLC). Recorded with
  // the exact words shown, the page, IP and browser. A missing box counts as no.
  // A failure here never fails the request: it is logged on the server.
  const consent = (body as { sms_consent?: { agreed?: unknown; text?: unknown; version?: unknown; page?: unknown } })
    .sms_consent;
  const str = (v: unknown) => (typeof v === "string" ? v : null);
  const { error: consentError } = await supabase.rpc("record_sms_consent", {
    p_phone: phone,
    p_agreed: consent?.agreed === true,
    p_source: "website_form",
    p_text: str(consent?.text),
    p_version: str(consent?.version),
    p_job: (data as { job_id?: string } | null)?.job_id ?? null,
    p_page: str(consent?.page),
    p_ip: (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || null,
    p_user_agent: req.headers.get("user-agent"),
  });
  if (consentError) console.error("record_sms_consent failed:", consentError.message);
  // Ticking the box sends one confirmation text (carriers expect it).
  if (!consentError && consent?.agreed === true && phone) {
    const sent = await sendSms(phone, SMS_OPT_IN_CONFIRMATION).catch((e) => ({ error: String(e) }));
    if ("error" in sent) console.error("opt-in confirmation text failed:", sent.error);
  }
  return NextResponse.json({ ok: true, jobNumber }, { headers });
}
