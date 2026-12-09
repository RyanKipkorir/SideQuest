import * as React from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import * as Location from 'expo-location';
import { router } from 'expo-router';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Alert02Icon, Call02Icon, Cancel01Icon, CheckmarkCircle02Icon, Clock01Icon, Location01Icon, Message01Icon, Settings02Icon } from '@hugeicons/core-free-icons';
import { Avatar } from '@/components/ui/avatar';
import { Button, IconButton } from '@/components/ui/button';
import { AlertDialog } from '@/components/ui/dialog';
import { Icon } from '@/components/ui/icon';
import { Sheet } from '@/components/ui/sheet';
import { Text } from '@/components/ui/text';
import { SimulatedTag } from '@/components/shared/section';
import { useEmergencyContacts, useResolveSos, useSendSos } from '@/hooks/use-safety';
import { useAuthToken } from '@/hooks/use-server-profile';
import { apiErrorMessage } from '@/hooks/use-social';
import { localNotice } from '@/services/notifications';
import { colors, shadow } from '@/theme/tokens';

const COUNTDOWN = 5;

/** Best-effort current position for the alert; never blocks the SOS for long. */
async function quickFix(): Promise<{ lat: number; lng: number; accuracyM?: number } | null> {
  try {
    const perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted) return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 120_000 });
    const pos =
      last ??
      (await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((r) => setTimeout(() => r(null), 4000)),
      ]));
    return pos ? { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracyM: pos.coords.accuracy ?? undefined } : null;
  } catch {
    return null;
  }
}

/**
 * SOS — independent of wallet/blockchain. LIVE: after the countdown the API alerts your trusted friend
 * (push notification + in-app) with your location; your emergency contact is one tap away by call or SMS.
 */
export function SosScreen() {
  const [phase, setPhase] = React.useState<'idle' | 'counting' | 'sent'>('idle');
  const [left, setLeft] = React.useState(COUNTDOWN);
  const [cancelOpen, setCancelOpen] = React.useState(false);
  const [detailsOpen, setDetailsOpen] = React.useState(false);
  const token = useAuthToken();
  const saved = useEmergencyContacts();
  const send = useSendSos();
  const resolve = useResolveSos();
  const [alertId, setAlertId] = React.useState<string | null>(null);
  const [outcome, setOutcome] = React.useState<string | null>(null);
  const contact = saved.data?.contact ?? null;
  const friend = saved.data?.friend ?? null;

  const fire = React.useCallback(async () => {
    if (!token) {
      setOutcome('Not signed in: no one was alerted. Call your contact or 999 below.');
      return;
    }
    const fix = await quickFix();
    send.mutate(fix ?? {}, {
      onSuccess: (r) => {
        setAlertId(r.id);
        const msg = r.friendsAlerted
          ? r.pushesSent
            ? `Push alert sent to ${friend ? '@' + friend.username : 'your trusted friend'}${fix ? ' with your location' : ''}.`
            : `${friend ? '@' + friend.username : 'Your trusted friend'} was alerted in the app (their phone has no push yet).`
          : 'No trusted friend set, so no one was alerted. Call your contact below.';
        setOutcome(msg);
        localNotice('SOS sent', msg);
      },
      onError: (e) => setOutcome(`Alert failed: ${apiErrorMessage(e)}. Call for help below.`),
    });
  }, [token, send, friend]);

  const pulse = useSharedValue(0);
  React.useEffect(() => {
    pulse.value = withRepeat(withTiming(1, { duration: 1400, easing: Easing.out(Easing.quad) }), -1, false);
  }, [pulse]);
  const r1 = useAnimatedStyle(() => ({ opacity: 0.35 * (1 - pulse.value), transform: [{ scale: 1 + pulse.value * 0.6 }] }));
  const r2 = useAnimatedStyle(() => {
    const t = (pulse.value + 0.5) % 1;
    return { opacity: 0.35 * (1 - t), transform: [{ scale: 1 + t * 0.6 }] };
  });

  const fireRef = React.useRef(fire);
  React.useEffect(() => {
    fireRef.current = fire;
  });
  React.useEffect(() => {
    if (phase !== 'counting' || left <= 0) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    const t = setTimeout(() => {
      if (left > 1) return setLeft(left - 1);
      setLeft(0);
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      setPhase('sent');
      fireRef.current();
    }, 1000);
    return () => clearTimeout(t);
  }, [phase, left]);

  const start = () => {
    setLeft(COUNTDOWN);
    setPhase('counting');
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} className="flex-1 bg-secondary">
      <ScrollView contentContainerStyle={{ paddingTop: 8, paddingBottom: 24, paddingHorizontal: 20 }}>
        <View className="flex-row items-center justify-between">
          <IconButton icon={Cancel01Icon} label="Close" variant="glass" onPress={() => (phase === 'idle' ? router.back() : setCancelOpen(true))} />
          <IconButton icon={Settings02Icon} label="Emergency contacts" variant="glass" onPress={() => router.push('/settings/emergency-contacts')} />
        </View>

        <Text variant="h1" tone="inverse" className="mt-6 text-center">
          {phase === 'sent' ? 'Help is on the way' : phase === 'counting' ? 'Sending alert…' : 'Emergency SOS'}
        </Text>
        <Text variant="body" className="mt-2 text-center text-slate-foreground">
          {phase === 'sent'
            ? send.isPending
              ? 'Sending your alert…'
              : (outcome ?? 'Alert sent.')
            : phase === 'counting'
              ? 'Your trusted contacts will be alerted with your live location.'
              : 'Press and hold to alert your trusted contacts with your live location.'}
        </Text>

        <View className="my-10 items-center justify-center" style={{ height: 240 }}>
          <Animated.View style={[{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: colors.destructive }, r1]} />
          <Animated.View style={[{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: colors.destructive }, r2]} />
          <Pressable
            onLongPress={phase === 'idle' ? start : undefined}
            delayLongPress={600}
            onPress={phase === 'idle' ? () => Haptics.selectionAsync().catch(() => {}) : undefined}
            accessibilityRole="button"
            accessibilityLabel="Hold to send SOS alert"
            className="items-center justify-center rounded-full border-[6px] border-white/20 bg-destructive"
            style={[{ width: 200, height: 200 }, shadow.lg]}
          >
            {phase === 'counting' ? (
              <Text className="font-lato-black text-white" style={{ fontSize: 72, lineHeight: 80 }}>
                {left}
              </Text>
            ) : phase === 'sent' ? (
              <Icon icon={CheckmarkCircle02Icon} size={72} color="white" strokeWidth={1.6} />
            ) : (
              <>
                <Icon icon={Alert02Icon} size={48} color="white" strokeWidth={1.8} />
                <Text variant="h2" tone="inverse" className="mt-1">
                  HOLD
                </Text>
              </>
            )}
          </Pressable>
        </View>

        {phase !== 'idle' ? <Button label="Cancel SOS" variant="glass" size="lg" fullWidth onPress={() => setCancelOpen(true)} /> : null}

        <Text variant="label" className="mb-3 mt-8 text-slate-foreground">
          TRUSTED CONTACTS
        </Text>
        <View className="gap-2">
          {friend ? (
            <View className="flex-row items-center gap-3 rounded-card bg-slate p-3">
              <Avatar name={friend.displayName ?? friend.username} size={40} />
              <View className="flex-1">
                <Text variant="bodyStrong" tone="inverse">
                  {friend.displayName ?? friend.username}
                </Text>
                <Text variant="caption" className="text-slate-foreground">
                  {phase === 'sent' && alertId ? 'Alerted with a push notification' : `@${friend.username} · gets a push alert`}
                </Text>
              </View>
            </View>
          ) : null}
          {contact ? (
            <View className="flex-row items-center gap-3 rounded-card bg-slate p-3">
              <Avatar name={contact.name} size={40} />
              <View className="flex-1">
                <Text variant="bodyStrong" tone="inverse">
                  {contact.name}
                </Text>
                <Text variant="caption" className="text-slate-foreground">
                  {contact.relation ? `${contact.relation} · ` : ''}
                  {contact.phone}
                </Text>
              </View>
              <IconButton icon={Message01Icon} label={`Text ${contact.name}`} variant="glass" size="iconSm" onPress={() => Linking.openURL(`sms:${contact.phone}?body=${encodeURIComponent('SOS: I need help. Sent from SideQuest.')}`)} />
              <IconButton icon={Call02Icon} label={`Call ${contact.name}`} variant="primary" size="iconSm" onPress={() => Linking.openURL(`tel:${contact.phone}`)} />
            </View>
          ) : null}
          {!friend || !contact ? (
            <Pressable onPress={() => router.push('/settings/emergency-contacts')} accessibilityRole="button" className="rounded-card border border-dashed border-white/30 p-3 active:opacity-70">
              <Text variant="bodyStrong" tone="inverse">
                {token ? 'Add your emergency contacts' : 'Sign in to add emergency contacts'}
              </Text>
              <Text variant="caption" className="text-slate-foreground">
                1 contact you can call, 1 friend who gets a push alert.
              </Text>
            </Pressable>
          ) : null}
        </View>

        <View className="mt-4 flex-row gap-3">
          <Button label="Call 999" leftIcon={Call02Icon} variant="destructive" className="flex-1 rounded-full" onPress={() => Linking.openURL('tel:999')} />
          <Button label="My details" leftIcon={Location01Icon} variant="glass" className="flex-1 rounded-full" onPress={() => setDetailsOpen(true)} />
        </View>
      </ScrollView>

      <AlertDialog
        open={cancelOpen}
        onOpenChange={setCancelOpen}
        title={phase === 'sent' ? 'Mark yourself safe?' : 'Cancel SOS?'}
        description={phase === 'sent' ? 'Your trusted friend will be told you’re safe.' : 'No alert will be sent.'}
        footer={
          <>
            <Button
              label={phase === 'sent' ? 'I’m safe' : 'Yes, cancel'}
              size="lg"
              fullWidth
              onPress={() => {
                setCancelOpen(false);
                if (phase === 'sent' && alertId) resolve.mutate(alertId);
                setPhase('idle');
                router.back();
              }}
            />
            <Button label="Keep SOS active" variant="ghost" fullWidth onPress={() => setCancelOpen(false)} />
          </>
        }
      />

      <Sheet open={detailsOpen} onOpenChange={setDetailsOpen} snapPoints={[420]} title="Shared with responders">
        <View className="gap-3 px-5">
          <SimulatedTag />
          {[
            { icon: Location01Icon, k: 'Last location', v: 'Karura Forest, Nairobi · ±12 m' },
            { icon: Clock01Icon, k: 'Check-in timer', v: 'Next check-in due in 42 min' },
            { icon: Alert02Icon, k: 'Medical note', v: 'Asthma · carries inhaler' },
          ].map((r) => (
            <View key={r.k} className="flex-row items-center gap-3 rounded-input bg-muted p-3">
              <Icon icon={r.icon} />
              <View className="flex-1">
                <Text variant="caption" tone="muted">
                  {r.k}
                </Text>
                <Text variant="bodyStrong">{r.v}</Text>
              </View>
            </View>
          ))}
        </View>
      </Sheet>
    </SafeAreaView>
  );
}
