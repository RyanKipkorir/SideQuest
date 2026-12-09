/** LIVE: emergency contacts, SOS alerts, notifications and push-token registration (SideQuest API). */
import * as React from 'react';
import { Platform } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { components } from '@sidequest/shared/api';
import type { EmergencyContactsInput, SosAlertInput } from '@sidequest/shared';
import { api } from '@/services/api';
import { ensureChannels, expoPushToken } from '@/services/notifications';
import { useAuthToken } from './use-server-profile';
import { unwrap } from './use-social';

export type EmergencyContacts = components['schemas']['EmergencyContacts'];
export type AppNotification = components['schemas']['NotificationView'];

export function useEmergencyContacts() {
  const token = useAuthToken();
  return useQuery({ queryKey: ['emergency-contacts', token], enabled: !!token, queryFn: () => unwrap(api.GET('/v1/me/emergency-contacts')) });
}

export function useSaveEmergencyContacts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: EmergencyContactsInput) => unwrap(api.PUT('/v1/me/emergency-contacts', { body })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['emergency-contacts'] }),
  });
}

export function useSendSos() {
  return useMutation({ mutationFn: (body: SosAlertInput) => unwrap(api.POST('/v1/sos', { body })) });
}

export function useResolveSos() {
  return useMutation({ mutationFn: (id: string) => unwrap(api.POST('/v1/sos/{id}/resolve', { params: { path: { id } } })) });
}

export function useNotifications() {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['notifications', token],
    enabled: !!token,
    refetchInterval: 30_000,
    queryFn: () => unwrap(api.GET('/v1/me/notifications')),
  });
}

export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(api.POST('/v1/me/notifications/read')),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

/**
 * Mounted once at the root: creates the Android channels, registers this phone's push token with the
 * API when signed in and permission is granted, and opens the right page when a notification is tapped.
 */
export function PushRegistrar() {
  const token = useAuthToken();
  React.useEffect(() => {
    ensureChannels().catch(() => {});
  }, []);
  React.useEffect(() => {
    if (!token || Platform.OS === 'web') return;
    let stop = false;
    expoPushToken().then((t) => {
      if (!t || stop) return;
      api.POST('/v1/me/push-token', { body: { token: t, platform: Platform.OS === 'ios' ? 'ios' : 'android' } }).catch(() => {});
    });
    return () => {
      stop = true;
    };
  }, [token]);
  React.useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = Notifications.addNotificationResponseReceivedListener(() => router.push('/notifications'));
    return () => sub.remove();
  }, []);
  return null;
}
