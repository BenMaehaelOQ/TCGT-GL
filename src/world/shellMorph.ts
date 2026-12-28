/**
 * Column densify / bridge / soften (review #8 split).
 */
import { CELL_SIZE } from './dungeonTypes';
import { PLAN_B_MIN_SEG } from './freePlanPath';
import { JOIN_POW } from './shellJoin';
import {
  CLIFF_WALL_BLEND_STEPS,
  cliffWallBlendStepsFor,
  shellMinDualRise,
} from './shellLayout';
import { blendCliffWallColumn, buildFreefallFace, isCliffSection, type ShellColumn } from './shellExtrude';
import { SKIRT_SNAP_EPS } from './shellSnap';
import { wallFlatFaceRings } from './shellWallRoots';

function wallHeightFaceRings(oY: number) {
  return wallFlatFaceRings(oY);
}

export function planTurnStrength(
  a: { x: number; z: number },
  b: { x: number; z: number },
  c: { x: number; z: number }
): number {
  const t0x = b.x - a.x;
  const t0z = b.z - a.z;
  const t1x = c.x - b.x;
  const t1z = c.z - b.z;
  const l0 = Math.hypot(t0x, t0z);
  const l1 = Math.hypot(t1x, t1z);
  if (l0 < 1e-6 || l1 < 1e-6) return 0;
  const ux0 = t0x / l0;
  const uz0 = t0z / l0;
  const ux1 = t1x / l1;
  const uz1 = t1z / l1;
  const cross = ux0 * uz1 - uz0 * ux1;
  const dot = ux0 * ux1 + uz0 * uz1;
  const psi = Math.atan2(cross, dot);
  if (Math.abs(psi) < 0.05) return 0;
  return Math.abs(psi);
}

export function walkSideConcaveStrength(
  a: { x: number; z: number },
  b: { x: number; z: number; nx: number; nz: number },
  c: { x: number; z: number }
): number {
  const psi = planTurnStrength(a, b, c);
  if (psi < 1e-6) return 0;
  const t0x = b.x - a.x;
  const t0z = b.z - a.z;
  const t1x = c.x - b.x;
  const t1z = c.z - b.z;
  const l0 = Math.hypot(t0x, t0z) || 1;
  const l1 = Math.hypot(t1x, t1z) || 1;
  const ux0 = t0x / l0;
  const uz0 = t0z / l0;
  const ux1 = t1x / l1;
  const uz1 = t1z / l1;
  const cross = ux0 * uz1 - uz0 * ux1;
  const leftX = -uz0;
  const leftZ = ux0;
  const nl = Math.hypot(b.nx, b.nz) || 1;
  const walkOnLeft = (b.nx / nl) * leftX + (b.nz / nl) * leftZ > 0.05;
  const turnLeft = cross > 0;
  if (walkOnLeft !== turnLeft) return 0;
  return psi;
}

function lerpShellColumn(
  a: ShellColumn,
  b: ShellColumn,
  t: number,
  curveBoost: number
): ShellColumn {
  const u = Math.max(0, Math.min(1, t));
  const section = a.section ?? b.section ?? 'cliff';
  let nx = a.nx * (1 - u) + b.nx * u;
  let nz = a.nz * (1 - u) + b.nz * u;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;
  const oYLow = a.oYLow * (1 - u) + b.oYLow * u;
  const oYHigh = a.oYHigh * (1 - u) + b.oYHigh * u;
  const ringN = Math.min(a.ys.length, b.ys.length);
  let ys: number[];
  let vs: number[];
  let joinLowRing = a.joinLowRing;
  let joinHighRing = a.joinHighRing;
  if (isCliffSection(section)) {
    // Rebuild full-dig freefall face from lerped floors
    const face = buildFreefallFace(oYLow, oYHigh, ringN);
    ys = face.ys;
    vs = face.vs;
    joinLowRing = face.joinLowRing;
    joinHighRing = face.joinHighRing;
  } else {
    ys = [];
    vs = [];
    for (let r = 0; r < ringN; r++) {
      ys.push(a.ys[r]! * (1 - u) + b.ys[r]! * u);
      vs.push(a.vs[r]! * (1 - u) + b.vs[r]! * u);
    }
  }
  return {
    x: a.x * (1 - u) + b.x * u,
    z: a.z * (1 - u) + b.z * u,
    nx,
    nz,
    u: a.u * (1 - u) + b.u * u,
    ys,
    vs,
    taper: a.taper * (1 - u) + b.taper * u,
    oYLow,
    oYHigh,
    joinLowRing,
    joinHighRing,
    section:
      section === 'curb'
        ? 'wall'
        : section === 'freefall'
          ? 'cliff'
          : section,
    concaveBoost: curveBoost,
  };
}

export function densifyShellColumnsAtPlanCurves(
  cols: readonly ShellColumn[],
  closed = false
): ShellColumn[] {
  if (cols.length < 2) {
    return cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  }
  const n = cols.length;
  const wallish = (s?: string) => s === 'wall' || s === 'curb';

  // Turn strength at every vertex (convex and concave) — same section family
  const peak: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const c = cols[i]!;
    const i0 = closed ? (i - 1 + n) % n : i - 1;
    const i1 = closed ? (i + 1) % n : i + 1;
    if (!closed && (i0 < 0 || i1 >= n)) continue;
    const a = cols[i0]!;
    const b = cols[i1]!;
    if (isCliffSection(a.section) !== isCliffSection(c.section)) continue;
    if (isCliffSection(c.section) !== isCliffSection(b.section)) continue;
    if (wallish(a.section) !== wallish(c.section)) continue;
    peak[i] = planTurnStrength(a, c, b);
  }

  const out: ShellColumn[] = [];
  const segCount = closed ? n : n - 1;
  for (let i = 0; i < segCount; i++) {
    const c = cols[i]!;
    const boost = peak[i] ?? 0;
    out.push({
      ...c,
      section: isCliffSection(c.section) ? 'cliff' : c.section,
      ys: c.ys.slice(),
      vs: c.vs.slice(),
      concaveBoost: Math.max(c.concaveBoost ?? 0, boost),
    });

    const i1 = closed ? (i + 1) % n : i + 1;
    const c1 = cols[i1]!;
    const plan = Math.hypot(c1.x - c.x, c1.z - c.z);

    // Cliff|wall: no intermediate columns — extrude emits 90° tilted skirts
    // with run = actual plan span (no fixed A→B, no vertical blend stairs).
    if (isCliffSection(c.section) !== isCliffSection(c1.section)) {
      continue;
    }

    if (wallish(c.section) !== wallish(c1.section)) continue;

    const segBoost = Math.max(peak[i] ?? 0, peak[i1] ?? 0);
    // Real bends only; never densify below PLAN_B_MIN_SEG column spacing
    if (segBoost < 0.12 || plan < PLAN_B_MIN_SEG * 2.5) continue;

    // At most one mid column on strong bends (bigger panels, not micro-tris)
    const subdiv = segBoost > 0.45 && plan > PLAN_B_MIN_SEG * 4 ? 2 : 0;
    if (subdiv >= 2) {
      out.push(lerpShellColumn(c, c1, 0.5, segBoost));
    }
  }
  if (!closed) {
    const last = cols[n - 1]!;
    out.push({
      ...last,
      ys: last.ys.slice(),
      vs: last.vs.slice(),
      concaveBoost: Math.max(last.concaveBoost ?? 0, peak[n - 1] ?? 0),
    });
  }
  return decimateShellColumns(out, closed, PLAN_B_MIN_SEG);
}

export function densifyWallColumnsAtConcavePeaks(
  cols: readonly ShellColumn[],
  closed = false
): ShellColumn[] {
  return densifyShellColumnsAtPlanCurves(cols, closed);
}

function wallishSec(s?: string): boolean {
  return s === 'wall' || s === 'curb' || s === 'rim';
}

export function bridgeOpenCliffEndsToNeighbors(
  paths: ShellColumn[][],
  closed: readonly boolean[],
  maxDist = CELL_SIZE * 1.75
): void {
  type Hit = { p: number; i: number; c: ShellColumn; d: number };
  const all: Hit[] = [];
  for (let p = 0; p < paths.length; p++) {
    for (let i = 0; i < paths[p]!.length; i++) {
      all.push({ p, i, c: paths[p]![i]!, d: 0 });
    }
  }

  const nearest = (
    x: number,
    z: number,
    selfP: number,
    /** Unit direction of the open path end (outward along path). */
    outX: number,
    outZ: number
  ): Hit | null => {
    let best: Hit | null = null;
    let bestScore = Infinity;
    for (const h of all) {
      // Only bridge to *other* paths — same-path inserts would reverse into self
      if (h.p === selfP) continue;
      const dx = h.c.x - x;
      const dz = h.c.z - z;
      const d = Math.hypot(dx, dz);
      if (d < SKIRT_SNAP_EPS * 2 || d > maxDist) continue;
      // Prefer targets in the outward hemisphere of the open end
      const along = d > 1e-9 ? (dx * outX + dz * outZ) / d : 0;
      if (along < -0.15) continue;
      // Prefer walls strongly (freefall should meet wall, not another cliff tip)
      const wallBoost = wallishSec(h.c.section) ? 0.55 : 0;
      const score = d - wallBoost - Math.max(0, along) * 0.15;
      if (score < bestScore) {
        bestScore = score;
        best = { ...h, d };
      }
    }
    return best;
  };

  const refreshAll = () => {
    all.length = 0;
    for (let pp = 0; pp < paths.length; pp++) {
      for (let ii = 0; ii < paths[pp]!.length; ii++) {
        all.push({ p: pp, i: ii, c: paths[pp]![ii]!, d: 0 });
      }
    }
  };

  for (let p = 0; p < paths.length; p++) {
    if (closed[p]) continue;
    if (paths[p]!.length < 1) continue;

    const bridgeEnd = (atStart: boolean) => {
      const cols = paths[p]!;
      if (cols.length < 1) return;
      const idx = atStart ? 0 : cols.length - 1;
      const end = cols[idx]!;
      if (!isCliffSection(end.section)) return;
      // Already has wall neighbor on this path
      const neigh = atStart
        ? cols.length > 1
          ? cols[1]
          : null
        : cols.length > 1
          ? cols[cols.length - 2]
          : null;
      if (neigh && wallishSec(neigh.section)) return;

      // Outward along open path (from interior toward this tip)
      let outX = 0;
      let outZ = 0;
      if (neigh) {
        outX = end.x - neigh.x;
        outZ = end.z - neigh.z;
      }
      const ol = Math.hypot(outX, outZ) || 1;
      outX /= ol;
      outZ /= ol;

      const hit = nearest(end.x, end.z, p, outX, outZ);
      if (!hit) return;

      // Soft steps from cliff end → target (include near-target sample)
      const steps = Math.max(
        2,
        Math.min(8, Math.ceil(hit.d / (PLAN_B_MIN_SEG * 2.5)))
      );
      const target = hit.c;
      const inserts: ShellColumn[] = [];
      for (let s = 1; s <= steps; s++) {
        // Reach almost to the target lip (u→1) so freefall meets wall
        const u = s / steps;
        const tCliff = 1 - u;
        let oYHigh = end.oYHigh * tCliff + target.oYHigh * (1 - tCliff);
        let oYLow = end.oYLow * tCliff + target.oYLow * (1 - tCliff);
        if (wallishSec(target.section)) {
          oYLow = oYHigh * (1 - tCliff) + oYLow * tCliff;
          if (oYHigh - oYLow < shellMinDualRise() * 0.55) oYLow = oYHigh;
        }
        const x = end.x + (target.x - end.x) * u;
        const z = end.z + (target.z - end.z) * u;
        let nx = end.nx * tCliff + target.nx * (1 - tCliff);
        let nz = end.nz * tCliff + target.nz * (1 - tCliff);
        const nl = Math.hypot(nx, nz) || 1;
        nx /= nl;
        nz /= nl;
        const asWall =
          wallishSec(target.section) &&
          oYHigh - oYLow < shellMinDualRise() * 0.55;
        if (asWall || (wallishSec(target.section) && u > 0.85)) {
          const wr = wallHeightFaceRings(oYHigh); // floor→A only
          inserts.push({
            x,
            z,
            nx: target.nx,
            nz: target.nz,
            u: end.u + (target.u - end.u) * u,
            ys: wr.ys.slice(),
            vs: wr.vs.slice(),
            taper: 1,
            oYLow: oYHigh,
            oYHigh,
            joinLowRing: wr.joinA,
            joinHighRing: wr.joinA,
            section: 'wall',
          });
        } else {
          const ringN = Math.max(end.ys.length, 8);
          const face = buildFreefallFace(oYLow, oYHigh, ringN);
          inserts.push({
            x,
            z,
            nx,
            nz,
            u: end.u + (target.u - end.u) * u,
            ys: face.ys,
            vs: face.vs,
            taper: 1,
            oYLow,
            oYHigh,
            joinLowRing: face.joinLowRing,
            joinHighRing: face.joinHighRing,
            section: 'cliff',
          });
        }
      }
      if (!inserts.length) return;
      if (atStart) {
        inserts.reverse();
        paths[p] = [...inserts, ...cols];
      } else {
        paths[p] = [...cols, ...inserts];
      }
      refreshAll();
    };

    // Bridge tips only (not both ends toward the same far wall twice if
    // one end already met a wall). End first often matches drop→wall runs.
    bridgeEnd(false);
    bridgeEnd(true);
  }
}

export function softenCliffEndsTowardWalls(
  cols: readonly ShellColumn[],
  stepsMax = CLIFF_WALL_BLEND_STEPS
): ShellColumn[] {
  if (cols.length < 2 || stepsMax < 1) {
    return cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  }
  const out = cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  const n = out.length;

  let i = 0;
  while (i < n) {
    if (!isCliffSection(out[i]!.section)) {
      i++;
      continue;
    }
    let j = i + 1;
    while (j < n && isCliffSection(out[j]!.section)) j++;
    const leftWall = i > 0 && wallishSec(out[i - 1]!.section);
    const rightWall = j < n && wallishSec(out[j]!.section);
    const runLen = j - i;
    // Freefall intensity from mid-run column (full cliff, not already faded)
    const mid = out[i + Math.floor(runLen / 2)]!;
    const freefallRise = Math.max(0, mid.oYHigh - mid.oYLow);

    // Same smooth profile blend as densify (no linear dig stairsteps)
    if (leftWall) {
      const wallCol = out[i - 1]!;
      const cliff0 = out[i]!;
      const cliff1 = j > i + 1 ? out[i + 1]! : cliff0;
      const turn = planTurnStrength(wallCol, cliff0, cliff1);
      const fade = Math.min(
        Math.max(1, Math.floor(runLen / 2)),
        cliffWallBlendStepsFor(freefallRise, turn, stepsMax)
      );
      for (let k = 0; k < fade && i + k < j; k++) {
        // k=0 next to wall → t≈1 (wall); deeper into cliff → t→0
        const u = (k + 1) / (fade + 1);
        const t = 1 - u * u * (3 - 2 * u);
        out[i + k] = blendCliffWallColumn(
          out[i + k]!,
          wallCol,
          t,
          JOIN_POW
        );
      }
    }
    if (rightWall) {
      const wallCol = out[j]!;
      const cliff0 = out[j - 1]!;
      const cliff1 = j - 1 > i ? out[j - 2]! : cliff0;
      const turn = planTurnStrength(cliff1, cliff0, wallCol);
      const fade = Math.min(
        Math.max(1, Math.floor(runLen / 2)),
        cliffWallBlendStepsFor(freefallRise, turn, stepsMax)
      );
      for (let k = 0; k < fade && j - 1 - k >= i; k++) {
        const u = (k + 1) / (fade + 1);
        const t = 1 - u * u * (3 - 2 * u);
        out[j - 1 - k] = blendCliffWallColumn(
          out[j - 1 - k]!,
          wallCol,
          t,
          JOIN_POW
        );
      }
    }
    i = j;
  }
  return out;
}

function decimateShellColumns(
  cols: readonly ShellColumn[],
  closed: boolean,
  minSeg = PLAN_B_MIN_SEG
): ShellColumn[] {
  if (cols.length < 3) {
    return cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
  }
  const out: ShellColumn[] = [
    { ...cols[0]!, ys: cols[0]!.ys.slice(), vs: cols[0]!.vs.slice() },
  ];
  for (let i = 1; i < cols.length - (closed ? 0 : 1); i++) {
    const c = cols[i]!;
    const last = out[out.length - 1]!;
    if (Math.hypot(c.x - last.x, c.z - last.z) >= minSeg - 1e-9) {
      out.push({ ...c, ys: c.ys.slice(), vs: c.vs.slice() });
    }
  }
  if (!closed) {
    const last = cols[cols.length - 1]!;
    const prev = out[out.length - 1]!;
    if (Math.hypot(last.x - prev.x, last.z - prev.z) < 1e-9) {
      /* ok */
    } else {
      out.push({ ...last, ys: last.ys.slice(), vs: last.vs.slice() });
    }
  } else if (out.length >= 3) {
    const first = out[0]!;
    const last = out[out.length - 1]!;
    if (
      Math.hypot(first.x - last.x, first.z - last.z) < minSeg - 1e-9 &&
      out.length > 3
    ) {
      out.pop();
    }
  }
  return out.length >= 2 ? out : cols.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));
}
