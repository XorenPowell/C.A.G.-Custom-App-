import { useState } from 'react';
import { router } from 'expo-router';
import { Btn, Card, Eyebrow, H2, KV, P, Row, Screen } from '../../../ui';
import { D } from '../../../dispatch-data';
import { useLive } from '../../../lib/live';
import { useAuth } from '../../../lib/auth';

export default function DispatcherMore() {
  const { profile, signOut } = useAuth();
  const jobs = useLive(D.jobs, []);
  const [clockedIn, setClockedIn] = useState<number | null>(null);
  const done = (jobs.data ?? []).filter((j) => j.status === 'Completed');
  return (
    <Screen title="More">
      <Card>
        <Eyebrow>Signed in</Eyebrow>
        <KV k={profile?.full_name ?? ''} v={profile?.role === 'local_admin' ? 'Local Admin' : 'Dispatcher'} />
      </Card>
      <Card>
        <Eyebrow>Time clock (mockup)</Eyebrow>
        <H2>{clockedIn ? `Clocked in at ${new Date(clockedIn).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : 'Clocked out'}</H2>
        <Btn label={clockedIn ? 'Clock out' : 'Clock in'} onPress={() => setClockedIn(clockedIn ? null : Date.now())} />
      </Card>
      <Card>
        <Eyebrow>Jobs</Eyebrow>
        <KV k="Completed (last 300 jobs)" v={String(done.length)} />
      </Card>
      <Row title="Field, reports, roster" sub="Field sales still runs on demo data in the phone app; the browser app has the live versions." />
      {profile?.role === 'local_admin' ? <Btn kind="secondary" label="Local Admin screens (mockup)" onPress={() => router.push('/admin')} /> : null}
      <P>Signing out returns to the sign-in screen.</P>
      <Btn kind="secondary" label="Sign out" onPress={async () => { await signOut(); router.replace('/'); }} />
    </Screen>
  );
}
