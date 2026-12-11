import * as React from 'react';
import { Linking, View } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import {
  Location01Icon,
  LockIcon,
  Notification03Icon,
  Shield01Icon,
  ShoppingBag01Icon,
  WalkingIcon,
} from '@hugeicons/core-free-icons';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { NavRow, Page } from '@/components/shared/page';
import { useEmergencyContacts } from '@/hooks/use-safety';
import { useAuthToken } from '@/hooks/use-server-profile';
import { useArcWallet } from '@/hooks/use-arc-wallet';
import { Card } from '@/components/ui/card';
import { pushPermission, requestPushPermission, type PushPermission } from '@/services/notifications';
import { API_URL } from '@/services/api';
import { StepGoalCard } from '@/components/steps/step-goal-card';

export function SettingsScreen() {
  const token = useAuthToken();
  const wallet = useArcWallet();
  const contacts = useEmergencyContacts();
  const [push, setPush] = React.useState<PushPermission | null>(null);
  React.useEffect(() => {
    pushPermission().then(setPush).catch(() => setPush('unsupported'));
  }, []);

  const saved = contacts.data;
  const contactsValue = !token
    ? 'Sign in to add'
    : saved
      ? [saved.contact ? '1 contact' : 'No contact', saved.friend ? `@${saved.friend.username}` : 'no friend'].join(' · ')
      : 'Loading…';

  return (
    <Page title="Settings">
      <Text variant="label" tone="muted">
        SAFETY
      </Text>
      <NavRow icon={Shield01Icon} label="Emergency contacts" value={contactsValue} onPress={() => router.push('/settings/emergency-contacts')} />
      <NavRow
        icon={Notification03Icon}
        label="Notifications"
        value={push === 'granted' ? 'On · SOS alerts reach you' : push === 'denied' ? 'Off · turn on in phone settings' : 'Tap to turn on'}
        onPress={async () => {
          if (push === 'denied') return Linking.openSettings();
          setPush(await requestPushPermission());
        }}
      />
      <NavRow icon={Location01Icon} label="Location sharing" value="Choose friends who see you live" onPress={() => router.push('/friends')} />

      <Text variant="label" tone="muted" className="mt-4">
        ACTIVITY & PRIVACY
      </Text>
      <StepGoalCard />
      <NavRow icon={WalkingIcon} label="Step counting" value="Pedometer, Health Connect, background sync" onPress={() => router.push('/settings/steps')} />
      <NavRow icon={LockIcon} label="Memory map privacy" value="Choose what is public" onPress={() => router.push('/profile/memories')} />
      <NavRow icon={ShoppingBag01Icon} label="Orders & bookings" onPress={() => router.push('/orders')} />

      {token ? (
        <>
          <Text variant="label" tone="muted" className="mt-4">
            ACCOUNT
          </Text>
          <Card className="gap-3 p-4">
            <View>
              <Text variant="bodyStrong">{wallet.email ? `Signed in as ${wallet.email}` : 'Signed in'}</Text>
              <Text variant="caption" tone="muted">
                Live on Arc Testnet. Signing out keeps your wallet and username; sign in with the same email to get them back.
              </Text>
            </View>
            <Button
              label="Sign out"
              variant="outline"
              className="rounded-full"
              loading={wallet.signingOut}
              onPress={async () => {
                await wallet.signOut();
                router.replace('/');
              }}
            />
          </Card>
        </>
      ) : null}

      <View className="mt-6 gap-1">
        <Text variant="caption" tone="muted">
          SideQuest v{Constants.expoConfig?.version ?? '1.0.0'} · Arc Testnet
        </Text>
        <Text variant="caption" tone="muted" numberOfLines={1}>
          Server: {API_URL.replace(/^https?:\/\//, '')}
        </Text>
      </View>
      {!token ? <Button label="Sign in" className="mt-2 rounded-full" onPress={() => router.push('/onboarding')} /> : null}
    </Page>
  );
}
