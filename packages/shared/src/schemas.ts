import { z } from 'zod';

/** Lowercase letters, numbers and underscore, 3–20 characters. Permanent once claimed. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_]{3,20}$/, 'Use 3–20 lowercase letters, numbers or _');

export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Use a two-letter country code');

export const walletAddressSchema = z
  .string()
  .regex(/^0x[0-9a-fA-F]{40}$/, 'Not a wallet address')
  .transform((a) => a.toLowerCase() as `0x${string}`);

/** Client-generated key so retries of create-order, pay, join and check-in never act twice. */
export const idempotencyKeySchema = z.string().min(8).max(128);

/** Daily step goal limits, shared by the API check and the Settings picker. */
export const STEP_GOAL_MIN = 1000;
export const STEP_GOAL_MAX = 50000;
export const STEP_GOAL_DEFAULT = 10000;

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(40).optional(),
    country: countryCodeSchema.optional(),
    stepGoal: z.number().int().min(STEP_GOAL_MIN).max(STEP_GOAL_MAX).optional(),
  })
  .strict();
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;

export const claimUsernameSchema = z.object({ username: usernameSchema }).strict();
export type ClaimUsernameInput = z.infer<typeof claimUsernameSchema>;

/** Step 1 of a username claim: the server checks the name and issues a message for the wallet to sign. */
export const usernameChallengeSchema = z
  .object({
    username: usernameSchema,
    /**
     * The embedded wallet's address, for sign-in tokens that do not list wallets (Dynamic "minified" tokens
     * carry only credential hashes). Ownership is proven by the signature in step 2, never taken on trust.
     */
    address: z.string().regex(/^0x[0-9a-fA-F]{40}$/, 'Not a wallet address').optional(),
  })
  .strict();
export type UsernameChallengeInput = z.infer<typeof usernameChallengeSchema>;

/** Step 2: the signature over that exact message. The server knows the name and wallet from the challenge. */
export const usernameClaimSchema = z
  .object({
    challengeId: z.uuid(),
    signature: z.string().regex(/^0x[0-9a-fA-F]+$/, 'Not a hex signature').max(20_000),
  })
  .strict();
export type UsernameClaimInput = z.infer<typeof usernameClaimSchema>;

export const friendRequestSchema = z.object({ username: usernameSchema }).strict();
export type FriendRequestInput = z.infer<typeof friendRequestSchema>;

export const userSearchSchema = z.object({ q: z.string().trim().toLowerCase().min(2).max(20) });

/** How two players relate, from the viewer's side. */
export const RELATIONSHIPS = ['self', 'none', 'friends', 'outgoing', 'incoming'] as const;
export type Relationship = (typeof RELATIONSHIPS)[number];
