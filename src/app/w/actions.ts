"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { ensureDepositLinkIfDue, syncBalanceLink } from "@/lib/payments";
import { getMyProfile } from "@/lib/profile";

// What a worker does on their phone. The database checks every step
// (take_offer, pass_offer, give_back_job, the slide and photo rules) and moves
// the job's status; these only pass the request on.

export type WorkerResult = { error: string | null; message?: string };

const MAX_BYTES = 10 * 1024 * 1024;
const PHOTO_KINDS = ["before", "stop", "after", "damage", "other"] as const;
const SLIDES = ["online", "arrive", "leave", "complete"] as const;

async function workerOnly(): Promise<string | null> {
  const me = await getMyProfile();
  if (!me || me.status !== "active" || me.role !== "worker") return "Only workers can do this.";
  return null;
}

function refresh(jobId: string) {
  revalidatePath("/w");
  revalidatePath(`/w/jobs/${jobId}`);
}

/** My seat on this job, or null when I am not on its crew. */
async function mySeat(jobId: string): Promise<{ seat: string | null; error: string | null }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("v_worker_jobs")
    .select("my_job_worker_id")
    .eq("job_id", jobId)
    .maybeSingle();
  if (error) return { seat: null, error: error.message };
  return { seat: (data?.my_job_worker_id as string | null) ?? null, error: null };
}

/**
 * Take a seat, from my offer or the open board, saying when I am available:
 * a day and a from/to time inside the customer's windows (take_offer checks).
 */
export async function takeJob(
  jobId: string,
  seatId: string | null,
  date: string,
  from: string,
  to: string,
): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  if (!date || !from || !to) return { error: "Say when you are available: a day and a from and to time." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("take_offer", {
    p_job: jobId,
    p_seat: seatId,
    p_date: date,
    p_from: from,
    p_to: to,
  });
  if (error) return { error: error.message };
  await ensureDepositLinkIfDue(jobId);
  refresh(jobId);
  if (data === "already_gone") return { error: "This job is no longer open to you." };
  return { error: null, message: "You're on this job." };
}

/** I opened my offer: the accept clock starts (once). */
export async function openOffer(jobId: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("open_offer", { p_job: jobId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

/** Need time to check my schedule: the offer waits this many minutes (once). The dispatcher is alerted. */
export async function holdOffer(jobId: string, minutes: number): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("hold_offer", { p_job: jobId, p_minutes: minutes });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null, message: `The offer waits ${minutes} min for you.` };
}

/** My countdown reached zero: time the offer out so the next worker gets it. */
export async function expireOffer(jobId: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("expire_offers", { p_job: jobId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

export async function passOffer(jobId: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("pass_offer", { p_job: jobId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

export async function giveBackSeat(jobId: string, note: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("give_back_job", {
    p_job: jobId,
    p_note: note.trim() === "" ? null : note.trim(),
  });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}

/**
 * On the way (online), Arrived (arrive), Left (leave) or Complete (complete).
 * stopPosition is the stop (job_stops.position) for Arrived and Left on an
 * hourly job with stops; null otherwise.
 */
export async function slide(
  jobId: string,
  kind: string,
  stopPosition: number | null = null,
): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  if (!(SLIDES as readonly string[]).includes(kind)) return { error: "Unknown step." };

  const { seat, error: seatError } = await mySeat(jobId);
  if (seatError) return { error: seatError };
  if (!seat) return { error: "You are not on this job." };

  const supabase = await createClient();
  const { error } = await supabase.from("job_slides").insert({
    job_worker_id: seat,
    kind,
    stop_position: stopPosition,
    occurred_at: new Date().toISOString(),
  });
  if (error) return { error: error.message };
  if (kind === "arrive" || kind === "complete") await syncBalanceLink(jobId);
  refresh(jobId);
  return { error: null };
}

type PhotoFiles = { files: File[]; stopPosition: number | null; error: string | null };

/** Reads and checks the photos and the stop from a photo form. */
function readPhotos(formData: FormData): PhotoFiles {
  const stopRaw = String(formData.get("stop_position") ?? "");
  const stopPosition = stopRaw === "" ? null : Number(stopRaw);
  if (stopPosition !== null && !Number.isInteger(stopPosition)) {
    return { files: [], stopPosition: null, error: "Unknown stop." };
  }
  const files = formData.getAll("photos").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return { files, stopPosition, error: "Choose at least one photo." };
  for (const f of files) {
    if (!f.type.startsWith("image/")) return { files, stopPosition, error: `${f.name} is not an image.` };
    if (f.size > MAX_BYTES) return { files, stopPosition, error: `${f.name} is larger than 10 MB.` };
  }
  return { files, stopPosition, error: null };
}

/** Stores each file and records it against my seat. Returns how many were added. */
async function storePhotos(
  jobId: string,
  seat: string,
  kind: string,
  stopPosition: number | null,
  files: File[],
): Promise<{ added: number; error: string | null }> {
  const supabase = await createClient();
  let added = 0;
  for (const f of files) {
    const safeName = f.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    const path = `${jobId}/${crypto.randomUUID()}-${safeName}`;
    const { error: uploadError } = await supabase.storage
      .from("job-photos")
      .upload(path, f, { contentType: f.type, upsert: false });
    if (uploadError) return { added, error: `${f.name}: ${uploadError.message}` };

    const { error: rowError } = await supabase.from("job_photos").insert({
      job_id: jobId,
      job_worker_id: seat,
      kind,
      stop_position: stopPosition,
      storage_path: path,
    });
    if (rowError) return { added, error: `${f.name}: ${rowError.message}` };
    added += 1;
  }
  return { added, error: null };
}

/**
 * Arrived and the arrival photo, as one step. The photo goes in first (as a
 * "before" photo, which moves an On the way job to Working), then Arrived is
 * recorded. So the clock never starts without a photo from the address.
 */
export async function arriveWithPhoto(jobId: string, formData: FormData): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const { files, stopPosition, error: readError } = readPhotos(formData);
  if (readError) return { error: readError };

  const { seat, error: seatError } = await mySeat(jobId);
  if (seatError) return { error: seatError };
  if (!seat) return { error: "You are not on this job." };

  const stored = await storePhotos(jobId, seat, "before", stopPosition, files.slice(0, 1));
  if (stored.error) return { error: stored.error };

  const supabase = await createClient();
  const { error } = await supabase.from("job_slides").insert({
    job_worker_id: seat,
    kind: "arrive",
    stop_position: stopPosition,
    occurred_at: new Date().toISOString(),
  });
  if (error) return { error: `The photo was saved, but Arrived was not: ${error.message}` };
  await syncBalanceLink(jobId);
  refresh(jobId);
  return { error: null, message: "Arrived. Your clock has started." };
}

/** Photos from my seat: the After photo at a stop, or damage / other. */
export async function uploadMyPhotos(jobId: string, formData: FormData): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };

  const kindRaw = String(formData.get("kind") ?? "other");
  const kind = (PHOTO_KINDS as readonly string[]).includes(kindRaw) ? kindRaw : "other";
  const { files, stopPosition, error: readError } = readPhotos(formData);
  if (readError) return { error: readError };

  const { seat, error: seatError } = await mySeat(jobId);
  if (seatError) return { error: seatError };
  if (!seat) return { error: "You are not on this job." };

  const stored = await storePhotos(jobId, seat, kind, stopPosition, files);
  if (stored.error) return { error: stored.error };
  refresh(jobId);
  return { error: null, message: `Added ${stored.added} photo${stored.added === 1 ? "" : "s"}.` };
}

// ---------- a crew's people (migration 077) ----------------------------------

/** Adds a person to my crew list. The database keeps it to my own entity (RLS). */
export async function addCrewMember(name: string, phone: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  if (!name.trim()) return { error: "Type a name." };
  const supabase = await createClient();
  const { data: entityId, error: entityError } = await supabase.rpc("my_entity_id");
  if (entityError) return { error: entityError.message };
  if (!entityId) return { error: "No worker record for this account." };
  const { error } = await supabase.from("crew_members").insert({
    entity_id: entityId,
    name: name.trim(),
    phone: phone.trim() || null,
  });
  if (error) return { error: error.message };
  revalidatePath("/w/crew");
  return { error: null };
}

/** Marks a person as no longer with my crew (kept for past jobs), or back again. */
export async function setCrewMemberActive(memberId: string, active: boolean): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("crew_members")
    .update({ active })
    .eq("id", memberId)
    .select("id");
  if (error) return { error: error.message };
  if (!data?.length) return { error: "That person is not on your crew list." };
  revalidatePath("/w/crew");
  return { error: null };
}

/** As crew leader on this job, put one of my people in an open seat (migration 078). */
export async function fillSeatWithMember(jobId: string, seatId: string, memberId: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  if (!memberId) return { error: "Pick someone from your crew." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("fill_seat_with_member", { p_seat: seatId, p_member: memberId });
  if (error) return { error: error.message };
  await ensureDepositLinkIfDue(jobId);
  refresh(jobId);
  return { error: null };
}

/** Take one of my people back off a seat before the job starts. */
export async function unfillMemberSeat(jobId: string, seatId: string): Promise<WorkerResult> {
  const denied = await workerOnly();
  if (denied) return { error: denied };
  const supabase = await createClient();
  const { error } = await supabase.rpc("unfill_member_seat", { p_seat: seatId });
  if (error) return { error: error.message };
  refresh(jobId);
  return { error: null };
}
