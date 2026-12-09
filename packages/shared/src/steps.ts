import { z } from 'zod';

/**
 * Step counting that combines the phone's pedometer with GPS distance.
 *
 * The pedometer alone over-counts (shaking the phone, a bumpy matatu ride) and under-counts
 * (phone in a bag, Android not counting while the app is closed). GPS alone drifts when you
 * stand still and cannot tell walking from driving. Together they check each other:
 *
 * - Movement is cut into short windows (about a minute). For each window we know the pedometer
 *   steps, the GPS distance (only from fixes with good accuracy), and the time.
 * - Faster than a person can run → vehicle: the window's steps are dropped.
 * - Pedometer and GPS agree (the implied stride is human) → keep the pedometer count, and learn
 *   the player's stride from it.
 * - GPS shows walking but the pedometer saw almost nothing (phone in a bag) → estimate steps
 *   from distance ÷ learned stride.
 * - Pedometer counts with no GPS movement (treadmill, indoors, or shaking) → keep it, but never
 *   above a human cadence.
 */

export const STEP_LIMITS = {
  /** Steps per minute. Elite sprinters reach about 240. */
  maxCadence: 230,
  /** Metres per second. Above this the player is in a vehicle. */
  maxFootSpeed: 6.5,
  /** Plausible stride, metres. */
  minStride: 0.3,
  maxStride: 2.2,
  defaultStride: 0.75,
  /** Ignore GPS fixes worse than this, metres. */
  maxAccuracy: 30,
  /** A day above this is not believable. */
  maxDailySteps: 100_000,
} as const;

export type StepWindow = {
  /** Window length in seconds. */
  seconds: number;
  /** Steps the pedometer counted in the window. */
  pedometerSteps: number;
  /** Metres moved according to accurate GPS fixes, or null when there was no usable GPS. */
  gpsDistanceM: number | null;
};

export type StepWindowResult = {
  steps: number;
  source: 'pedometer' | 'gps' | 'capped' | 'vehicle' | 'idle';
  /** Stride observed in this window when both sensors agreed, for calibration. */
  observedStride?: number;
};

/** Decides how many steps one window really had. Pure, so the server can rerun it on raw samples. */
export function fuseStepWindow(w: StepWindow, stride: number = STEP_LIMITS.defaultStride): StepWindowResult {
  const minutes = Math.max(w.seconds, 1) / 60;
  const cadenceCap = Math.round(STEP_LIMITS.maxCadence * minutes);
  const ped = Math.max(0, Math.round(w.pedometerSteps));
  const dist = w.gpsDistanceM;

  if (dist != null && dist / Math.max(w.seconds, 1) > STEP_LIMITS.maxFootSpeed) return { steps: 0, source: 'vehicle' };

  if (dist != null && dist >= 10) {
    const fromGps = Math.round(dist / stride);
    if (ped > 0) {
      const implied = dist / ped;
      if (implied >= STEP_LIMITS.minStride && implied <= STEP_LIMITS.maxStride) {
        return { steps: Math.min(ped, cadenceCap), source: ped > cadenceCap ? 'capped' : 'pedometer', observedStride: implied };
      }
    }
    // The pedometer missed most of a walk the GPS clearly saw.
    if (ped < fromGps * 0.5) return { steps: Math.min(fromGps, cadenceCap), source: 'gps' };
    // The pedometer counted far more than the distance allows (shaking): trust the distance.
    return { steps: Math.min(fromGps, cadenceCap), source: 'capped' };
  }

  if (ped === 0) return { steps: 0, source: 'idle' };
  return ped > cadenceCap ? { steps: cadenceCap, source: 'capped' } : { steps: ped, source: 'pedometer' };
}

/** Moves the learned stride toward a new observation, slowly, so one odd window cannot skew it. */
export function updateStride(current: number, observed: number, weight = 0.1): number {
  const clamped = Math.min(STEP_LIMITS.maxStride, Math.max(STEP_LIMITS.minStride, observed));
  return Math.round((current * (1 - weight) + clamped * weight) * 1000) / 1000;
}

// ---------- Daily totals sent to the server ----------

export const STEP_SOURCES = ['pedometer', 'fused', 'health_connect', 'healthkit'] as const;
export type StepSource = (typeof STEP_SOURCES)[number];

export const dailyStepsSchema = z
  .object({
    steps: z.number().int().min(0).max(STEP_LIMITS.maxDailySteps),
    /** Metres from accurate GPS fixes counted into `steps`, if any. */
    gpsDistanceM: z.number().min(0).max(300_000).optional(),
    /** Steps that came from GPS distance rather than the pedometer. */
    gpsEstimatedSteps: z.number().int().min(0).max(STEP_LIMITS.maxDailySteps).optional(),
    /** Steps dropped because the player was in a vehicle. */
    vehicleStepsDropped: z.number().int().min(0).max(STEP_LIMITS.maxDailySteps).optional(),
    source: z.enum(STEP_SOURCES),
    /** Player's timezone, so the day boundary is theirs. */
    timezone: z.string().max(64),
  })
  .strict();
export type DailyStepsInput = z.infer<typeof dailyStepsSchema>;

export const stepDaySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export type StepConfidence = 'device' | 'gps_backed' | 'suspicious';

/**
 * How much the server trusts a day's total. Only the server's verdict is used for rewards.
 * `suspicious` days are stored but earn nothing until reviewed.
 */
export function assessDailySteps(input: DailyStepsInput, elapsedSecondsInDay: number): { confidence: StepConfidence; reasons: string[] } {
  const reasons: string[] = [];
  const maxPossible = Math.ceil((STEP_LIMITS.maxCadence * Math.max(elapsedSecondsInDay, 0)) / 60);
  if (input.steps > maxPossible) reasons.push('more steps than the time elapsed allows');
  if (input.gpsEstimatedSteps != null && input.gpsEstimatedSteps > input.steps) reasons.push('GPS-estimated steps exceed the total');
  if (input.gpsDistanceM != null && input.gpsEstimatedSteps) {
    const stride = input.gpsDistanceM / input.gpsEstimatedSteps;
    if (stride < STEP_LIMITS.minStride || stride > STEP_LIMITS.maxStride) reasons.push('stride outside human range');
  }
  if (reasons.length) return { confidence: 'suspicious', reasons };
  return { confidence: input.gpsDistanceM && input.gpsDistanceM > 0 ? 'gps_backed' : 'device', reasons };
}
