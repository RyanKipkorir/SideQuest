import * as React from 'react';
import { Alert, Linking } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DynamicProvider, useOnEvent, useUser } from '@dynamic-labs-sdk/react-hooks';
import {
  completeDeviceRegistration,
  detectDeviceRegistrationRedirect,
  getDeviceRegistrationTokenFromUrl,
  getWalletConnectCatalogWalletByWalletProviderKey,
} from '@dynamic-labs-sdk/client';

import { dynamicClient, ensureEmbeddedWallet } from '@/services/dynamic-client';

const queryClient = new QueryClient();

/**
 * Creates the user's embedded EVM wallet as soon as they are signed in: on app start with a saved
 * session, and on every userChanged. A no-op once the wallet exists and the token carries it.
 */
function WaasBootstrap() {
  const { data: user } = useUser();
  const run = React.useCallback(() => {
    ensureEmbeddedWallet().catch((err) => console.warn('[dynamic] embedded wallet setup failed', err));
  }, []);
  React.useEffect(() => {
    if (user) run();
  }, [user?.id, run]); // eslint-disable-line react-hooks/exhaustive-deps
  useOnEvent({
    event: 'userChanged',
    listener: ({ user: u }) => {
      if (u) run();
    },
  });
  return null;
}

/**
 * Device registration (Dynamic docs → Authentication → Device Registration): on a new device the user
 * gets an email link; when it opens the app, complete the registration with the token in the URL.
 */
function DeviceRegistrationHandler() {
  React.useEffect(() => {
    const handle = async (url: string | null | undefined) => {
      if (!url || !detectDeviceRegistrationRedirect({ url })) return;
      const deviceToken = getDeviceRegistrationTokenFromUrl({ url });
      if (!deviceToken) return;
      try {
        await completeDeviceRegistration({ deviceToken }, dynamicClient);
      } catch (err) {
        console.warn('[dynamic] device registration failed', err);
        Alert.alert('Device not verified', 'That verification link did not work. Sign in again to get a new one.');
      }
    };
    Linking.getInitialURL().then(handle).catch(() => {});
    const sub = Linking.addEventListener('url', ({ url }) => handle(url));
    return () => sub.remove();
  }, []);
  return null;
}

/**
 * WalletConnect: when a connected external wallet must approve something (a signature, a network
 * switch), ask before switching apps (Dynamic's recommended React Native pattern), then deep link to it.
 */
function WalletConnectActionPrompt() {
  useOnEvent({
    event: 'walletConnectUserActionRequested',
    listener: async ({ walletMetadata, walletProviderKey }) => {
      const wallet = await getWalletConnectCatalogWalletByWalletProviderKey({ walletProviderKey }, dynamicClient).catch(() => undefined);
      const deepLink = wallet?.deeplinks?.native ?? wallet?.deeplinks?.universal ?? walletMetadata?.redirect?.native;
      const name = wallet?.name ?? walletMetadata?.name ?? 'your wallet';
      Alert.alert('Approve in your wallet', `Open ${name} to review and approve the request.`, [
        { text: 'Not now', style: 'cancel' },
        ...(deepLink ? [{ text: `Open ${name}`, onPress: () => Linking.openURL(deepLink).catch(() => {}) }] : []),
      ]);
    },
  });
  return null;
}

/** QueryClientProvider must sit outside DynamicProvider: the hooks are TanStack Query wrappers. */
export function DynamicProviders({ children }: { children: React.ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <DynamicProvider client={dynamicClient}>
        <WaasBootstrap />
        <DeviceRegistrationHandler />
        <WalletConnectActionPrompt />
        {children}
      </DynamicProvider>
    </QueryClientProvider>
  );
}
