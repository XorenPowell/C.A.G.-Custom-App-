import { useState } from 'react';
import { TextInput } from 'react-native';
import { router } from 'expo-router';
import { Btn, Card, Chip, ChipRow, Empty, P, Row, Screen } from '../../../ui';
import { D } from '../../../dispatch-data';
import { useLive } from '../../../lib/live';
import { statusTone } from '../../../store';
import { C } from '../../../theme';

const FILTERS = ['Open', 'Inquiry', 'Assigning', 'Queued', 'Quoted', 'Booked', 'Live', 'Completed', 'Ended', 'All'] as const;
const digits = (s: string) => s.replace(/\D/g, '');

/** Jobs list, live. */
export default function DispatcherJobs() {
  const jobs = useLive(D.jobs, [], 15000);
  const crew = useLive(D.crewCounts, [], 15000);
  const lists = useLive(D.lists, []);
  const [f, setF] = useState<(typeof FILTERS)[number]>('Open');
  const [q, setQ] = useState('');
  const name = (id: string | null) => lists.data?.find((l) => l.id === id)?.name;
  const match = (st: string) =>
    f === 'All' ? true
      : f === 'Open' ? !['Completed', 'Cancelled', 'Lost', 'Rejected'].includes(st)
      : f === 'Live' ? ['On the way', 'Working'].includes(st)
      : f === 'Ended' ? ['Cancelled', 'Lost', 'Rejected'].includes(st)
      : st === f;
  const qq = q.trim().toLowerCase();
  const list = (jobs.data ?? []).filter((j) => match(j.status) && (!qq
    || [j.job_id, j.customer_name ?? '', j.title ?? '', j.customer_email ?? ''].some((x) => x.toLowerCase().includes(qq))
    || (digits(qq).length > 3 && digits(j.customer_phone ?? '').includes(digits(qq)))));
  return (
    <Screen title="Jobs" right={<Btn small label="+ New" onPress={() => router.push('/dispatcher/new-job')} />}>
      <TextInput value={q} onChangeText={setQ} placeholder="Search name, phone, job number" placeholderTextColor={C.muted}
        style={{ backgroundColor: C.pill, borderRadius: 14, padding: 14, color: C.text, fontSize: 15 }} />
      <ChipRow options={FILTERS} value={f} onChange={setF} wrap={false} />
      {jobs.error ? <Card><P color={C.red}>{`Couldn’t load jobs: ${jobs.error}`}</P><Btn small kind="secondary" label="Try again" onPress={jobs.reload} /></Card> : null}
      {!jobs.loading && !jobs.error && list.length === 0 && <Empty text="No jobs match." />}
      {list.map((j) => (
        <Row key={j.id} title={`${j.customer_name || 'No name'} · ${j.title ?? name(j.service_category_id) ?? 'Job'}`}
          sub={`${j.job_id} · ${j.confirmed_arrival_date ?? j.arrival_date ?? 'No date'} · ${crew.data?.[j.id] ?? 0}/${j.seats_needed} crew`}
          right={<Chip label={j.status} tone={statusTone(j.status)} />} onPress={() => router.push(`/dispatcher/job/${j.id}`)} />
      ))}
    </Screen>
  );
}
