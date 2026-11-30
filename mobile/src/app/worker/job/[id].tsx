import { useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { BackHeader, Btn, Card, Chip, DispatcherCard, Eyebrow, Field, ItsYours, K, KV, Page, Row, Sheet, SheetTitle, SlideBar, T, chipFor } from '../../../wk';
import { LoadError, Photo, Slide, TEMPLATE_KINDS, W, WA, arrivalOf, dayOf, fillTemplate, firstName, jobTitle, stopsPhrase, useTake } from '../../../worker-data';
import { clockOf, fmtTime, money2, useLive } from '../../../lib/live';
import { useAuth } from '../../../lib/auth';

type UpKind = 'cant_make_it' | 'running_late' | 'cant_get_in' | 'job_bigger' | 'damage';
const UPS: { key: UpKind; title: string; sub: string; red?: boolean }[] = [
  { key: 'cant_make_it', title: 'I can’t make it', sub: 'Gives the job back · lowers your rating', red: true },
  { key: 'running_late', title: 'Running late', sub: 'Tell them how many minutes' },
  { key: 'cant_get_in', title: 'Customer not here / can’t get in', sub: 'Starts the wait clock' },
  { key: 'job_bigger', title: 'Job is bigger than described', sub: 'Extra items, time, crew or truck' },
  { key: 'damage', title: 'Something got damaged', sub: 'Photos required' },
];
const MINUTES = ['5', '10', '15', '20', '30+'] as const;

/** Slide sequence: online, arrive/leave each stop, complete (canvas 2.1.4). */
function slideSteps(stops: number) {
  const s: { kind: Slide['kind']; stop: number | null; label: string }[] = [{ kind: 'online', stop: null, label: 'Slide to go online' }];
  for (let i = 0; i < Math.max(1, stops); i++) {
    s.push({ kind: 'arrive', stop: i, label: `Slide to arrive at stop ${i + 1}` });
    if (i < Math.max(1, stops) - 1) s.push({ kind: 'leave', stop: i, label: `Slide to leave stop ${i + 1}` });
  }
  s.push({ kind: 'complete', stop: null, label: 'Slide to complete' });
  return s;
}
const photoLabel = (p: Photo) => (p.kind === 'before' ? 'Before' : p.kind === 'after' ? 'After' : p.stop_position !== null ? `Stop ${p.stop_position + 1}` : 'Photo');

/** Worker / Job detail · states 1–5 (Figma 57:84 … 57:430), on live data. */
export default function WorkerJob() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { profile } = useAuth();
  const job = useLive(() => W.job(id), [id], 5000);
  const j = job.data;
  const seat = j?.my_job_worker_id ?? null;
  const slides = useLive(() => (seat ? W.slides(seat) : Promise.resolve([] as Slide[])), [seat], 5000);
  const photos = useLive(() => W.photos(id), [id], 5000);
  const tpls = useLive(W.templates, []);
  const rating = useLive(W.rating, []);
  const pays = useLive(W.payouts, []);
  const reload = () => { job.reload(); slides.reload(); photos.reload(); pays.reload(); };
  const take = useTake(rating.data ?? 10, reload);
  const [sheet, setSheet] = useState<null | 'menu' | UpKind | 'expense'>(null);
  const [minutes, setMinutes] = useState<(typeof MINUTES)[number]>('15');
  const [msg, setMsg] = useState('');
  const [amount, setAmount] = useState('');
  const [what, setWhat] = useState('');
  const [receipt, setReceipt] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const run = async (p: Promise<string | null>) => { setErr(null); const e = await p; if (e) setErr(e); reload(); };

  if (job.error) return <Page header={<BackHeader title="Job detail" />}><LoadError error={job.error} onRetry={job.reload} /></Page>;
  if (!j) return <Page header={<BackHeader title="Job detail" />}><T c={K.muted}>{job.loading ? 'Loading…' : 'This job is no longer offered to you.'}</T></Page>;

  const my = slides.data ?? [];
  const steps = slideSteps(j.stop_count);
  const next = j.on_crew ? steps[my.length] : undefined;
  const at = (kind: string, stop?: number) => my.find((s) => s.kind === kind && (stop === undefined || s.stop_position === stop));
  const online = at('online');
  const done = j.status === 'Completed';
  const role = j.seats_needed <= 1 ? 'Solo' : j.my_is_leader ? 'Crew lead' : 'Crew';

  const lastArrive = [...my].reverse().find((s) => s.kind === 'arrive');
  const leftStops = new Set(my.filter((s) => s.kind === 'leave').map((s) => s.stop_position));
  const atStop = lastArrive && !leftStops.has(lastArrive.stop_position) ? lastArrive.stop_position ?? undefined : undefined;

  // Required photos: before at stop 1, one at each stop before leaving, an after photo before completing.
  const myPhotos = (photos.data ?? []).filter((p) => p.job_worker_id === seat).map(photoLabel);
  const has = (l: string) => myPhotos.includes(l);
  let need: { label: string; kind: 'before' | 'stop' | 'after'; stop: number | null } | null = null;
  if (seat && atStop !== undefined && next) {
    if (atStop === 0 && !has('Before')) need = { label: 'Before', kind: 'before', stop: 0 };
    else if (!has(`Stop ${atStop + 1}`)) need = { label: `Stop ${atStop + 1}`, kind: 'stop', stop: atStop };
    else if (next.kind === 'complete' && !has('After')) need = { label: 'After', kind: 'after', stop: atStop };
  }
  const needCopy: Record<string, [string, string]> = {
    Before: ['Before photo required', 'Take a photo of the unit before you touch anything. The slide unlocks once it’s taken.'],
    After: ['After photo required', 'Take a photo of the finished job. The slide unlocks once it’s taken.'],
  };
  const [needTitle, needBody] = need ? needCopy[need.label] ?? [`${need.label} photo required`, 'Take a photo at this stop before you leave. The slide unlocks once it’s taken.'] : ['', ''];

  const exact = !j.arrival_end_time || j.arrival_end_time === j.arrival_time;
  const onlineBy = j.be_online_by ? clockOf(j.be_online_by) : j.arrival_time ? fmtTime(new Date(new Date(`2000-01-01T${j.arrival_time}`).getTime() - 30 * 60_000).toTimeString().slice(0, 8)) : '30 min before';
  let times: { eyebrow: string; big: string; sub: string; lime?: boolean };
  if (done) {
    const comp = at('complete');
    times = { eyebrow: 'COMPLETED', big: `${dayOf(j)}${comp ? ` · ${clockOf(comp.occurred_at)}` : ''}`, sub: `Online ${online ? clockOf(online.occurred_at) : '—'} → complete ${comp ? clockOf(comp.occurred_at) : '—'}` };
  } else if (!online) {
    times = { eyebrow: 'ONLINE BY:', big: `${dayOf(j)} · ${onlineBy}`, sub: `Arrival: ${exact ? 'exactly' : 'between'} ${arrivalOf(j)}  ·  travel ≈ 30 min`, lime: true };
  } else if (lastArrive) {
    times = { eyebrow: 'ARRIVAL', big: `${dayOf(j)} · ${arrivalOf(j)}`, sub: `Arrived stop ${(lastArrive.stop_position ?? 0) + 1} at ${clockOf(lastArrive.occurred_at)}` };
  } else {
    times = { eyebrow: 'ARRIVAL', big: `${dayOf(j)} · ${arrivalOf(j)}`, sub: `Online since ${clockOf(online.occurred_at)} · ETA ${clockOf(new Date(new Date(online.occurred_at).getTime() + 28 * 60_000).toISOString())}` };
  }

  const addresses = j.stop_addresses ?? [];
  const firstOpen = [...Array(j.stop_count).keys()].find((i) => !leftStops.has(i) && i !== atStop) ?? -1;
  const stopChip = (i: number) =>
    leftStops.has(i) ? { label: 'Done', ...chipFor.pillMuted, text: K.muted, w: 'r' as const }
      : i === atStop ? { label: 'Here now', ...chipFor.lime, text: K.text, w: 's' as const }
      : i === firstOpen && atStop === undefined ? { label: 'Next', ...chipFor.pillMuted, text: K.text, w: 'r' as const }
      : { label: 'Upcoming', ...chipFor.pillMuted, text: K.muted, w: 'r' as const };
  const navTarget = addresses[atStop !== undefined ? Math.min(atStop + 1, addresses.length - 1) : Math.max(firstOpen, 0)];

  const tplFor = (k: UpKind, m = minutes) =>
    fillTemplate(tpls.data?.find((t) => t.kind === k)?.body ?? TEMPLATE_KINDS.find((t) => t.kind === k)!.def, { dispatcher: j.dispatcher_name ?? '', me: profile?.full_name ?? '', j, minutes: m });
  const textDispatcher = (body: string) => j.dispatcher_phone && Linking.openURL(`sms:${j.dispatcher_phone.replace(/\D/g, '')}?body=${encodeURIComponent(body)}`);
  const payout = (pays.data ?? []).find((p) => p.job_id === j.job_id);
  const site = j.site_flags ?? {};
  const fragile = typeof site.fragile === 'string' ? site.fragile : site.large_or_fragile ? String(site.large_or_fragile) : null;
  const gate = typeof site.gate_code === 'string' ? site.gate_code : null;
  const isOffer = !j.on_crew && (j.offer_outcome === 'offered' || j.status === 'Queued');

  return (
    <View style={{ flex: 1 }}>
      <Page header={<BackHeader title="Job detail" />}>
        <T s={24} w="b">{jobTitle(j)}</T>
        <T s={14} c={K.muted}>{`${j.zone ? `${j.zone} · ` : ''}${stopsPhrase(j.stop_count)} · ${j.on_crew ? role : `${j.seats_needed}-person crew`}`}</T>

        <View style={{ flexDirection: 'row', gap: 6 }}>
          {(['On the way', 'Working', 'Completed'] as const).map((p) => (
            <View key={p} style={{ flex: 1, borderRadius: 999, paddingVertical: 8, alignItems: 'center', backgroundColor: j.status === p ? K.lime : K.pill }}>
              <T s={12} w="s" c={j.status === p ? K.ink : K.muted}>{p}</T>
            </View>
          ))}
        </View>

        {err ? <LoadError error={err} onRetry={() => setErr(null)} /> : null}

        <Card>
          <Eyebrow c={times.lime ? K.lime : K.muted}>{times.eyebrow}</Eyebrow>
          <T s={times.lime ? 28 : 22} w="b" c={times.lime ? K.lime : K.text}>{times.big}</T>
          <T s={14} c={K.muted}>{times.sub}</T>
        </Card>

        {j.dispatcher_name ? <DispatcherCard name={j.dispatcher_name} phone={j.dispatcher_phone ?? ''} label="JOB DISPATCHER" /> : null}

        {!j.revealed ? (
          <Card>
            <Eyebrow>CUSTOMER & CREW</Eyebrow>
            <T s={15} w="m">Unlocks 1 hour before arrival</T>
          </Card>
        ) : !done ? (
          <>
            <Card>
              <Eyebrow>CUSTOMER</Eyebrow>
              <Row>
                <T s={17} w="s">{firstName(j.customer_name) || '—'}</T>
                {j.customer_phone ? (
                  <Pressable onPress={() => Linking.openURL(`tel:${j.customer_phone!.replace(/\D/g, '')}`)}>
                    <T s={14} c={K.muted}>{j.customer_phone}</T>
                  </Pressable>
                ) : null}
              </Row>
            </Card>
            <Card>
              <Eyebrow>CREW</Eyebrow>
              {(j.crew ?? []).map((m, i) => (
                <Row key={i}>
                  <T s={14} w="m" style={{ flexShrink: 1 }}>{[m.name, [m.is_leader && 'Leader', m.is_point_of_contact && 'Point of contact', m.is_me && 'you'].filter(Boolean).join(' · ')].filter(Boolean).join('  ·  ')}</T>
                  <T s={13} c={K.muted}>{m.phone ?? ''}</T>
                </Row>
              ))}
            </Card>
          </>
        ) : null}

        {!done && (
          <>
            <Card>
              <Eyebrow>SITE DETAILS</Eyebrow>
              <KV k="Parking" v={j.site_parking || '—'} />
              <KV k="Floor & access" v={j.site_access || '—'} />
              <KV k="Building rules" v={j.site_rules || '—'} />
              {fragile || gate ? (
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {fragile ? <Chip label={`Fragile: ${fragile}`} {...chipFor.amber} /> : null}
                  {gate ? <Chip label={`Gate code ${gate}`} {...chipFor.pill} /> : null}
                </View>
              ) : null}
            </Card>
            <Card>
              <Eyebrow>BRING</Eyebrow>
              <T s={15} w="m">{(j.needs ?? []).join('  ·  ') || 'Nothing special'}</T>
            </Card>
            <Card>
              <Eyebrow>STOPS</Eyebrow>
              {[...Array(Math.max(j.stop_count, 0)).keys()].map((i) => {
                const ch = stopChip(i);
                return (
                  <Row key={i}>
                    <T s={15} w={ch.w} c={ch.text} style={{ flexShrink: 1 }}>{addresses[i] ?? `Stop ${i + 1} · ${j.zone ?? 'address unlocks 1 h before'}`}</T>
                    <Chip label={ch.label} bg={ch.bg} c={ch.c} />
                  </Row>
                );
              })}
              {online && navTarget ? <Btn kind="secondary" label="Navigate to next stop" onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(navTarget)}`)} /> : null}
            </Card>
            <Card>
              <Eyebrow>THE WORK</Eyebrow>
              <T s={15}>{j.description || j.site_details || 'No description yet.'}</T>
            </Card>
          </>
        )}

        <Card>
          <Eyebrow>PHOTOS ON THIS JOB</Eyebrow>
          {(photos.data ?? []).length > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(photos.data ?? []).map((p) => (
                <View key={p.id} style={{ width: 98, height: 74, borderRadius: 10, backgroundColor: K.pill, padding: 6 }}>
                  <T s={10} w="s" c={K.muted}>{photoLabel(p)}</T>
                </View>
              ))}
            </View>
          ) : (
            <T s={14} c={K.muted}>{need?.label === 'Before' ? 'Take a before photo to arrive at stop 1.' : 'No photos yet. A before photo is required when you arrive.'}</T>
          )}
        </Card>

        {need && seat && (
          <Card bg={K.amberBg} style={{ gap: 10 }}>
            <T s={16} w="s" c={K.amber}>{needTitle}</T>
            <T s={13} c={K.amber}>{needBody}</T>
            <Btn label="Open camera (mock)" onPress={() => run(WA.photo(j.job_id, seat, need!.kind, need!.stop))} />
          </Card>
        )}

        {done && payout && (
          <Card>
            <Eyebrow>YOUR PAYOUT FOR THIS JOB</Eyebrow>
            <KV k={`Hours ${payout.hours}`} v={money2(payout.amount)} />
            {Number(payout.expenses_total) > 0 ? <KV k="Expenses (receipts)" v={money2(payout.expenses_total)} /> : null}
            <Row>
              <T s={16} w="b">Total</T>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Chip label={payout.status === 'sent' ? 'Sent' : 'Pending'} {...(payout.status === 'sent' ? chipFor.lime : chipFor.pill)} />
                <T s={18} w="b" c={K.lime}>{money2(Number(payout.amount) + Number(payout.expenses_total))}</T>
              </View>
            </Row>
          </Card>
        )}

        {isOffer && <Btn label="TAKE" onPress={() => take.ask(j)} />}

        {j.on_crew && !done && (
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn kind="secondary" label="Something’s up" flex onPress={() => setSheet('menu')} />
            <Btn kind="secondary" label="Add expense" flex onPress={() => { setAmount(''); setWhat(''); setReceipt(false); setSheet('expense'); }} />
          </View>
        )}

        {j.on_crew && !done && next && seat && (j.status === 'Booked' || online) && (
          <SlideBar label={next.label} locked={!!need} lockedLabel="Take the photo to continue" onDone={() => run(WA.slide(seat, next.kind, next.stop))} />
        )}
        {j.on_crew && ['Inquiry', 'Assigning', 'Queued', 'Quoted'].includes(j.status) && (
          <T s={13} c={K.muted} center>Waiting on the customer to accept the quote. The slide appears once the job is booked.</T>
        )}
        {done && j.dispatcher_name ? <DispatcherCard name={j.dispatcher_name} phone={j.dispatcher_phone ?? ''} label="JOB DISPATCHER" /> : null}
      </Page>

      <Sheet visible={sheet === 'menu'} onClose={() => setSheet(null)}>
        <SheetTitle>Something’s up?</SheetTitle>
        <T s={14} c={K.muted}>Pick one. A text to your dispatcher opens with your template filled in.</T>
        {UPS.map((u) => (
          <Pressable key={u.key} onPress={() => { setMsg(tplFor(u.key)); setSheet(u.key); }} style={({ pressed }) => ({ backgroundColor: u.red ? K.redBg : K.pill, borderRadius: 14, padding: 14, gap: 2, opacity: pressed ? 0.85 : 1 })}>
            <T s={16} w="s" c={u.red ? K.red : K.text}>{u.title}</T>
            <T s={13} c={u.red ? K.red : K.muted}>{u.sub}</T>
          </Pressable>
        ))}
        <Btn kind="secondary" label="Cancel" onPress={() => setSheet(null)} />
      </Sheet>

      <Sheet visible={!!sheet && sheet !== 'menu' && sheet !== 'expense' && sheet !== 'cant_make_it'} onClose={() => setSheet(null)}>
        <SheetTitle>{UPS.find((u) => u.key === sheet)?.title ?? ''}</SheetTitle>
        {sheet === 'running_late' && (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {MINUTES.map((m) => (
              <Pressable key={m} onPress={() => { setMinutes(m); setMsg(tplFor('running_late', m)); }}
                style={{ flex: 1, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: minutes === m ? K.lime : K.pill }}>
                <T s={13} w="s" c={minutes === m ? K.ink : K.text}>{`${m} min`}</T>
              </Pressable>
            ))}
          </View>
        )}
        <Field label="Message (your template — edit before sending)" value={msg} onChangeText={setMsg} multiline />
        <Btn label="Text dispatcher" onPress={() => { const k = sheet as UpKind; setSheet(null); run(WA.event(j.job_id, k, msg)); textDispatcher(msg); }} />
        <Btn kind="secondary" label="Cancel" onPress={() => setSheet(null)} />
      </Sheet>

      <Sheet visible={sheet === 'cant_make_it'} onClose={() => setSheet(null)}>
        <SheetTitle>Give this job back?</SheetTitle>
        <View style={{ backgroundColor: K.redBg, borderRadius: 14, padding: 14, gap: 4 }}>
          <T s={15} w="s" c={K.red}>This lowers your rating.</T>
          <T s={13} c={K.red}>{`Now ${(rating.data ?? 10).toFixed(1)} / 10. Below 8 you stop getting offers.`}</T>
        </View>
        <Field label="Message (your template — edit before sending)" value={msg} onChangeText={setMsg} multiline />
        <T s={12} c={K.muted}>Your seat goes back to the cascade and your dispatcher is alerted.</T>
        <Btn label="Give it back & text dispatcher" onPress={() => { setSheet(null); run(WA.giveBack(j.job_id, msg)); textDispatcher(msg); }} />
        <Btn kind="secondary" label="Keep the job" onPress={() => setSheet(null)} />
      </Sheet>

      <Sheet visible={sheet === 'expense'} onClose={() => setSheet(null)}>
        <SheetTitle>Add expense</SheetTitle>
        <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="8.00" />
        <Field label="What for" value={what} onChangeText={setWhat} placeholder="Parking" />
        <View style={{ backgroundColor: K.pill, borderRadius: 14, padding: 16, gap: 8 }}>
          <Eyebrow>RECEIPT PHOTO · REQUIRED</Eyebrow>
          <T s={14} c={receipt ? K.text : K.muted}>{receipt ? 'Receipt photo taken ✓ (mock)' : 'No photo, no save.'}</T>
          <Btn kind="secondary" label={receipt ? 'Retake photo' : 'Take photo of receipt'} onPress={() => setReceipt(true)} />
        </View>
        <Btn label="Save expense" disabled={!receipt || !Number(amount) || !what || !seat} onPress={() => { setSheet(null); run(WA.expense(seat!, Number(amount), what)); }} />
        <T s={12} c={K.muted}>Save unlocks once the receipt photo is taken.</T>
      </Sheet>

      {take.sheets}
      <ItsYours visible={take.won} onDone={take.clearWon} />
    </View>
  );
}
