// Dispatcher side: live reads and actions on the base tables (staff can read and write them).
import { supabase, q } from './lib/supabase';
import { act } from './lib/live';

export type DJob = {
  id: string; job_id: string; title: string | null; status: string;
  customer_name: string | null; customer_phone: string | null; customer_email: string | null;
  onsite_same_as_payer: boolean; onsite_name: string | null; onsite_phone: string | null;
  customer_profile_id: string | null; owner_dispatcher_id: string | null;
  service_category_id: string | null; zone_id: string | null;
  arrival_date: string | null; arrival_time: string | null;
  confirmed_arrival_date: string | null; confirmed_arrival_time: string | null; confirmed_arrival_end_time: string | null;
  customer_description: string | null; notes: string | null; details: string | null;
  site_parking: string | null; site_access: string | null; site_rules: string | null; site_flags: Record<string, unknown> | null;
  category_answers: Record<string, string> | null;
  quote_type: 'fixed' | 'estimate' | null; quote_fixed_total: number | null; quote_hourly_rate: number | null; quote_min_hours: number | null; quote_est_hours: number | null;
  seats_needed: number; follow_up_at: string | null; follow_up_note: string | null;
  ending_reason_id: string | null; ending_note: string | null; created_at: string; completed_at: string | null;
};
export type ListItem = { id: string; kind: string; name: string };
export type Ent = { id: string; entity_name: string; status: string; zone_id: string | null; vehicle_type_ids: string[] | null; profile_id: string | null };
export type Seat = { id: string; entity_id: string | null; is_leader: boolean; is_point_of_contact: boolean; released_at: string | null; regular_hours: number; travel_hours: number };
export type OfferRow = { id: string; entity_id: string; position: number; outcome: string; offered_at: string | null; expires_at: string | null };
export type Payment = { id: string; square_link: string | null; status: string; amount_paid: number | null; tip: number | null; due_on: string | null };
export type EventRow = { id: string; kind: string; body: string | null; raised_at: string; resolved_at: string | null };
export type QueueRow = { source: string; ref_id: string; kind: string | null; due_at: string; note: string | null; label: string | null };

const JOB_COLS = '*';

export const D = {
  lists: () => q<ListItem[]>(supabase.from('list_items').select('id, kind, name').in('kind', ['service_category', 'zone', 'job_ending_reason', 'vehicle_type']).eq('archived', false).order('sort_order')),
  queue: () => q<QueueRow[]>(supabase.from('v_work_queue').select('*').limit(200)),
  jobs: () => q<DJob[]>(supabase.from('jobs').select(JOB_COLS).order('created_at', { ascending: false }).limit(300)),
  crewCounts: async () => {
    const rows = await q<{ job_id: string }[]>(supabase.from('job_workers').select('job_id').is('released_at', null));
    const m: Record<string, number> = {};
    for (const r of rows) m[r.job_id] = (m[r.job_id] ?? 0) + 1;
    return m;
  },
  /** Everything the job ticket needs, in one round trip. */
  ticket: async (id: string) => {
    const [job, stops, needs, pool, offers, crew, ents, dispatchable, ratings, pays, events, checklist] = await Promise.all([
      q<DJob>(supabase.from('jobs').select(JOB_COLS).eq('id', id).single()),
      q<{ id: string; position: number; address: string }[]>(supabase.from('job_stops').select('id, position, address').eq('job_id', id).order('position')),
      q<{ id: string; item_name: string | null }[]>(supabase.from('job_needs').select('id, item_name').eq('job_id', id)),
      q<{ id: string; entity_id: string; position: number }[]>(supabase.from('job_pool').select('id, entity_id, position').eq('job_id', id).order('position')),
      q<OfferRow[]>(supabase.from('job_offers').select('id, entity_id, position, outcome, offered_at, expires_at').eq('job_id', id).order('created_at')),
      q<Seat[]>(supabase.from('job_workers').select('id, entity_id, is_leader, is_point_of_contact, released_at, regular_hours, travel_hours').eq('job_id', id).order('created_at')),
      q<Ent[]>(supabase.from('entities').select('id, entity_name, status, zone_id, vehicle_type_ids, profile_id').order('entity_name')),
      q<{ entity_id: string }[]>(supabase.from('v2_dispatchable_entities').select('entity_id')),
      q<{ entity_id: string; rating: number }[]>(supabase.from('v2_entity_rating').select('entity_id, rating')),
      q<Payment[]>(supabase.from('customer_payments').select('id, square_link, status, amount_paid, tip, due_on').eq('job_id', id).order('created_at', { ascending: false }).limit(1)),
      q<EventRow[]>(supabase.from('job_events').select('id, kind, body, raised_at, resolved_at').eq('job_id', id).order('raised_at', { ascending: false })),
      q<{ line_key: string; done_at: string | null }[]>(supabase.from('job_checklist_items').select('line_key, done_at').eq('job_id', id)),
    ]);
    const ok = new Set(dispatchable.map((x) => x.entity_id));
    const rate: Record<string, number> = Object.fromEntries(ratings.map((r) => [r.entity_id, Number(r.rating)]));
    return { job, stops, needs, pool, offers, crew, ents, ok, rate, pay: pays[0] ?? null, events, checklist };
  },
};

export const DA = {
  update: (id: string, patch: Partial<DJob>) => act(() => supabase.from('jobs').update(patch).eq('id', id)),
  addStop: (jobId: string, position: number, address: string) => act(() => supabase.from('job_stops').insert({ job_id: jobId, position, address })),
  updateStop: (id: string, address: string) => act(() => supabase.from('job_stops').update({ address }).eq('id', id)),
  removeStop: (id: string) => act(() => supabase.from('job_stops').delete().eq('id', id)),
  addNeed: (jobId: string, item: string) => act(() => supabase.from('job_needs').insert({ job_id: jobId, kind: 'equipment', item_name: item })),
  removeNeed: (id: string) => act(() => supabase.from('job_needs').delete().eq('id', id)),
  addToPool: (jobId: string, entityId: string, position: number) => act(() => supabase.from('job_pool').insert({ job_id: jobId, entity_id: entityId, position })),
  removeFromPool: (id: string) => act(() => supabase.from('job_pool').delete().eq('id', id)),
  release: (jobId: string) => act(() => supabase.rpc('release_to_cascade', { p_job: jobId })),
  advance: (jobId: string) => act(() => supabase.rpc('advance_cascade', { p_job: jobId })),
  assign: (jobId: string, entityId: string, first: boolean) =>
    act(() => supabase.from('job_workers').insert({ job_id: jobId, entity_id: entityId, assigned_via: 'manual', assigned_at: new Date().toISOString(), is_leader: first, is_point_of_contact: first })),
  setRoles: (seatId: string, patch: { is_leader?: boolean; is_point_of_contact?: boolean }) => act(() => supabase.from('job_workers').update(patch).eq('id', seatId)),
  removeSeat: (seatId: string) => act(() => supabase.from('job_workers').update({ released_at: new Date().toISOString(), is_leader: false, is_point_of_contact: false }).eq('id', seatId)),
  check: (jobId: string, line: string, done: boolean, me: string | undefined) =>
    act(() => supabase.from('job_checklist_items').upsert({ job_id: jobId, line_key: line, done_at: done ? new Date().toISOString() : null, done_by: done ? me ?? null : null }, { onConflict: 'job_id,line_key' })),
  resolve: (eventId: string, me: string | undefined) => act(() => supabase.from('job_events').update({ resolved_at: new Date().toISOString(), resolved_by: me ?? null }).eq('id', eventId)),
  savePayment: (jobId: string, existing: string | null, p: { square_link: string | null; status: string; amount_paid: number | null; tip: number | null }, me: string | undefined) =>
    act(() => existing
      ? supabase.from('customer_payments').update({ ...p, set_by: me ?? null, set_at: new Date().toISOString() }).eq('id', existing)
      : supabase.from('customer_payments').insert({ job_id: jobId, ...p, set_by: me ?? null, set_at: new Date().toISOString() })),
  create: async (row: Partial<DJob>, stops: string[]): Promise<{ id?: string; error?: string }> => {
    const { data, error } = await supabase.from('jobs').insert(row).select('id').single();
    if (error) return { error: error.message };
    const id = (data as { id: string }).id;
    const clean = stops.map((s) => s.trim()).filter(Boolean);
    if (clean.length) {
      const r = await supabase.from('job_stops').insert(clean.map((address, position) => ({ job_id: id, position, address })));
      if (r.error) return { id, error: r.error.message };
    }
    return { id };
  },
};

export const CHECKLIST: [string, string][] = [
  ['inquiry_received', 'Inquiry received'], ['request_info', 'Request missing info'], ['quote_sent', 'Quote sent'],
  ['quote_follow_up', 'Quote follow-up'], ['crew_confirmed', 'Crew confirmed'], ['day_before', 'Day-before reminder'],
  ['on_the_way', 'Worker on the way'], ['still_looking', 'Still looking (queued)'], ['job_changed', 'Job changed'],
  ['cancelled_lost', 'Cancelled / Lost'], ['payment_due', 'Payment due'], ['sign_off', 'Sign-off'],
];
