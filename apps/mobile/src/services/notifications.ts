/**
 * LIVE push notifications (expo-notifications). Android needs a notification channel before it will
 * ask for permission or hand out a push token. SOS alerts use their own high-importance channel.
 * Remote push on Android also needs FCM credentials on the EAS project (google-services.json +
 * FCM V1 key); without them getExpoPushTokenAsync fails and SOS still reaches friends in-app.
 */
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { SOS_CHANNEL_ID } from '@sidequest/shared';

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldPlaySound: true, shouldSetBadge: false, shouldShowBanner: true, shouldShowList: true }),
});

export async function ensureChannels() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', { name: 'General', importance: AndroidImportance.DEFAULT });
  await Notifications.setNotificationChannelAsync(SOS_CHANNEL_ID, {
    name: 'SOS alerts from friends',
    description: 'When a friend who trusts you presses SOS',
    importance: AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500, 250, 500],
    lightColor: '#FF3B30',
    bypassDnd: true,
  });
}

export type PushPermission = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function pushPermission(): Promise<PushPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

/** Asks for notification permission (after creating channels). */
export async function requestPushPermission(): Promise<PushPermission> {
  if (Platform.OS === 'web') return 'unsupported';
  await ensureChannels();
  const { status } = await Notifications.requestPermissionsAsync();
  return status;
}

/** This device's Expo push token, or null (emulator, no permission, no FCM credentials). */
export async function expoPushToken(): Promise<string | null> {
  if (Platform.OS === 'web' || !Device.isDevice) return null;
  if ((await pushPermission()) !== 'granted') return null;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return null;
  try {
    return (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  } catch {
    return null;
  }
}

/** A notification on this phone right now (used to confirm an SOS went out). */
export function localNotice(title: string, body: string) {
  if (Platform.OS === 'web') return;
  Notifications.scheduleNotificationAsync({ content: { title, body }, trigger: null }).catch(() => {});
}
