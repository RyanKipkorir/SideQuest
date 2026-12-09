import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assessDailySteps,
  fromMinorUnits,
  fuseStepWindow,
  isOpenAt,
  mapPinsQuerySchema,
  toMinorUnits,
  updateStride,
} from '../dist/index.js';

// 2026-12-08 is a Tuesday. Nairobi is UTC+3.
const at = (isoUtc) => new Date(isoUtc);

test('isOpenAt: inside and outside a daytime range in the place’s timezone', () => {
  const hours = { tue: [['08:00', '18:00']] };
  assert.equal(isOpenAt(hours, 'Africa/Nairobi', at('2026-12-08T06:00:00Z')), true); // 09:00 local
  assert.equal(isOpenAt(hours, 'Africa/Nairobi', at('2026-12-08T04:30:00Z')), false); // 07:30 local
  assert.equal(isOpenAt(hours, 'Africa/Nairobi', at('2026-12-08T15:00:00Z')), false); // 18:00 local, closed
});

test('isOpenAt: overnight range spills into the next morning', () => {
  const hours = { mon: [['20:00', '02:00']] };
  assert.equal(isOpenAt(hours, 'Africa/Nairobi', at('2026-12-07T19:00:00Z')), true); // Mon 22:00
  assert.equal(isOpenAt(hours, 'Africa/Nairobi', at('2026-12-07T22:30:00Z')), true); // Tue 01:30
  assert.equal(isOpenAt(hours, 'Africa/Nairobi', at('2026-12-07T23:30:00Z')), false); // Tue 02:30
});

test('isOpenAt: no hours means closed', () => {
  assert.equal(isOpenAt({}, 'Africa/Nairobi', at('2026-12-08T09:00:00Z')), false);
});

test('minor units round-trip exactly', () => {
  assert.equal(toMinorUnits('1250.5', 'KES'), '125050');
  assert.equal(fromMinorUnits('125050', 'KES'), '1250.50');
  assert.equal(toMinorUnits('0.000001', 'USDC'), '1');
  assert.throws(() => toMinorUnits('0.0000001', 'USDC'));
  assert.equal(fromMinorUnits('2500000', 'USDC'), '2.50');
  assert.throws(() => toMinorUnits('1.234', 'KES'));
  assert.throws(() => toMinorUnits('-5', 'KES'));
});

test('map query: bbox parsing and limits', () => {
  const ok = mapPinsQuerySchema.parse({ bbox: '36.7,-1.4,36.9,-1.2', types: 'food,stay', openNow: 'true' });
  assert.deepEqual(ok.bbox, [36.7, -1.4, 36.9, -1.2]);
  assert.deepEqual(ok.types, ['food', 'stay']);
  assert.equal(ok.openNow, true);
  assert.equal(mapPinsQuerySchema.safeParse({ bbox: '0,0,10,10' }).success, false); // too large
  assert.equal(mapPinsQuerySchema.safeParse({ bbox: '36.9,-1.4,36.7,-1.2' }).success, false); // west > east
  assert.equal(mapPinsQuerySchema.safeParse({ bbox: '36.7,-1.4,36.9,-1.2', types: 'boats' }).success, false);
});

test('fuseStepWindow: sensors agree → pedometer count, stride learned', () => {
  const r = fuseStepWindow({ seconds: 60, pedometerSteps: 110, gpsDistanceM: 82 });
  assert.equal(r.source, 'pedometer');
  assert.equal(r.steps, 110);
  assert.ok(Math.abs(r.observedStride - 0.745) < 0.01);
});

test('fuseStepWindow: phone in a bag → steps from GPS distance', () => {
  const r = fuseStepWindow({ seconds: 60, pedometerSteps: 5, gpsDistanceM: 90 }, 0.75);
  assert.equal(r.source, 'gps');
  assert.equal(r.steps, 120);
});

test('fuseStepWindow: vehicle speed drops the window', () => {
  const r = fuseStepWindow({ seconds: 60, pedometerSteps: 300, gpsDistanceM: 800 });
  assert.equal(r.source, 'vehicle');
  assert.equal(r.steps, 0);
});

test('fuseStepWindow: shaking in place is capped at human cadence', () => {
  const r = fuseStepWindow({ seconds: 60, pedometerSteps: 900, gpsDistanceM: 2 });
  assert.equal(r.source, 'capped');
  assert.equal(r.steps, 230);
});

test('fuseStepWindow: counts far above what the distance allows are cut to the distance', () => {
  const r = fuseStepWindow({ seconds: 60, pedometerSteps: 200, gpsDistanceM: 20 }, 0.75);
  assert.equal(r.source, 'capped');
  assert.equal(r.steps, 27);
});

test('fuseStepWindow: treadmill (no GPS) keeps the pedometer', () => {
  assert.deepEqual(fuseStepWindow({ seconds: 60, pedometerSteps: 140, gpsDistanceM: null }), { steps: 140, source: 'pedometer' });
});

test('updateStride moves slowly and stays human', () => {
  assert.equal(updateStride(0.75, 0.85), 0.76);
  assert.equal(updateStride(0.75, 50), 0.895);
});

test('assessDailySteps flags impossible days', () => {
  const base = { source: 'fused', timezone: 'Africa/Nairobi' };
  assert.equal(assessDailySteps({ ...base, steps: 8000 }, 6 * 3600).confidence, 'device');
  assert.equal(assessDailySteps({ ...base, steps: 8000, gpsDistanceM: 3000, gpsEstimatedSteps: 4000 }, 6 * 3600).confidence, 'gps_backed');
  assert.equal(assessDailySteps({ ...base, steps: 20000 }, 60 * 60).confidence, 'suspicious');
  assert.equal(assessDailySteps({ ...base, steps: 8000, gpsDistanceM: 50, gpsEstimatedSteps: 4000 }, 6 * 3600).confidence, 'suspicious');
});
