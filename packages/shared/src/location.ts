import { z } from 'zod';

/**
 * Live location sharing with friends.
 *
 * - Off by default. The player picks which friends (or all of them) and for how long.
 * - Every share ends on its own (SHARE_DURATIONS_MIN); the player can stop it at any time.
 * - The server keeps only the latest position, and deletes it when the last share ends.
 * - A position is shown to a friend only while their share is live and the fix is fresh
 *   (LIVE_POSITION_MAX_AGE_S), so a phone that stopped sending does not leave a stale dot.
 * - Only accepted friends can be shared with; a removed friend loses access at once.
 */
export const SHARE_DURATIONS_MIN = [15, 60, 240, 480] as const;
export type ShareDuration = (typeof SHARE_DURATIONS_MIN)[number];
export const LIVE_POSITION_MAX_AGE_S = 10 * 60;
/** The phone sends at most this often while sharing. */
export const LIVE_POSITION_MIN_INTERVAL_S = 15;

export const startLocationShareSchema = z
  .object({
    /** Friend user ids, or omit with `allFriends: true`. */
    friendIds: z.array(z.string().uuid()).max(200).optional(),
    allFriends: z.boolean().optional(),
    minutes: z.union([z.literal(15), z.literal(60), z.literal(240), z.literal(480)]),
  })
  .strict()
  .refine((v) => v.allFriends === true || (v.friendIds?.length ?? 0) > 0, 'Pick at least one friend, or all friends.');
export type StartLocationShareInput = z.infer<typeof startLocationShareSchema>;

export const livePositionSchema = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    accuracyM: z.number().min(0).max(5000).optional(),
    heading: z.number().min(0).max(360).optional(),
    /** When the phone took the fix (ISO). Older than LIVE_POSITION_MAX_AGE_S is ignored. */
    recordedAt: z.string().datetime(),
  })
  .strict();
export type LivePositionInput = z.infer<typeof livePositionSchema>;

/** Is a fix fresh enough to show? Also rejects fixes from the future (clock skew > 60 s). */
export function isFreshFix(recordedAt: Date, now: Date = new Date()): boolean {
  const age = (now.getTime() - recordedAt.getTime()) / 1000;
  return age <= LIVE_POSITION_MAX_AGE_S && age >= -60;
}

/** "12 min left", "1 h 5 min left" for a share's end time. */
export function shareTimeLeft(endsAt: Date, now: Date = new Date()): string {
  const min = Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / 60_000));
  if (min === 0) return 'Ended';
  if (min < 60) return `${min} min left`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min left` : `${h} h left`;
}
