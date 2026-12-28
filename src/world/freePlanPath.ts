/**
 * Shared free-plan path language (walls + vertical floors / cliffs).
 *
 * Live walls (collision-facing): polyline → free spine (RDP / VW) → facet panels
 * (subdivide long edges only; corners stay hard). No Chaikin / min-turn fillet.
 *
 * freePlanCurvePanels keeps the old smooth path for legacy / visual experiments.
 * Consumers only extrude; they do not reimplement station policy.
 */
import { CELL_SIZE } from './dungeonTypes';
import { planDist, planDistToSeg, type PlanPt } from './planEdges';

export type { PlanPt };

/**
 * RDP epsilon — collapses pure H/V stairs (~0.71c max dev) into free spines.
 * Spine stays angular; density for curves comes from Chaikin + panel resample.
 */
export const PLAN_RDP_EPS = CELL_SIZE * 0.75;

/**
 * Visvalingam min triangle area (world m²) — cave organic spine when cheaper.
 */
export const PLAN_VW_AREA = CELL_SIZE * CELL_SIZE * 0.5;

/**
 * Min freeform / B spacing (world m) — never denser than this (poly budget).
 * Not the target sample rate; see PLAN_PANEL_LEN.
 */
export const PLAN_B_MIN_SEG = 0.35;

/**
 * Target plan length of one freeform wall panel (world m).
 * ~half-cell: readable freeform without 0.2m densify blowing the frame budget.
 * (0.2m target was ~6× panels → 80k+ wall tris + multi-second builds.)
 */
export const PLAN_PANEL_LEN = CELL_SIZE * 0.5;

/** Drop residual crumbs shorter than freeform min after resample. */
export const PLAN_MIN_SEG = PLAN_B_MIN_SEG;

/** Chaikin corner-cut iterations on free spine → continuous plan curve. */
export const PLAN_CHAIKIN_ITERS = 3;

/**
 * @deprecated Map polygon budget removed — spacing no longer thins panels.
 * Kept as a large constant so old tests that only check “exists” stay green.
 */
export const WALL_PANEL_TRI_BUDGET = 1_000_000;

/** Merge pure-noise collinear only (≈6°) — do not glue free diagonals into slabs. */
export const PLAN_COLLINEAR_COS = Math.cos((6 * Math.PI) / 180);

/** Tiny face inset applied AFTER free diagonals, not before chaining. */
export const FACE_INSET = 0.04;

/**
 * Minimum free-plan undulation wavelength (world m).
 * Wall curves may not meander tighter than this — stops freeform paths from
 * folding over themselves so 1m apron offsets self-intersect.
 */
export const PLAN_MIN_WAVELENGTH = 3;

/**
 * Minimum plan turn radius (world m).
 * Undulation wavelength for a circular bow is ~2πR; we floor R at λ/(2π) would
 * be too loose for JOIN_RUN=1m offsets. Contract: R ≥ λ/2 so a U-feature spans
 * ~PLAN_MIN_WAVELENGTH across, and always R ≥ 1.5× JOIN_RUN for offset safety.
 */
export const PLAN_MIN_TURN_R = Math.max(
  PLAN_MIN_WAVELENGTH / 2,
  1.5 // JOIN_RUN * 1.5 with JOIN_RUN frozen at 1m (avoid freePlan↔shellJoin cycle)
);

/**
 * Arc-length over which open free-plan terraces taper (world m).
 * Shared by cliff faces + floor lips so ends fade together.
 */
export const PLAN_TAPER_LEN = CELL_SIZE * 2.2;

/**
 * Smooth 0→1→0 along open path ends; closed loops stay full width.
 * Used for organic terrace tips (faces + floors), not blunt chops.
 */
export function pathTaperWeight(
  s: number,
  totalLen: number,
  taperLen: number = PLAN_TAPER_LEN,
  closed = false
): number {
  if (closed || totalLen < 1e-4) return 1;
  const T = Math.min(taperLen, totalLen * 0.45);
  if (T < 1e-4) return 1;
  const a = s < T ? s / T : 1;
  const b = s > totalLen - T ? (totalLen - s) / T : 1;
  const w = Math.min(a, b);
  const u = Math.max(0, Math.min(1, w));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

/** True when first≈last (closed free-plan loop). */
export function isClosedPlanPath(
  panels: readonly PlanPt[],
  eps = PLAN_PANEL_LEN * 0.85
): boolean {
  if (panels.length < 4) return false;
  const a = panels[0]!;
  const b = panels[panels.length - 1]!;
  return Math.hypot(a.x - b.x, a.z - b.z) < eps;
}

type Pt = PlanPt;
const dist = planDist;
const distToSeg = planDistToSeg;

/**
 * Douglas–Peucker: stair of axis steps → single free diagonal A→B.
 * When max deviation ≤ eps, intermediate stair verts die; only A and B remain.
 */
export function ramerDouglasPeucker(pts: Pt[], eps: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  let maxD = 0;
  let maxI = 0;
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i]!, a, b);
    if (d > maxD) {
      maxD = d;
      maxI = i;
    }
  }
  if (maxD <= eps) return [a, b];
  const left = ramerDouglasPeucker(pts.slice(0, maxI + 1), eps);
  const right = ramerDouglasPeucker(pts.slice(maxI), eps);
  return left.slice(0, -1).concat(right);
}

/**
 * Visvalingam–Whyatt: drop verts with smallest triangle area until ≥ minArea.
 */
export function visvalingamWhyatt(pts: Pt[], minArea: number): Pt[] {
  if (pts.length <= 2) return pts.slice();
  const keep = pts.map((p) => ({ ...p }));
  while (keep.length > 2) {
    let bestI = -1;
    let bestA = Infinity;
    for (let i = 1; i < keep.length - 1; i++) {
      const a = keep[i - 1]!;
      const b = keep[i]!;
      const c = keep[i + 1]!;
      const area = Math.abs(
        (a.x * (b.z - c.z) + b.x * (c.z - a.z) + c.x * (a.z - b.z)) * 0.5
      );
      if (area < bestA) {
        bestA = area;
        bestI = i;
      }
    }
    if (bestI < 0 || bestA >= minArea) break;
    keep.splice(bestI, 1);
  }
  return keep;
}

/** Light collinear cleanup only (noise), not long free-slab merges. */
export function mergeCollinear(
  pts: Pt[],
  cosTol = PLAN_COLLINEAR_COS
): Pt[] {
  if (pts.length < 3) return pts.slice();
  const out: Pt[] = [{ ...pts[0]! }];
  for (let i = 1; i < pts.length - 1; i++) {
    const a = out[out.length - 1]!;
    const b = pts[i]!;
    const c = pts[i + 1]!;
    const d0x = b.x - a.x;
    const d0z = b.z - a.z;
    const d1x = c.x - b.x;
    const d1z = c.z - b.z;
    const l0 = Math.hypot(d0x, d0z) || 1;
    const l1 = Math.hypot(d1x, d1z) || 1;
    const cos = (d0x / l0) * (d1x / l1) + (d0z / l0) * (d1z / l1);
    if (cos >= cosTol) continue;
    out.push({ ...b });
  }
  out.push({ ...pts[pts.length - 1]! });
  return out;
}

function dedupPts(pts: Pt[]): Pt[] {
  if (pts.length < 2) return pts.slice();
  const dedup: Pt[] = [pts[0]!];
  for (let i = 1; i < pts.length; i++) {
    if (dist(dedup[dedup.length - 1]!, pts[i]!) > 1e-4) dedup.push(pts[i]!);
  }
  return dedup;
}

/** Polyline arc length. */
export function polylineLength(pts: readonly Pt[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1]!, pts[i]!);
  return L;
}

/** Chaikin corner cutting → continuous curved plan path. */
export function chaikinSmooth(pts: Pt[], iters = PLAN_CHAIKIN_ITERS): Pt[] {
  if (pts.length < 3) return pts.slice();
  let cur = pts.map((p) => ({ ...p }));
  for (let k = 0; k < iters; k++) {
    const next: Pt[] = [{ ...cur[0]! }];
    for (let i = 0; i < cur.length - 1; i++) {
      const a = cur[i]!;
      const b = cur[i + 1]!;
      next.push({
        x: 0.75 * a.x + 0.25 * b.x,
        z: 0.75 * a.z + 0.25 * b.z,
      });
      next.push({
        x: 0.25 * a.x + 0.75 * b.x,
        z: 0.25 * a.z + 0.75 * b.z,
      });
    }
    next.push({ ...cur[cur.length - 1]! });
    cur = next;
  }
  return cur;
}

/**
 * Discrete turn radius at vertex B (A→B→C).
 * Infinity when nearly straight. R ≈ mean arm length / |heading change|.
 */
export function turnRadiusAt(a: Pt, b: Pt, c: Pt): number {
  const t0x = b.x - a.x;
  const t0z = b.z - a.z;
  const t1x = c.x - b.x;
  const t1z = c.z - b.z;
  const l0 = Math.hypot(t0x, t0z);
  const l1 = Math.hypot(t1x, t1z);
  if (l0 < 1e-9 || l1 < 1e-9) return Infinity;
  const ux0 = t0x / l0;
  const uz0 = t0z / l0;
  const ux1 = t1x / l1;
  const uz1 = t1z / l1;
  const cross = ux0 * uz1 - uz0 * ux1;
  const dot = ux0 * ux1 + uz0 * uz1;
  const psi = Math.atan2(cross, dot);
  if (Math.abs(psi) < 1e-4) return Infinity;
  return ((l0 + l1) * 0.5) / Math.abs(psi);
}

/**
 * Replace corners sharper than minR with circular-arc fillets.
 * Shrinks R when arms are too short to host a full minR fillet.
 * Live after Chaikin so join offsets (JOIN_RUN) do not self-intersect.
 */
export function enforceMinTurnRadius(
  pts: readonly Pt[],
  minR: number = PLAN_MIN_TURN_R
): Pt[] {
  if (pts.length < 3 || minR <= 1e-6) {
    return pts.map((p) => ({ ...p }));
  }

  const out: Pt[] = [{ ...pts[0]! }];

  for (let i = 1; i < pts.length - 1; i++) {
    const A = out[out.length - 1]!;
    const B = pts[i]!;
    const C = pts[i + 1]!;

    const t0x = B.x - A.x;
    const t0z = B.z - A.z;
    const t1x = C.x - B.x;
    const t1z = C.z - B.z;
    const len0 = Math.hypot(t0x, t0z);
    const len1 = Math.hypot(t1x, t1z);
    if (len0 < 1e-9 || len1 < 1e-9) continue;

    const ux0 = t0x / len0;
    const uz0 = t0z / len0;
    const ux1 = t1x / len1;
    const uz1 = t1z / len1;
    const cross = ux0 * uz1 - uz0 * ux1;
    const dot = ux0 * ux1 + uz0 * uz1;
    const psi = Math.atan2(cross, dot);
    const absPsi = Math.abs(psi);

    if (absPsi < 1e-3) {
      out.push({ x: B.x, z: B.z });
      continue;
    }

    // Discrete R = meanArm/|ψ| is fine on dense curves, but a single 90° kink
    // with long arms still has infinite curvature at B — always fillet large turns.
    const Rdisc = ((len0 + len1) * 0.5) / absPsi;
    const maxPsiKeep = Math.min(0.55, (PLAN_PANEL_LEN * 1.25) / minR);
    const needsFillet = absPsi > maxPsiKeep || Rdisc < minR * 0.98;
    if (!needsFillet) {
      out.push({ x: B.x, z: B.z });
      continue;
    }

    const half = absPsi * 0.5;
    const tanHalf = Math.tan(half);
    if (tanHalf < 1e-8) {
      out.push({ x: B.x, z: B.z });
      continue;
    }

    // Fit on both arms (leave a sliver so endpoints stay ordered)
    const dMax = Math.min(len0, len1) * 0.49;
    let R = minR;
    let d = R * tanHalf;
    if (d > dMax) {
      R = dMax / tanHalf;
      d = dMax;
      if (R < minR * 0.25) {
        out.push({ x: B.x, z: B.z });
        continue;
      }
    }

    const T0 = { x: B.x - ux0 * d, z: B.z - uz0 * d };
    const T1 = { x: B.x + ux1 * d, z: B.z + uz1 * d };

    // Arc center: from T0 along inward normal (left for CCW turn)
    const sign = psi >= 0 ? 1 : -1;
    const nx = -uz0 * sign;
    const nz = ux0 * sign;
    const cx = T0.x + nx * R;
    const cz = T0.z + nz * R;

    const a0 = Math.atan2(T0.z - cz, T0.x - cx);
    let a1 = Math.atan2(T1.z - cz, T1.x - cx);
    let sweep = a1 - a0;
    if (sign > 0) {
      while (sweep <= 0) sweep += Math.PI * 2;
      while (sweep > Math.PI * 2) sweep -= Math.PI * 2;
    } else {
      while (sweep >= 0) sweep -= Math.PI * 2;
      while (sweep < -Math.PI * 2) sweep += Math.PI * 2;
    }
    // Prefer the short arc that matches |psi|
    if (Math.abs(Math.abs(sweep) - absPsi) > 0.35) {
      sweep = sign > 0 ? sweep - Math.PI * 2 : sweep + Math.PI * 2;
    }

    const arcLen = Math.abs(sweep) * R;
    const step = Math.max(PLAN_B_MIN_SEG, PLAN_PANEL_LEN * 0.45);
    const nSeg = Math.max(2, Math.ceil(arcLen / step));

    const last = out[out.length - 1]!;
    if (dist(last, T0) > 1e-5) out.push(T0);
    else {
      last.x = T0.x;
      last.z = T0.z;
    }

    for (let s = 1; s < nSeg; s++) {
      const t = s / nSeg;
      const ang = a0 + sweep * t;
      out.push({
        x: cx + Math.cos(ang) * R,
        z: cz + Math.sin(ang) * R,
      });
    }
    out.push(T1);
  }

  out.push({ ...pts[pts.length - 1]! });
  return dedupPts(out);
}

/** Even spacing along polyline — each step is one mesh panel. */
export function resamplePolyline(pts: Pt[], spacing: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  // Hard floor: freeform samples never denser than PLAN_B_MIN_SEG
  const step = Math.max(PLAN_B_MIN_SEG, spacing);
  const total = polylineLength(pts);
  if (total < step * 0.5) return [pts[0]!, pts[pts.length - 1]!];

  const out: Pt[] = [{ ...pts[0]! }];
  let traveled = 0;
  let target = step;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const seg = dist(a, b);
    if (seg < 1e-9) continue;
    const ux = (b.x - a.x) / seg;
    const uz = (b.z - a.z) / seg;
    let local = 0;
    while (traveled + (seg - local) >= target - 1e-9) {
      const need = target - traveled;
      local += need;
      out.push({ x: a.x + ux * local, z: a.z + uz * local });
      traveled = target;
      target += step;
    }
    traveled += seg - local;
  }
  const end = pts[pts.length - 1]!;
  const last = out[out.length - 1]!;
  if (dist(last, end) > PLAN_B_MIN_SEG * 0.35) out.push({ ...end });
  else {
    last.x = end.x;
    last.z = end.z;
  }
  return out;
}

/** Free-angle spine only (RDP). */
export function freePlanDiagonals(pts: Pt[], eps = PLAN_RDP_EPS): Pt[] {
  const dedup = dedupPts(pts);
  if (dedup.length < 2) return dedup;
  return ramerDouglasPeucker(dedup, eps);
}

/** Free spine for region (RDP surface / VW cave when shorter spine). */
export function freePlanSpine(
  pts: Pt[],
  region: 'surface' | 'cave',
  rdpEps = PLAN_RDP_EPS,
  vwArea = PLAN_VW_AREA
): Pt[] {
  const dedup = dedupPts(pts);
  if (dedup.length < 2) return dedup;
  const rdp = ramerDouglasPeucker(dedup, rdpEps);
  if (region !== 'cave') return rdp;
  const vw = visvalingamWhyatt(dedup, vwArea);
  return vw.length > 1 && vw.length <= rdp.length ? vw : rdp;
}

/**
 * Panel spacing — target PLAN_PANEL_LEN, never below PLAN_B_MIN_SEG.
 */
export function panelSpacingForLength(_totalPlanLen: number): number {
  return PLAN_PANEL_LEN;
}

/**
 * Subdivide polyline edges to maxSeg length while **preserving every corner**.
 * Unlike resamplePolyline (arc-length samples that can miss vertices), this is
 * the faceted wall language: each spine vertex stays a panel joint.
 */
export function subdividePolylineEdges(
  pts: readonly Pt[],
  maxSeg: number
): Pt[] {
  if (pts.length < 2) return pts.map((p) => ({ ...p }));
  const cap = Math.max(1e-4, maxSeg);
  const out: Pt[] = [{ ...pts[0]! }];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const len = dist(a, b);
    if (len < 1e-6) continue;
    const n = Math.max(1, Math.ceil(len / cap));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push({
        x: a.x + (b.x - a.x) * t,
        z: a.z + (b.z - a.z) * t,
      });
    }
  }
  return out;
}

/**
 * Exterior turn angle at vertex b (radians in [0, π]).
 * 0 = collinear continue; π/2 = hard 90°; π = hairpin.
 */
export function planTurnAngle(a: Pt, b: Pt, c: Pt): number {
  const d0x = b.x - a.x;
  const d0z = b.z - a.z;
  const d1x = c.x - b.x;
  const d1z = c.z - b.z;
  const l0 = Math.hypot(d0x, d0z);
  const l1 = Math.hypot(d1x, d1z);
  if (l0 < 1e-8 || l1 < 1e-8) return 0;
  const cos = Math.max(
    -1,
    Math.min(1, (d0x / l0) * (d1x / l1) + (d0z / l0) * (d1z / l1))
  );
  return Math.acos(cos);
}

/**
 * Faceted wall stations: free spine → light collinear cleanup → edge subdivide.
 * No Chaikin, no min-turn fillet. Corners stay hard so collision can catch flats.
 * Each consecutive pair is one vertical face panel.
 */
export function freePlanFacetPanels(
  pts: Pt[],
  region: 'surface' | 'cave' = 'surface',
  panelLen = PLAN_PANEL_LEN
): Pt[] {
  const spine = freePlanSpine(pts, region);
  if (spine.length < 2) return spine;
  const cleaned = mergeCollinear(spine);
  const spacing = Math.max(PLAN_B_MIN_SEG, panelLen);
  return subdividePolylineEdges(cleaned, spacing);
}

/**
 * Legacy smooth path: free spine → Chaikin → min turn radius → resample.
 * Kept for tests / non-collision consumers. Live walls use freePlanFacetPanels.
 */
export function freePlanCurvePanels(
  pts: Pt[],
  region: 'surface' | 'cave' = 'surface',
  panelLen = PLAN_PANEL_LEN
): Pt[] {
  const spine = freePlanSpine(pts, region);
  if (spine.length < 2) return spine;
  let curveIn = spine;
  if (spine.length === 2) {
    const a = spine[0]!;
    const b = spine[1]!;
    curveIn = [
      a,
      { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 },
      b,
    ];
  }
  const curved = chaikinSmooth(curveIn, PLAN_CHAIKIN_ITERS);
  const limited = enforceMinTurnRadius(curved, PLAN_MIN_TURN_R);
  const spacing = Math.max(PLAN_B_MIN_SEG, panelLen);
  return resamplePolyline(limited, spacing);
}

/**
 * Free-plan panel polylines for many chains (walls + cliffs).
 * Live default: faceted stations (review #8) — not Chaikin densify.
 */
export function buildFreePlanPanels(
  chains: readonly PlanPt[][],
  opts: {
    region?: 'surface' | 'cave' | ((chain: PlanPt[]) => 'surface' | 'cave');
    panelLen?: number;
    /** @default 'facet' — collision-facing walls. 'curve' = legacy smooth. */
    mode?: 'facet' | 'curve';
  } = {}
): PlanPt[][] {
  let planLenEst = 0;
  for (const c of chains) {
    if (c.length < 2) continue;
    planLenEst += polylineLength(freePlanSpine(c, 'surface')) * 1.15;
  }
  const panelLen =
    opts.panelLen ??
    Math.max(
      PLAN_PANEL_LEN,
      panelSpacingForLength(Math.max(planLenEst, PLAN_PANEL_LEN))
    );
  const mode = opts.mode ?? 'facet';
  const build =
    mode === 'curve' ? freePlanCurvePanels : freePlanFacetPanels;

  const out: PlanPt[][] = [];
  for (const c of chains) {
    if (c.length < 2) continue;
    const region =
      typeof opts.region === 'function'
        ? opts.region(c)
        : (opts.region ?? 'surface');
    const panels = build(c, region, panelLen);
    if (panels.length >= 2) out.push(panels);
  }
  return out;
}

export function maxLateralOffset(pts: readonly Pt[], a: Pt, b: Pt): number {
  const tx = b.x - a.x;
  const tz = b.z - a.z;
  const len = Math.hypot(tx, tz) || 1;
  let max = 0;
  for (const p of pts) {
    const lat = Math.abs((p.x - a.x) * (-tz / len) + (p.z - a.z) * (tx / len));
    if (lat > max) max = lat;
  }
  return max;
}
