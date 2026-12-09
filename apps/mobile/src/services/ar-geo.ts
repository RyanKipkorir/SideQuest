import type { LatLng } from './types';

/** Compass bearing from `from` to `to`, in degrees clockwise from true north (0–360). */
export function bearingDeg(from: LatLng, to: LatLng): number {
  const φ1 = (from.latitude * Math.PI) / 180;
  const φ2 = (to.latitude * Math.PI) / 180;
  const Δλ = ((to.longitude - from.longitude) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/**
 * Where to draw a label in the AR scene. The scene's -Z axis is the direction the camera faced when
 * AR started (`headingAtStart`, from the compass; 0 on iOS, where the scene is aligned to north).
 * Real distances are squeezed into 4–18 m so near and far places stay readable, and labels are
 * lifted in rows so ones in the same direction do not overlap.
 */
export function arPosition(bearing: number, distanceM: number, headingAtStart: number, row = 0): [number, number, number] {
  const a = ((bearing - headingAtStart) * Math.PI) / 180;
  const r = Math.min(18, Math.max(4, 4 + distanceM / 120));
  const y = -0.2 + row * 0.9 + r * 0.04;
  return [Math.sin(a) * r, y, -Math.cos(a) * r];
}

/** Rows for labels whose bearings are within `spread` degrees of each other. */
export function labelRows(bearings: number[], spread = 12): number[] {
  const order = bearings.map((b, i) => ({ b, i })).sort((p, q) => p.b - q.b);
  const rows = new Array<number>(bearings.length).fill(0);
  for (let k = 1; k < order.length; k++) {
    const prev = order[k - 1];
    const cur = order[k];
    rows[cur.i] = cur.b - prev.b < spread ? (rows[prev.i] + 1) % 4 : 0;
  }
  return rows;
}
