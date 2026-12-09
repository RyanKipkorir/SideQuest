import type { LatLng, Quest, QuestCategory } from './types';

export type RandomQuestInput = {
  quests: Quest[];
  balanceUsdc: number;
  location: LatLng;
  availableMinutes: number;
  maxDistanceKm: number;
  interests: QuestCategory[];
  includePaid: boolean;
};

export type RandomQuestPick = { quest: Quest; reasons: string[]; kmAway: number };

export function haversineKm(a: LatLng, b: LatLng) {
  const R = 6371;
  const dLat = ((b.latitude - a.latitude) * Math.PI) / 180;
  const dLon = ((b.longitude - a.longitude) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.latitude * Math.PI) / 180) * Math.cos((b.latitude * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

/**
 * Picks a quest the user can actually do right now: affordable, near enough,
 * fits their time, weighted toward their interests. Never joins or pays —
 * the result is only a suggestion the user must confirm.
 */
export function pickRandomQuest(input: RandomQuestInput, exclude?: string): RandomQuestPick | null {
  const eligible = input.quests
    .filter((q) => q.status === 'published' && !q.isEpic && q.id !== exclude)
    .map((q) => ({ q, kmAway: haversineKm(input.location, q.location) }))
    .filter(({ q, kmAway }) => {
      if (q.entryFeeUsdc > input.balanceUsdc) return false;
      if (!input.includePaid && q.entryFeeUsdc > 0) return false;
      if (kmAway > input.maxDistanceKm) return false;
      if (q.durationMin > input.availableMinutes) return false;
      if (q.participantLimit && q.participantCount >= q.participantLimit) return false;
      return true;
    });
  if (!eligible.length) return null;

  const weighted = eligible.map((e) => {
    let w = 1;
    if (input.interests.includes(e.q.category)) w += 2;
    if (e.q.entryFeeUsdc === 0) w += 1;
    w += Math.max(0, 1 - e.kmAway / input.maxDistanceKm);
    return { ...e, w };
  });
  const total = weighted.reduce((s, e) => s + e.w, 0);
  let r = Math.random() * total;
  const chosen = weighted.find((e) => (r -= e.w) <= 0) ?? weighted[0];

  const reasons = [
    chosen.q.entryFeeUsdc === 0 ? 'Free to join' : `Fits your balance · ${chosen.q.entryFeeUsdc} USDC`,
    `${chosen.kmAway.toFixed(1)} km from you`,
    input.interests.includes(chosen.q.category) ? `Matches your love of ${chosen.q.category}` : 'Something new to try',
  ];
  return { quest: chosen.q, reasons, kmAway: chosen.kmAway };
}
