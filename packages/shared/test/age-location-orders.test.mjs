import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_CANCELLATION_POLICY,
  ageBand,
  ageOn,
  assessPayment,
  birthDateSchema,
  bookingCancellation,
  bookingSettlement,
  canMerchantAct,
  damageCap,
  isFreshFix,
  parseRateMicro,
  questAgeFit,
  questsForAge,
  shareTimeLeft,
  startLocationShareSchema,
  statusAfterVerdict,
  toUsdcMinor,
} from '../dist/index.js';

const NOW = new Date('2026-12-08T12:00:00Z');

test('age is whole years and turns over on the birthday', () => {
  assert.equal(ageOn('2008-12-08', NOW), 18);
  assert.equal(ageOn('2008-12-09', NOW), 17);
  assert.equal(ageOn('1966-01-01', NOW), 60);
  assert.equal(ageBand(17), 'teen');
  assert.equal(ageBand(18), 'adult');
  assert.equal(ageBand(60), 'senior');
});

test('birth date must be real and at least 13', () => {
  assert.equal(birthDateSchema.safeParse('2001-02-30').success, false);
  assert.equal(birthDateSchema.safeParse('2030-01-01').success, false);
  assert.equal(birthDateSchema.safeParse(`${new Date().getUTCFullYear() - 10}-01-01`).success, false);
  assert.equal(birthDateSchema.safeParse('1995-06-15').success, true);
});

const base = { difficulty: 'easy', category: 'exploration', visibility: 'public', entryFeeUsdc: 0, rewardPoolUsdc: 0, durationMin: 60, distanceKm: 3 };

test('teens never see money, epic, overnight, late or public meetup quests', () => {
  assert.equal(questAgeFit(base, 15).allowed, true);
  assert.equal(questAgeFit({ ...base, entryFeeUsdc: 1 }, 15).allowed, false);
  assert.equal(questAgeFit({ ...base, rewardPoolUsdc: 5 }, 15).allowed, false);
  assert.equal(questAgeFit({ ...base, difficulty: 'epic' }, 15).allowed, false);
  assert.equal(questAgeFit({ ...base, category: 'camping' }, 15).allowed, false);
  assert.equal(questAgeFit({ ...base, startHour: 22 }, 15).allowed, false);
  assert.equal(questAgeFit({ ...base, category: 'social' }, 15).allowed, false);
  assert.equal(questAgeFit({ ...base, entryFeeUsdc: 1 }, 18).allowed, true);
});

test('a quest minimum age always wins, and needs an age to show', () => {
  assert.equal(questAgeFit({ ...base, minAge: 21 }, 20).allowed, false);
  assert.equal(questAgeFit({ ...base, minAge: 21 }, 21).allowed, true);
  assert.equal(questAgeFit({ ...base, minAge: 21 }, null).allowed, false);
  assert.equal(questAgeFit(base, null).allowed, true);
});

test('seniors see everything, easy quests first, with a note on hard ones', () => {
  const quests = [
    { ...base, id: 'hard', difficulty: 'hard' },
    { ...base, id: 'easy', difficulty: 'easy' },
  ];
  const ranked = questsForAge(quests, 65);
  assert.deepEqual(ranked.map((q) => q.id), ['easy', 'hard']);
  assert.ok(ranked[1].ageFit.reasons.some((r) => r.includes('intensity')));
  assert.equal(questsForAge(quests, 15).length, 2);
});

test('live location shares need friends and a fixed duration; stale fixes are hidden', () => {
  assert.equal(startLocationShareSchema.safeParse({ minutes: 60 }).success, false);
  assert.equal(startLocationShareSchema.safeParse({ minutes: 30, allFriends: true }).success, false);
  assert.equal(startLocationShareSchema.safeParse({ minutes: 60, allFriends: true }).success, true);
  assert.equal(isFreshFix(new Date(NOW.getTime() - 5 * 60_000), NOW), true);
  assert.equal(isFreshFix(new Date(NOW.getTime() - 11 * 60_000), NOW), false);
  assert.equal(isFreshFix(new Date(NOW.getTime() + 5 * 60_000), NOW), false);
  assert.equal(shareTimeLeft(new Date(NOW.getTime() + 65 * 60_000), NOW), '1 h 5 min left');
});

test('KES converts to USDC rounding up; USDC passes through', () => {
  const rate = { kesPerUsdMicro: parseRateMicro('129.25'), source: 'test', fetchedAt: NOW };
  assert.equal(parseRateMicro('129.25'), 129_250_000n);
  // 1292.50 KES = exactly 10 USD
  assert.equal(toUsdcMinor(129_250n, 'KES', rate), 10_000_000n);
  // 1 KES cent rounds up to the next USDC unit
  assert.equal(toUsdcMinor(1n, 'KES', rate), 78n);
  assert.equal(toUsdcMinor(5_000_000n, 'USDC'), 5_000_000n);
  assert.throws(() => toUsdcMinor(100n, 'KES'));
});

test('booking cancellation: free, then late share plus deposit, then none', () => {
  const b = { paymentMinor: 100_000_000n, depositMinor: 20_000_000n, startsAt: new Date('2026-12-10T12:00:00Z') };
  const p = DEFAULT_CANCELLATION_POLICY;
  assert.deepEqual(bookingCancellation(b, p, new Date('2026-12-09T11:00:00Z')), { phase: 'free', refundMinor: 120_000_000n, keptMinor: 0n });
  assert.deepEqual(bookingCancellation(b, p, new Date('2026-12-09T13:00:00Z')), { phase: 'late', refundMinor: 70_000_000n, keptMinor: 50_000_000n });
  assert.equal(bookingCancellation(b, p, new Date('2026-12-10T12:00:00Z')).phase, 'started');
});

test('booking settlement caps damage and takes the fee from the merchant side', () => {
  const b = { paymentMinor: 100_000_000n, depositMinor: 20_000_000n };
  const p = DEFAULT_CANCELLATION_POLICY;
  assert.equal(damageCap(b.depositMinor, p.damageCapPct), 10_000_000n);
  const s = bookingSettlement(b, 10_000_000n, p, 30);
  assert.equal(s.customerMinor, 10_000_000n);
  assert.equal(s.feeMinor, 330_000n);
  assert.equal(s.merchantMinor + s.feeMinor + s.customerMinor, b.paymentMinor + b.depositMinor);
  assert.throws(() => bookingSettlement(b, 10_000_001n, p));
});

const VAULT = '0x00000000000000000000000000000000000000aa';
const order = {
  status: 'awaiting_payment',
  ref: '0xref',
  amountMinor: 5_000_000n,
  expiresAt: new Date('2026-12-08T12:10:00Z'),
  merchantCommitment: '0xc0ffee',
  contract: VAULT,
};
const ev = (over = {}) => ({
  txHash: '0xtx',
  logIndex: 0,
  contract: VAULT,
  ref: '0xref',
  payer: '0xpayer',
  amountMinor: 5_000_000n,
  blockNumber: 10n,
  blockTime: new Date('2026-12-08T12:05:00Z'),
  merchantCommitment: '0xc0ffee',
  ...over,
});
const ok = { confirmations: 1n, seenTx: false };

test('section 9: every payment failure case gets its own verdict', () => {
  assert.equal(assessPayment(order, ev(), ok).verdict, 'paid');
  const under = assessPayment(order, ev({ amountMinor: 4_999_999n }), ok);
  assert.deepEqual(under, { verdict: 'underpaid', refundMinor: 4_999_999n });
  const over = assessPayment(order, ev({ amountMinor: 6_000_000n }), ok);
  assert.deepEqual(over, { verdict: 'overpaid', refundMinor: 1_000_000n });
  assert.equal(assessPayment(order, ev({ blockTime: new Date('2026-12-08T12:10:01Z') }), ok).verdict, 'late');
  assert.equal(assessPayment(order, ev({ merchantCommitment: '0xbad' }), ok).verdict, 'wrong_merchant');
  assert.equal(assessPayment(order, ev({ contract: '0x00000000000000000000000000000000000000bb' }), ok).verdict, 'wrong_contract');
  assert.equal(assessPayment(order, ev(), { ...ok, seenTx: true }).verdict, 'duplicate');
  assert.equal(assessPayment(order, ev({ reverted: true }), ok).verdict, 'reverted');
  assert.equal(assessPayment(order, ev(), { confirmations: 0n, seenTx: false }).verdict, 'waiting_confirmations');
  assert.equal(assessPayment({ ...order, status: 'paid' }, ev({ txHash: '0xother' }), ok).verdict, 'already_paid');
});

test('verdicts map to order statuses', () => {
  assert.equal(statusAfterVerdict('paid'), 'paid');
  assert.equal(statusAfterVerdict('overpaid'), 'paid');
  assert.equal(statusAfterVerdict('late'), 'needs_review');
  assert.equal(statusAfterVerdict('underpaid'), 'needs_review');
  assert.equal(statusAfterVerdict('duplicate'), null);
  assert.equal(statusAfterVerdict('reverted'), null);
});

test('merchant actions follow the order state machine', () => {
  assert.equal(canMerchantAct('accept', 'paid', 'purchase'), true);
  assert.equal(canMerchantAct('accept', 'awaiting_payment', 'purchase'), false);
  assert.equal(canMerchantAct('ready', 'accepted', 'booking'), false);
  assert.equal(canMerchantAct('check_in', 'accepted', 'booking'), true);
  assert.equal(canMerchantAct('accept_late', 'needs_review', 'purchase'), true);
});
