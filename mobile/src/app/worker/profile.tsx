import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Avatar, BackHeader, Btn, Card, Chip, Eyebrow, Field, K, KV, Page, Row, Sheet, SheetTitle, T, chipFor } from '../../wk';
import { LoadError, TEMPLATE_KINDS, W, WA } from '../../worker-data';
import { fmtTime, useLive } from '../../lib/live';
import { useAuth } from '../../lib/auth';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Worker / My profile (Figma 58:227), on live data. */
export default function MyProfile() {
  const { profile } = useAuth();
  const ent = useLive(W.entity, []);
  const rates = useLive(W.rates, []);
  const rating = useLive(W.rating, []);
  const blocks = useLive(W.blocks, []);
  const tpls = useLive(W.templates, []);
  const [tpl, setTpl] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const e = ent.data;
  const r = (rates.data ?? [])[0];

  return (
    <View style={{ flex: 1 }}>
      <Page header={<BackHeader title="My profile" />}>
        {ent.error ? <LoadError error={ent.error} onRetry={ent.reload} /> : null}
        {!ent.loading && !e && !ent.error ? <Card bg={K.redBg}><T s={14} c={K.red}>This login isn’t linked to a roster record yet. Ask your Local Admin.</T></Card> : null}
        {err ? <LoadError error={err} onRetry={() => setErr(null)} /> : null}
        <Card>
          <Row>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
              <Avatar name={profile?.full_name ?? e?.entity_name ?? '?'} size={56} fs={18} />
              <View style={{ gap: 2, flexShrink: 1 }}>
                <T s={18} w="s">{profile?.full_name ?? e?.entity_name ?? ''}</T>
                <T s={13} c={K.muted}>{`${(e?.entity_kind ?? 'individual').replace(/^./, (c) => c.toUpperCase())}${e?.vehicles?.length ? ` · ${e.vehicles.join(', ')}` : ''}`}</T>
              </View>
            </View>
            <Chip label={`★ ${(rating.data ?? 10).toFixed(1)} / 10`} {...chipFor.lime} />
          </Row>
        </Card>
        <Card>
          <Eyebrow>CONTACT</Eyebrow>
          <KV k="Phone" v={profile?.phone ?? '—'} />
          <KV k="Email" v={profile?.email ?? '—'} />
          <KV k="Home address" v={e?.home_address ?? '—'} />
        </Card>
        <Card>
          <Eyebrow>PAYOUT METHOD</Eyebrow>
          <KV k="Method" v={e?.payout_method ?? 'Not set'} />
          <KV k="Handle" v={e?.payout_handle ?? '—'} />
          <T s={12} c={K.muted}>Visible to the Local Admin, who sends your payouts.</T>
        </Card>
        <Card>
          <Eyebrow>RATES PER HOUR</Eyebrow>
          {r ? (
            <>
              <KV k="Regular" v={`$${r.regular_rate}`} />
              <KV k="Travel" v={`$${r.travel_rate}`} />
              <KV k="Other" v={`$${r.other_rate}`} />
              {(rates.data ?? []).length > 1 ? <T s={12} c={K.muted}>{`Shown for ${r.service}; ${(rates.data ?? []).length} services on file.`}</T> : null}
            </>
          ) : <T s={14} c={K.muted}>No rates on file yet.</T>}
        </Card>
        <Card>
          <Eyebrow>STANDING FEES & EQUIPMENT</Eyebrow>
          <T s={14}>{(e?.equipment ?? []).join(' · ') || 'No equipment listed'}</T>
        </Card>
        <Card onPress={() => router.push('/worker/unavailable')}>
          <Eyebrow>UNAVAILABLE TIMES</Eyebrow>
          <T s={14}>{(blocks.data ?? []).map((b) => `${b.weekday !== null ? DAYS[b.weekday] + 's' : b.on_date}${b.start_time ? ` ${fmtTime(b.start_time)}–${fmtTime(b.end_time)}` : ' all day'}`).join(' · ') || 'None set'}</T>
          <T s={12} c={K.muted}>Everything else counts as available.</T>
        </Card>
        <Card>
          <Eyebrow>MY TEXT TEMPLATES</Eyebrow>
          {TEMPLATE_KINDS.map((t) => (
            <KV key={t.kind} k={t.label} v="Edit" onPress={() => { setTpl(t.kind); setText(tpls.data?.find((x) => x.kind === t.kind)?.body ?? t.def); }} />
          ))}
        </Card>
      </Page>
      <Sheet visible={!!tpl} onClose={() => setTpl(null)}>
        <SheetTitle>{TEMPLATE_KINDS.find((t) => t.kind === tpl)?.label ?? ''}</SheetTitle>
        <Field label="Template ({dispatcher}, {me}, {job}, {when}, {minutes} fill in for you)" value={text} onChangeText={setText} multiline />
        <Btn label="Save template" disabled={!e} onPress={async () => {
          const k = tpl; setTpl(null);
          if (k && e) { const x = await WA.setTemplate(e.id, k, text); if (x) setErr(x); tpls.reload(); }
        }} />
        <Btn kind="secondary" label="Cancel" onPress={() => setTpl(null)} />
      </Sheet>
    </View>
  );
}
