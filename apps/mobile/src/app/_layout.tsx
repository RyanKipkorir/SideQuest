import '@/global.css';
import '@/lib/interop';
import * as React from 'react';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { PortalHost } from '@rn-primitives/portal';
import { useFonts, Lato_400Regular, Lato_700Bold, Lato_900Black } from '@expo-google-fonts/lato';
import { Oswald_600SemiBold, Oswald_700Bold } from '@expo-google-fonts/oswald';
import { OpenSans_400Regular, OpenSans_500Medium, OpenSans_600SemiBold, OpenSans_700Bold } from '@expo-google-fonts/open-sans';
import { AppStoreProvider } from '@/hooks/use-app-store';
import { LiveLocationSender } from '@/hooks/use-live-location';
import { PushRegistrar } from '@/hooks/use-safety';
import { registerBackgroundSteps } from '@/services/background-steps';
import { DynamicProviders } from '@/components/auth/dynamic-providers';
import { colors } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});
// Keeps today's steps fresh from Health Connect while the app is closed (Android).
registerBackgroundSteps().catch(() => {});


export default function RootLayout() {
  // Fonts must be ready before anything renders, or the first frame shows system type.
  const [loaded, error] = useFonts({
    Lato_400Regular,
    Lato_700Bold,
    Lato_900Black,
    OpenSans_400Regular,
    OpenSans_500Medium,
    OpenSans_600SemiBold,
    OpenSans_700Bold,
    Oswald_600SemiBold,
    Oswald_700Bold,
  });

  React.useEffect(() => {
    if (loaded || error) SplashScreen.hideAsync().catch(() => {});
  }, [loaded, error]);

  if (!loaded && !error) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.background }}>
      <SafeAreaProvider>
        <DynamicProviders>
        <AppStoreProvider>
          <StatusBar style="dark" />
          <LiveLocationSender />
          <PushRegistrar />
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background }, animation: 'slide_from_right' }}>
            <Stack.Screen name="(tabs)" />
            <Stack.Screen name="quest/[id]" />
            <Stack.Screen name="quest/create" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="sign-in" options={{ presentation: 'modal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
            <Stack.Screen name="friends" />
            <Stack.Screen name="orders" />
            <Stack.Screen name="u/[username]" />
            <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
            <Stack.Screen name="ar" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
            <Stack.Screen name="sos" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
            <Stack.Screen name="settings/index" />
            <Stack.Screen name="settings/emergency-contacts" />
            <Stack.Screen name="settings/steps" />
            <Stack.Screen name="notifications" />
            <Stack.Screen name="vouchers" />
            <Stack.Screen name="wallet/send" />
            <Stack.Screen name="wallet/receive" />
            <Stack.Screen name="wallet/deposit" />
            <Stack.Screen name="wallet/withdraw" />
            <Stack.Screen name="profile/experience" />
          </Stack>
          <PortalHost />
        </AppStoreProvider>
        </DynamicProviders>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
