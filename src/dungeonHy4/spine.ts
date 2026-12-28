/**
 * Corridor plan spines — gentle wind with ribbon self-clearance.
 * One builder for flat halls and slope grade bodies.
 */
import {
  CELL_SIZE,
  CURVE_AMP_MAX,
  CURVE_AMP_MIN,
  CURVE_MIN_CELLS,
  HY4_H,
  HY4_W,
  WIND_BENDS_MAX,
} from './config';
import {
  minTurnRadiusMeters,
  pathXzClearsMeters,
  polylineLength,
  ribbonSelfClearMeters,
  SLOPE_CLEARANCE_M,
} from './slope';

type Rng = () => number;
type GPt = { x: number; z: number };

export type WindOpts = {
  /** Grow arc length toward at least this (cells). */
  minLenCells?: number;
  /**
   * Prefer lateral wind even on short spans (slope grades).
   * Without this, span < 0.6·CURVE_MIN forces lobes=1 → always straight.
   */
  preferWind?: boolean;
};

function clampPlay(x: number, z: number, margin = 2.2): GPt {
  return {
    x: Math.max(margin, Math.min(HY4_W - 1 - margin, x)),
    z: Math.max(margin, Math.min(HY4_H - 1 - margin, z)),
  };
}

function densifyControl(wps: GPt[], n = 48): GPt[] {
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

function toMeters(pts: readonly GPt[]): { x: number; z: number }[] {
  return pts.map((p) => ({ x: p.x * CELL_SIZE, z: p.z * CELL_SIZE }));
}

/**
 * Multi-lobe wind A → B (grid cells).
 * Self-clear ≥ full ribbon width; amp limited by plan R.
 *
 * @param minLenCellsOrOpts  legacy number or WindOpts
 */
export function windingWaypoints(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  halfW: number,
  rng: Rng,
  minLenCellsOrOpts: number | WindOpts = 0
): GPt[] {
  const opts: WindOpts =
    typeof minLenCellsOrOpts === 'number'
      ? { minLenCells: minLenCellsOrOpts }
      : minLenCellsOrOpts;
  const need = Math.max(0, opts.minLenCells ?? 0);
  const preferWind = !!opts.preferWind;

  const span = Math.hypot(bx - ax, bz - az) || 1;
  const ux = (bx - ax) / span;
  const uz = (bz - az) / span;
  const px = -uz;
  const pz = ux;
  const sign = rng() < 0.5 ? 1 : -1;
  const t1 = 0.28 + rng() * 0.06;
  const t2 = 0.5;
  const t3 = 0.72 + rng() * 0.05;

  const fullWMeters = Math.max(2 * halfW * CELL_SIZE, CELL_SIZE * 0.5);
  // Self-clear uses full ribbon width; amp R can be softer so short grades wind
  const selfClearM = ribbonSelfClearMeters(fullWMeters);
  const rMeshCells = minTurnRadiusMeters(fullWMeters) / CELL_SIZE;
  // Plan amp radius: R ≥ max(W, clearance) — not W/κ_slack (that killed short winds)
  const rAmpCells =
    Math.max(fullWMeters, SLOPE_CLEARANCE_M) / CELL_SIZE;
  const rForAmp = preferWind
    ? Math.min(rMeshCells, Math.max(rAmpCells, span * 0.35))
    : rMeshCells;

  const maxAmpByRadius = (span * span) / (12 * Math.max(rForAmp, 1e-6));

  const maxSafeAmp = Math.min(
    span * CURVE_AMP_MAX * 1.2,
    Math.max(halfW * 1.8, span * 0.18) +
      (need > span ? (need - span) * 0.12 : 0),
    Math.min(HY4_W, HY4_H) * 0.16,
    maxAmpByRadius
  );

  // Short spans still get real lateral amp when preferWind (slopes)
  const baseAmp = preferWind
    ? Math.min(
        maxSafeAmp,
        Math.max(halfW * 0.9, span * 0.14) +
          rng() * Math.max(0.15, span * 0.12)
      )
    : span < CURVE_MIN_CELLS * 0.5
      ? Math.min(maxSafeAmp, span * 0.08 + rng() * span * 0.04)
      : Math.min(
          maxSafeAmp,
          (CURVE_AMP_MIN * 0.7 +
            rng() * (CURVE_AMP_MAX - CURVE_AMP_MIN) * 0.5) *
            span
        );

  const at = (t: number, lat: number) =>
    clampPlay(ax + ux * span * t + px * lat, az + uz * span * t + pz * lat);

  const build = (amp: number, lobes: 1 | 2 | 3): GPt[] => {
    if (lobes === 1 || amp < 1e-4) {
      return [
        { x: ax, z: az },
        { x: bx, z: bz },
      ];
    }
    if (lobes === 3) {
      return [
        { x: ax, z: az },
        at(t1, sign * amp),
        at(t2, -sign * amp * 0.95),
        at(t3, sign * amp * 0.8),
        { x: bx, z: bz },
      ];
    }
    return [
      { x: ax, z: az },
      at(t1, sign * amp),
      at(t3, -sign * amp * 0.85),
      { x: bx, z: bz },
    ];
  };

  const clears = (wps: GPt[]): boolean =>
    pathXzClearsMeters(toMeters(wps), selfClearM);

  let amp = Math.min(Math.max(baseAmp, 0), maxSafeAmp);

  // Default to 2-lobe wind whenever we can place amp (preferWind or long enough)
  let lobes: 1 | 2 | 3 = 2;
  if (!preferWind) {
    if (span < CURVE_MIN_CELLS * 0.6 && need <= span * 1.15) {
      lobes = 1;
    } else if (
      need > span * 1.15 ||
      (span >= CURVE_MIN_CELLS && WIND_BENDS_MAX >= 2)
    ) {
      lobes = 2;
    }
  } else if (span < 2.2) {
    // Tiny rim gap — one-lobe soft arc only if amp allows
    lobes = amp > 1e-3 ? 2 : 1;
  }

  let best = build(amp, lobes);
  let bestLen = polylineLength(densifyControl(best));

  if (!clears(best)) {
    // Step amp down before giving up on wind
    let rescued = false;
    for (const aTry of [amp * 0.7, amp * 0.45, amp * 0.25]) {
      if (aTry < 1e-3) break;
      const trial = build(aTry, 2);
      if (clears(trial)) {
        best = trial;
        bestLen = polylineLength(densifyControl(trial));
        amp = aTry;
        lobes = 2;
        rescued = true;
        break;
      }
    }
    if (!rescued) {
      best = build(0, 1);
      bestLen = polylineLength(densifyControl(best));
      amp = 0;
      lobes = 1;
    }
  }

  // Grow length for grade budget — prefer wind growth over endpoint stretch
  if (need > 1e-6) {
    for (let k = 0; k < 20; k++) {
      if (bestLen + 1e-6 >= need) break;
      const nextAmp = Math.min(maxSafeAmp, Math.max(amp, 0.08) * 1.08 + 0.1);
      let nextLobes: 1 | 2 | 3 = lobes === 1 ? 2 : lobes;
      if (k > 4 && nextLobes < 3 && preferWind) nextLobes = 3;
      const trial = build(nextAmp, nextLobes);
      if (!clears(trial)) break;
      const len = polylineLength(densifyControl(trial));
      if (len + 1e-6 >= bestLen) {
        best = trial;
        bestLen = len;
        amp = nextAmp;
        lobes = nextLobes;
      } else break;
    }
  }

  if (!clears(best)) {
    return [
      { x: ax, z: az },
      { x: bx, z: bz },
    ];
  }
  return best;
}
