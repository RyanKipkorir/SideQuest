/**
 * LIVE step fusion: checks the pedometer against GPS distance, one minute at a time.
 *
 * The rules live in @sidequest/shared (fuseStepWindow) so the server can apply the same ones.
 * Here we only collect the inputs while the app is open:
 * - pedometer steps per window (fed in by useStepCounter),
 * - metres moved between accurate GPS fixes in the same window (only if location permission is
 *   already granted; this never asks for it, and never runs in the background).
 *
 * Each window's verdict is stored as an adjustment to the raw pedometer count (for example −300
 * for a matatu ride the pedometer counted as steps), so the day's total is raw + adjustment.
 * Mocked GPS fixes (Android reports them) are ignored.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { STEP_LIMITS, fuseStepWindow, updateStride } from '@sidequest/shared';

const WINDOW_MS = 60_000;
const DAY_PREFIX = 'sidequest.stepfusion.';
const STRIDE_KEY = 'sidequest.stride';

export type FusionDay = {
  /** Fused minus raw, summed over the windows processed today. */
  adjust: number;
  gpsDistanceM: number;
  gpsEstimatedSteps: number;
  vehicleStepsDropped: number;
  windows: number;
};

const emptyDay = (): FusionDay => ({ adjust: 0, gpsDistanceM: 0, gpsEstimatedSteps: 0, vehicleStepsDropped: 0, windows: 0 });

function haversineM(a: Location.LocationObjectCoords, b: Location.LocationObjectCoords) {
  const R = 6_371_000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitude - a.latitude);
  const dLng = toRad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.latitude)) * Math.cos(toRad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export async function loadFusionDay(day: string): Promise<FusionDay> {
  const raw = await AsyncStorage.getItem(DAY_PREFIX + day).catch(() => null);
  return raw ? { ...emptyDay(), ...(JSON.parse(raw) as Partial<FusionDay>) } : emptyDay();
}

export class StepFusion {
  private day: string;
  private state: FusionDay = emptyDay();
  private stride: number = STEP_LIMITS.defaultStride;
  private windowStart = Date.now();
  private windowSteps = 0;
  private windowDist = 0;
  private gpsSeen = false;
  private lastFix?: Location.LocationObjectCoords;
  private sub?: Location.LocationSubscription;
  private timer?: ReturnType<typeof setInterval>;

  constructor(
    day: string,
    private readonly onChange: (state: FusionDay) => void,
  ) {
    this.day = day;
  }

  async start() {
    this.state = await loadFusionDay(this.day);
    const stride = Number(await AsyncStorage.getItem(STRIDE_KEY).catch(() => null));
    if (stride >= STEP_LIMITS.minStride && stride <= STEP_LIMITS.maxStride) this.stride = stride;
    this.onChange(this.state);
    this.windowStart = Date.now();
    this.timer = setInterval(() => this.closeWindow(), WINDOW_MS);

    const perm = await Location.getForegroundPermissionsAsync().catch(() => null);
    if (!perm?.granted) return; // pedometer only; we never prompt from here
    this.sub = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.High, distanceInterval: 5, timeInterval: 5_000 },
      (pos) => this.onFix(pos),
    ).catch(() => undefined);
  }

  stop() {
    this.closeWindow();
    if (this.timer) clearInterval(this.timer);
    this.sub?.remove();
    this.sub = undefined;
  }

  /** Midnight: start a fresh day with no adjustment. */
  async rollover(day: string) {
    this.closeWindow();
    this.day = day;
    this.state = await loadFusionDay(day);
    this.onChange(this.state);
  }

  addSteps(n: number) {
    if (n > 0) this.windowSteps += n;
  }

  private onFix(pos: Location.LocationObject) {
    const c = pos.coords;
    if (pos.mocked) return; // spoofed location: never counts
    if (c.accuracy == null || c.accuracy > STEP_LIMITS.maxAccuracy) return;
    this.gpsSeen = true;
    if (this.lastFix) {
      const d = haversineM(this.lastFix, c);
      // Moves smaller than the fixes' own uncertainty are GPS jitter while standing still.
      if (d < Math.max(c.accuracy, this.lastFix.accuracy ?? 0, 5)) return;
      this.windowDist += d;
    }
    this.lastFix = c;
  }

  private closeWindow() {
    const seconds = (Date.now() - this.windowStart) / 1000;
    const ped = this.windowSteps;
    const dist = this.gpsSeen ? this.windowDist : null;
    this.windowStart = Date.now();
    this.windowSteps = 0;
    this.windowDist = 0;
    this.gpsSeen = false;
    if (ped === 0 && !dist) return;

    const r = fuseStepWindow({ seconds, pedometerSteps: ped, gpsDistanceM: dist }, this.stride);
    this.state = {
      adjust: this.state.adjust + (r.steps - ped),
      gpsDistanceM: this.state.gpsDistanceM + (r.source === 'vehicle' ? 0 : dist ?? 0),
      gpsEstimatedSteps: this.state.gpsEstimatedSteps + (r.source === 'gps' ? r.steps : 0),
      vehicleStepsDropped: this.state.vehicleStepsDropped + (r.source === 'vehicle' ? ped : 0),
      windows: this.state.windows + 1,
    };
    if (r.observedStride) {
      this.stride = updateStride(this.stride, r.observedStride);
      AsyncStorage.setItem(STRIDE_KEY, String(this.stride)).catch(() => {});
    }
    AsyncStorage.setItem(DAY_PREFIX + this.day, JSON.stringify(this.state)).catch(() => {});
    this.onChange(this.state);
  }
}
