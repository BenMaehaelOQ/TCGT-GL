/**
 * Floor ↔ skirt contact at curtain B.
 * Contract: vault/Project/shell-contract-v0.20.md
 *
 * B segments from cheap free-plan panels (collectFloorClipLips).
 * s ≥ 0 = pad interior (keep); s < 0 = apron side (cut / on B).
 *
 * Clip keeps the pad slice of each floor chunk — never drops a whole
 * chunk because one corner sits past B. Outer edge lands on freeform B;
 * fill is inward into the pad.
 */
import { CELL_SIZE } from './dungeonTypes';
import { JOIN_RUN } from './shellJoin';

/**
 * One segment of the curtain B polyline.
 * (ax,az)→(bx,bz) lie on apron B; nx,nz point into walk/pad (away from face).
 */
export type FloorClipLip = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  nx: number;
  nz: number;
};

export type FreePlanLipHit = {
  /** Signed dist from B into pad (+ pad, 0 on B, − apron/face). */
  s: number;
  nx: number;
  nz: number;
  px: number;
  pz: number;
  dist: number;
};

export type FloorVert = { x: number; y: number; z: number };

/** Deep pad (no lip in range) — finite so edge-hit math never yields NaN. */
const DEEP_PAD_S = 1e3;

/** Clip search covers a full cell diagonal past B. */
const CLIP_SEARCH_R = JOIN_RUN + CELL_SIZE * 1.5;

/** Closest point on segment A→B in XZ. */
export function closestOnSeg(
  x: number,
  z: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { px: number; pz: number; t: number; dist: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const L2 = dx * dx + dz * dz;
  let t = 0;
  if (L2 > 1e-12) {
    t = ((x - ax) * dx + (z - az) * dz) / L2;
    t = Math.max(0, Math.min(1, t));
  }
  const px = ax + dx * t;
  const pz = az + dz * t;
  return { px, pz, t, dist: Math.hypot(x - px, z - pz) };
}

/**
 * Nearest curtain B segment.
 * Default search covers sub-cell samples next to free-plan lips.
 */
export function freePlanFloorNearestLip(
  x: number,
  z: number,
  lips: readonly FloorClipLip[],
  searchR = JOIN_RUN + CELL_SIZE * 0.75
): FreePlanLipHit | null {
  let best: FreePlanLipHit | null = null;
  for (const lip of lips) {
    const c = closestOnSeg(x, z, lip.ax, lip.az, lip.bx, lip.bz);
    if (c.dist > searchR) continue;
    // s = into-pad from closest B point (true curve distance, not infinite line)
    const s = (x - c.px) * lip.nx + (z - c.pz) * lip.nz;
    // Ignore hits that are way past the face (not this easement)
    if (s < -JOIN_RUN * 1.25) continue;
    if (
      !best ||
      c.dist < best.dist - 1e-9 ||
      (Math.abs(c.dist - best.dist) < 1e-6 && Math.abs(s) < Math.abs(best.s))
    ) {
      best = {
        s,
        nx: lip.nx,
        nz: lip.nz,
        px: c.px,
        pz: c.pz,
        dist: c.dist,
      };
    }
  }
  return best;
}

export function freePlanFloorSignedDist(
  x: number,
  z: number,
  lips: readonly FloorClipLip[],
  searchR = JOIN_RUN + CELL_SIZE * 0.75
): number {
  const hit = freePlanFloorNearestLip(x, z, lips, searchR);
  return hit ? hit.s : -Infinity;
}

/**
 * Snap apron-side samples onto B. Pad-side (s ≥ 0) left alone — fill is
 * inward from B, not center-fill then clamp.
 * @deprecated prefer clipFloorPolyToB for floor chunks
 */
export function freePlanFloorClipPoint(
  x: number,
  z: number,
  lips: readonly FloorClipLip[],
  _clip = JOIN_RUN
): { x: number; z: number; clipped: boolean } {
  const hit = freePlanFloorNearestLip(x, z, lips);
  if (!hit) return { x, z, clipped: false };
  // Pad side / on B — keep (inward fill)
  if (hit.s >= -1e-4) return { x, z, clipped: false };
  // Past face band — not this easement
  if (hit.s < -JOIN_RUN * 1.15) return { x, z, clipped: false };
  return { x: hit.px, z: hit.pz, clipped: true };
}

export function freePlanProjectToB(
  x: number,
  z: number,
  lips: readonly FloorClipLip[],
  _run = JOIN_RUN
): { x: number; z: number; nx: number; nz: number } | null {
  const hit = freePlanFloorNearestLip(x, z, lips);
  if (!hit) return null;
  if (hit.s < -JOIN_RUN * 1.15) return null;
  if (hit.s > CELL_SIZE * 0.6) return null;
  return { x: hit.px, z: hit.pz, nx: hit.nx, nz: hit.nz };
}

export function freePlanInShellApronBand(
  x: number,
  z: number,
  lips: readonly FloorClipLip[],
  _clip = JOIN_RUN
): boolean {
  const hit = freePlanFloorNearestLip(x, z, lips);
  if (!hit) return false;
  return hit.s < -0.02 && hit.s > -JOIN_RUN * 1.05;
}

function sAt(
  x: number,
  z: number,
  lips: readonly FloorClipLip[],
  searchR: number
): { s: number; hit: FreePlanLipHit | null } {
  const hit = freePlanFloorNearestLip(x, z, lips, searchR);
  if (!hit) return { s: DEEP_PAD_S, hit: null };
  return { s: hit.s, hit };
}

/**
 * Clip floor polygon to pad side of free-plan B curve.
 *
 * Uses **nearest-B signed distance** per vertex (not infinite half-planes),
 * so freeform curves clip cleanly. Edge crossings land on the B polyline.
 *
 * Critical freeform / corridor case: all **corners** can sit apron-side while
 * the chunk **center** is still pad (B inset ~1m from opposite walls on a
 * 2.4m cell). Vertex-only "wholly apron" would drop the pad — we sample the
 * centroid + mid-edge re-entry so fill still runs inward from freeform B.
 *
 * - Mixed / re-entrant edges → pad slice kept, cut at B
 * - Wholly pad → unchanged
 * - True wholly apron (corners + center) → empty
 */
export function clipFloorPolyToB(
  poly: readonly FloorVert[],
  lips: readonly FloorClipLip[]
): FloorVert[] {
  if (poly.length < 3) return [];
  if (!lips.length) return poly.map((p) => ({ ...p }));

  // Wide search so opposite corners of a cell near freeform B never miss.
  const searchR = CLIP_SEARCH_R;
  let anyNear = false;
  const sArr: number[] = [];
  for (const p of poly) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.z)) {
      sArr.push(DEEP_PAD_S);
      continue;
    }
    const { s, hit } = sAt(p.x, p.z, lips, searchR);
    if (hit) anyNear = true;
    sArr.push(s);
  }
  if (!anyNear) return poly.map((p) => ({ ...p }));

  const eps = 1e-4;
  const anyPadCorner = sArr.some((s) => s >= -eps);
  // Centroid — catches narrow halls where all corners are apron but pad remains
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const p of poly) {
    cx += p.x;
    cy += p.y;
    cz += p.z;
  }
  const inv = 1 / poly.length;
  cx *= inv;
  cy *= inv;
  cz *= inv;
  const { s: sC, hit: hitC } = sAt(cx, cz, lips, searchR);
  if (hitC) anyNear = true;
  const centerPad = sC >= -eps;

  // True wholly apron (corners + center) → nothing
  if (!anyPadCorner && !centerPad) return [];
  // Wholly pad corners → keep (outer edge of mixed neighbors lands on B)
  if (sArr.every((s) => s >= -eps)) return poly.map((p) => ({ ...p }));

  // Mixed or apron-corners-with-pad-center: walk edges with re-entry handling
  const raw: FloorVert[] = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const sa = sArr[i]!;
    const sb = sArr[(i + 1) % n]!;
    emitClippedEdge(raw, a, b, sa, sb, lips, searchR, eps);
  }

  // If still empty but center is pad (all edges both-out with missed mid),
  // emit a small pad diamond from center projected against B via mid-edge hits.
  if (raw.length < 3 && centerPad) {
    recoverPadFromCenter(raw, poly, { x: cx, y: cy, z: cz }, lips, searchR);
  }

  // Clean: finite only, residual apron snap to B, drop micro-dups
  return cleanPadPoly(raw, lips, searchR);
}

/**
 * Emit pad-side of edge A→B. Handles both-out edges that re-enter pad midspan
 * (narrow corridor / freeform B inset past all four cell corners).
 */
function emitClippedEdge(
  out: FloorVert[],
  a: FloorVert,
  b: FloorVert,
  sa: number,
  sb: number,
  lips: readonly FloorClipLip[],
  searchR: number,
  eps: number
): void {
  const aIn = sa >= -eps;
  const bIn = sb >= -eps;

  if (aIn && bIn) {
    // Both pad — still check mid for freeform dip into apron
    const mx = (a.x + b.x) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const { s: sm } = sAt(mx, mz, lips, searchR);
    if (sm >= -eps) {
      out.push({ ...b });
      return;
    }
    // Pad → apron → pad: cut mid band at B twice
    const mid: FloorVert = {
      x: mx,
      y: (a.y + b.y) * 0.5,
      z: mz,
    };
    out.push(edgeHitB(a, mid, sa, sm, lips, searchR));
    out.push(edgeHitB(mid, b, sm, sb, lips, searchR));
    out.push({ ...b });
    return;
  }

  if (aIn && !bIn) {
    out.push(edgeHitB(a, b, sa, sb, lips, searchR));
    return;
  }

  if (!aIn && bIn) {
    out.push(edgeHitB(a, b, sa, sb, lips, searchR));
    out.push({ ...b });
    return;
  }

  // Both apron — edge may still cross pad midspan (hall between two B lips)
  const mx = (a.x + b.x) * 0.5;
  const mz = (a.z + b.z) * 0.5;
  const { s: sm } = sAt(mx, mz, lips, searchR);
  if (sm < -eps) return; // truly outside
  const mid: FloorVert = {
    x: mx,
    y: (a.y + b.y) * 0.5,
    z: mz,
  };
  // apron → pad → apron
  out.push(edgeHitB(a, mid, sa, sm, lips, searchR));
  out.push({ ...mid });
  out.push(edgeHitB(mid, b, sm, sb, lips, searchR));
}

/**
 * Last-resort pad recovery when corners are all apron but centroid is pad.
 * Rays from center through each edge midpoint → hit B → pad polygon.
 */
function recoverPadFromCenter(
  out: FloorVert[],
  poly: readonly FloorVert[],
  center: FloorVert,
  lips: readonly FloorClipLip[],
  searchR: number
): void {
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % n]!;
    const mx = (a.x + b.x) * 0.5;
    const my = (a.y + b.y) * 0.5;
    const mz = (a.z + b.z) * 0.5;
    const mid: FloorVert = { x: mx, y: my, z: mz };
    const { s: sm } = sAt(mx, mz, lips, searchR);
    if (sm >= -1e-4) {
      // Mid already pad — shoot past mid to cell edge direction, hit B outward
      out.push({ ...mid });
    } else {
      // Mid apron — hit B between center (pad) and mid (apron)
      const { s: sc } = sAt(center.x, center.z, lips, searchR);
      out.push(edgeHitB(center, mid, sc, sm, lips, searchR));
    }
  }
}

/**
 * Finite verts only; any residual apron-side snap onto B; dedupe.
 * Guarantees outer boundary sits on freeform B, not NaN / face band.
 */
function cleanPadPoly(
  verts: readonly FloorVert[],
  lips: readonly FloorClipLip[],
  searchR: number
): FloorVert[] {
  const eps = 1e-4;
  const out: FloorVert[] = [];
  for (const p of verts) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
      continue;
    }
    let x = p.x;
    let z = p.z;
    const { s, hit } = sAt(x, z, lips, searchR);
    // Residual apron (numerical or freeform corner) → land on B
    if (hit && s < -eps) {
      x = hit.px;
      z = hit.pz;
    }
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const prev = out[out.length - 1];
    if (prev && Math.hypot(prev.x - x, prev.z - z) < 1e-5) continue;
    out.push({ x, y: p.y, z });
  }
  // Close ring dups
  if (out.length >= 2) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-5) out.pop();
  }
  return out.length >= 3 ? out : [];
}

/**
 * Point on edge A→B where s crosses 0, snapped onto freeform B polyline.
 * Binary search — robust when sa/sb are large (deep pad) or freeform s is
 * non-linear along the edge (never Inf/Inf → NaN).
 */
function edgeHitB(
  a: FloorVert,
  b: FloorVert,
  sa: number,
  sb: number,
  lips: readonly FloorClipLip[],
  searchR: number
): FloorVert {
  // Initial guess from linear s (finite sa/sb only)
  let tLin = 0.5;
  if (Number.isFinite(sa) && Number.isFinite(sb)) {
    const den = sa - sb;
    if (Math.abs(den) > 1e-12) {
      tLin = Math.max(0, Math.min(1, sa / den));
    }
  }

  let t0 = 0;
  let t1 = 1;
  let s0 = sa;
  let s1 = sb;
  // Ensure s0 is the pad-side bracket start when possible
  for (let i = 0; i < 14; i++) {
    const tm = i === 0 ? tLin : (t0 + t1) * 0.5;
    const x = a.x + (b.x - a.x) * tm;
    const z = a.z + (b.z - a.z) * tm;
    const { s: sm } = sAt(x, z, lips, searchR);
    // Prefer shrinking toward the zero crossing
    if (s0 * sm <= 0) {
      t1 = tm;
      s1 = sm;
    } else if (sm * s1 <= 0) {
      t0 = tm;
      s0 = sm;
    } else {
      // Same sign — step toward zero
      if (Math.abs(sm) < Math.abs(s0)) {
        t0 = tm;
        s0 = sm;
      } else {
        t1 = tm;
        s1 = sm;
      }
    }
  }

  const t = (t0 + t1) * 0.5;
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const z = a.z + (b.z - a.z) * t;
  const hit = freePlanFloorNearestLip(x, z, lips, searchR);
  if (hit && Number.isFinite(hit.px) && Number.isFinite(hit.pz)) {
    return { x: hit.px, y, z: hit.pz };
  }
  if (Number.isFinite(x) && Number.isFinite(z)) return { x, y, z };
  // Last resort: midpoint of endpoints that are finite
  return {
    x: Number.isFinite(a.x) ? a.x : b.x,
    y: Number.isFinite(a.y) ? a.y : b.y,
    z: Number.isFinite(a.z) ? a.z : b.z,
  };
}
