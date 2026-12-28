/**
 * Corridor plan spines — cubic S, with optional length stretch for grade.
 */
import {
  CELL_SIZE,
  CURVE_AMP_MAX,
  CURVE_AMP_MIN,
  CURVE_MIN_CELLS,
  HY3_H,
  HY3_W,
  MIN_SLOPE_WIDTH_M,
  SLOPE_KAPPA_HW_SLACK,
  WIND_BENDS_MAX,
} from './config';
import { polylineLength } from './slope';

type Rng = () => number;
type GPt = { x: number; z: number };

function clampPlay(x: number, z: number, margin = 2.2): GPt {
  return {
    x: Math.max(margin, Math.min(HY3_W - 1 - margin, x)),
    z: Math.max(margin, Math.min(HY3_H - 1 - margin, z)),
  };
}

function densifyControl(wps: GPt[], n = 40): GPt[] {
  if (wps.length < 2) return wps;
  const out: GPt[] = [];
  for (let s = 0; s < wps.length - 1; s++) {
    const a = wps[s]!;
    const b = wps[s + 1]!;
    const segs = Math.max(4, Math.ceil(n / (wps.length - 1)));
    for (let i = 0; i < segs; i++) {
      const t = i / segs;
      out.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  out.push(wps[wps.length - 1]!);
  return out;
}

/**
 * Cubic S-curve mouth A → B (grid cells).
 * When `minLenCells` is set, grows lateral amp until control polyline
 * length ≥ need (inter-story grade budget).
 */
export function windingWaypoints(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfW: number,
  rng: Rng,
  minLenCells = 0
): GPt[] {
  const span = Math.hypot(bx - ax, bz - az) || 1;
  const ux = (bx - ax) / span;
  const uz = (bz - az) / span;
  const px = -uz;
  const pz = ux;
  const sign = rng() < 0.5 ? 1 : -1;
  const t1 = 0.28 + rng() * 0.06;
  const t2 = 0.5;
  const t3 = 0.72 + rng() * 0.05;
  const need = Math.max(0, minLenCells);

  // Sloped: gentle continuous curve. Min centerline radius scales with width:
  //   R_min = hw / SLOPE_KAPPA_HW_SLACK  (and at least full min width).
  const forSlope = need > 1e-6;
  const hwM = Math.max(halfW * CELL_SIZE, forSlope ? MIN_SLOPE_WIDTH_M * 0.5 : 0);
  // R_min = hw / slack; also ≥ full min width (conservative multi-bend factor 1.25)
  const rMinCells = forSlope
    ? Math.max(
        (hwM / CELL_SIZE / SLOPE_KAPPA_HW_SLACK) * 1.25,
        (MIN_SLOPE_WIDTH_M / CELL_SIZE) * 1.25
      )
    : 0;
  // Shallow-arc amp bound: R ≈ chord²/(8a)  ⇒  a ≲ chord²/(8R)
  // Use full-span for multi-lobe (tighter local R than single arc)
  const maxAmpByRadius =
    rMinCells > 1e-6
      ? (span * span) / (12 * rMinCells)
      : Number.POSITIVE_INFINITY;

  const maxSafeAmp = Math.min(
    span * CURVE_AMP_MAX * (forSlope ? 1.15 : 1.5),
    Math.max(halfW * (forSlope ? 2.2 : 2.5), span * (forSlope ? 0.22 : 0.22)) +
      (need > span ? (need - span) * 0.14 : 0),
    Math.min(HY3_W, HY3_H) * (forSlope ? 0.16 : 0.18),
    maxAmpByRadius
  );

  const baseAmp =
    span < CURVE_MIN_CELLS * 0.5
      ? Math.min(maxSafeAmp, span * (forSlope ? 0.1 : 0.1) + rng() * span * 0.05)
      : Math.min(
          maxSafeAmp,
          (forSlope
            ? CURVE_AMP_MIN * 0.75 + rng() * (CURVE_AMP_MAX - CURVE_AMP_MIN) * 0.55
            : CURVE_AMP_MIN + rng() * (CURVE_AMP_MAX - CURVE_AMP_MIN)) * span
        );

  const at = (t: number, lat: number) =>
    clampPlay(ax + ux * span * t + px * lat, az + uz * span * t + pz * lat);

  const build = (amp: number, lobes: 2 | 3 | 4): GPt[] => {
    if (lobes >= 4) {
      return [
        { x: ax, z: az },
        at(0.2, sign * amp),
        at(0.4, -sign * amp * 1.05),
        at(0.6, sign * amp * 1.0),
        at(0.8, -sign * amp * 0.75),
        { x: bx, z: bz },
      ];
    }
    if (lobes === 3 || span >= CURVE_MIN_CELLS || need > span * 1.1) {
      return [
        { x: ax, z: az },
        at(t1, sign * amp),
        at(t2, -sign * amp * 1.05),
        at(t3, sign * amp * 0.85),
        { x: bx, z: bz },
      ];
    }
    return [
      { x: ax, z: az },
      at(t1, sign * amp),
      at(t3, -sign * amp * 0.9),
      { x: bx, z: bz },
    ];
  };

  let amp = Math.max(baseAmp, need > span ? (need - span) * 0.2 : baseAmp);
  amp = Math.min(amp, maxSafeAmp);
  // Slopes: 2–3 gentle bends only (4-lobe S cusps hard)
  let lobes: 2 | 3 | 4 = forSlope
    ? need > span * 1.2
      ? 3
      : 2
    : need > span * 1.05 || (span >= CURVE_MIN_CELLS && WIND_BENDS_MAX >= 2)
      ? 3
      : 2;
  if (!forSlope && need > span * 1.25) lobes = 4;

  let best = build(amp, lobes);
  let bestLen = polylineLength(densifyControl(best));

  if (need <= 1e-6) return best;

  for (let k = 0; k < 20; k++) {
    if (bestLen + 1e-6 >= need) break;
    // Grow path with more lobes first; amp only a little (keeps radius large)
    if (k > 2 && lobes < 4) lobes = (lobes + 1) as 2 | 3 | 4;
    amp = Math.min(maxSafeAmp, amp * 1.08 + 0.15);
    const trial = build(amp, lobes);
    const len = polylineLength(densifyControl(trial));
    if (len >= bestLen) {
      best = trial;
      bestLen = len;
    }
  }

  return best;
}
