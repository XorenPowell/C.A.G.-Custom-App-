import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { BackHeader, Btn, Card, Chip, Eyebrow, Field, K, Page, Row, T, chipFor } from '../../wk';
import { LoadError, W, WA } from '../../worker-data';
import { fmtTime, useLive } from '../../lib/live';

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const Cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "9:00 AM" → "09:00"; blank → null. */
function to24(s: string): string | null {
  const m = s.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*([ap]m)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const ap = m[3]?.toLowerCase();
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  return `${String(h).padStart(2, '0')}:${m[2] ?? '00'}`;
}

/** Worker / Unavailable times (Figma 58:302), on live data. Anything not blocked counts as available. */
export default function Unavailable() {
  const ent = useLive(W.entity, []);
  const blocks = useLive(W.blocks, []);
  const [day, setDay] = useState('');
  const [from, setFrom] = useState('9:00 AM');
  const [to, setTo] = useState('5:00 PM');
  const [err, setErr] = useState<string | null>(null);

  const add = async () => {
    if (!ent.data) return;
    const name = day.trim().toLowerCase().replace(/^every\s+/, '').replace(/s$/, '');
    const wd = DAYS.findIndex((d) => d.startsWith(name.slice(0, 3)) && name.length >= 3);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(day.trim()) ? day.trim() : null;
    if (wd < 0 && !date) { setErr('Type a weekday (e.g. Sunday) or a date as YYYY-MM-DD.'); return; }
    const e = await WA.addBlock(ent.data.id, { weekday: wd >= 0 ? wd : null, on_date: date, end_date: null, start_time: to24(from), end_time: to24(to), label: null });
    setErr(e);
    if (!e) setDay('');
    blocks.reload();
  };

  return (
    <Page header={<BackHeader title="Unavailable times" />}>
      <T s={14} c={K.muted}>Block the times you can’t work. You’ll get offers any other time.</T>
      {blocks.error ? <LoadError error={blocks.error} onRetry={blocks.reload} /> : null}
      {err ? <LoadError error={err} onRetry={() => setErr(null)} /> : null}
      {(blocks.data ?? []).map((b) => (
        <Card key={b.id} style={{ padding: 14, gap: 4, borderRadius: 16 }}>
          <Row>
            <T s={15} w="s">{b.weekday !== null ? `Every ${Cap(DAYS[b.weekday]!)}` : b.on_date ?? ''}</T>
            <Chip label={b.weekday !== null ? 'Weekly' : 'Once'} {...chipFor.pill} />
          </Row>
          <Row>
            <T s={13} c={K.muted}>{b.start_time ? `${fmtTime(b.start_time)} – ${fmtTime(b.end_time)}` : 'All day'}</T>
            <Pressable onPress={async () => { const e = await WA.removeBlock(b.id); setErr(e); blocks.reload(); }} hitSlop={8}>
              <T s={13} w="s" c={K.red}>Remove</T>
            </Pressable>
          </Row>
        </Card>
      ))}
      <Card>
        <Eyebrow>ADD A BLOCK</Eyebrow>
        <Field label="Date or day" value={day} onChangeText={setDay} placeholder="Sunday, or a date like 2026-12-24" />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Field label="From (blank = all day)" value={from} onChangeText={setFrom} style={{ flex: 1 }} />
          <Field label="To" value={to} onChangeText={setTo} style={{ flex: 1 }} />
        </View>
        <Btn label="Add block" disabled={!day.trim() || !ent.data} onPress={add} />
      </Card>
    </Page>
  );
}
