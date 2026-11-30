import { ReactNode, useEffect, useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Btn, Card, Check, Chip, ChipRow, Eyebrow, Field, KV, P, Row, Screen, Sheet, Stepper } from '../../../ui';
import { CHECKLIST, D, DA, DJob } from '../../../dispatch-data';
import { useLive } from '../../../lib/live';
import { useAuth } from '../../../lib/auth';
import { statusTone } from '../../../store';
import { C } from '../../../theme';

function Section({ title, sub, open: initial = false, children }: { title: string; sub?: string; open?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: 16, fontWeight: '700' }}>{title}</Text>
          {sub && !open ? <Text style={{ color: C.muted, fontSize: 13 }} numberOfLines={1}>{sub}</Text> : null}
        </View>
        <Text style={{ color: C.muted, fontSize: 16 }}>{open ? '⌃' : '⌄'}</Text>
      </Pressable>
      {open && <View style={{ gap: 10, marginTop: 4 }}>{children}</View>}
    </Card>
  );
}

const PAY = ['unpaid', 'partly_paid', 'paid', 'refunded', 'cancelled'] as const;
const PAY_LABEL: Record<string, string> = { unpaid: 'Unpaid', partly_paid: 'Partly paid', paid: 'Paid', refunded: 'Refunded', cancelled: 'Cancelled' };
const EVENT_LABEL: Record<string, string> = {
  change_request: 'Customer: change', cancel_request: 'Customer: cancel', problem: 'Problem', running_late: 'Running late',
  cant_get_in: 'Can’t get in', job_bigger: 'Job is bigger', damage: 'Damage', give_back: 'Gave the job back',
};
const s = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const n = (v: string) => (v.trim() === '' ? null : Number(v));

/** The dispatcher's job ticket (canvas 3.4.3), live. Every field is editable at any stage. */
export default function DispatcherJob() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const t = useLive(() => D.ticket(id), [id], 5000);
  const lists = useLive(D.lists, []);
  const [err, setErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Partial<DJob>>({});
  const [newStop, setNewStop] = useState('');
  const [newNeed, setNewNeed] = useState('');
  const [assign, setAssign] = useState(false);
  const [end, setEnd] = useState(false);
  const [endKind, setEndKind] = useState<'Cancelled' | 'Lost' | 'Rejected'>('Cancelled');
  const [endReason, setEndReason] = useState<string | null>(null);
  const [endNote, setEndNote] = useState('');
  const [pay, setPay] = useState({ link: '', status: 'unpaid', paid: '', tip: '' });
  const d = t.data;

  // Reset the editable copy when the job id changes or first loads.
  useEffect(() => { if (d) setDraft({}); }, [id, !!d]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (d) setPay({ link: d.pay?.square_link ?? '', status: d.pay?.status ?? 'unpaid', paid: s(d.pay?.amount_paid), tip: s(d.pay?.tip) });
  }, [d?.pay?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (t.error) return <Screen title="Job" back><P color={C.red}>{`Couldn’t load this job: ${t.error}`}</P><Btn kind="secondary" label="Try again" onPress={t.reload} /></Screen>;
  if (!d) return <Screen title="Job" back><P>Loading…</P></Screen>;

  const j = { ...d.job, ...draft } as DJob;
  const dirty = Object.keys(draft).length > 0;
  const set = (patch: Partial<DJob>) => setDraft((x) => ({ ...x, ...patch }));
  const run = async (p: Promise<string | null>) => { setErr(null); const e = await p; if (e) setErr(e); t.reload(); };
  const save = () => run(DA.update(id, draft).then((e) => { if (!e) setDraft({}); return e; }));
  const name = (lid: string | null) => lists.data?.find((l) => l.id === lid)?.name;
  const services = (lists.data ?? []).filter((l) => l.kind === 'service_category');
  const zones = (lists.data ?? []).filter((l) => l.kind === 'zone');
  const reasons = (lists.data ?? []).filter((l) => l.kind === 'job_ending_reason');

  const active = d.crew.filter((c) => !c.released_at);
  const full = active.length >= j.seats_needed;
  const ended = ['Cancelled', 'Lost', 'Rejected'].includes(d.job.status);
  const entName = (eid: string | null) => d.ents.find((e) => e.id === eid)?.entity_name ?? 'Unknown';
  const current = d.offers.find((o) => o.outcome === 'offered');
  const inPool = new Set(d.pool.map((p) => p.entity_id));
  // Default pool order: job's zone first, then rating (canvas 2.2.1, proposed).
  const eligible = d.ents
    .filter((e) => e.status === 'Active' && d.ok.has(e.id))
    .sort((a, b) => Number(b.zone_id === j.zone_id) - Number(a.zone_id === j.zone_id) || (d.rate[b.id] ?? 10) - (d.rate[a.id] ?? 10));
  const hidden = d.ents.filter((e) => e.status === 'Active' && !d.ok.has(e.id)).length;
  const offerLabel = (eid: string) => {
    if (active.some((c) => c.entity_id === eid)) return 'Took it';
    const o = [...d.offers].reverse().find((x) => x.entity_id === eid);
    if (!o) return '';
    if (o.outcome === 'offered') return `Offered · ${Math.max(0, Math.round((new Date(o.expires_at ?? 0).getTime() - Date.now()) / 1000))} s`;
    return { waiting: 'Next in line', timed_out: 'Timed out', skipped: 'Skipped', taken: 'Took it' }[o.outcome] ?? o.outcome;
  };
  const open = d.events.filter((e) => !e.resolved_at);
  const price = j.quote_type === 'fixed' ? (j.quote_fixed_total ? `$${j.quote_fixed_total}` : 'Fixed, no total') : j.quote_type === 'estimate' ? `$${s(j.quote_hourly_rate)}/h · min ${s(j.quote_min_hours)} h` : 'Not priced';
  const tel = (p: string | null) => p && Linking.openURL(`tel:${p.replace(/\D/g, '')}`);
  const sms = (p: string | null) => p && Linking.openURL(`sms:${p.replace(/\D/g, '')}`);

  return (
    <Screen title={`${d.job.job_id} · ${j.title ?? name(j.service_category_id) ?? 'Job'}`} back
      footer={dirty ? <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Btn kind="secondary" label="Discard" onPress={() => setDraft({})} /></View><View style={{ flex: 2 }}><Btn label="Save changes" onPress={save} /></View></View> : undefined}>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Chip label={d.job.status} tone={statusTone(d.job.status)} />
        <Chip label={`${active.length} of ${j.seats_needed} crew`} tone={full ? 'green' : 'amber'} />
        <Chip label={PAY_LABEL[d.pay?.status ?? ''] ?? 'No invoice yet'} tone={statusTone(PAY_LABEL[d.pay?.status ?? ''] ?? '')} />
      </View>
      {err ? <Card style={{ borderWidth: 1, borderColor: C.red }}><P color={C.red}>{err}</P></Card> : null}
      {d.job.ending_note || d.job.ending_reason_id ? <P>{`${d.job.status}: ${name(d.job.ending_reason_id) ?? ''} ${d.job.ending_note ?? ''}`}</P> : null}

      {d.job.follow_up_at ? (
        <Row title={`Next: ${d.job.follow_up_note ?? 'Follow up'}`} sub={new Date(d.job.follow_up_at).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}
          tone={new Date(d.job.follow_up_at).getTime() < Date.now() ? 'red' : undefined}
          right={<Btn small kind="secondary" label="Done" onPress={() => run(DA.update(id, { follow_up_at: null, follow_up_note: null }))} />} />
      ) : null}

      {open.length > 0 && (
        <Card style={{ borderWidth: 1, borderColor: C.amber }}>
          <Eyebrow>Requests & Something's up</Eyebrow>
          {open.map((e) => (
            <View key={e.id} style={{ gap: 6 }}>
              <KV k={EVENT_LABEL[e.kind] ?? e.kind} v={new Date(e.raised_at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} />
              {e.body ? <P>{e.body}</P> : null}
              <Btn small kind="secondary" label="Mark handled" onPress={() => run(DA.resolve(e.id, profile?.id))} />
            </View>
          ))}
        </Card>
      )}

      <Section title="Customer" sub={`${j.customer_name ?? ''} · ${j.customer_phone ?? ''}`} open>
        <Field label="Payer name" value={s(j.customer_name)} onChangeText={(v) => set({ customer_name: v })} />
        <Field label="Phone" value={s(j.customer_phone)} onChangeText={(v) => set({ customer_phone: v })} keyboardType="phone-pad" />
        <Field label="Email" value={s(j.customer_email)} onChangeText={(v) => set({ customer_email: v })} keyboardType="email-address" />
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <View style={{ flex: 1 }}><Btn small kind="secondary" label="Call" onPress={() => tel(j.customer_phone)} /></View>
          <View style={{ flex: 1 }}><Btn small kind="secondary" label="Text" onPress={() => sms(j.customer_phone)} /></View>
        </View>
        <Check label="On-site contact: same as payer" checked={j.onsite_same_as_payer} onToggle={() => set({ onsite_same_as_payer: !j.onsite_same_as_payer })} />
        {!j.onsite_same_as_payer && (
          <>
            <Field label="On-site name" value={s(j.onsite_name)} onChangeText={(v) => set({ onsite_name: v })} />
            <Field label="On-site phone" value={s(j.onsite_phone)} onChangeText={(v) => set({ onsite_phone: v })} keyboardType="phone-pad" />
          </>
        )}
        <KV k="Customer account" v={j.customer_profile_id ? 'Linked' : 'No account (customer record)'} />
      </Section>

      <Section title="Service & site" sub={`${name(j.service_category_id) ?? 'No service'} · ${j.customer_description ?? 'No description'}`}>
        <Field label="Title workers see" value={s(j.title)} onChangeText={(v) => set({ title: v || null })} />
        {services.length ? <ChipRow options={services.map((x) => x.name)} value={name(j.service_category_id) ?? null} onChange={(v) => set({ service_category_id: services.find((x) => x.name === v)?.id ?? null })} /> : null}
        <Field label="Description (customer and crew see)" value={s(j.customer_description)} onChangeText={(v) => set({ customer_description: v })} multiline />
        <Field label="Parking and loading" value={s(j.site_parking)} onChangeText={(v) => set({ site_parking: v })} />
        <Field label="Floor and access" value={s(j.site_access)} onChangeText={(v) => set({ site_access: v })} />
        <Field label="Building rules" value={s(j.site_rules)} onChangeText={(v) => set({ site_rules: v })} />
        <Field label="Gate code" value={s((j.site_flags as Record<string, unknown> | null)?.gate_code)} onChangeText={(v) => set({ site_flags: { ...(j.site_flags ?? {}), gate_code: v } })} />
        <Field label="Fragile items" value={s((j.site_flags as Record<string, unknown> | null)?.fragile)} onChangeText={(v) => set({ site_flags: { ...(j.site_flags ?? {}), fragile: v } })} />
      </Section>

      <Section title="When & where" sub={`${j.confirmed_arrival_date ?? j.arrival_date ?? 'No date'} · ${d.stops.length} stop(s)`}>
        <Field label="Date (YYYY-MM-DD)" value={s(j.confirmed_arrival_date ?? j.arrival_date)} onChangeText={(v) => set({ confirmed_arrival_date: v || null, arrival_date: v || null })} />
        <Field label="Arrival time (HH:MM, 24h)" value={s(j.confirmed_arrival_time ?? j.arrival_time).slice(0, 5)} onChangeText={(v) => set({ confirmed_arrival_time: v || null, arrival_time: v || null })} />
        <Field label="Window end (blank = exact time)" value={s(j.confirmed_arrival_end_time).slice(0, 5)} onChangeText={(v) => set({ confirmed_arrival_end_time: v || null })} />
        {zones.length ? <ChipRow options={zones.map((x) => x.name)} value={name(j.zone_id) ?? null} onChange={(v) => set({ zone_id: zones.find((x) => x.name === v)?.id ?? null })} /> : null}
        {d.stops.map((st) => (
          <Row key={st.id} title={`Stop ${st.position + 1}`} sub={st.address} right={<Btn small kind="danger" label="Remove" onPress={() => run(DA.removeStop(st.id))} />} />
        ))}
        <Field label="Add a stop" value={newStop} onChangeText={setNewStop} />
        <Btn small kind="secondary" label="+ Add stop" disabled={!newStop.trim()} onPress={() => { const a = newStop; setNewStop(''); run(DA.addStop(id, (d.stops.at(-1)?.position ?? -1) + 1, a.trim())); }} />
      </Section>

      <Section title="Quote" sub={price} open={d.job.status === 'Inquiry'}>
        <ChipRow options={['Fixed price', 'Estimate'] as const} value={j.quote_type === 'fixed' ? 'Fixed price' : j.quote_type === 'estimate' ? 'Estimate' : null}
          onChange={(v) => set({ quote_type: v === 'Fixed price' ? 'fixed' : 'estimate' })} />
        {j.quote_type === 'fixed' && <Field label="Total ($)" value={s(j.quote_fixed_total)} onChangeText={(v) => set({ quote_fixed_total: n(v) })} keyboardType="decimal-pad" />}
        {j.quote_type === 'estimate' && (
          <>
            <Field label="Hourly rate ($)" value={s(j.quote_hourly_rate)} onChangeText={(v) => set({ quote_hourly_rate: n(v) })} keyboardType="decimal-pad" />
            <Field label="Minimum hours" value={s(j.quote_min_hours)} onChangeText={(v) => set({ quote_min_hours: n(v) })} keyboardType="decimal-pad" />
            <Field label="Estimated hours" value={s(j.quote_est_hours)} onChangeText={(v) => set({ quote_est_hours: n(v) })} keyboardType="decimal-pad" />
          </>
        )}
      </Section>

      <Section title="Crew & what the job needs" sub={`${j.seats_needed} seat(s) · ${d.needs.map((x) => x.item_name).join(', ') || 'no needs set'}`} open={['Inquiry', 'Assigning', 'Queued'].includes(d.job.status)}>
        <Stepper label="Seats needed" value={j.seats_needed} onChange={(v) => set({ seats_needed: v })} />
        <Eyebrow>What the job needs</Eyebrow>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {d.needs.map((x) => <Chip key={x.id} label={`${x.item_name} ✕`} tone="lime" onPress={() => run(DA.removeNeed(x.id))} />)}
        </View>
        <Field label="Add equipment / vehicle / skill" value={newNeed} onChangeText={setNewNeed} placeholder="Box truck, Dolly, 6 moving blankets…" />
        <Btn small kind="secondary" label="+ Add" disabled={!newNeed.trim()} onPress={() => { const v = newNeed.trim(); setNewNeed(''); run(DA.addNeed(id, v)); }} />
        <Eyebrow>Crew</Eyebrow>
        {active.length === 0 && <P>Nobody yet.</P>}
        {active.map((c) => (
          <View key={c.id} style={{ gap: 6 }}>
            <KV k={entName(c.entity_id)} v={[c.is_leader && 'Leader', c.is_point_of_contact && 'Contact'].filter(Boolean).join(' · ') || 'Crew'} />
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Chip label={c.is_leader ? 'Leader ✓' : 'Make leader'} tone={c.is_leader ? 'lime' : 'default'} onPress={() => run(DA.setRoles(c.id, { is_leader: !c.is_leader }))} />
              <Chip label={c.is_point_of_contact ? 'Contact ✓' : 'Make contact'} tone={c.is_point_of_contact ? 'lime' : 'default'}
                onPress={async () => {
                  for (const o of active) if (o.is_point_of_contact && o.id !== c.id) await DA.setRoles(o.id, { is_point_of_contact: false });
                  run(DA.setRoles(c.id, { is_point_of_contact: !c.is_point_of_contact }));
                }} />
              <Chip label="Remove" tone="red" onPress={() => run(DA.removeSeat(c.id))} />
            </View>
          </View>
        ))}
      </Section>

      <Section title="Assignment · cascade" sub={current ? `Offered to ${entName(current.entity_id)}` : full ? 'Crew filled' : 'Not released'} open={['Inquiry', 'Assigning', 'Queued'].includes(d.job.status)}>
        <P>Worker pool, in order (zone first, then rating). Only workers with approved paperwork are listed.</P>
        {eligible.map((e) => {
          const pool = d.pool.find((p) => p.entity_id === e.id);
          const label = offerLabel(e.id);
          return (
            <Check key={e.id} label={`${e.entity_name} · ${(d.rate[e.id] ?? 10).toFixed(1)}`} sub={`${name(e.zone_id) ?? 'No zone'}${label ? ` · ${label}` : ''}`} checked={inPool.has(e.id)}
              onToggle={() => run(pool ? DA.removeFromPool(pool.id) : DA.addToPool(id, e.id, (d.pool.at(-1)?.position ?? -1) + 1))} />
          );
        })}
        {eligible.length === 0 && <P>No dispatchable workers yet.</P>}
        {hidden > 0 && <P>{`${hidden} active worker(s) hidden: paperwork not approved.`}</P>}
        {!full && <Btn label={['Assigning'].includes(d.job.status) ? 'Re-release to pool' : 'Release to cascade'} disabled={!d.pool.length} onPress={() => run(DA.release(id))} />}
        {!full && current && <Btn kind="secondary" label="Skip to next worker" onPress={() => run(DA.advance(id))} />}
        {!full && <Btn kind="secondary" label="Assign directly" onPress={() => setAssign(true)} />}
        {full && ['Inquiry', 'Assigning', 'Queued'].includes(d.job.status) && (
          <Btn label="Send quote to customer" disabled={!j.quote_type} onPress={() => run(DA.update(id, { status: 'Quoted', quote_sent_at: new Date().toISOString(), follow_up_at: new Date(Date.now() + 24 * 3600_000).toISOString(), follow_up_note: 'Quote follow-up' } as never).then((e) => e ?? DA.check(id, 'quote_sent', true, profile?.id)))} />
        )}
        {d.job.status === 'Quoted' && (
          <Btn kind="secondary" label="Customer accepted (by phone) → Booked" onPress={() => run(DA.update(id, { status: 'Booked', quote_accepted_at: new Date().toISOString() } as never))} />
        )}
      </Section>

      <Section title="Money · Square" sub={d.pay?.square_link ? `${PAY_LABEL[d.pay.status]} · link pasted` : 'No invoice linked'} open={d.job.status === 'Completed'}>
        <Field label="Square invoice link (paste)" value={pay.link} onChangeText={(v) => setPay({ ...pay, link: v })} placeholder="https://squareup.com/pay-invoice/…" />
        <P>Status, copied from Square</P>
        <ChipRow options={PAY.map((p) => PAY_LABEL[p]!)} value={PAY_LABEL[pay.status] ?? null} onChange={(v) => setPay({ ...pay, status: PAY.find((p) => PAY_LABEL[p] === v) ?? 'unpaid' })} />
        <Field label="Amount paid ($)" value={pay.paid} onChangeText={(v) => setPay({ ...pay, paid: v })} keyboardType="decimal-pad" />
        <Field label="Tip ($)" value={pay.tip} onChangeText={(v) => setPay({ ...pay, tip: v })} keyboardType="decimal-pad" />
        <Btn label="Save payment" onPress={() => run(DA.savePayment(id, d.pay?.id ?? null, { square_link: pay.link || null, status: pay.status, amount_paid: n(pay.paid), tip: n(pay.tip) }, profile?.id))} />
      </Section>

      <Section title="Contact checklist" sub={`${d.checklist.filter((c) => c.done_at).length} done`}>
        {CHECKLIST.map(([key, label]) => {
          const row = d.checklist.find((c) => c.line_key === key);
          return <Check key={key} label={label} sub={row?.done_at ? `Done ${new Date(row.done_at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}` : undefined} checked={!!row?.done_at} onToggle={() => run(DA.check(id, key, !row?.done_at, profile?.id))} />;
        })}
      </Section>

      <Section title="Internal notes" sub={j.notes ?? 'None'}>
        <Field label="Dispatchers only" value={s(j.notes)} onChangeText={(v) => set({ notes: v })} multiline />
      </Section>

      {!ended && d.job.status !== 'Completed' && <Btn kind="danger" label="End job (Cancelled / Lost / Rejected)" onPress={() => setEnd(true)} />}

      <Sheet visible={end} onClose={() => setEnd(false)} title="End this job">
        <ChipRow options={['Cancelled', 'Lost', 'Rejected'] as const} value={endKind} onChange={(v) => { setEndKind(v); setEndReason(null); }} />
        {reasons.length ? <ChipRow options={reasons.map((r) => r.name)} value={endReason} onChange={setEndReason} /> : <P>No ending reasons in Settings yet — write the reason below.</P>}
        <Field label={reasons.length ? 'Note' : 'Reason'} value={endNote} onChangeText={setEndNote} />
        <Btn kind="danger" label={`Mark ${endKind}`} disabled={!(endReason || endNote.trim())} onPress={() => {
          setEnd(false);
          run(DA.update(id, { status: endKind, ending_reason_id: reasons.find((r) => r.name === endReason)?.id ?? null, ending_note: endNote || null, follow_up_at: null, follow_up_note: null }));
        }} />
      </Sheet>
      <Sheet visible={assign} onClose={() => setAssign(false)} title="Assign directly">
        <P>Only workers with approved paperwork are listed.</P>
        {eligible.filter((e) => !active.some((c) => c.entity_id === e.id)).map((e) => (
          <Row key={e.id} title={e.entity_name} sub={`${name(e.zone_id) ?? 'No zone'} · ${(d.rate[e.id] ?? 10).toFixed(1)}`} onPress={() => { setAssign(false); run(DA.assign(id, e.id, active.length === 0)); }} />
        ))}
      </Sheet>
    </Screen>
  );
}
