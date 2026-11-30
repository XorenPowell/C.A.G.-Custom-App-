import { useState } from 'react';
import { View } from 'react-native';
import { BackHeader, Btn, Card, Chip, Eyebrow, K, Page, Row, Sheet, SheetTitle, T, chipFor } from '../../wk';
import { Doc, LoadError, W, WA } from '../../worker-data';
import { money0, useLive } from '../../lib/live';

const TYPES: [string, string][] = [
  ['w9', 'W-9'], ['ic_agreement', 'IC agreement'], ['photo_id', 'Photo ID'], ['background_check', 'Background check'],
  ['drivers_license', 'Driver’s license'], ['vehicle_insurance', 'Vehicle insurance'], ['liability_insurance', 'Liability insurance'],
  ['equipment_photo', 'Equipment photos'],
];
const REQUIRED = ['w9', 'ic_agreement', 'photo_id', 'background_check'];
const fmt = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });

/** Status from stored dates — no reminders (canvas 2.7.1). */
function state(d: Doc | undefined, soon: number) {
  if (!d) return 'Not uploaded';
  if (d.status === 'rejected') return 'Rejected';
  if (d.status === 'pending') return 'Under review';
  if (d.expires_on) {
    const days = Math.ceil((new Date(d.expires_on + 'T23:59:59').getTime() - Date.now()) / 86400_000);
    if (days < 0) return 'Expired';
    if (days <= soon) return 'Expiring soon';
  }
  return 'Approved';
}
const CHIP = { Approved: chipFor.lime, 'Under review': chipFor.pill, 'Expiring soon': chipFor.amber, Expired: chipFor.red, Rejected: chipFor.red, 'Not uploaded': chipFor.red } as const;

/** Worker / Paperwork (Figma 58:173), on live data. */
export default function Paperwork() {
  const docs = useLive(W.docs, []);
  const ent = useLive(W.entity, []);
  const pays = useLive(W.payouts, []);
  const st = useLive(W.settings, []);
  const [upload, setUpload] = useState<[string, string] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const soon = st.data?.expiring_soon_days ?? 30;
  const latest = (t: string) => (docs.data ?? []).find((d) => d.doc_type === t); // newest first
  const paid = (pays.data ?? []).filter((p) => p.status === 'sent').reduce((t, p) => t + Number(p.amount), 0);

  const rows = TYPES.map(([t, label]) => {
    const d = latest(t);
    const s = state(d, soon);
    let sub = ''; let c: string = K.muted;
    if (s === 'Approved') sub = d?.expires_on ? `Expires ${fmt(d.expires_on)}` : d?.reviewed_at ? `Approved ${new Date(d.reviewed_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'Approved';
    if (s === 'Expiring soon' && d?.expires_on) { sub = `Expires ${fmt(d.expires_on)}`; c = K.amber; }
    if (s === 'Expired' && d?.expires_on) { sub = `Expired ${fmt(d.expires_on)} · upload a new one`; c = K.red; }
    if (s === 'Rejected') { sub = `Rejected: ${d?.reason ?? 'see your dispatcher'}`; c = K.red; }
    if (s === 'Under review') { sub = `Submitted ${new Date(d!.uploaded_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`; c = K.text; }
    if (s === 'Not uploaded') { sub = 'Tap to upload'; c = K.red; }
    return { t, label, s, sub, c };
  });
  const blocking = rows.filter((r) => REQUIRED.includes(r.t) && !['Approved', 'Expiring soon'].includes(r.s));

  return (
    <View style={{ flex: 1 }}>
      <Page header={<BackHeader title="Paperwork" />}>
        {docs.error ? <LoadError error={docs.error} onRetry={docs.reload} /> : null}
        {err ? <LoadError error={err} onRetry={() => setErr(null)} /> : null}
        {blocking.length > 0 && !docs.loading && (
          <Card bg={K.redBg} style={{ gap: 4 }}>
            <T s={15} w="s" c={K.red}>You can’t get offers until these are done</T>
            <T s={13} c={K.red}>{blocking.map((r) => `${r.label} ${r.s.toLowerCase()}`).join(' · ')}</T>
          </Card>
        )}
        <Card>
          <Eyebrow>1099 STATUS</Eyebrow>
          <T s={15} w="m">{`Not issued yet · ${money0(paid)} paid this year`}</T>
        </Card>
        <Eyebrow>DOCUMENTS</Eyebrow>
        {rows.map((r) => (
          <Card key={r.t} style={{ padding: 14, gap: 4, borderRadius: 16 }} onPress={() => setUpload([r.t, r.label])}>
            <Row>
              <T s={15} w="s">{r.label}</T>
              <Chip label={r.s} {...CHIP[r.s as keyof typeof CHIP]} />
            </Row>
            {r.sub ? <T s={13} c={r.c}>{r.sub}</T> : null}
          </Card>
        ))}
      </Page>
      <Sheet visible={!!upload} onClose={() => setUpload(null)}>
        <SheetTitle>{upload?.[1] ?? ''}</SheetTitle>
        <T s={14} c={K.muted}>Upload a new photo or file. It goes to the Local Admin for approval. (Camera upload is mocked for now.)</T>
        <Btn label="Take photo" disabled={!ent.data} onPress={async () => {
          const u = upload; setUpload(null);
          if (u && ent.data) { const e = await WA.uploadDoc(ent.data.id, u[0]); if (e) setErr(e); docs.reload(); }
        }} />
        <Btn kind="secondary" label="Cancel" onPress={() => setUpload(null)} />
      </Sheet>
    </View>
  );
}
