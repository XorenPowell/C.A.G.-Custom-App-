import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { BackHeader, Card, Chip, K, Page, Row, T, chipFor } from '../../wk';
import { LoadError, W, arrivalOf, dayOf, jobTitle } from '../../worker-data';
import { useLive } from '../../lib/live';

const FILTERS = ['Upcoming', 'Working', 'Completed'] as const;
const GROUP: Record<(typeof FILTERS)[number], string[]> = {
  Upcoming: ['Inquiry', 'Assigning', 'Queued', 'Quoted', 'Booked'],
  Working: ['On the way', 'Working'],
  Completed: ['Completed'],
};

/** Worker / Jobs (Figma 22:4), on live data. */
export default function WorkerJobs() {
  const jobs = useLive(W.jobs, []);
  const [f, setF] = useState<(typeof FILTERS)[number]>('Upcoming');
  const list = (jobs.data ?? []).filter((j) => j.on_crew && GROUP[f].includes(j.status));
  return (
    <Page header={<BackHeader title="Jobs" />}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {FILTERS.map((x) => (
          <Pressable key={x} onPress={() => setF(x)} style={{ borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14, backgroundColor: x === f ? K.lime : K.pill }}>
            <T s={13} w="s" c={x === f ? K.ink : K.muted}>{x}</T>
          </Pressable>
        ))}
      </View>
      {jobs.error ? <LoadError error={jobs.error} onRetry={jobs.reload} /> : null}
      {!jobs.loading && !jobs.error && list.length === 0 && <Card><T s={14} c={K.muted}>Nothing here.</T></Card>}
      {list.map((j) => {
        const pending = ['Inquiry', 'Assigning', 'Queued', 'Quoted'].includes(j.status);
        const chip = f === 'Completed' ? { label: 'Completed', ...chipFor.pill } : f === 'Working' ? { label: j.status, ...chipFor.blue } : pending ? { label: 'Pending', ...chipFor.amber } : { label: 'Upcoming', ...chipFor.blue };
        return (
          <Card key={j.job_id} onPress={() => router.push(`/worker/job/${j.job_id}`)}>
            <Row>
              <T s={16} w="s" style={{ flexShrink: 1 }}>{jobTitle(j)}</T>
              <Chip label={chip.label} bg={chip.bg} c={chip.c} />
            </Row>
            <T s={13} c={K.muted}>{`${dayOf(j)} · ${arrivalOf(j)}${j.zone ? ` · ${j.zone}` : ''}`}</T>
          </Card>
        );
      })}
    </Page>
  );
}
