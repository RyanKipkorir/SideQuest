/**
 * Daily step totals for the last N days, oldest first, ending today. Signed in, the account's saved
 * days (GET /v1/me/steps) are merged with this phone's record, taking the higher total for each day.
 */
import { useQuery } from '@tanstack/react-query';
import * as React from 'react';
import { api } from '@/services/api';
import { stepHistorySnapshot, subscribeStepHistory } from '@/services/step-history';
import { useAuthToken } from './use-server-profile';
import { dayKey } from './use-step-counter';

export type StepDay = { day: string; steps: number };

export function useStepHistory(days = 7) {
  const token = useAuthToken();
  const local = React.useSyncExternalStore(subscribeStepHistory, stepHistorySnapshot);
  const [today] = React.useState(() => dayKey());
  const server = useQuery({
    queryKey: ['my-steps', token, days],
    enabled: !!token,
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await api.GET('/v1/me/steps', { params: { query: { days: String(days) } } });
      return data ?? [];
    },
  });

  return React.useMemo(() => {
    const byDay: Record<string, number> = { ...(local ?? {}) };
    for (const d of server.data ?? []) byDay[d.day] = Math.max(byDay[d.day] ?? 0, d.steps);
    const out: StepDay[] = [];
    const noon = new Date(`${today}T12:00:00`);
    for (let i = days - 1; i >= 0; i--) {
      const day = dayKey(new Date(noon.getFullYear(), noon.getMonth(), noon.getDate() - i, 12));
      out.push({ day, steps: byDay[day] ?? 0 });
    }
    return { days: out, hasData: out.some((d) => d.steps > 0), loading: local === undefined };
  }, [local, server.data, days, today]);
}
