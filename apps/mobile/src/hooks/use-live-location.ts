import { LIVE_POSITION_MIN_INTERVAL_S, type ShareDuration } from '@sidequest/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Location from 'expo-location';
import * as React from 'react';
import { AppState } from 'react-native';
import { useAuthToken } from '@/hooks/use-server-profile';
import { ApiError } from '@/hooks/use-social';
import { api } from '@/services/api';

async function unwrap<T>(p: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await p;
  if (!response.ok) throw new ApiError(response.status, error);
  return data as T;
}

/**
 * LIVE: who you are sharing your location with, and until when. Opt-in, time-limited, stoppable.
 * Positions are sent only while the app is open (foreground location); the server keeps the latest
 * one only and deletes it when the last share stops.
 */
export function useMyLocationShares() {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['location-shares', token],
    enabled: !!token,
    refetchInterval: 60_000,
    queryFn: () => unwrap(api.GET('/v1/me/location/shares')),
  });
}

export function useStartLocationShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { friendIds?: string[]; allFriends?: boolean; minutes: ShareDuration }) =>
      unwrap(api.POST('/v1/me/location/shares', { body })),
    onSuccess: (shares) => qc.setQueriesData({ queryKey: ['location-shares'] }, shares),
  });
}

export function useStopLocationShare() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (viewerId?: string) => {
      const { response, error } = viewerId
        ? await api.DELETE('/v1/me/location/shares/{viewerId}', { params: { path: { viewerId } } })
        : await api.DELETE('/v1/me/location/shares');
      if (!response.ok) throw new ApiError(response.status, error);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['location-shares'] }),
  });
}

/** LIVE: friends sharing with you right now (fresh fixes only). Polls every 20 s while open. */
export function useFriendLocations(enabled = true) {
  const token = useAuthToken();
  return useQuery({
    queryKey: ['friend-locations', token],
    enabled: !!token && enabled,
    refetchInterval: 20_000,
    queryFn: () => unwrap(api.GET('/v1/friends/locations')),
  });
}

/**
 * Sends this phone's position while at least one share is live and the app is in the foreground.
 * At most every LIVE_POSITION_MIN_INTERVAL_S seconds, and only after moving 15 m or a minute passing.
 * Mount once (root layout). Renders nothing.
 */
export function LiveLocationSender() {
  const shares = useMyLocationShares();
  const qc = useQueryClient();
  const sharing = (shares.data?.length ?? 0) > 0;
  const [active, setActive] = React.useState(AppState.currentState === 'active');

  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => setActive(s === 'active'));
    return () => sub.remove();
  }, []);

  React.useEffect(() => {
    if (!sharing || !active) return;
    let sub: Location.LocationSubscription | undefined;
    let cancelled = false;
    let lastSent = 0;
    const send = async (pos: Location.LocationObject) => {
      if (Date.now() - lastSent < LIVE_POSITION_MIN_INTERVAL_S * 1000) return;
      lastSent = Date.now();
      const { response } = await api.PUT('/v1/me/location', {
        body: {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracyM: pos.coords.accuracy ?? undefined,
          heading: pos.coords.heading != null && pos.coords.heading >= 0 ? pos.coords.heading : undefined,
          recordedAt: new Date(pos.timestamp).toISOString(),
        },
      });
      // 409: every share ended or was stopped. Refresh so this sender switches off.
      if (response.status === 409) qc.invalidateQueries({ queryKey: ['location-shares'] });
    };
    (async () => {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted || cancelled) return;
      const first = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
      if (first && !cancelled) await send(first).catch(() => {});
      const s = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, distanceInterval: 15, timeInterval: 60_000 },
        (pos) => void send(pos).catch(() => {}),
      );
      if (cancelled) s.remove();
      else sub = s;
    })().catch(() => {});
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [sharing, active, qc]);

  return null;
}
