import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { BackHeader, Card, Chip, Eyebrow, K, Page, Row, T, chipFor } from '../../wk';
import { LoadError, W } from '../../worker-data';
import { money0, useLive } from '../../lib/live';

const RANGES = ['Today', 'This week', 'This month', 'All time'] as const;
const DAYS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** Worker / Earnings (Figma 21:90), on live data. */
export default function WorkerEarnings() {
  const pays = useLive(W.payouts, []);
  const [range, setRange] = useState<(typeof RANGES)[number]>('This week');
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const week0 = new Date(day0); week0.setDate(day0.getDate() - ((day0.getDay() + 6) % 7));
  const from = { Today: day0, 'This week': week0, 'This month': new Date(day0.getFullYear(), day0.getMonth(), 1), 'All time': new Date(0) }[range].getTime();
  const year0 = new Date(day0.getFullYear(), 0, 1).getTime();

  const rows = (pays.data ?? []).map((p) => ({ ...p, at: p.completed_at ? new Date(p.completed_at).getTime() : 0, amt: Number(p.amount) + Number(p.expenses_total) }));
  const ytd = rows.filter((r) => r.status === 'sent' && r.at >= year0).reduce((t, r) => t + r.amt, 0);
  const pending = rows.filter((r) => r.status !== 'sent');
  const inRange = rows.filter((r) => r.at >= from);
  const perDay = DAYS.map((_, i) => {
    const s = new Date(week0); s.setDate(week0.getDate() + i);
    const e = new Date(s); e.setDate(s.getDate() + 1);
    return rows.filter((r) => r.at >= s.getTime() && r.at < e.getTime()).reduce((t, r) => t + r.amt, 0);
  });
  const max = Math.max(1, ...perDay);

  return (
    <Page header={<BackHeader title="Earnings" />}>
      {pays.error ? <LoadError error={pays.error} onRetry={pays.reload} /> : null}
      <Card style={{ padding: 20 }}>
        <Eyebrow>YEAR TO DATE</Eyebrow>
        <T s={34} w="b" style={{ lineHeight: 41 }}>{money0(ytd)}</T>
        <T s={14} c={K.muted}>{`${pending.length} ${pending.length === 1 ? 'payout' : 'payouts'} pending · ${money0(pending.reduce((t, r) => t + r.amt, 0))}`}</T>
      </Card>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {RANGES.map((r) => (
          <Pressable key={r} onPress={() => setRange(r)} style={{ borderRadius: 999, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: r === range ? K.lime : K.pill }}>
            <T s={14} w="s" c={r === range ? K.ink : K.muted}>{r}</T>
          </Pressable>
        ))}
      </ScrollView>
      <Card style={{ gap: 14 }}>
        <Row>
          <Eyebrow>DAILY · THIS WEEK</Eyebrow>
          <T s={14} w="s">{money0(perDay.reduce((a, b) => a + b, 0))}</T>
        </Row>
        <View style={{ height: 130, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          {perDay.map((v, i) => (
            <View key={i} style={{ width: 45, alignItems: 'center', gap: 6 }}>
              <View style={{ width: 28, height: v ? Math.max(8, Math.round((v / max) * 80)) : 4, borderRadius: 6, backgroundColor: v ? K.lime : K.pill }} />
              <T s={12} w="m" c={K.muted}>{DAYS[i]!}</T>
            </View>
          ))}
        </View>
        <T s={11} c={K.muted}>Bars show payout per day.</T>
      </Card>
      <Eyebrow>PAYOUTS</Eyebrow>
      {!pays.loading && !pays.error && inRange.length === 0 && <Card><T s={14} c={K.muted}>{`No payouts ${range === 'All time' ? 'yet' : range.toLowerCase()}.`}</T></Card>}
      {inRange.map((p) => (
        <Card key={p.job_id}>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ gap: 3, flexShrink: 1 }}>
              <T s={16} w="s">{p.title ?? p.job_number}</T>
              <T s={13} c={K.muted}>{`${p.at ? new Date(p.at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''}${p.hours ? ` · ${p.hours} hrs` : ''}`}</T>
            </View>
            <View style={{ gap: 6 }}>
              <T s={16} w="s">{money0(p.amt)}</T>
              <Chip self="flex-start" label={p.status === 'sent' ? 'Sent' : 'Pending'} {...(p.status === 'sent' ? chipFor.lime : chipFor.pill)} />
            </View>
          </Row>
        </Card>
      ))}
    </Page>
  );
}
