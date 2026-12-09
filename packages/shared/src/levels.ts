/**
 * Tier and level configuration. The database `tier_config` table is the source of truth at runtime
 * (editable without a release); these are the defaults it is seeded from and the shapes it uses.
 */

export const TIERS = ['spark', 'trailblaze', 'pursuit', 'odyssey', 'epic'] as const;
export type Tier = (typeof TIERS)[number];

export interface TierRule {
  tier: Tier;
  label: string;
  createLevel: number;
  joinLevel: number;
  /** Max quests a player may have active in this tier at once. */
  maxActive: number;
  /** Epic also needs a track record and staff review before going live. */
  requiresReview: boolean;
}

export const DEFAULT_TIER_RULES: Record<Tier, TierRule> = {
  spark: { tier: 'spark', label: 'Spark', createLevel: 1, joinLevel: 1, maxActive: 3, requiresReview: false },
  trailblaze: { tier: 'trailblaze', label: 'Trailblaze', createLevel: 3, joinLevel: 1, maxActive: 3, requiresReview: false },
  pursuit: { tier: 'pursuit', label: 'Pursuit', createLevel: 5, joinLevel: 3, maxActive: 2, requiresReview: false },
  odyssey: { tier: 'odyssey', label: 'Odyssey', createLevel: 7, joinLevel: 5, maxActive: 1, requiresReview: false },
  epic: { tier: 'epic', label: 'Epic', createLevel: 9, joinLevel: 6, maxActive: 1, requiresReview: true },
};

/** XP needed to go from `level` to `level + 1`. Each level costs ~27.5% more than the last. */
export const XP_BASE = 100;
export const XP_GROWTH = 1.275;

export function xpToNext(level: number): number {
  if (!Number.isInteger(level) || level < 1) throw new RangeError('level must be an integer >= 1');
  return Math.round(XP_BASE * XP_GROWTH ** (level - 1));
}

/** Total XP at which `level` starts (level 1 starts at 0). */
export function xpAtLevelStart(level: number): number {
  if (!Number.isInteger(level) || level < 1) throw new RangeError('level must be an integer >= 1');
  let total = 0;
  for (let l = 1; l < level; l++) total += xpToNext(l);
  return total;
}

export function levelForXp(xp: number): number {
  if (!Number.isFinite(xp) || xp < 0) throw new RangeError('xp must be >= 0');
  let level = 1;
  let floor = 0;
  while (floor + xpToNext(level) <= xp) {
    floor += xpToNext(level);
    level++;
  }
  return level;
}

/** The creator may raise a quest's join level above the tier default, never lower it. */
export function effectiveJoinLevel(tier: Tier, requested?: number, rules = DEFAULT_TIER_RULES): number {
  const floor = rules[tier].joinLevel;
  return requested === undefined ? floor : Math.max(floor, Math.trunc(requested));
}

/** Yearly drop: one level down, XP set to the start of that level, floored at level 1. Peak never drops. */
export function seasonDrop(progress: { level: number; peakLevel: number }) {
  const level = Math.max(1, progress.level - 1);
  return { level, xp: xpAtLevelStart(level), peakLevel: Math.max(progress.peakLevel, progress.level) };
}
