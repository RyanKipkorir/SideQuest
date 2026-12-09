import * as React from 'react';
import { Linking } from 'react-native';
import * as Location from 'expo-location';
import type { LatLng } from '@/services/types';

export type LocationAccess = 'unknown' | 'granted' | 'denied' | 'blocked';

/**
 * Foreground location permission + the device's last position.
 * `blocked` means Android/iOS will no longer show the prompt; only Settings can grant it.
 */
export function useLocationAccess({ watch = false }: { watch?: boolean } = {}) {
  const [permission, requestPermission] = Location.useForegroundPermissions();
  const [position, setPosition] = React.useState<LatLng>();
  const [locating, setLocating] = React.useState(false);

  const access: LocationAccess = !permission
    ? 'unknown'
    : permission.granted
      ? 'granted'
      : permission.canAskAgain
        ? permission.status === 'undetermined'
          ? 'unknown'
          : 'denied'
        : 'blocked';

  const refresh = React.useCallback(async () => {
    setLocating(true);
    try {
      const last = await Location.getLastKnownPositionAsync();
      if (last) setPosition({ latitude: last.coords.latitude, longitude: last.coords.longitude });
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const here = { latitude: pos.coords.latitude, longitude: pos.coords.longitude };
      setPosition(here);
      return here;
    } catch {
      return undefined; // GPS off or no fix yet — keep the last known position
    } finally {
      setLocating(false);
    }
  }, []);

  // Once granted, read a position (and optionally keep following it).
  React.useEffect(() => {
    if (access !== 'granted') return;
    let sub: Location.LocationSubscription | undefined;
    let cancelled = false;
    const apply = (pos: Location.LocationObject | null) => {
      if (pos && !cancelled) setPosition({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
    };
    Location.getLastKnownPositionAsync().then(apply).catch(() => {});
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then(apply).catch(() => {});
    if (watch) {
      Location.watchPositionAsync({ accuracy: Location.Accuracy.Balanced, distanceInterval: 25 }, (pos) => {
        if (!cancelled) setPosition({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      })
        .then((s) => (cancelled ? s.remove() : (sub = s)))
        .catch(() => {});
    }
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, [access, watch]);

  /** Shows the system prompt, or opens Settings when the prompt is blocked. */
  const request = React.useCallback(async () => {
    if (access === 'blocked') {
      await Linking.openSettings();
      return false;
    }
    const res = await requestPermission();
    return res.granted;
  }, [access, requestPermission]);

  return { access, position, locating, request, refresh };
}
