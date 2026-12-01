import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { submitRequest } from "@/app/request/actions";
import { parseRequestForm, REQUIRED_IDS } from "@/lib/request-form";

// The job questionnaire's API, used by the Wix block (wix/request-form.html).
// GET returns the questions the Local Admin set. POST saves a finished form.
// Only the Wix site may call it from a browser.

const ALLOWED_ORIGINS = ["https://callaguychicago.com", "https://www.callaguychicago.com"];

function corsHeaders(origin: string | null): Record<string, string> {
  const allow = origin && ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    Vary: "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req.headers.get("origin")) });
}

export async function GET(req: NextRequest) {
  const headers = corsHeaders(req.headers.get("origin"));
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
  const headers = corsHeaders(req.headers.get("origin"));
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
  };
  if (book === "Call" && call?.date && call?.time) {
    answers["Call time"] = `${call.date} ${call.time}`;
  }

  const result = await submitRequest({
    name,
    phone,
    email: "",
    serviceCategoryId: serviceId,
    answers,
    stops,
    date: days[0].date,
    window: "Specific",
    time: days[0].from,
    parking: "",
    access: "",
    rules: "",
    gate: "",
    description: job,
    onsiteSame: true,
    onsiteName: "",
    onsitePhone: "",
  });

  if (result.error) return fail(`That didn't go through: ${result.error}`, 500);
  return NextResponse.json({ ok: true, jobNumber: result.jobNumber ?? null }, { headers });
}
