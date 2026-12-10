import { z } from 'zod';
import { countryCodeSchema, walletAddressSchema } from './schemas.js';

/** What a merchant sells. Map pins filter on these. */
export const LISTING_TYPES = ['food', 'water', 'stay', 'rental'] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

export const MERCHANT_STATUSES = ['pending', 'approved', 'suspended'] as const;
export type MerchantStatus = (typeof MERCHANT_STATUSES)[number];

export const MERCHANT_ROLES = ['owner', 'manager', 'staff'] as const;
export type MerchantRole = (typeof MERCHANT_ROLES)[number];

/**
 * Listing prices are exact integers in the currency's smallest unit, sent as digit strings.
 * KES: cents (2 decimals). USDC: units of Arc's USDC ERC-20 interface (6 decimals), which is what the
 * payment contracts move. (The native gas balance is the same money counted with 18 decimals.)
 * Which currency is the default is an open decision (brief section 13); both are accepted.
 */
export const CURRENCIES = { KES: 2, USDC: 6 } as const;
export type Currency = keyof typeof CURRENCIES;
export const currencySchema = z.enum(['KES', 'USDC']);

/** "1250.50" KES → "125050". Throws on more decimals than the currency has. */
export function toMinorUnits(amount: string, currency: Currency): string {
  const decimals = CURRENCIES[currency];
  const m = /^(\d{1,15})(?:\.(\d+))?$/.exec(amount.trim());
  if (!m) throw new Error('Enter an amount like 250 or 250.50');
  const frac = m[2] ?? '';
  if (frac.length > decimals) throw new Error(`${currency} has at most ${decimals} decimals`);
  return (BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, '0') || '0')).toString();
}

/** "125050" KES → "1250.50". Trailing zeros past 2 decimals are trimmed. */
export function fromMinorUnits(minor: string, currency: Currency): string {
  const decimals = CURRENCIES[currency];
  const v = BigInt(minor);
  const base = 10n ** BigInt(decimals);
  const whole = v / base;
  let frac = (v % base).toString().padStart(decimals, '0').replace(/0+$/, '');
  if (frac.length < 2 && decimals >= 2) frac = frac.padEnd(2, '0');
  return frac ? `${whole}.${frac}` : whole.toString();
}

const minorAmountSchema = z.string().regex(/^\d{1,40}$/, 'Amount must be a whole number of minor units');

// ---------- Opening hours ----------

export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const;
export type Weekday = (typeof WEEKDAYS)[number];

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:MM');
/** Per weekday, a list of [open, close] ranges. A close at or before the open runs past midnight. */
export const openingHoursSchema = z
  .object(Object.fromEntries(WEEKDAYS.map((d) => [d, z.array(z.tuple([hhmm, hhmm])).max(4).optional()])) as Record<Weekday, z.ZodOptional<z.ZodArray<z.ZodTuple<[typeof hhmm, typeof hhmm]>>>>)
  .strict();
export type OpeningHours = Partial<Record<Weekday, [string, string][]>>;

const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Weekday and minute-of-day of `now` in an IANA timezone. */
// Building an Intl.DateTimeFormat costs ~0.4 ms; the map formats up to 300 pins a request, so keep one per zone.
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatterFor(timeZone: string) {
  let f = formatters.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    formatters.set(timeZone, f);
  }
  return f;
}

export function localTime(now: Date, timeZone: string): { day: Weekday; minute: number } {
  const parts = formatterFor(timeZone).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = get('weekday').toLowerCase().slice(0, 3) as Weekday;
  return { day, minute: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** Is a place with these hours open at `now`? Handles ranges that run past midnight. */
export function isOpenAt(hours: OpeningHours, timeZone: string, now = new Date()): boolean {
  const { day, minute } = localTime(now, timeZone);
  const today = WEEKDAYS.indexOf(day);
  const yesterday = WEEKDAYS[(today + 6) % 7];
  for (const [open, close] of hours[day] ?? []) {
    const o = minutes(open);
    const c = minutes(close);
    if (c > o ? minute >= o && minute < c : minute >= o) return true;
  }
  // Yesterday's overnight ranges spill into this morning.
  for (const [open, close] of hours[yesterday] ?? []) {
    const o = minutes(open);
    const c = minutes(close);
    if (c <= o && minute < c) return true;
  }
  return false;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// ---------- Request bodies ----------

const phoneSchema = z.string().trim().regex(/^\+?[0-9 ()-]{7,20}$/, 'Enter a phone number with country code');

export const createMerchantSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(600).optional(),
    phone: phoneSchema,
    country: countryCodeSchema.default('KE'),
  })
  .strict();
export type CreateMerchantInput = z.infer<typeof createMerchantSchema>;

export const updateMerchantSchema = createMerchantSchema.partial().strict();
export type UpdateMerchantInput = z.infer<typeof updateMerchantSchema>;

export const payoutWalletChallengeSchema = z.object({ address: walletAddressSchema }).strict();
export type PayoutWalletChallengeInput = z.infer<typeof payoutWalletChallengeSchema>;

const latitude = z.number().min(-90).max(90);
const longitude = z.number().min(-180).max(180);

export const locationSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    address: z.string().trim().min(3).max(200),
    latitude,
    longitude,
    timezone: z.string().refine(isValidTimeZone, 'Unknown timezone').default('Africa/Nairobi'),
    openingHours: openingHoursSchema.default({}),
  })
  .strict();
export type LocationInput = z.infer<typeof locationSchema>;
export const updateLocationSchema = locationSchema.partial().strict();
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;

const httpsUrl = z.url({ protocol: /^https$/ }).max(500);

export const listingSchema = z
  .object({
    locationId: z.uuid(),
    type: z.enum(LISTING_TYPES),
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(600).optional(),
    photos: z.array(httpsUrl).max(8).default([]),
    priceMinor: minorAmountSchema,
    currency: currencySchema,
    active: z.boolean().default(true),
    /** Stays and rentals: refundable deposit in the listing currency. */
    depositMinor: minorAmountSchema.optional(),
    /** Stays and rentals: cancellation terms. Omit for the defaults (24 h free, then 50 %, damage cap 50 %). */
    freeCancelHours: z.number().int().min(0).max(720).nullable().optional(),
    lateRefundPct: z.number().int().min(0).max(100).nullable().optional(),
    damageCapPct: z.number().int().min(0).max(100).nullable().optional(),
  })
  .strict();
export type ListingInput = z.infer<typeof listingSchema>;
export const updateListingSchema = listingSchema.partial().strict();
export type UpdateListingInput = z.infer<typeof updateListingSchema>;

export const merchantStatusChangeSchema = z
  .object({
    status: z.enum(['approved', 'suspended']),
    reason: z.string().trim().min(3).max(300),
  })
  .strict();
export type MerchantStatusChangeInput = z.infer<typeof merchantStatusChangeSchema>;

/** Map query: the visible area as west,south,east,north. Kept small so the response stays light. */
export const mapPinsQuerySchema = z.object({
  bbox: z
    .string()
    .transform((s) => s.split(',').map(Number))
    .refine((a) => a.length === 4 && a.every(Number.isFinite), 'bbox is west,south,east,north')
    .refine(([w, s, e, n]) => w >= -180 && e <= 180 && s >= -90 && n <= 90 && w < e && s < n, 'bbox is out of range')
    .refine(([w, s, e, n]) => (e - w) * (n - s) <= 25, 'Zoom in: the area is too large'),
  types: z
    .string()
    .optional()
    .transform((s) => (s ? s.split(',') : []))
    .pipe(z.array(z.enum(LISTING_TYPES))),
  openNow: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type MapPinsQuery = z.infer<typeof mapPinsQuerySchema>;
