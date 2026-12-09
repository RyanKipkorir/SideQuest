import { z } from 'zod';

/**
 * Merchant billing: a one-time registration fee and a monthly plan set by how many customer
 * transactions the merchant had last month. All amounts are USDC in 6-decimal units (the Arc USDC
 * ERC-20 interface), so 1 USDC = 1_000_000.
 *
 * Fees are never pulled automatically. The merchant sees the amount, confirms, and sends it from
 * their own wallet to the SideQuest treasury; the API then checks the transfer on Arc.
 */
export const USDC_UNIT = 1_000_000n;

/** One-time fee before staff can approve a merchant. */
export const REGISTRATION_FEE_MINOR = 1n * USDC_UNIT;

export const MERCHANT_TIERS = ['starter', 'bronze', 'silver', 'gold'] as const;
export type MerchantTier = (typeof MERCHANT_TIERS)[number];

export interface MerchantTierRule {
  tier: MerchantTier;
  label: string;
  /** Highest monthly transaction count this tier covers; null means no limit. */
  maxTx: number | null;
  /** Monthly fee in USDC 6-decimal units. */
  feeMinor: bigint;
}

/** Starter up to 99, Bronze up to 999, Silver up to 10,000, Gold above 10,000 transactions a month. */
export const MERCHANT_TIER_RULES: readonly MerchantTierRule[] = [
  { tier: 'starter', label: 'Starter', maxTx: 99, feeMinor: 0n },
  { tier: 'bronze', label: 'Bronze', maxTx: 999, feeMinor: 1n * USDC_UNIT },
  { tier: 'silver', label: 'Silver', maxTx: 10_000, feeMinor: 10n * USDC_UNIT },
  { tier: 'gold', label: 'Gold', maxTx: null, feeMinor: 100n * USDC_UNIT },
];

export function merchantTierForCount(txCount: number): MerchantTierRule {
  if (!Number.isInteger(txCount) || txCount < 0) throw new RangeError('txCount must be a whole number ≥ 0');
  return MERCHANT_TIER_RULES.find((r) => r.maxTx === null || txCount <= r.maxTx)!;
}

export function merchantTierRule(tier: MerchantTier): MerchantTierRule {
  return MERCHANT_TIER_RULES.find((r) => r.tier === tier)!;
}

/** Days after the invoice is issued before an unpaid plan fee hides the merchant from the map. */
export const INVOICE_GRACE_DAYS = 14;

/** Developer (platform) fee on every merchant transaction: 0.3%, in basis points. */
export const PLATFORM_FEE_BPS = 30;
export const MAX_PLATFORM_FEE_BPS = 100;

/** Fee on a payment, rounded down so the customer is never charged more than 0.3%. */
export function platformFee(amountMinor: bigint, bps = PLATFORM_FEE_BPS): bigint {
  if (amountMinor < 0n) throw new RangeError('amount must be ≥ 0');
  return (amountMinor * BigInt(bps)) / 10_000n;
}

/** "2026-12" for the calendar month (UTC) a date falls in. */
export function billingMonth(date: Date): string {
  return date.toISOString().slice(0, 7);
}

/** Months strictly after `from` and strictly before `until`, oldest first. */
export function monthsBetween(from: Date, until: Date): string[] {
  const out: string[] = [];
  let y = from.getUTCFullYear();
  let m = from.getUTCMonth() + 1; // next month after `from`
  const end = until.getUTCFullYear() * 12 + until.getUTCMonth();
  for (;;) {
    if (m > 11) {
      y += 1;
      m = 0;
    }
    if (y * 12 + m >= end) break;
    out.push(`${y}-${String(m + 1).padStart(2, '0')}`);
    m += 1;
  }
  return out;
}

export const FEE_PURPOSES = ['registration', 'subscription'] as const;
export type FeePurpose = (typeof FEE_PURPOSES)[number];

const txHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/, 'Expected a transaction hash');

/** The merchant reports the hash of the transfer they sent; the API verifies it on Arc. */
export const feePaymentSchema = z.object({
  purpose: z.enum(FEE_PURPOSES),
  /** Required for a plan fee: the invoice it pays. */
  invoiceId: z.string().uuid().optional(),
  txHash,
});
export type FeePaymentInput = z.infer<typeof feePaymentSchema>;

export const businessAccountLinkSchema = z.object({
  businessAccountId: z.string().min(1).max(100),
});
export type BusinessAccountLinkInput = z.infer<typeof businessAccountLinkSchema>;

export function formatUsdc(minor: bigint | string | number): string {
  const v = BigInt(minor);
  const whole = v / USDC_UNIT;
  const frac = (v % USDC_UNIT).toString().padStart(6, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole.toString();
}
