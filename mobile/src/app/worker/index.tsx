import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { Avatar, Btn, Chip, DispatcherCard, ItsYours, K, MenuDrawer, Page, Row, T, chipFor } from '../../wk';
import { LoadError, W, WA, WJob, arrivalOf, crewPhrase, dayOf, greeting, jobTitle, stopsPhrase, useTake } from '../../worker-data';
import { money0, useLive } from '../../lib/live';
import { useAuth } from '../../lib/auth';

/** Worker / Home (Figma 57:2), on live data. */
export default function WorkerHome() {
  const { profile, signOut } = useAuth();
  const jobs = useLive(W.jobs, [], 5000);
  const pays = useLive(W.payouts, []);
  const rating = useLive(W.rating, []);
  const r = rating.data ?? 10;
  const [menu, setMenu] = useState(false);
  const [tick, setTick] = useState(Date.now());
  const take = useTake(r, jobs.reload);
  const fired = useRef<Set<string>>(new Set());

  useEffect(() => {
    const t = setInterval(() => setTick(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const all = jobs.data ?? [];
  const offers = all.filter((j) => !j.on_crew && (j.offer_outcome === 'offered' || j.status === 'Queued'));
  const mine = all.filter((j) => j.on_crew && !['Completed', 'Cancelled', 'Lost', 'Rejected'].includes(j.status));

  // My window ran out: pass the offer to the next worker (there is no decline).
  useEffect(() => {
    for (const j of offers) {
      if (j.offer_outcome !== 'offered' || !j.expires_at) continue;
      const key = j.job_id + j.expires_at;
      if (tick >= new Date(j.expires_at).getTime() && !fired.current.has(key)) {
        fired.current.add(key);
        WA.advance(j.job_id).then(jobs.reload);
      }
    }
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const p = pays.data ?? [];
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const week0 = new Date(day0); week0.setDate(day0.getDate() - ((day0.getDay() + 6) % 7));
  const year0 = new Date(day0.getFullYear(), 0, 1);
  const sum = (from: Date, sentOnly = false) => p.filter((x) => x.completed_at && new Date(x.completed_at) >= from && (!sentOnly || x.status === 'sent')).reduce((t, x) => t + Number(x.amount), 0);
  const stats: [string, string][] = [['Today', money0(sum(day0))], ['This week', money0(sum(week0))], ['Paid YTD', money0(sum(year0, true))]];
  const name = profile?.full_name ?? 'Worker';
  const disp = mine[0] ?? offers[0];

  return (
    <View style={{ flex: 1 }}>
      <Page>
        <Row>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Avatar name={name} />
            <View style={{ gap: 2 }}>
              <T s={13} c={K.muted}>{greeting()}</T>
              <T s={17} w="s">{name}</T>
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Chip label={`★ ${r.toFixed(1)} / 10`} {...chipFor.lime} />
            <Pressable onPress={() => setMenu(true)} style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: K.card, alignItems: 'center', justifyContent: 'center' }}>
              <T s={18} w="b">≡</T>
            </Pressable>
          </View>
        </Row>

        <View style={{ flexDirection: 'row', gap: 8 }}>
          {stats.map(([k, v]) => (
            <View key={k} style={{ flex: 1, backgroundColor: K.card, borderRadius: 16, padding: 12, gap: 4 }}>
              <T s={12} c={K.muted}>{k}</T>
              <T s={18} w="b">{v}</T>
            </View>
          ))}
        </View>

        {jobs.error ? <LoadError error={jobs.error} onRetry={jobs.reload} /> : null}

        {offers.map((j) => <OfferCard key={j.job_id} j={j} tick={tick} onTake={() => take.ask(j)} />)}

        <Row>
          <T s={18} w="s">Assignments</T>
          <T s={13} c={K.muted}>{`${mine.length} ${mine.length === 1 ? 'job' : 'jobs'}`}</T>
        </Row>
        {!jobs.loading && !jobs.error && mine.length === 0 && (
          <View style={{ backgroundColor: K.card, borderRadius: 18, padding: 16 }}>
            <T s={14} c={K.muted}>No assignments yet. Offers show up above.</T>
          </View>
        )}
        {mine.map((j) => <AssignmentCard key={j.job_id} j={j} />)}

        {disp?.dispatcher_name ? <DispatcherCard name={disp.dispatcher_name} phone={disp.dispatcher_phone ?? ''} /> : null}
      </Page>

      {take.sheets}
      <ItsYours visible={take.won} onDone={take.clearWon} />
      <MenuDrawer visible={menu} onClose={() => setMenu(false)} name={name} rating={r} active="Home" onSignOut={async () => { await signOut(); router.replace('/'); }} />
    </View>
  );
}

function OfferCard({ j, tick, onTake }: { j: WJob; tick: number; onTake: () => void }) {
  const left = j.expires_at ? Math.max(0, Math.ceil((new Date(j.expires_at).getTime() - tick) / 1000)) : null;
  return (
    <View style={{ backgroundColor: K.lime, borderRadius: 24, padding: 18, gap: 10 }}>
      <Row>
        <Chip label={j.offer_outcome === 'offered' ? 'NEW JOB' : 'IN THE QUEUE'} bg={K.ink} c={K.lime} />
        {left !== null && j.offer_outcome === 'offered' ? <Chip label={`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`} bg={K.ink} c={K.text} /> : null}
      </Row>
      <T s={22} w="b" c={K.ink}>{jobTitle(j)}</T>
      <T s={14} w="m" c={K.ink}>{`${j.zone ? `${j.zone} · ` : ''}${dayOf(j)}, arrive ${arrivalOf(j)}`}</T>
      <T s={14} w="m" c={K.ink}>{`${stopsPhrase(j.stop_count)} · ${crewPhrase(j)}${j.estimated_pay ? ` · Est. $${Math.round(j.estimated_pay)}` : ''}`}</T>
      <T s={14} w="s" c={K.ink}>{`Bring: ${(j.needs ?? []).map((n) => n.toLowerCase()).join(', ') || 'nothing special'}`}</T>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Btn dark kind="secondary" label="See details" h={46} flex onPress={() => router.push(`/worker/job/${j.job_id}`)} />
        <Btn dark label="TAKE" h={46} flex onPress={onTake} />
      </View>
    </View>
  );
}

function AssignmentCard({ j }: { j: WJob }) {
  const pending = ['Inquiry', 'Assigning', 'Queued', 'Quoted'].includes(j.status);
  const role = j.seats_needed <= 1 ? 'Solo' : j.my_is_leader ? 'Crew lead' : 'Crew';
  const chip = pending ? <Chip label="Pending" {...chipFor.amber} /> : j.status === 'Booked' ? <Chip label="Scheduled" {...chipFor.pill} /> : <Chip label={j.status} {...chipFor.blue} />;
  const lead = j.status === 'Booked' ? `Arrive ${dayOf(j)}` : j.status === 'On the way' ? 'On the way now' : j.status === 'Working' ? 'Working now' : null;
  return (
    <Pressable onPress={() => router.push(`/worker/job/${j.job_id}`)}
      style={({ pressed }) => ({ backgroundColor: pending ? 'rgba(41,43,48,0.7)' : K.card, borderRadius: 18, padding: 16, gap: 8, opacity: pressed ? 0.85 : 1 })}>
      <Row>
        {lead ? <T s={13} w="s" c={K.lime}>{lead}</T> : null}
        {chip}
      </Row>
      <T s={16} w="s">{`${jobTitle(j)}${j.zone ? ` · ${j.zone}` : ''}`}</T>
      <T s={13} c={K.muted}>{`Arrive ${arrivalOf(j)} · ${stopsPhrase(j.stop_count)} · ${role}${j.estimated_pay ? ` · $${Math.round(j.estimated_pay)} est.` : ''}`}</T>
    </Pressable>
  );
}
