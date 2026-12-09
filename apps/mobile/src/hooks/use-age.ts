import AsyncStorage from '@react-native-async-storage/async-storage';
import { ageBand, ageOn, questsForAge, type AgeQuestInput } from '@sidequest/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { useServerProfile } from '@/hooks/use-server-profile';
import { ApiError } from '@/hooks/use-social';
import { api } from '@/services/api';
import type { Quest } from '@/services/types';

const LOCAL_KEY = 'sq.birth-date.v1';

/** Signed out (demo): the birth date is kept on this phone only. */
let localBirthDate: string | null | undefined;
const listeners = new Set<() => void>();
function setLocal(v: string | null) {
  localBirthDate = v;
  listeners.forEach((l) => l());
}
AsyncStorage.getItem(LOCAL_KEY)
  .then((v) => setLocal(v))
  .catch(() => setLocal(null));

/**
 * The player's age. LIVE from the server when signed in (set once, used to choose quests);
 * otherwise from this phone. Other players never see it.
 */
export function usePlayerAge() {
  const server = useServerProfile();
  const local = React.useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => localBirthDate,
  );
  const birthDate = server.status === 'synced' ? (server.data?.birthDate ?? null) : (local ?? null);
  const age = birthDate ? ageOn(birthDate) : null;
  return {
    birthDate,
    age,
    band: age == null ? null : ageBand(age),
    /** Signed in and set on the server: cannot be changed from the app. */
    locked: server.status === 'synced' && !!server.data?.birthDate,
    ready: server.status !== 'loading' && local !== undefined,
  };
}

export function useSetBirthDate() {
  const qc = useQueryClient();
  const server = useServerProfile();
  return useMutation({
    mutationFn: async (birthDate: string) => {
      await AsyncStorage.setItem(LOCAL_KEY, birthDate);
      setLocal(birthDate);
      if (server.status !== 'synced') return;
      const { data, error, response } = await api.PUT('/v1/me/birth-date', { body: { birthDate } });
      if (!response.ok) throw new ApiError(response.status, error);
      qc.setQueriesData({ queryKey: ['me'] }, data);
    },
  });
}

/** Quest fields the age rules read. */
export function toAgeInput(q: Quest): AgeQuestInput {
  return {
    difficulty: q.difficulty,
    category: q.category,
    visibility: q.visibility,
    entryFeeUsdc: q.entryFeeUsdc,
    rewardPoolUsdc: q.rewardPoolUsdc,
    durationMin: q.durationMin,
    distanceKm: q.distanceKm,
    startHour: q.startsAt ? new Date(q.startsAt).getHours() : undefined,
    minAge: q.minAge,
    isEpic: q.isEpic,
  };
}

/** Quests this player may join, best match for their age first. Hidden ones are counted. */
export function useQuestsForAge(quests: Quest[]) {
  const { age } = usePlayerAge();
  return React.useMemo(() => {
    const ranked = questsForAge(quests.map((q) => ({ ...toAgeInput(q), quest: q })), age);
    return { quests: ranked.map((r) => ({ ...r.quest, ageNote: r.ageFit.reasons[0] })), hidden: quests.length - ranked.length, age };
  }, [quests, age]);
}
