import { useQuery } from '@tanstack/react-query';
import { DEMO_EXPERIENCE, judgeExperience, type ExperienceVerdict, type StepDayActivity } from '@sidequest/shared';
import { api } from '@/services/api';
import { useAuthToken } from './use-server-profile';

/**
 * The experience judge's verdict for the signed-in player.
 * Walking and streak lines use the LIVE daily step totals saved to the server (last 90 days), with
 * the server's trust verdict per day. Quests, checkpoints and business visits are SIMULATED demo
 * activity until those APIs exist.
 */
export function useExperience(): { verdict: ExperienceVerdict; stepsLive: boolean; loading: boolean } {
  const token = useAuthToken();
  const steps = useQuery({
    queryKey: ['me', 'steps', 90, token],
    enabled: !!token,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const { data, error } = await api.GET('/v1/me/steps', { params: { query: { days: '90' } } });
      if (error || !data) throw new Error('Could not load your step history');
      return data;
    },
  });
  const stepDays: StepDayActivity[] = (steps.data ?? []).map((d) => ({ day: d.day, steps: d.steps, confidence: d.confidence }));
  return {
    verdict: judgeExperience({ stepDays, ...DEMO_EXPERIENCE }),
    stepsLive: !!steps.data,
    loading: steps.isLoading && !!token,
  };
}
