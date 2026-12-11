/**
 * The player's daily step goal. Signed in, it lives on their account (PATCH /v1/me) so it follows them to
 * a new phone; this phone keeps a copy so the goal shows straight away and in demo mode.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { STEP_GOAL_DEFAULT, STEP_GOAL_MAX, STEP_GOAL_MIN } from '@sidequest/shared';
import * as React from 'react';
import { useUpdateProfile } from './use-social';
import { useServerProfile } from './use-server-profile';

const KEY = 'sidequest.stepGoal';
const listeners = new Set<() => void>();
let local: number | null | undefined;
AsyncStorage.getItem(KEY)
  .then((v) => setLocal(v ? Number(v) : null))
  .catch(() => setLocal(null));

function setLocal(v: number | null) {
  local = v != null && Number.isFinite(v) ? v : null;
  listeners.forEach((l) => l());
}

export const STEP_GOAL_PRESETS = [5000, 8000, 10000, 12000, 15000] as const;

export function clampStepGoal(n: number) {
  return Math.min(STEP_GOAL_MAX, Math.max(STEP_GOAL_MIN, Math.round(n / 100) * 100));
}

export function useStepGoal() {
  const server = useServerProfile();
  const update = useUpdateProfile();
  const mine = React.useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => local,
  );
  const fromServer = server.status === 'synced' ? server.data?.stepGoal : undefined;
  const goal = fromServer ?? mine ?? STEP_GOAL_DEFAULT;

  // Keep this phone's copy in step with the account.
  React.useEffect(() => {
    if (fromServer != null && fromServer !== local) {
      setLocal(fromServer);
      AsyncStorage.setItem(KEY, String(fromServer)).catch(() => {});
    }
  }, [fromServer]);

  const setGoal = React.useCallback(
    async (n: number) => {
      const value = clampStepGoal(n);
      setLocal(value);
      await AsyncStorage.setItem(KEY, String(value));
      if (server.status !== 'synced' || !server.data) return;
      await update.mutateAsync({ version: server.data.version, stepGoal: value }).catch(async () => {
        // Stale version: reload once and retry.
        const fresh = await server.refetch();
        if (fresh.data) await update.mutateAsync({ version: fresh.data.version, stepGoal: value });
      });
    },
    [server, update],
  );

  return { goal, setGoal, saving: update.isPending };
}
