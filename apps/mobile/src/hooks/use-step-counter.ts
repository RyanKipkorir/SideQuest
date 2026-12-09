import * as React from 'react';
import { AppState, Linking, Platform } from 'react-native';
import { Pedometer } from 'expo-sensors';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StepFusion, type FusionDay } from '@/services/step-fusion';
import {
  connectHealthConnect,
  healthConnectStatus,
  healthConnectStepsToday,
  type HealthConnectStatus,
} from '@/services/health-connect';
import type { StepSource } from '@sidequest/shared';
import { STEP_STORAGE_PREFIX as STORAGE_PREFIX } from '@/services/background-steps';

/**
 * LIVE step count for today from the device pedometer (expo-sensors), checked against GPS.
 *
 * iOS:     Core Motion keeps history, so today's total comes from getStepCountAsync(midnight → now)
 *          and live updates are added on top.
 * Android: there is no history query; watchStepCount reports steps since the subscription
 *          started. We keep a per-day running total in AsyncStorage so the count survives restarts.
 *          With Health Connect connected, its all-day total (which includes steps taken while the
 *          app was closed) is used when it is higher, read on open and every minute.
 * Web / no sensor / permission denied: status says so and `steps` is null — the UI falls back to demo data.
 *
 * While the app is open, each minute of pedometer counting is checked against GPS distance
 * (StepFusion): vehicle rides are removed, missed walking is added, shaking is capped.
 * `steps` is the fused total; `rawSteps` is what the pedometer alone said.
 */
export type StepCounterStatus = 'checking' | 'live' | 'denied' | 'unavailable';


export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

async function todayBaseline(): Promise<number> {
  if (Platform.OS === 'ios') {
    const { steps } = await Pedometer.getStepCountAsync(startOfToday(), new Date());
    return steps;
  }
  const stored = await AsyncStorage.getItem(STORAGE_PREFIX + dayKey());
  return stored ? Number(stored) || 0 : 0;
}

export function useStepCounter() {
  const [status, setStatus] = React.useState<StepCounterStatus>(() => (Platform.OS === 'web' ? 'unavailable' : 'checking'));
  const [rawSteps, setRawSteps] = React.useState<number | null>(null);
  const [fusion, setFusion] = React.useState<FusionDay | null>(null);
  const [attempt, setAttempt] = React.useState(0);
  // Denied with "don't ask again": only Settings can turn it on.
  const [blocked, setBlocked] = React.useState(false);

  React.useEffect(() => {
    if (Platform.OS === 'web') return;

    let cancelled = false;
    let sub: { remove: () => void } | undefined;
    let fuser: StepFusion | undefined;
    let lastSaved = 0;
    let current: { day: string; total: number } | undefined;
    const persist = () => {
      if (Platform.OS === 'android' && current) AsyncStorage.setItem(STORAGE_PREFIX + current.day, String(current.total)).catch(() => {});
    };

    // `ask`: may show the system prompt. Never on resume: the prompt itself pauses and resumes the app,
    // so asking from the AppState handler loops forever when the permission is denied (that froze Android).
    const start = async (ask: boolean) => {
      persist();
      sub?.remove();
      sub = undefined;
      fuser?.stop();
      fuser = undefined;

      const available = await Pedometer.isAvailableAsync().catch(() => false);
      if (cancelled) return;
      if (!available) return setStatus('unavailable');

      let perm = await Pedometer.getPermissionsAsync().catch(() => null);
      if (cancelled) return;
      if (!perm?.granted && ask && perm?.canAskAgain !== false) {
        perm = await Pedometer.requestPermissionsAsync().catch(() => null);
        if (cancelled) return;
      }
      if (!perm?.granted) {
        setBlocked(perm?.canAskAgain === false);
        return setStatus('denied');
      }
      setBlocked(false);

      let day = dayKey();
      let base = await todayBaseline().catch(() => 0);
      if (cancelled) return;
      setRawSteps(base);
      setStatus('live');

      fuser = new StepFusion(day, (s) => !cancelled && setFusion(s));
      await fuser.start();
      if (cancelled) return fuser.stop();

      let lastSince = 0;
      sub = Pedometer.watchStepCount(({ steps: sinceSubscribe }) => {
        fuser?.addSteps(sinceSubscribe - lastSince);
        lastSince = sinceSubscribe;
        // Midnight rollover: today restarts from zero at the current subscription offset.
        const now = dayKey();
        if (now !== day) {
          day = now;
          base = -sinceSubscribe;
          lastSaved = 0;
          fuser?.rollover(now);
        }
        const total = Math.max(0, base + sinceSubscribe);
        setRawSteps(total);
        current = { day, total };
        if (Platform.OS === 'android' && total - lastSaved >= 10) {
          lastSaved = total;
          AsyncStorage.setItem(STORAGE_PREFIX + day, String(total)).catch(() => {});
        }
      });
    };

    // First mount asks once; "Allow step tracking" (retry) asks again.
    start(true);

    // Re-sync when the app returns to the foreground (iOS picks up steps taken in the background).
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') start(false);
      else {
        persist();
        fuser?.stop(); // GPS only while the app is open
        fuser = undefined;
      }
    });

    return () => {
      cancelled = true;
      persist();
      sub?.remove();
      fuser?.stop();
      appState.remove();
    };
  }, [attempt]);

  // Health Connect (Android): read on open, every minute while open, and after connecting.
  const [health, setHealth] = React.useState<HealthConnectStatus>('unsupported');
  const [healthSteps, setHealthSteps] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (Platform.OS !== 'android') return;
    let cancelled = false;
    const read = async () => {
      const st = await healthConnectStatus();
      if (cancelled) return;
      setHealth(st);
      const n = st === 'connected' ? await healthConnectStepsToday() : null;
      if (!cancelled) setHealthSteps(n);
    };
    read();
    const timer = setInterval(read, 60_000);
    const appState = AppState.addEventListener('change', (s) => s === 'active' && read());
    return () => {
      cancelled = true;
      clearInterval(timer);
      appState.remove();
    };
  }, [attempt]);

  const adjust = fusion?.adjust ?? 0;
  const pedometer = rawSteps == null ? null : Math.max(0, rawSteps + adjust);
  // GPS corrections (vehicle rides removed) apply to either count: both come from the same phone sensor.
  const fromHealth = healthSteps == null ? null : Math.max(0, healthSteps + adjust);
  const useHealth = fromHealth != null && (pedometer == null || fromHealth > pedometer);
  const steps = useHealth ? fromHealth : pedometer;
  const source: StepSource = useHealth ? 'health_connect' : fusion && fusion.windows > 0 ? 'fused' : 'pedometer';
  return {
    status: useHealth && status !== 'live' ? ('live' as const) : status,
    steps,
    rawSteps,
    fusion,
    source,
    health,
    connectHealth: async () => {
      const st = await connectHealthConnect();
      setHealth(st);
      if (st === 'connected') setAttempt((n) => n + 1);
    },
    blocked,
    retry: () => (blocked ? Linking.openSettings().catch(() => {}) : setAttempt((n) => n + 1)),
  };
}
