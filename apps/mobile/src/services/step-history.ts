/**
 * This phone's record of daily step totals (last 90 days), kept even when signed out or offline.
 * Signed in, the same totals are also saved to the account (PUT /v1/me/steps/:day), which is the
 * source of truth across phones. Like the server, a day only ever keeps its highest total.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'sidequest.stepHistory';
const KEEP_DAYS = 90;

export type StepHistory = Record<string, number>; // YYYY-MM-DD → steps

let cache: StepHistory | undefined;
const listeners = new Set<() => void>();
const ready = AsyncStorage.getItem(KEY)
  .then((v) => {
    cache = v ? (JSON.parse(v) as StepHistory) : {};
  })
  .catch(() => {
    cache = {};
  })
  .finally(() => listeners.forEach((l) => l()));

export function subscribeStepHistory(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function stepHistorySnapshot() {
  return cache;
}

let writeTimer: ReturnType<typeof setTimeout> | undefined;

/** Records a day's total if it is higher than what this phone already has. */
export async function recordDaySteps(day: string, steps: number) {
  await ready;
  const h = cache ?? {};
  if (!(steps > (h[day] ?? -1))) return;
  const next: StepHistory = { ...h, [day]: steps };
  const days = Object.keys(next).sort();
  for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete next[d];
  cache = next;
  listeners.forEach((l) => l());
  clearTimeout(writeTimer);
  writeTimer = setTimeout(() => {
    AsyncStorage.setItem(KEY, JSON.stringify(cache)).catch(() => {});
  }, 2000);
}
