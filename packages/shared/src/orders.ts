import { z } from 'zod';
import { PLATFORM_FEE_BPS, platformFee } from './billing.js';

/**
 * Orders (food, water) and bookings (stays, rentals). Phase 3.
 *
 * Money flow (decided): the customer pays the SideQuest PaymentVault (purchases) or DepositEscrow
 * (bookings); the contract holds it and releases it to the merchant. Prices are set per listing in
 * KES or USDC. KES prices are converted at checkout with a live USD/KES rate and the quote is locked
 * for QUOTE_TTL_MIN minutes. USDC is counted as 1 USD.
 *
 * All amounts are bigint minor units: KES cents (2 dp), USDC ERC-20 units (6 dp).
 */
export const QUOTE_TTL_MIN = 10;
/** Arc has instant finality; one confirmation is enough, but keep it a setting. */
export const DEFAULT_CONFIRMATIONS = 1;

export const ORDER_KINDS = ['purchase', 'booking'] as const;
export type OrderKind = (typeof ORDER_KINDS)[number];

export const ORDER_STATUSES = [
  'awaiting_payment', // quote issued, nothing paid yet
  'paid', // payment held by the vault/escrow, merchant notified
  'accepted', // merchant accepted (booking) or started preparing (purchase)
  'ready', // purchase ready for pick-up
  'active', // booking: checked in / item picked up
  'completed', // handed over / checked out / returned: money released
  'declined', // merchant declined: full refund
  'cancelled', // customer cancelled (refund per policy)
  'expired', // quote expired unpaid
  'needs_review', // payment arrived but something is off (late, under/over, wrong merchant)
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Which merchant actions move an order from which status. */
export const MERCHANT_ORDER_ACTIONS = {
  accept: { from: ['paid'], to: 'accepted' },
  decline: { from: ['paid', 'needs_review'], to: 'declined' },
  ready: { from: ['accepted'], to: 'ready', kinds: ['purchase'] },
  check_in: { from: ['accepted'], to: 'active', kinds: ['booking'] },
  complete: { from: ['ready', 'active', 'accepted'], to: 'completed' },
  accept_late: { from: ['needs_review'], to: 'paid' },
} as const satisfies Record<string, { from: readonly OrderStatus[]; to: OrderStatus; kinds?: readonly OrderKind[] }>;
export type MerchantOrderAction = keyof typeof MERCHANT_ORDER_ACTIONS;

export function canMerchantAct(action: MerchantOrderAction, status: OrderStatus, kind: OrderKind): boolean {
  const rule = MERCHANT_ORDER_ACTIONS[action] as { from: readonly OrderStatus[]; kinds?: readonly OrderKind[] };
  return rule.from.includes(status) && (!rule.kinds || rule.kinds.includes(kind));
}

// ---------------------------------------------------------------- pricing

/** Exchange rate as KES per 1 USD, in millionths, so it stays an integer: 129.25 → 129_250_000n. */
export type KesRate = { kesPerUsdMicro: bigint; source: string; fetchedAt: Date };

export function parseRateMicro(rate: number | string): bigint {
  const s = typeof rate === 'number' ? rate.toFixed(6) : rate;
  if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('Bad rate');
  const [whole, frac = ''] = s.split('.');
  return BigInt(whole) * 1_000_000n + BigInt((frac + '000000').slice(0, 6));
}

/**
 * Price in USDC minor units (6 dp). KES is converted and rounded UP to the next USDC unit, so the
 * merchant is never short. USDC prices pass through.
 */
export function toUsdcMinor(priceMinor: bigint, currency: 'KES' | 'USDC', rate?: KesRate): bigint {
  if (currency === 'USDC') return priceMinor;
  if (!rate || rate.kesPerUsdMicro <= 0n) throw new Error('A KES/USD rate is needed to price this in USDC.');
  // usdcMinor = kesCents / 100 / (micro / 1e6) * 1e6 = kesCents * 1e10 / micro
  const num = priceMinor * 10_000_000_000n;
  return (num + rate.kesPerUsdMicro - 1n) / rate.kesPerUsdMicro;
}

// ---------------------------------------------------------------- cancellation policy

/** Per listing; null columns fall back to these defaults (decided). */
export const DEFAULT_CANCELLATION_POLICY = {
  freeCancelHours: 24,
  lateRefundPct: 50,
  damageCapPct: 50,
} as const;
export type CancellationPolicy = { freeCancelHours: number; lateRefundPct: number; damageCapPct: number };

export const cancellationPolicySchema = z
  .object({
    freeCancelHours: z.number().int().min(0).max(24 * 30),
    lateRefundPct: z.number().int().min(0).max(100),
    damageCapPct: z.number().int().min(0).max(100),
  })
  .strict();

export type CancelOutcome = {
  phase: 'free' | 'late' | 'started';
  /** Back to the customer. */
  refundMinor: bigint;
  /** Kept for the merchant, before the platform fee. */
  keptMinor: bigint;
};

/**
 * Customer cancels a booking. Before the free cutoff: everything back. After it, before start: the
 * late share of the payment plus the whole deposit. Once started: no cancellation (the merchant completes).
 */
export function bookingCancellation(
  b: { paymentMinor: bigint; depositMinor: bigint; startsAt: Date },
  policy: CancellationPolicy,
  now: Date = new Date(),
): CancelOutcome {
  if (now >= b.startsAt) return { phase: 'started', refundMinor: 0n, keptMinor: 0n };
  const freeUntil = new Date(b.startsAt.getTime() - policy.freeCancelHours * 3_600_000);
  if (now < freeUntil) return { phase: 'free', refundMinor: b.paymentMinor + b.depositMinor, keptMinor: 0n };
  const refundPart = (b.paymentMinor * BigInt(policy.lateRefundPct)) / 100n;
  return { phase: 'late', refundMinor: refundPart + b.depositMinor, keptMinor: b.paymentMinor - refundPart };
}

/** Largest damage claim the merchant may make against a deposit. */
export function damageCap(depositMinor: bigint, damageCapPct: number): bigint {
  return (depositMinor * BigInt(damageCapPct)) / 100n;
}

/** Settlement when a booking completes. Matches DepositEscrow.complete. */
export function bookingSettlement(
  b: { paymentMinor: bigint; depositMinor: bigint },
  damageClaimMinor: bigint,
  policy: CancellationPolicy,
  feeBps = PLATFORM_FEE_BPS,
) {
  if (damageClaimMinor < 0n) throw new Error('Damage claim cannot be negative.');
  if (damageClaimMinor > damageCap(b.depositMinor, policy.damageCapPct)) throw new Error('Damage claim is over the cap for this listing.');
  const gross = b.paymentMinor + damageClaimMinor;
  const fee = platformFee(gross, feeBps);
  return { merchantMinor: gross - fee, feeMinor: fee, customerMinor: b.depositMinor - damageClaimMinor };
}

// ---------------------------------------------------------------- payment verification

export type PaymentEvent = {
  txHash: string;
  logIndex: number;
  contract: string;
  /** keccak256(orderRef) as emitted (`paymentId` / `bookingRef`). */
  ref: string;
  payer: string;
  amountMinor: bigint;
  blockNumber: bigint;
  blockTime: Date;
  /** Read from the contract's stored payment, when available. */
  merchantCommitment?: string;
  reverted?: boolean;
};

export type OrderForPayment = {
  status: OrderStatus;
  ref: string;
  amountMinor: bigint;
  expiresAt: Date;
  merchantCommitment: string;
  contract: string;
};

export const PAYMENT_VERDICTS = [
  'paid',
  'waiting_confirmations',
  'underpaid',
  'overpaid',
  'late',
  'wrong_merchant',
  'wrong_contract',
  'duplicate',
  'reverted',
  'already_paid',
] as const;
export type PaymentVerdict = (typeof PAYMENT_VERDICTS)[number];

/**
 * Decides what an on-chain payment means for an order. Pure: the indexer passes in what it read.
 * `seenTx` is true when this (txHash, logIndex) was already processed.
 */
export function assessPayment(
  order: OrderForPayment,
  ev: PaymentEvent,
  opts: { confirmations: bigint; required?: number; seenTx: boolean },
): { verdict: PaymentVerdict; refundMinor: bigint } {
  if (opts.seenTx) return { verdict: 'duplicate', refundMinor: 0n };
  if (ev.reverted) return { verdict: 'reverted', refundMinor: 0n };
  if (ev.contract.toLowerCase() !== order.contract.toLowerCase()) return { verdict: 'wrong_contract', refundMinor: 0n };
  if (opts.confirmations < BigInt(opts.required ?? DEFAULT_CONFIRMATIONS)) return { verdict: 'waiting_confirmations', refundMinor: 0n };
  if (order.status !== 'awaiting_payment' && order.status !== 'expired') return { verdict: 'already_paid', refundMinor: ev.amountMinor };
  if (ev.merchantCommitment && ev.merchantCommitment.toLowerCase() !== order.merchantCommitment.toLowerCase())
    return { verdict: 'wrong_merchant', refundMinor: ev.amountMinor };
  if (ev.amountMinor < order.amountMinor) return { verdict: 'underpaid', refundMinor: ev.amountMinor };
  if (ev.blockTime > order.expiresAt) return { verdict: 'late', refundMinor: 0n };
  if (ev.amountMinor > order.amountMinor) return { verdict: 'overpaid', refundMinor: ev.amountMinor - order.amountMinor };
  return { verdict: 'paid', refundMinor: 0n };
}

/** Order status after a verdict. `null` leaves the order alone. */
export function statusAfterVerdict(v: PaymentVerdict): OrderStatus | null {
  switch (v) {
    case 'paid':
    case 'overpaid': // paid in full; the extra is flagged for refund
      return 'paid';
    case 'underpaid':
    case 'late':
    case 'wrong_merchant':
      return 'needs_review';
    default:
      return null;
  }
}

// ---------------------------------------------------------------- request schemas

export const createOrderSchema = z
  .object({
    listingId: z.string().uuid(),
    optionId: z.string().uuid().optional(),
    quantity: z.number().int().min(1).max(50).default(1),
    /** Bookings only: ISO times. */
    startsAt: z.string().datetime().optional(),
    endsAt: z.string().datetime().optional(),
    note: z.string().trim().max(280).optional(),
  })
  .strict();
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const merchantOrderActionSchema = z
  .object({
    action: z.enum(Object.keys(MERCHANT_ORDER_ACTIONS) as [MerchantOrderAction, ...MerchantOrderAction[]]),
    /** `complete` on a booking: damage claim in USDC minor units, as a digit string. */
    damageClaimMinor: z.string().regex(/^\d{1,30}$/).optional(),
    reason: z.string().trim().max(280).optional(),
  })
  .strict();
export type MerchantOrderActionInput = z.infer<typeof merchantOrderActionSchema>;

/** Nights or days between two times, at least 1. Used for stays (nights) and rentals (days). */
export function bookingUnits(startsAt: Date, endsAt: Date): number {
  return Math.max(1, Math.ceil((endsAt.getTime() - startsAt.getTime()) / 86_400_000));
}
