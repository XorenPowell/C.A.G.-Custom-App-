import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { View } from 'react-native';
import { StoreProvider } from '../store';
import { AuthProvider } from '../lib/auth';
import { C } from '../theme';

export default function RootLayout() {
  // Inter is the Figma typeface; hold the first frame until it is loaded.
  const [loaded] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  if (!loaded) return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  return (
    <SafeAreaProvider>
      <AuthProvider>
        {/* The mock store still backs the customer and Local Admin mockups. */}
        <StoreProvider>
          <StatusBar style="light" />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />
        </StoreProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}
