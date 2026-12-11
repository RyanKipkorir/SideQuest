/**
 * LIVE: saves today's step total to the SideQuest API (PUT /v1/me/steps/:day) for signed-in players.
 * Sends after every 50 new steps (at most once a minute) and when the app goes to the background.
 * The server keeps the highest believable total for the day and decides how far to trust it.
 */
import * as React from 'react';
import { AppState } from 'react-native';
import { api } from '@/services/api';
import type { FusionDay } from '@/services/step-fusion';
import { recordDaySteps } from '@/services/step-history';
import type { StepSource } from '@sidequest/shared';
import { dayKey } from './use-step-counter';
import { useAuthToken } from './use-server-profile';

const MIN_STEP_DELTA = 50;
const MIN_INTERVAL_MS = 60_000;

export type StepSyncState = 'idle' | 'saved' | 'error';

export function useStepSync(steps: number | null, fusion: FusionDay | null, source: StepSource = 'pedometer') {
  const token = useAuthToken();
  const [state, setState] = React.useState<StepSyncState>('idle');
  const last = React.useRef({ day: '', steps: -1, at: 0 });
  const latest = React.useRef({ steps, fusion, source });
  React.useEffect(() => {
    latest.current = { steps, fusion, source };
  });

  const send = React.useCallback(
    async (force = false) => {
      const { steps: s, fusion: f, source: src } = latest.current;
      if (!token || s == null) return;
      const day = dayKey();
      const prev = last.current;
      const changed = prev.day !== day || s - prev.steps >= MIN_STEP_DELTA || (force && s !== prev.steps);
      if (!changed || (!force && Date.now() - prev.at < MIN_INTERVAL_MS && prev.day === day)) return;
      last.current = { day, steps: s, at: Date.now() };
      const fused = !!f && f.windows > 0;
      const { response } = await api
        .PUT('/v1/me/steps/{day}', {
          params: { path: { day } },
          body: {
            steps: s,
            source: src === 'health_connect' ? src : fused ? 'fused' : 'pedometer',
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            ...(fused ? { gpsDistanceM: Math.round(f.gpsDistanceM), gpsEstimatedSteps: f.gpsEstimatedSteps, vehicleStepsDropped: f.vehicleStepsDropped } : {}),
          },
        })
        .catch(() => ({ response: undefined }));
      setState(response?.ok ? 'saved' : 'error');
      if (!response?.ok) last.current = prev; // try again next time
    },
    [token],
  );

  React.useEffect(() => {
    // This phone keeps every day's total too, signed in or not.
    if (steps != null && steps > 0) recordDaySteps(dayKey(), steps).catch(() => {});
    send();
  }, [steps, send]);

  React.useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') send(true);
    });
    return () => sub.remove();
  }, [send]);

  return token ? state : 'idle';
}
