import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import { Btn, Card, Eyebrow, Field, Gap, H1, P, Screen } from '../ui';
import { useStore } from '../store';
import { homeFor, useAuth } from '../lib/auth';
import { C } from '../theme';

/** The one sign-in screen for every role (canvas 3.1.1). */
export default function SignIn() {
  const { session, profile, loading, signIn, signOut } = useAuth();
  const { a } = useStore();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // Already signed in: go straight to that role's home.
  useEffect(() => {
    if (!loading && session && profile) {
      if (profile.status !== 'active') setErr('This account is deactivated. Ask your Local Admin.');
      else router.replace(homeFor(profile.role) as never);
    }
  }, [loading, session, profile]);

  const submit = async () => {
    setBusy(true);
    setErr(null);
    const e = await signIn(email, pw);
    setBusy(false);
    if (e) setErr(e);
  };

  if (loading) return <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.lime} /></View>;

  return (
    <Screen>
      <Gap h={24} />
      <H1>Call A Guy</H1>
      <P>One sign-in for customers, workers and staff.</P>
      <Gap />
      <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder="you@example.com" />
      <Field label="Password" value={pw} onChangeText={setPw} secure placeholder="••••••••" />
      {err ? <P color={C.red}>{err}</P> : null}
      {session && !profile ? <P color={C.red}>Signed in, but this login has no profile yet. Ask your Local Admin.</P> : null}
      <Btn label={busy ? 'Signing in…' : 'Sign in'} disabled={busy || !email || !pw} onPress={submit} />
      {session ? <Btn kind="secondary" label="Sign out" onPress={signOut} /> : null}
      <Btn kind="secondary" label="Create a customer account (mockup)" onPress={() => router.push('/signup')} />

      <Gap h={12} />
      <Card style={{ borderWidth: 1, borderColor: C.line, backgroundColor: C.bg }}>
        <Eyebrow>Mockup only · not wired to the database yet</Eyebrow>
        <P>The worker and dispatcher sides use your real Supabase data. These two still run on demo data.</P>
        <View style={{ gap: 8 }}>
          <Btn small label="Customer · Mary Lopez" onPress={() => { a.signIn('customer'); router.replace('/customer'); }} />
          <Btn small label="Local Admin · Taylor M." onPress={() => { a.signIn('local_admin'); router.replace('/admin'); }} />
        </View>
      </Card>
    </Screen>
  );
}
