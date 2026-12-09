import { z } from 'zod';

/** On-chain quest enums (integration guide section 8). */
export const QUEST_TIERS = ['Spark', 'Trailblaze', 'Pursuit', 'Odyssey', 'Epic'] as const;
export const PAYOUT_MODELS = ['EqualShare', 'FirstN', 'Ranked', 'EpicMilestones'] as const;
export const QUEST_CHAIN_STATUS = ['None', 'PendingReview', 'Active', 'Cancelled', 'Frozen', 'Finalized'] as const;
export const MAX_RANKS = 50;

/** Plain-language payout model names for the app. */
export const PAYOUT_MODEL_LABELS: Record<number, string> = {
  0: 'Split equally between everyone who finishes',
  1: 'First finishers win',
  2: 'Ranked prizes by finishing place',
  3: 'Epic milestones',
};

const usdc = z.number().min(0).max(50_000).multipleOf(0.000001);

/**
 * What a creator sends to start an on-chain quest. Epic milestone quests need moderator review and are
 * not created from the app yet. The API picks the tier, deposit and creation fee and signs the permit.
 */
export const createChainQuestSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    description: z.string().trim().max(1000).default(''),
    category: z.string().trim().min(1).max(30).default('adventure'),
    difficulty: z.enum(['easy', 'moderate', 'hard']),
    minAge: z.number().int().min(13).max(99).optional(),
    area: z.string().trim().max(80).default(''),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    radiusM: z.number().int().min(20).max(500).default(75),
    payoutModel: z.union([z.literal(0), z.literal(1), z.literal(2)]),
    maxWinners: z.number().int().min(1).max(100),
    rankSplitBps: z.array(z.number().int().min(1).max(10_000)).max(MAX_RANKS).optional(),
    entryFeeUsdc: usdc,
    prizePoolUsdc: usdc.refine((v) => v > 0, 'Add a prize'),
    durationHours: z.number().min(1).max(24 * 60),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.payoutModel === 2) {
      const s = v.rankSplitBps ?? [];
      if (s.length !== v.maxWinners) ctx.addIssue({ code: 'custom', path: ['rankSplitBps'], message: 'One share per winning place' });
      else if (s.reduce((a, b) => a + b, 0) !== 10_000) ctx.addIssue({ code: 'custom', path: ['rankSplitBps'], message: 'Shares must add up to 100%' });
      if (v.maxWinners > MAX_RANKS) ctx.addIssue({ code: 'custom', path: ['maxWinners'], message: `Ranked quests have at most ${MAX_RANKS} places` });
    } else if (v.rankSplitBps?.length) {
      ctx.addIssue({ code: 'custom', path: ['rankSplitBps'], message: 'Only ranked quests have place shares' });
    }
  });
export type CreateChainQuestInput = z.infer<typeof createChainQuestSchema>;

/** The player's position when they reach the finish, checked against the quest's finish point. */
export const completeChainQuestSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().min(0).max(200),
  })
  .strict();
export type CompleteChainQuestInput = z.infer<typeof completeChainQuestSchema>;

/** Equal ranked split helper for the app: e.g. 3 places → [5000, 3000, 2000]-like descending shares. */
export function defaultRankSplit(places: number): number[] {
  const weights = Array.from({ length: places }, (_, i) => places - i);
  const total = weights.reduce((a, b) => a + b, 0);
  const bps = weights.map((w) => Math.floor((w * 10_000) / total));
  bps[0] += 10_000 - bps.reduce((a, b) => a + b, 0);
  return bps;
}
