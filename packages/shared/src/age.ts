import { z } from 'zod';

/**
 * Age rules for choosing quests. Defaults, not legal advice: review them before launch.
 *
 * - Players must be at least MIN_PLAYER_AGE to sign up.
 * - Teens (under ADULT_AGE) never see quests that take money (entry fee or USDC prize), Epic quests,
 *   overnight or late-night quests, or public meetups with strangers.
 * - A quest can set its own minimum age; it always wins.
 * - Seniors (SENIOR_AGE and over) are not blocked from anything; hard quests are ranked lower and
 *   carry a "check the intensity" note.
 *
 * The server only ever returns the age and band to the player themselves; other players never see either.
 */
export const MIN_PLAYER_AGE = 13;
export const ADULT_AGE = 18;
export const SENIOR_AGE = 60;
/** Local hour after which a quest counts as late night for teens. */
export const TEEN_CURFEW_HOUR = 21;

export const AGE_BANDS = ['teen', 'adult', 'senior'] as const;
export type AgeBand = (typeof AGE_BANDS)[number];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Whole years between a YYYY-MM-DD birth date and `now` (UTC calendar). */
export function ageOn(birthDate: string, now: Date = new Date()): number {
  const [y, m, d] = birthDate.split('-').map(Number);
  let age = now.getUTCFullYear() - y;
  const month = now.getUTCMonth() + 1;
  if (month < m || (month === m && now.getUTCDate() < d)) age -= 1;
  return age;
}

export function ageBand(age: number): AgeBand {
  if (age < ADULT_AGE) return 'teen';
  if (age >= SENIOR_AGE) return 'senior';
  return 'adult';
}

function isRealDate(s: string) {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Birth date as YYYY-MM-DD: a real date, not in the future, at least MIN_PLAYER_AGE, at most 120. */
export const birthDateSchema = z
  .string()
  .refine(isRealDate, 'Use a real date as YYYY-MM-DD.')
  .refine((s) => ageOn(s) >= 0, 'That date is in the future.')
  .refine((s) => ageOn(s) >= MIN_PLAYER_AGE, `You must be at least ${MIN_PLAYER_AGE} to play SideQuest.`)
  .refine((s) => ageOn(s) <= 120, 'Check the year.');

export const setBirthDateSchema = z.object({ birthDate: birthDateSchema }).strict();
export type SetBirthDateInput = z.infer<typeof setBirthDateSchema>;

/** The parts of a quest the age rules look at. Matches the mobile Quest type's fields. */
export type AgeQuestInput = {
  difficulty: 'easy' | 'moderate' | 'hard' | 'epic';
  category: string;
  visibility?: 'personal' | 'private' | 'public';
  entryFeeUsdc: number;
  rewardPoolUsdc: number;
  durationMin: number;
  distanceKm?: number;
  /** Local start hour (0–23), when the quest has a fixed start. */
  startHour?: number;
  minAge?: number;
  isEpic?: boolean;
};

export type AgeFit = {
  allowed: boolean;
  /** Why it is hidden, or what to keep in mind. Short, shown in the app. */
  reasons: string[];
  /** Higher is a better match; use it to sort. Only meaningful when allowed. */
  score: number;
};

const OVERNIGHT_CATEGORIES = new Set(['camping']);
const DIFFICULTY_RANK = { easy: 0, moderate: 1, hard: 2, epic: 3 } as const;

/** Judges one quest for a player's age. `age` null (not given yet) allows everything except quest minimums. */
export function questAgeFit(quest: AgeQuestInput, age: number | null): AgeFit {
  const reasons: string[] = [];
  if (age == null) {
    if (quest.minAge && quest.minAge > MIN_PLAYER_AGE) return { allowed: false, reasons: [`Add your age to see ${quest.minAge}+ quests.`], score: 0 };
    return { allowed: true, reasons: [], score: 50 };
  }
  if (quest.minAge && age < quest.minAge) return { allowed: false, reasons: [`For ages ${quest.minAge}+.`], score: 0 };

  const band = ageBand(age);
  const rank = DIFFICULTY_RANK[quest.difficulty];
  if (band === 'teen') {
    if (quest.entryFeeUsdc > 0 || quest.rewardPoolUsdc > 0) reasons.push('Quests with money are for 18+.');
    if (quest.isEpic || quest.difficulty === 'epic') reasons.push('Epic quests are for 18+.');
    if (OVERNIGHT_CATEGORIES.has(quest.category)) reasons.push('Overnight quests are for 18+.');
    if (quest.startHour != null && (quest.startHour >= TEEN_CURFEW_HOUR || quest.startHour < 6)) reasons.push('Late-night quests are for 18+.');
    if (quest.category === 'social' && quest.visibility === 'public') reasons.push('Public meetups are for 18+.');
    if (reasons.length) return { allowed: false, reasons, score: 0 };
  }

  let score = 60;
  if (band === 'teen') score += rank <= 1 ? 20 : -10;
  if (band === 'adult') score += rank === 1 || rank === 2 ? 15 : 5;
  if (band === 'senior') {
    score += rank === 0 ? 25 : rank === 1 ? 10 : -25;
    if (rank >= 2) reasons.push('Check the intensity before you join.');
    if ((quest.distanceKm ?? 0) > 10 || quest.durationMin > 240) {
      score -= 10;
      reasons.push('Long route.');
    }
  }
  return { allowed: true, reasons, score: Math.max(1, Math.min(100, score)) };
}

/** Keeps the quests the player may join, best match first. Stable for equal scores. */
export function questsForAge<Q extends AgeQuestInput>(quests: Q[], age: number | null): (Q & { ageFit: AgeFit })[] {
  return quests
    .map((q, i) => ({ q, i, fit: questAgeFit(q, age) }))
    .filter((x) => x.fit.allowed)
    .sort((a, b) => b.fit.score - a.fit.score || a.i - b.i)
    .map((x) => ({ ...x.q, ageFit: x.fit }));
}
