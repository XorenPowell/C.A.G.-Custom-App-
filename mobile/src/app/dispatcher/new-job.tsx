import { useState } from 'react';
import { router } from 'expo-router';
import { Btn, Check, ChipRow, Eyebrow, Field, P, Screen } from '../../ui';
import { D, DA } from '../../dispatch-data';
import { useLive } from '../../lib/live';
import { useAuth } from '../../lib/auth';
import { C } from '../../theme';

/** A dispatcher enters a phone or text inquiry (canvas 2.1.3 step 1). Live. */
export default function NewJob() {
  const { profile } = useAuth();
  const lists = useLive(D.lists, []);
  const services = (lists.data ?? []).filter((l) => l.kind === 'service_category');
  const zones = (lists.data ?? []).filter((l) => l.kind === 'zone');
  const [payer, setPayer] = useState({ name: '', phone: '', email: '' });
  const [same, setSame] = useState(true);
  const [onsite, setOnsite] = useState({ name: '', phone: '' });
  const [service, setService] = useState<string | null>(null);
  const [zone, setZone] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [stop, setStop] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [desc, setDesc] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const validDate = !date || /^\d{4}-\d{2}-\d{2}$/.test(date);
  const validTime = !time || /^\d{1,2}:\d{2}$/.test(time);

  const create = async () => {
    setBusy(true);
    setErr(null);
    const r = await DA.create({
      customer_name: payer.name.trim(), customer_phone: payer.phone.trim(), customer_email: payer.email.trim() || null,
      onsite_same_as_payer: same, onsite_name: same ? null : onsite.name, onsite_phone: same ? null : onsite.phone,
      service_category_id: services.find((s) => s.name === service)?.id ?? null,
      zone_id: zones.find((z) => z.name === zone)?.id ?? null,
      title: title.trim() || null, arrival_date: date || null, arrival_time: time || null,
      customer_description: desc || null, notes: notes || null, status: 'Inquiry',
      owner_dispatcher_id: profile?.id ?? null, follow_up_at: new Date().toISOString(), follow_up_note: 'New inquiry — review & quote',
    } as never, [stop]);
    setBusy(false);
    if (r.error) setErr(r.error);
    if (r.id) router.replace(`/dispatcher/job/${r.id}`);
  };

  return (
    <Screen title="New job" back footer={<Btn label={busy ? 'Creating…' : 'Create inquiry'} disabled={busy || !payer.name || !payer.phone || !validDate || !validTime} onPress={create} />}>
      {err ? <P color={C.red}>{err}</P> : null}
      <Eyebrow>1 · Payer</Eyebrow>
      <Field label="Name" value={payer.name} onChangeText={(t) => setPayer({ ...payer, name: t })} />
      <Field label="Phone" value={payer.phone} onChangeText={(t) => setPayer({ ...payer, phone: t })} keyboardType="phone-pad" />
      <Field label="Email" value={payer.email} onChangeText={(t) => setPayer({ ...payer, email: t })} keyboardType="email-address" />
      <Check label="On-site contact: same as payer" checked={same} onToggle={() => setSame(!same)} />
      {!same && (
        <>
          <Field label="On-site name" value={onsite.name} onChangeText={(t) => setOnsite({ ...onsite, name: t })} />
          <Field label="On-site phone" value={onsite.phone} onChangeText={(t) => setOnsite({ ...onsite, phone: t })} keyboardType="phone-pad" />
        </>
      )}
      <Eyebrow>2 · Service</Eyebrow>
      {services.length ? <ChipRow options={services.map((s) => s.name)} value={service} onChange={setService} /> : <P>No service categories in Settings yet.</P>}
      <Field label="Short title workers see (e.g. Jane’s Couch!)" value={title} onChangeText={setTitle} />
      <Eyebrow>3 · When (one date)</Eyebrow>
      <Field label="Date (YYYY-MM-DD)" value={date} onChangeText={setDate} placeholder="2026-11-28" />
      <Field label="Arrival time (24h, e.g. 15:00)" value={time} onChangeText={setTime} placeholder="15:00" />
      {!validDate || !validTime ? <P color={C.red}>Use YYYY-MM-DD and HH:MM.</P> : null}
      <Eyebrow>4 · Where</Eyebrow>
      {zones.length ? <ChipRow options={zones.map((z) => z.name)} value={zone} onChange={setZone} /> : null}
      <Field label="First stop" value={stop} onChangeText={setStop} placeholder="More stops on the job ticket" />
      <Eyebrow>5 · Notes</Eyebrow>
      <Field label="Job description (customer and crew see this)" value={desc} onChangeText={setDesc} multiline />
      <Field label="Internal notes (dispatchers only)" value={notes} onChangeText={setNotes} multiline />
    </Screen>
  );
}
