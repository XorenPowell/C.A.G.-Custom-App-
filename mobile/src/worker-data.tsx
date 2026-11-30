// Worker side: live Supabase reads and actions, plus shared worker pieces.
import { useState } from 'react';
import { View } from 'react-native';
import { supabase, q } from './lib/supabase';
import { act, fmtArrival, fmtDay } from './lib/live';
import { Btn, Eyebrow, K, Sheet, SheetTitle, T } from './wk';

/** A row of v_worker_jobs (migration 048). */
export type WJob = {
  job_id: string;
  job_number: string;
  title: string | null;
  service: string | null;
  zone: string | null;
  status: string;
  worker_status: string;
  job_date: string | null;
  arrival_time: string | null;
  arrival_end_time: string | null;
  be_online_by: string | null;
  my_job_worker_id: string | null;
  my_is_leader: boolean;
  my_is_point_of_contact: boolean;
  on_crew: boolean;
  offer_outcome: string | null;
  offered_at: string | null;
  expires_at: string | null;
  seats_needed: number;
  stop_count: number;
  revealed: boolean;
  customer_name: string | null;
  customer_phone: string | null;
  stop_addresses: string[] | null;
  site_parking: string | null;
  site_access: string | null;
  site_rules: string | null;
  site_flags: Record<string, string | boolean> | null;
  site_details: string | null;
  description: string | null;
  needs: string[] | null;
  crew: { name: string; is_leader: boolean; is_point_of_contact: boolean; is_me: boolean; phone: string | null }[] | null;
  estimated_pay: number | null;
  dispatcher_name: string | null;
  dispatcher_phone: string | null;
};
export type Slide = { id: string; kind: 'online' | 'arrive' | 'leave' | 'complete'; stop_position: number | null; occurred_at: string };
export type Photo = { id: string; kind: string; stop_position: number | null; job_worker_id: string | null; taken_at: string };
export type Payout = { job_id: string; job_number: string; title: string | null; completed_at: string | null; hours: number; amount: number; expenses_total: number; status: string; sent_on: string | null; method: string | null };
export type Entity = { id: string; entity_name: string; entity_kind: string | null; payout_method: string | null; payout_handle: string | null; home_address: string | null; status: string; vehicles: string[] | null; equipment: string[] | null };
export type Doc = { id: string; doc_type: string; status: 'pending' | 'approved' | 'rejected'; expires_on: string | null; reason: string | null; uploaded_at: string; reviewed_at: string | null };
export type Block = { id: string; on_date: string | null; end_date: string | null; weekday: number | null; start_time: string | null; end_time: string | null; label: string | null };
export type AppSettings = { dispatch_wait_seconds: number; contact_reveal_minutes: number; rating_threshold: number; expiring_soon_days: number; crew_cap: number };

/* ---------- reads ---------- */
export const W = {
  jobs: () => q<WJob[]>(supabase.from('v_worker_jobs').select('*').order('job_date', { ascending: true, nullsFirst: false })),
  job: (id: string) => q<WJob | null>(supabase.from('v_worker_jobs').select('*').eq('job_id', id).maybeSingle()),
  slides: (jobWorkerId: string) => q<Slide[]>(supabase.from('job_slides').select('id, kind, stop_position, occurred_at').eq('job_worker_id', jobWorkerId).order('occurred_at')),
  photos: (jobId: string) => q<Photo[]>(supabase.from('job_photos').select('id, kind, stop_position, job_worker_id, taken_at').eq('job_id', jobId).order('taken_at')),
  payouts: () => q<Payout[]>(supabase.from('v_my_payouts').select('*').order('completed_at', { ascending: false })),
  entity: () => q<Entity | null>(supabase.from('v_my_entity').select('*').maybeSingle()),
  rating: async () => (await q<{ rating: number }[]>(supabase.from('v_my_rating').select('rating')))[0]?.rating ?? 10,
  rates: () => q<{ service: string; regular_rate: number; travel_rate: number; other_rate: number }[]>(supabase.from('v_my_rates').select('*')),
  docs: () => q<Doc[]>(supabase.from('entity_documents').select('id, doc_type, status, expires_on, reason, uploaded_at, reviewed_at').order('uploaded_at', { ascending: false })),
  blocks: () => q<Block[]>(supabase.from('entity_unavailability').select('*').order('created_at')),
  templates: () => q<{ kind: string; body: string }[]>(supabase.from('worker_templates').select('kind, body')),
  settings: () => q<AppSettings | null>(supabase.from('v_app_settings').select('*').maybeSingle()),
};

/* ---------- actions (each returns an error message or null) ---------- */
export const WA = {
  take: async (jobId: string): Promise<'taken' | 'already_gone' | string> => {
    const { data, error } = await supabase.rpc('take_offer', { p_job: jobId });
    return error ? error.message : (data as string);
  },
  advance: (jobId: string) => act(() => supabase.rpc('advance_cascade', { p_job: jobId })),
  slide: (jobWorkerId: string, kind: Slide['kind'], stop: number | null) =>
    act(() => supabase.from('job_slides').insert({ job_worker_id: jobWorkerId, kind, stop_position: stop, occurred_at: new Date().toISOString() })),
  // Mockup: no camera upload yet — the row is recorded with a placeholder path.
  photo: (jobId: string, jobWorkerId: string, kind: 'before' | 'stop' | 'after', stop: number | null) =>
    act(() => supabase.from('job_photos').insert({ job_id: jobId, job_worker_id: jobWorkerId, kind, stop_position: stop, storage_path: `pending-upload/${jobId}/${Date.now()}.jpg` })),
  event: (jobId: string, kind: string, body: string) => act(() => supabase.rpc('raise_job_event', { p_job: jobId, p_kind: kind, p_body: body })),
  giveBack: (jobId: string, note: string) => act(() => supabase.rpc('give_back_job', { p_job: jobId, p_note: note })),
  expense: (jobWorkerId: string, amount: number, what: string) =>
    act(() => supabase.from('job_expenses').insert({ job_worker_id: jobWorkerId, amount, description: what, receipt_path: `pending-upload/receipt-${Date.now()}.jpg` })),
  uploadDoc: (entityId: string, docType: string) =>
    act(() => supabase.from('entity_documents').insert({ entity_id: entityId, doc_type: docType, status: 'pending', storage_path: `pending-upload/${entityId}/${docType}-${Date.now()}.jpg` })),
  addBlock: (entityId: string, b: Omit<Block, 'id'>) => act(() => supabase.from('entity_unavailability').insert({ entity_id: entityId, ...b })),
  removeBlock: (id: string) => act(() => supabase.from('entity_unavailability').delete().eq('id', id)),
  setTemplate: (entityId: string, kind: string, body: string) =>
    act(() => supabase.from('worker_templates').upsert({ entity_id: entityId, kind, body }, { onConflict: 'entity_id,kind' })),
};

/* ---------- display helpers ---------- */
export const jobTitle = (j: WJob) => j.title ?? j.service ?? 'Job';
export const firstName = (n: string | null | undefined) => (n ?? '').split(' ')[0] ?? '';
export const crewPhrase = (j: WJob) => (j.seats_needed <= 1 ? 'Solo' : `${j.seats_needed}-person crew`);
export const stopsPhrase = (n: number) => `${n} ${n === 1 ? 'stop' : 'stops'}`;
export const arrivalOf = (j: WJob) => fmtArrival(j.arrival_time, j.arrival_end_time);
export const dayOf = (j: WJob) => fmtDay(j.job_date);
export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

/** Worker template kinds (worker_templates.kind) and their default wording. */
export const TEMPLATE_KINDS = [
  { kind: 'cant_make_it', label: 'I can’t make it', def: 'Hi {dispatcher}, this is {me} on job {job} ({when}). I can’t make it — sorry for the short notice.' },
  { kind: 'running_late', label: 'Running late', def: 'Hi {dispatcher}, this is {me} on job {job}. I’m running about {minutes} minutes late.' },
  { kind: 'cant_get_in', label: 'Can’t get in', def: 'Hi {dispatcher}, this is {me} on job {job}. The customer isn’t here / I can’t get in. Starting the wait clock.' },
  { kind: 'job_bigger', label: 'Job is bigger', def: 'Hi {dispatcher}, this is {me} on job {job}. The job is bigger than described: ' },
  { kind: 'damage', label: 'Damage', def: 'Hi {dispatcher}, this is {me} on job {job}. Something got damaged — photos attached.' },
] as const;

export function fillTemplate(tpl: string, v: { dispatcher: string; me: string; j: WJob; minutes?: string }) {
  return tpl
    .replace('{dispatcher}', firstName(v.dispatcher) || 'there')
    .replace('{me}', firstName(v.me))
    .replace('{job}', `#${v.j.job_number.replace(/\D/g, '').replace(/^0+/, '')}`)
    .replace('{when}', `${dayOf(v.j)} ${arrivalOf(v.j)}`)
    .replace('{minutes}', v.minutes ?? '15');
}

/** Worker / Take · Are you absolutely sure? (Figma 57:67) */
export function TakeSheet({ job, rating, onYes, onClose }: { job: WJob | null; rating: number; onYes: () => void; onClose: () => void }) {
  return (
    <Sheet visible={!!job} onClose={onClose}>
      {job && (
        <>
          <SheetTitle>Are you absolutely sure?</SheetTitle>
          <T s={14} c={K.muted}>{`${jobTitle(job)} · ${dayOf(job)}, arrive ${arrivalOf(job)}${job.zone ? ` · ${job.zone}` : ''}`}</T>
          <View style={{ backgroundColor: K.pill, borderRadius: 14, padding: 14, gap: 6 }}>
            <Eyebrow>YOU NEED TO BRING</Eyebrow>
            {(job.needs?.length ? job.needs : ['Nothing special']).map((n) => (
              <T key={n} s={15} w="m">{`•  ${n}`}</T>
            ))}
          </View>
          <View style={{ backgroundColor: K.amberBg, borderRadius: 14, padding: 14, gap: 4 }}>
            <T s={14} w="s" c={K.amber}>Giving this job back later lowers your rating.</T>
            <T s={13} c={K.amber}>{`Your rating is ${rating.toFixed(1)}. Keep it at 8 or above to keep getting offers.`}</T>
          </View>
          <Btn label="Yes, take it" onPress={onYes} />
          <Btn kind="secondary" label="Go back" onPress={onClose} />
        </>
      )}
    </Sheet>
  );
}

/** Take flow shared by Home and the offer detail. */
export function useTake(rating: number, after: () => void) {
  const [confirm, setConfirm] = useState<WJob | null>(null);
  const [won, setWon] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const yes = async () => {
    const j = confirm;
    setConfirm(null);
    if (!j) return;
    const r = await WA.take(j.job_id);
    if (r === 'taken') setWon(true);
    else setMsg(r === 'already_gone' ? 'Someone took the last seat a moment before you.' : r);
    after();
  };
  const sheets = (
    <>
      <TakeSheet job={confirm} rating={rating} onYes={yes} onClose={() => setConfirm(null)} />
      <Sheet visible={!!msg} onClose={() => setMsg(null)}>
        <SheetTitle>Already taken</SheetTitle>
        <T s={14} c={K.muted}>{msg ?? ''}</T>
        <Btn label="OK" onPress={() => setMsg(null)} />
      </Sheet>
    </>
  );
  return { ask: setConfirm, won, clearWon: () => setWon(false), sheets };
}

/** A failed load shown as a failure, never as an empty list (canvas 5.4.1). */
export function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  return (
    <View style={{ backgroundColor: K.redBg, borderRadius: 18, padding: 16, gap: 8 }}>
      <T s={15} w="s" c={K.red}>Couldn’t load this</T>
      <T s={13} c={K.red}>{error}</T>
      <Btn kind="secondary" label="Try again" onPress={onRetry} />
    </View>
  );
}
