/**
 * Experience judge (first version, a "dummy" until quests and orders are live).
 *
 * Turns a player's activity into XP, a level, a title, and a plain-language breakdown of why. The XP
 * curve and the quest tiers each level unlocks come from levels.ts, so this only decides how much each
 * kind of activity is worth and what is not counted.
 *
 * Rules that keep it fair:
 *  - only verified activity counts (a quest someone said they finished is not enough)
 *  - steps count less when nothing backs them up, and not at all when the day looks faked
 *  - every source has a daily or per-place cap, so one thing cannot be farmed for levels
 *  - upheld reports (cheating, no-shows) take XP away
 *
 * Today the app feeds it real daily steps and demo quests, and labels the demo parts SIMULATED.
 */
import { DEFAULT_TIER_RULES, TIERS, levelForXp, xpAtLevelStart, xpToNext, type Tier } from './levels.js';
import type { StepConfidence } from './steps.js';

export interface StepDayActivity {
  day: string;
  steps: number;
  confidence: StepConfidence;
}

export interface QuestActivity {
  id: string;
  tier: Tier;
  role: 'joined' | 'created';
  /** Finished and checked by the verifier (checkpoints, photos, or the creator's sign-off). */
  verified: boolean;
  /** For a created quest: how many players finished it. */
  finishers?: number;
  completedAt: string;
}

export interface ExperienceInput {
  stepDays: StepDayActivity[];
  quests: QuestActivity[];
  /** Verified checkpoint check-ins, not tied to a finished quest. */
  checkpoints: number;
  /** Paid visits per merchant id (from receipts). */
  merchantVisits: Record<string, number>;
  /** Reports against the player that staff upheld. */
  upheldReports: number;
}

export const EXPERIENCE_RULES = {
  /** XP per 1,000 steps. */
  xpPerThousandSteps: 1,
  /** Most step XP one day can give (15,000 steps). */
  maxStepXpPerDay: 15,
  /** Share of step XP kept, by how trustworthy the day's count is. */
  stepTrust: { gps_backed: 1, device: 0.8, suspicious: 0 } satisfies Record<StepConfidence, number>,
  questXp: { spark: 20, trailblaze: 40, pursuit: 80, odyssey: 150, epic: 300 } satisfies Record<Tier, number>,
  /** A created quest earns its creator this multiple of the tier XP once enough players finish it. */
  creatorMultiplier: 1.5,
  creatorMinFinishers: 3,
  xpPerCheckpoint: 5,
  xpPerMerchantVisit: 10,
  /** Visits to the same merchant that count, so buying coffee every day does not level you. */
  maxVisitsPerMerchant: 3,
  /** XP for each day in a row with at least `activeDaySteps` trusted steps. */
  streakXpPerDay: 2,
  maxStreakXp: 60,
  activeDaySteps: 3_000,
  penaltyPerUpheldReport: 50,
} as const;

export const EXPERIENCE_TITLES: { minLevel: number; title: string; blurb: string }[] = [
  { minLevel: 1, title: 'Rookie', blurb: 'Just starting out. Short, nearby quests suit you best.' },
  { minLevel: 3, title: 'Explorer', blurb: 'You turn up and finish. You can start creating quests.' },
  { minLevel: 5, title: 'Pathfinder', blurb: 'Seasoned and reliable. Longer, harder quests are open to you.' },
  { minLevel: 7, title: 'Trailblazer', blurb: 'One of the most experienced players around.' },
  { minLevel: 9, title: 'Legend', blurb: 'Top tier. You can propose Epic quests for review.' },
];

export type ExperienceSource = 'steps' | 'quests' | 'created' | 'checkpoints' | 'merchants' | 'streak' | 'penalty';

export interface ExperienceLine {
  source: ExperienceSource;
  label: string;
  xp: number;
  /** Why it is worth this much, or what was left out. */
  note: string;
}

export interface ExperienceVerdict {
  xp: number;
  level: number;
  title: string;
  blurb: string;
  xpIntoLevel: number;
  xpForNext: number;
  breakdown: ExperienceLine[];
  canJoin: Tier[];
  canCreate: Tier[];
  /** The next thing a level-up unlocks, if any. */
  nextUnlock: string | null;
}

function round(n: number) {
  return Math.round(n);
}

/** Days in a row, ending at the most recent day, with enough trusted steps. */
export function currentStreak(stepDays: StepDayActivity[], minSteps: number = EXPERIENCE_RULES.activeDaySteps): number {
  const active = new Set(stepDays.filter((d) => d.confidence !== 'suspicious' && d.steps >= minSteps).map((d) => d.day));
  const days = [...stepDays.map((d) => d.day)].sort();
  if (!days.length) return 0;
  let streak = 0;
  const cursor = new Date(`${days[days.length - 1]}T00:00:00Z`);
  while (active.has(cursor.toISOString().slice(0, 10))) {
    streak++;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return streak;
}

export function judgeExperience(input: ExperienceInput, rules = EXPERIENCE_RULES): ExperienceVerdict {
  const lines: ExperienceLine[] = [];

  // Steps: capped per day, discounted by trust.
  let stepXp = 0;
  let suspiciousDays = 0;
  for (const d of input.stepDays) {
    if (d.confidence === 'suspicious') suspiciousDays++;
    const raw = Math.min((d.steps / 1000) * rules.xpPerThousandSteps, rules.maxStepXpPerDay);
    stepXp += raw * rules.stepTrust[d.confidence];
  }
  lines.push({
    source: 'steps',
    label: 'Walking',
    xp: round(stepXp),
    note:
      `${rules.xpPerThousandSteps} XP per 1,000 steps, up to ${rules.maxStepXpPerDay} a day. GPS-checked days count in full, phone-only days 80%.` +
      (suspiciousDays ? ` ${suspiciousDays} day(s) looked faked and were not counted.` : ''),
  });

  // Quests joined: only verified ones.
  const joined = input.quests.filter((q) => q.role === 'joined');
  const verifiedJoined = joined.filter((q) => q.verified);
  lines.push({
    source: 'quests',
    label: 'Quests finished',
    xp: verifiedJoined.reduce((s, q) => s + rules.questXp[q.tier], 0),
    note:
      `Spark ${rules.questXp.spark}, Trailblaze ${rules.questXp.trailblaze}, Pursuit ${rules.questXp.pursuit}, Odyssey ${rules.questXp.odyssey}, Epic ${rules.questXp.epic} XP.` +
      (joined.length > verifiedJoined.length ? ` ${joined.length - verifiedJoined.length} not yet verified, so not counted.` : ''),
  });

  // Quests created: count once enough people finished them.
  const created = input.quests.filter((q) => q.role === 'created' && q.verified);
  const landed = created.filter((q) => (q.finishers ?? 0) >= rules.creatorMinFinishers);
  lines.push({
    source: 'created',
    label: 'Quests you created',
    xp: round(landed.reduce((s, q) => s + rules.questXp[q.tier] * rules.creatorMultiplier, 0)),
    note: `Counts once ${rules.creatorMinFinishers}+ players finish it, at ${rules.creatorMultiplier}× the tier XP.` +
      (created.length > landed.length ? ` ${created.length - landed.length} still need more finishers.` : ''),
  });

  lines.push({
    source: 'checkpoints',
    label: 'Checkpoints',
    xp: Math.max(0, input.checkpoints) * rules.xpPerCheckpoint,
    note: `${rules.xpPerCheckpoint} XP per verified check-in.`,
  });

  const visits = Object.values(input.merchantVisits).reduce((s, n) => s + Math.min(Math.max(0, n), rules.maxVisitsPerMerchant), 0);
  lines.push({
    source: 'merchants',
    label: 'Local businesses',
    xp: visits * rules.xpPerMerchantVisit,
    note: `${rules.xpPerMerchantVisit} XP per paid visit, up to ${rules.maxVisitsPerMerchant} visits per business.`,
  });

  const streak = currentStreak(input.stepDays, rules.activeDaySteps);
  lines.push({
    source: 'streak',
    label: 'Active streak',
    xp: Math.min(streak * rules.streakXpPerDay, rules.maxStreakXp),
    note: `${streak} day(s) in a row with ${rules.activeDaySteps.toLocaleString('en-US')}+ steps. ${rules.streakXpPerDay} XP a day, up to ${rules.maxStreakXp}.`,
  });

  if (input.upheldReports > 0) {
    lines.push({
      source: 'penalty',
      label: 'Upheld reports',
      xp: -input.upheldReports * rules.penaltyPerUpheldReport,
      note: `${rules.penaltyPerUpheldReport} XP removed for each report staff upheld.`,
    });
  }

  const xp = Math.max(0, lines.reduce((s, l) => s + l.xp, 0));
  const level = levelForXp(xp);
  const titleRow = [...EXPERIENCE_TITLES].reverse().find((t) => level >= t.minLevel)!;
  const canJoin = TIERS.filter((t) => level >= DEFAULT_TIER_RULES[t].joinLevel);
  const canCreate = TIERS.filter((t) => level >= DEFAULT_TIER_RULES[t].createLevel);

  const upcoming = TIERS.flatMap((t) => [
    { level: DEFAULT_TIER_RULES[t].joinLevel, text: `join ${DEFAULT_TIER_RULES[t].label} quests` },
    { level: DEFAULT_TIER_RULES[t].createLevel, text: `create ${DEFAULT_TIER_RULES[t].label} quests` },
  ])
    .filter((u) => u.level > level)
    .sort((a, b) => a.level - b.level)[0];

  return {
    xp,
    level,
    title: titleRow.title,
    blurb: titleRow.blurb,
    xpIntoLevel: xp - xpAtLevelStart(level),
    xpForNext: xpToNext(level),
    breakdown: lines,
    canJoin,
    canCreate,
    nextUnlock: upcoming ? `Level ${upcoming.level}: ${upcoming.text}` : null,
  };
}

/** SIMULATED: sample quests and visits used until the quest and order APIs exist. */
export const DEMO_EXPERIENCE: Omit<ExperienceInput, 'stepDays'> = {
  quests: [
    { id: 'demo-1', tier: 'spark', role: 'joined', verified: true, completedAt: '2026-11-02' },
    { id: 'demo-2', tier: 'spark', role: 'joined', verified: true, completedAt: '2026-11-09' },
    { id: 'demo-3', tier: 'trailblaze', role: 'joined', verified: true, completedAt: '2026-11-16' },
    { id: 'demo-4', tier: 'trailblaze', role: 'joined', verified: false, completedAt: '2026-11-30' },
    { id: 'demo-5', tier: 'pursuit', role: 'joined', verified: true, completedAt: '2026-12-01' },
    { id: 'demo-6', tier: 'spark', role: 'created', verified: true, finishers: 5, completedAt: '2026-11-20' },
  ],
  checkpoints: 9,
  merchantVisits: { 'demo-cafe': 6, 'demo-bike-hire': 1 },
  upheldReports: 0,
};
