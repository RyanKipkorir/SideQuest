import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_TIER_RULES,
  effectiveJoinLevel,
  levelForXp,
  seasonDrop,
  xpAtLevelStart,
  xpToNext,
} from '../dist/index.js';

test('each level costs 25–30% more XP than the last', () => {
  for (let l = 1; l < 20; l++) {
    const ratio = xpToNext(l + 1) / xpToNext(l);
    assert.ok(ratio >= 1.24 && ratio <= 1.31, `level ${l}: ratio ${ratio}`);
  }
});

test('levelForXp and xpAtLevelStart agree at every boundary', () => {
  for (let l = 1; l < 15; l++) {
    const start = xpAtLevelStart(l);
    assert.equal(levelForXp(start), l);
    if (start > 0) assert.equal(levelForXp(start - 1), l - 1);
  }
});

test('tier create and join levels match the brief', () => {
  const expected = { spark: [1, 1], trailblaze: [3, 1], pursuit: [5, 3], odyssey: [7, 5], epic: [9, 6] };
  for (const [tier, [create, join]] of Object.entries(expected)) {
    assert.equal(DEFAULT_TIER_RULES[tier].createLevel, create);
    assert.equal(DEFAULT_TIER_RULES[tier].joinLevel, join);
  }
});

test('join level can be raised by the creator, never lowered', () => {
  assert.equal(effectiveJoinLevel('pursuit'), 3);
  assert.equal(effectiveJoinLevel('pursuit', 1), 3);
  assert.equal(effectiveJoinLevel('pursuit', 6), 6);
});

test('season drop: one level down, XP at level start, floor 1, peak kept', () => {
  assert.deepEqual(seasonDrop({ level: 5, peakLevel: 5 }), { level: 4, xp: xpAtLevelStart(4), peakLevel: 5 });
  assert.deepEqual(seasonDrop({ level: 1, peakLevel: 3 }), { level: 1, xp: 0, peakLevel: 3 });
});

import { friendLink, parseFriendLink, usernameSchema } from '../dist/index.js';

test('friend links round-trip and reject junk', () => {
  assert.equal(parseFriendLink(friendLink('kip_ryan')), 'kip_ryan');
  assert.equal(parseFriendLink('https://sidequest.app/u/Kip_Ryan'), 'kip_ryan');
  assert.equal(parseFriendLink('@kipryan100'), 'kipryan100');
  assert.equal(parseFriendLink('0x2840000000000000000000000000000000000000'), null);
  assert.equal(parseFriendLink('sidequest://u/ab'), null);
  assert.equal(parseFriendLink('sidequest://u/../../admin'), null);
});

test('usernames are normalised to lowercase and validated', () => {
  assert.equal(usernameSchema.parse(' KipRyan '), 'kipryan');
  assert.equal(usernameSchema.safeParse('no spaces').success, false);
  assert.equal(usernameSchema.safeParse('ab').success, false);
});
