/**
 * Interior mask: wall geometry must not enter walkable space.
 *
 * Mid-run: verts with signed into-walk s > walkSkin pull back to the rim.
 * Deep pad occupancy also pulls to the nearest rim. Void overshoot clamps.
 *
 * **Joints (cross-section clip):** two wall segments meeting share four
 * vertical edges in plan — walk/void × each wall — forming a thickness
 * prism (parallelogram in XZ):
 *
 * ```
 *   walkWalk = V
 *   voidA    = V − nA · T
 *   voidB    = V − nB · T
 *   voidVoid = V − nA·T − nB·T   ← full four-edge crossover
 * ```
 *
 * Mask/clip **exactly** what extrudes past that cross-section into walk
 * (s_i > joinMax for every wall into at the joint). Project onto the walk
 * faces of the prism. Geometry still inside the prism (any s_i ≤ joinMax)
 * is left alone so miters/thickness are not pre-shaved.
 *
 * No 5u join band into the pad — walkSkin is only a tiny lateral skin.
 */
import { HY5_WALL_T, UNION_CELL_M, WALL_VERT_EPS_M } from '../config';
import type { FloorDeck, FloorSurf } from '../floorDeck';
import { pointInPoly } from '../geom2';
import type { LiveWall } from './liveWalls';
import type { BufferGeo } from './three';

/** Max allowed intrusion into walk (m) — zero join; rim only. */
export const WALK_SKIN_M = 0;

export type RimSeg = {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  intoX: number;
  intoZ: number;
  y0: number;
  y1: number;
};

/** Unit into-walk of one wall at a joint. */
export type JointInto = { x: number; z: number };

/**
 * Horizontal cross-section of a multi-wall joint: four vertical edges
 * (for two walls) connecting the segments in XZ.
 */
export type JointCrossSection = {
  /** Shared rim vertex V. */
  x: number;
  z: number;
  /** Unit into-walk of each wall segment at V (miter when present). */
  intos: readonly JointInto[];
  /** Shell thickness (void extent from walk face). */
  T: number;
  /**
   * Plan corners of the joint prism. Two walls → four edges:
   * [walkWalk, voidA, voidVoid, voidB] (CCW-ish, for tests/debug).
   * N walls → one walkWalk + voids + sampled voidVoid from all intos.
   */
  corners: readonly { x: number; z: number }[];
};

export type InteriorMask = {
  segs: RimSeg[];
  surfaces: readonly FloorSurf[];
  /** Into-walk clamp (≤ WALK_SKIN_M). */
  joinMax: number;
  voidMax: number;
  /** Joint cross-sections (four vertical edges / thickness prism). */
  joints: readonly JointCrossSection[];
  /** @deprecated use joints — keys of multi-wall vertices */
  jointKeys: ReadonlySet<string>;
  occ: {
    originX: number;
    originZ: number;
    cell: number;
    w: number;
    h: number;
    cells: Uint8Array;
  } | null;
};

function unit(x: number, z: number): { x: number; z: number } {
  const L = Math.hypot(x, z) || 1;
  return { x: x / L, z: z / L };
}

function vertKey(x: number, z: number): string {
  const e = WALL_VERT_EPS_M;
  return `${Math.round(x / e)},${Math.round(z / e)}`;
}

/**
 * Four plan corners for a two-wall joint cross-section (vertical edges).
 * Order: walkWalk → voidA → voidVoid → voidB.
 */
export function jointFourCorners(
  vx: number,
  vz: number,
  nA: JointInto,
  nB: JointInto,
  T: number
): { x: number; z: number }[] {
  const t = Math.max(0.08, T);
  return [
    { x: vx, z: vz },
    { x: vx - nA.x * t, z: vz - nA.z * t },
    { x: vx - nA.x * t - nB.x * t, z: vz - nA.z * t - nB.z * t },
    { x: vx - nB.x * t, z: vz - nB.z * t },
  ];
}

/**
 * Build joint cross-sections from live walls.
 *
 * Uses each segment’s **edge into** (toward walkable), not the shared miter
 * vector — miter makes both ends the same into and would collapse four
 * vertical edges to two. Edge intos keep walk/void × wallA/wallB distinct.
 */
export function buildJointCrossSections(
  liveWalls: readonly LiveWall[],
  T = HY5_WALL_T
): JointCrossSection[] {
  type EndHit = { wallI: number; into: JointInto; wx: number; wz: number };
  const at = new Map<string, EndHit[]>();

  const add = (
    wallI: number,
    x: number,
    z: number,
    intoX: number,
    intoZ: number
  ) => {
    const k = vertKey(x, z);
    let hits = at.get(k);
    if (!hits) {
      hits = [];
      at.set(k, hits);
    }
    // One entry per wall at this vertex
    if (hits.some((h) => h.wallI === wallI)) return;
    hits.push({ wallI, into: unit(intoX, intoZ), wx: x, wz: z });
  };

  for (let i = 0; i < liveWalls.length; i++) {
    const w = liveWalls[i]!;
    if (w.h < 0.15) continue;
    const e = w.e;
    // Edge into (pre-miter) so A/B thickness axes stay distinct at the joint
    add(i, e.ax, e.az, e.intoX, e.intoZ);
    add(i, e.bx, e.bz, e.intoX, e.intoZ);
  }

  const joints: JointCrossSection[] = [];
  for (const hits of at.values()) {
    if (hits.length < 2) continue;

    // Prefer two non-parallel intos for a real four-edge prism
    let n0 = hits[0]!.into;
    let n1 = hits[1]!.into;
    for (let a = 0; a < hits.length; a++) {
      for (let b = a + 1; b < hits.length; b++) {
        const ia = hits[a]!.into;
        const ib = hits[b]!.into;
        const cross = Math.abs(ia.x * ib.z - ia.z * ib.x);
        if (cross > 0.15) {
          n0 = ia;
          n1 = ib;
          break;
        }
      }
    }

    let sx = 0;
    let sz = 0;
    for (const h of hits) {
      sx += h.wx;
      sz += h.wz;
    }
    const vx = sx / hits.length;
    const vz = sz / hits.length;
    const intos = hits.map((h) => h.into);
    const corners = jointFourCorners(vx, vz, n0, n1, T);
    joints.push({ x: vx, z: vz, intos, T: Math.max(0.08, T), corners });
  }
  return joints;
}

export function buildInteriorMask(
  liveWalls: readonly LiveWall[],
  deck: FloorDeck,
  joinMax = WALK_SKIN_M,
  voidMax = HY5_WALL_T * 2.5
): InteriorMask {
  const segs: RimSeg[] = [];
  for (const w of liveWalls) {
    if (w.h < 0.15) continue;
    const e = w.e;
    const n = unit(e.intoX, e.intoZ);
    segs.push({
      ax: e.ax,
      az: e.az,
      bx: e.bx,
      bz: e.bz,
      intoX: n.x,
      intoZ: n.z,
      y0: e.y0,
      y1: e.y1,
    });
  }
  const joints = buildJointCrossSections(liveWalls, HY5_WALL_T);
  const jointKeys = new Set<string>();
  for (const j of joints) jointKeys.add(vertKey(j.x, j.z));

  return {
    segs,
    surfaces: deck.surfaces,
    joinMax: Math.max(0, joinMax),
    voidMax: Math.max(0.08, voidMax),
    joints,
    jointKeys,
    occ: buildWalkOcc(deck.surfaces),
  };
}

function buildWalkOcc(surfaces: readonly FloorSurf[]): InteriorMask['occ'] {
  if (surfaces.length === 0) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const s of surfaces) {
    for (const p of s.poly) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
  }
  if (!Number.isFinite(minX)) return null;
  const cell = UNION_CELL_M;
  const pad = cell * 2;
  minX -= pad;
  maxX += pad;
  minZ -= pad;
  maxZ += pad;
  const w = Math.max(1, Math.ceil((maxX - minX) / cell));
  const h = Math.max(1, Math.ceil((maxZ - minZ) / cell));
  const cells = new Uint8Array(w * h);
  for (const s of surfaces) {
    if (s.poly.length < 3) continue;
    let pMinX = Infinity;
    let pMaxX = -Infinity;
    let pMinZ = Infinity;
    let pMaxZ = -Infinity;
    for (const p of s.poly) {
      pMinX = Math.min(pMinX, p.x);
      pMaxX = Math.max(pMaxX, p.x);
      pMinZ = Math.min(pMinZ, p.z);
      pMaxZ = Math.max(pMaxZ, p.z);
    }
    const i0 = Math.max(0, Math.floor((pMinX - minX) / cell) - 1);
    const i1 = Math.min(w - 1, Math.ceil((pMaxX - minX) / cell) + 1);
    const j0 = Math.max(0, Math.floor((pMinZ - minZ) / cell) - 1);
    const j1 = Math.min(h - 1, Math.ceil((pMaxZ - minZ) / cell) + 1);
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = minX + (i + 0.5) * cell;
        const z = minZ + (j + 0.5) * cell;
        if (pointInPoly(x, z, s.poly)) cells[j * w + i] = 1;
      }
    }
  }
  return { originX: minX, originZ: minZ, cell, w, h, cells };
}

function occAt(
  occ: NonNullable<InteriorMask['occ']>,
  x: number,
  z: number
): boolean {
  const i = Math.floor((x - occ.originX) / occ.cell);
  const j = Math.floor((z - occ.originZ) / occ.cell);
  if (i < 0 || j < 0 || i >= occ.w || j >= occ.h) return false;
  return occ.cells[j * occ.w + i] === 1;
}

export function isDeepInterior(
  mask: InteriorMask,
  x: number,
  z: number
): boolean {
  if (!mask.occ || !occAt(mask.occ, x, z)) return false;
  const hit = nearestRim(mask, x, z);
  if (!hit) return true;
  return hit.s > mask.joinMax + 1e-4;
}

export type RimHit = {
  s: number;
  intoX: number;
  intoZ: number;
  px: number;
  pz: number;
  dist: number;
  segIndex: number;
};

function projectOnSeg(
  seg: RimSeg,
  x: number,
  z: number
): { s: number; px: number; pz: number; dist: number; t: number } {
  const dx = seg.bx - seg.ax;
  const dz = seg.bz - seg.az;
  const L2 = dx * dx + dz * dz;
  let t = 0;
  if (L2 > 1e-12) {
    t = ((x - seg.ax) * dx + (z - seg.az) * dz) / L2;
    t = Math.max(0, Math.min(1, t));
  }
  const px = seg.ax + dx * t;
  const pz = seg.az + dz * t;
  const dist = Math.hypot(x - px, z - pz);
  const s = (x - px) * seg.intoX + (z - pz) * seg.intoZ;
  return { s, px, pz, dist, t };
}

export function nearestRim(
  mask: InteriorMask,
  x: number,
  z: number
): RimHit | null {
  let best: RimHit | null = null;
  for (let i = 0; i < mask.segs.length; i++) {
    const seg = mask.segs[i]!;
    const p = projectOnSeg(seg, x, z);
    if (
      !best ||
      p.dist < best.dist - 1e-9 ||
      (Math.abs(p.dist - best.dist) < 1e-6 && Math.abs(p.s) < Math.abs(best.s))
    ) {
      best = {
        s: p.s,
        intoX: seg.intoX,
        intoZ: seg.intoZ,
        px: p.px,
        pz: p.pz,
        dist: p.dist,
        segIndex: i,
      };
    }
  }
  return best;
}

/** Signed into-walk of p relative to joint V along unit into n. */
export function jointSignedS(
  j: JointCrossSection,
  n: JointInto,
  x: number,
  z: number
): number {
  return (x - j.x) * n.x + (z - j.z) * n.z;
}

/**
 * True if p is still inside the joint thickness prism (the four-edge
 * connection) — not past every walk face into the room.
 *
 * Prism (two walls): −T ≤ sA ≤ joinMax and −T ≤ sB ≤ joinMax for at least
 * the covering half-spaces; we treat “inside connection” as: near joint and
 * **not** past all walk faces (some s_i ≤ joinMax).
 */
export function isInsideJointCrossSection(
  j: JointCrossSection,
  x: number,
  z: number,
  joinMax: number
): boolean {
  if (j.intos.length < 2) return false;
  // Must be near the joint footprint (within thickness + skin)
  const reach = j.T + 0.35;
  if (Math.hypot(x - j.x, z - j.z) > reach * 2.5) return false;

  let pastAllWalk = true;
  let anyInThicknessBand = false;
  for (const n of j.intos) {
    const s = jointSignedS(j, n, x, z);
    if (s <= joinMax + 1e-4) pastAllWalk = false;
    // In or near this wall's thickness slab (−T..0) or void bleed
    if (s <= joinMax + 1e-4 && s >= -j.T - 0.35) anyInThicknessBand = true;
  }
  // Inside connection: not fully into walk AND still related to thickness
  return !pastAllWalk && anyInThicknessBand;
}

/**
 * Past the four vertical edges into walk — every joint into has s > joinMax.
 */
export function isPastJointCrossSection(
  j: JointCrossSection,
  x: number,
  z: number,
  joinMax: number
): boolean {
  if (j.intos.length < 2) return false;
  const reach = j.T + 0.5;
  if (Math.hypot(x - j.x, z - j.z) > reach * 2.5) return false;
  for (const n of j.intos) {
    if (jointSignedS(j, n, x, z) <= joinMax + 1e-4) return false;
  }
  return true;
}

/**
 * Clip p onto the walk faces of the joint cross-section (exactly the
 * extrude past the four-edge connection).
 */
export function clipToJointCrossSection(
  j: JointCrossSection,
  x: number,
  z: number,
  joinMax: number
): { x: number; z: number; clipped: boolean } {
  let px = x;
  let pz = z;
  let clipped = false;
  // Project onto each walk plane s ≤ joinMax (walk face of each vertical edge pair)
  for (let pass = 0; pass < 4; pass++) {
    let moved = false;
    for (const n of j.intos) {
      const s = (px - j.x) * n.x + (pz - j.z) * n.z;
      if (s > joinMax + 1e-9) {
        const over = s - joinMax;
        px -= n.x * over;
        pz -= n.z * over;
        clipped = true;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return { x: px, z: pz, clipped };
}

/** Nearest joint cross-section within reach, or null. */
export function nearestJoint(
  mask: InteriorMask,
  x: number,
  z: number
): JointCrossSection | null {
  let best: JointCrossSection | null = null;
  let bestD = Infinity;
  const maxR = mask.voidMax + HY5_WALL_T + 0.75;
  for (const j of mask.joints) {
    const d = Math.hypot(x - j.x, z - j.z);
    if (d < bestD && d <= maxR) {
      bestD = d;
      best = j;
    }
  }
  return best;
}

/**
 * @deprecated use {@link isInsideJointCrossSection} via nearest joint
 */
export function isInsideJointThickness(
  mask: InteriorMask,
  x: number,
  z: number,
  _primary?: RimHit
): boolean {
  const j = nearestJoint(mask, x, z);
  if (!j) return false;
  return isInsideJointCrossSection(j, x, z, mask.joinMax);
}

/**
 * Clip point against mid-run rim band and joint cross-sections.
 *
 * Joints: only clip what extrudes past the four vertical edges (walk faces
 * of the thickness prism). Mid-run / deep pad: nearest-rim pull.
 */
export function clipPointToJoinBand(
  mask: InteriorMask,
  x: number,
  z: number
): { x: number; z: number; clipped: boolean } {
  const j = nearestJoint(mask, x, z);

  // —— Joint cross-section: exact four-edge walk clip ——
  if (j) {
    if (isPastJointCrossSection(j, x, z, mask.joinMax)) {
      return clipToJointCrossSection(j, x, z, mask.joinMax);
    }
    if (isInsideJointCrossSection(j, x, z, mask.joinMax)) {
      // Still inside the four-edge connection — do not shave with nearest rim
      return { x, z, clipped: false };
    }
  }

  const hit = nearestRim(mask, x, z);
  if (!hit) return { x, z, clipped: false };

  const nearBand = hit.dist <= mask.voidMax + mask.joinMax + 0.35;
  const deep = isDeepInterior(mask, x, z);

  // Mid-run into-walk past skin
  if (hit.s > mask.joinMax && (nearBand || deep)) {
    // Near a joint but outside prism: if still only one-sided into-walk of a
    // joint wall, joint path above already handled past/inside. Fall through.
    const over = hit.s - mask.joinMax;
    return {
      x: x - hit.intoX * over,
      z: z - hit.intoZ * over,
      clipped: true,
    };
  }

  if (nearBand && hit.s < -mask.voidMax) {
    const over = -mask.voidMax - hit.s;
    return {
      x: x + hit.intoX * over,
      z: z + hit.intoZ * over,
      clipped: true,
    };
  }
  return { x, z, clipped: false };
}

export function clipWallGeometryToMask(
  geo: BufferGeo,
  mask: InteriorMask
): { clippedVerts: number; droppedTris: number } {
  const pos = geo.getAttribute('position');
  if (!pos || pos.count < 1) return { clippedVerts: 0, droppedTris: 0 };

  let clippedVerts = 0;
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const c = clipPointToJoinBand(mask, x, z);
      if (c.clipped) {
        pos.setXYZ(i, c.x, pos.getY(i), c.z);
        if (pass === 0) clippedVerts++;
      }
    }
  }
  if (pos.needsUpdate !== undefined) pos.needsUpdate = true;

  const idx = geo.index;
  let droppedTris = 0;
  if (idx && idx.count >= 3) {
    const out: number[] = [];
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const i0 = idx.getX(t)!;
      const i1 = idx.getX(t + 1)!;
      const i2 = idx.getX(t + 2)!;
      const ax = pos.getX(i0);
      const ay = pos.getY(i0);
      const az = pos.getZ(i0);
      const bx = pos.getX(i1) - ax;
      const by = pos.getY(i1) - ay;
      const bz = pos.getZ(i1) - az;
      const cx = pos.getX(i2) - ax;
      const cy = pos.getY(i2) - ay;
      const cz = pos.getZ(i2) - az;
      const crx = by * cz - bz * cy;
      const cry = bz * cx - bx * cz;
      const crz = bx * cy - by * cx;
      if (crx * crx + cry * cry + crz * crz < 1e-12) {
        droppedTris++;
        continue;
      }
      out.push(i0, i1, i2);
    }
    if (out.length !== idx.count) geo.setIndex(out);
  }

  geo.computeVertexNormals?.();
  return { clippedVerts, droppedTris };
}
