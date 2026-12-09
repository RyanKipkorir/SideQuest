import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEMO_EXPERIENCE,
  REGISTRATION_FEE_MINOR,
  currentStreak,
  formatUsdc,
  judgeExperience,
  merchantTierForCount,
  monthsBetween,
  platformFee,
  xpAtLevelStart,
} from '../dist/index.js';

test('merchant tiers follow the monthly transaction count', () => {
  const tier = (n) => merchantTierForCount(n).tier;
  assert.equal(tier(0), 'starter');
  assert.equal(tier(99), 'starter');
  assert.equal(tier(100), 'bronze');
  assert.equal(tier(999), 'bronze');
  assert.equal(tier(1000), 'silver');
  assert.equal(tier(10_000), 'silver');
  assert.equal(tier(10_001), 'gold');
  assert.equal(merchantTierForCount(500).feeMinor, 1_000_000n);
  assert.equal(merchantTierForCount(5000).feeMinor, 10_000_000n);
  assert.equal(merchantTierForCount(50_000).feeMinor, 100_000_000n);
  assert.throws(() => merchantTierForCount(-1));
  assert.equal(REGISTRATION_FEE_MINOR, 1_000_000n);
});

test('0.3% platform fee rounds down', () => {
  assert.equal(platformFee(1_000_000n), 3_000n); // 1 USDC → 0.003
  assert.equal(platformFee(333n), 0n);
  assert.equal(platformFee(10_000n), 30n);
  assert.equal(formatUsdc(1_000_000n), '1');
  assert.equal(formatUsdc(3_000n), '0.003');
});

test('months between two dates', () => {
  assert.deepEqual(monthsBetween(new Date('2026-10-15'), new Date('2027-01-02')), ['2026-11', '2026-12']);
  assert.deepEqual(monthsBetween(new Date('2026-12-01'), new Date('2026-12-31')), []);
});

const day = (i, steps, confidence = 'gps_backed') => ({ day: `2026-12-${String(i).padStart(2, '0')}`, steps, confidence });

test('experience: steps are capped per day and discounted when not GPS-backed', () => {
  const v = judgeExperience({ stepDays: [day(1, 40_000), day(2, 10_000, 'device'), day(3, 90_000, 'suspicious')], quests: [], checkpoints: 0, merchantVisits: {}, upheldReports: 0 });
  const steps = v.breakdown.find((l) => l.source === 'steps');
  assert.equal(steps.xp, 15 + 8);
  assert.match(steps.note, /1 day\(s\) looked faked/);
});

test('experience: unverified quests and quiet created quests do not count', () => {
  const v = judgeExperience({ stepDays: [], ...DEMO_EXPERIENCE });
  const by = Object.fromEntries(v.breakdown.map((l) => [l.source, l.xp]));
  assert.equal(by.quests, 20 + 20 + 40 + 80);
  assert.equal(by.created, 30);
  assert.equal(by.checkpoints, 45);
  assert.equal(by.merchants, (3 + 1) * 10, 'visits capped at 3 per business');
  assert.equal(v.xp, 160 + 30 + 45 + 40);
  assert.ok(v.xpIntoLevel >= 0 && v.xpIntoLevel < v.xpForNext);
  assert.equal(v.xp - v.xpIntoLevel, xpAtLevelStart(v.level));
});

test('experience: streaks, penalties, titles and unlocks', () => {
  const days = [day(1, 5000), day(2, 5000), day(3, 1000), day(4, 4000), day(5, 6000), day(6, 3500)];
  assert.equal(currentStreak(days), 3);
  const fresh = judgeExperience({ stepDays: [], quests: [], checkpoints: 0, merchantVisits: {}, upheldReports: 2 });
  assert.equal(fresh.xp, 0, 'never below zero');
  assert.equal(fresh.level, 1);
  assert.equal(fresh.title, 'Rookie');
  assert.deepEqual(fresh.canCreate, ['spark']);
  assert.equal(fresh.nextUnlock, 'Level 3: create Trailblaze quests');

  const veteran = judgeExperience({
    stepDays: [],
    quests: Array.from({ length: 10 }, (_, i) => ({ id: `e${i}`, tier: 'epic', role: 'joined', verified: true, completedAt: '2026-12-01' })),
    checkpoints: 0,
    merchantVisits: {},
    upheldReports: 0,
  });
  assert.ok(veteran.level >= 9);
  assert.equal(veteran.title, 'Legend');
  assert.ok(veteran.canCreate.includes('epic'));
});
