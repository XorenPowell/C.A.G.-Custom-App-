import { router } from 'expo-router';
import { Btn, Card, Chip, Eyebrow, H1, P, Row, Screen } from '../../../ui';
import { D, QueueRow } from '../../../dispatch-data';
import { useLive } from '../../../lib/live';
import { C } from '../../../theme';

const when = (iso: string) => {
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60_000);
  if (Math.abs(m) < 60) return m <= 0 ? `${-m} min ago` : `in ${m} min`;
  const h = Math.round(m / 60);
  if (Math.abs(h) < 24) return h <= 0 ? `${-h} h ago` : `in ${h} h`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

/** The work queue: every next action across jobs and partnerships, in time order (canvas 2.11.2). Live. */
export default function DispatcherQueue() {
  const qy = useLive(D.queue, [], 10000);
  const rows = (qy.data ?? []).filter((r) => r.due_at);
  const now = Date.now();
  const due = rows.filter((r) => new Date(r.due_at).getTime() <= now);
  const later = rows.filter((r) => new Date(r.due_at).getTime() > now);
  const open = (r: QueueRow) => (r.source === 'job' || r.source === 'checklist' ? router.push(`/dispatcher/job/${r.ref_id}`) : undefined);
  const title = (r: QueueRow) => `${r.kind ? r.kind.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()) : 'Action'}${r.label ? ` · ${r.label}` : ''}`;
  return (
    <Screen>
      <H1>Work queue</H1>
      <Btn label="+ New job" onPress={() => router.push('/dispatcher/new-job')} />
      {qy.error ? <Card style={{ borderWidth: 1, borderColor: C.red }}><P color={C.red}>{`Couldn’t load the queue: ${qy.error}`}</P><Btn small kind="secondary" label="Try again" onPress={qy.reload} /></Card> : null}
      <Eyebrow>{`Due now · ${due.length}`}</Eyebrow>
      {!qy.loading && !qy.error && due.length === 0 && <P>Nothing due.</P>}
      {due.map((r, i) => <Row key={r.source + r.ref_id + i} tone="red" title={title(r)} sub={`${r.source === 'checklist' ? 'Checklist' : r.source} · ${r.note ?? ''}`} right={<Chip label={when(r.due_at)} tone="red" />} onPress={() => open(r)} />)}
      <Eyebrow>Coming up</Eyebrow>
      {later.map((r, i) => <Row key={r.source + r.ref_id + i} title={title(r)} sub={`${r.source} · ${r.note ?? ''}`} right={<Chip label={when(r.due_at)} />} onPress={() => open(r)} />)}
    </Screen>
  );
}
