/**
 * Shell column types + freefall/wall face rings (review #8 split from shellExtrude).
 * Extrude orchestration lives in shellExtrude.ts.
 */
import { SLOPE_STEP_MAX, WALL_HEIGHT } from './dungeonTypes';
import { JOIN_POW, JOIN_RISE } from './shellJoin';

export type ShellColumn = {
  x: number;
  z: number;
  /**
   * cliff: outward toward low.
   * wall: into walk (apron direction).
   */
  nx: number;
  nz: number;
  /** Plan-arc U. */
  u: number;
  /** Ring heights bottom → top. */
  ys: number[];
  /** UV V per ring. */
  vs: number[];
  /** Open-path tip weight [0,1]; closed paths use 1. */
  taper: number;
  /** Lower floor Y (cliff low apron B). */
  oYLow: number;
  /** Upper / walk floor Y. */
  oYHigh: number;
  /** Ring index for low cliff apron or wall peak A. */
  joinLowRing: number;
  /** Ring index for high pad apron (cliff); wall uses joinLowRing only. */
  joinHighRing: number;
  /**
   * cliff = freefall height drop (dual easement + face).
   * freefall kept as alias. wall/curb = WALL_HEIGHT marks + walk apron.
   * rim = outer wall→void face only (no apron — cheap silhouette).
   */
  section?: 'cliff' | 'freefall' | 'wall' | 'curb' | 'rim';
  /**
   * Free-plan curve strength [0, π] at this column (convex or concave).
   * Drives denser 1×1 u^5 apron samples so skirts don't gap on bends.
   */
  concaveBoost?: number;
};

export function isCliffSection(s?: string): boolean {
  return s === 'cliff' || s === 'freefall' || s == null;
}

export function isFreefallDig(rise: number): boolean {
  return rise >= SLOPE_STEP_MAX + 1e-4;
}

export function freefallTopo(c: ShellColumn): boolean {
  return (
    c.joinHighRing > c.joinLowRing && isFreefallDig(c.oYHigh - c.oYLow)
  );
}

export function buildFreefallFace(
  oYLow: number,
  oYHigh: number,
  ringN: number,
  easeFrac = 0.22
): {
  ys: number[];
  vs: number[];
  joinLowRing: number;
  joinHighRing: number;
} {
  const ys = freefallEaseYs(oYLow, oYHigh, ringN, easeFrac);
  const joins = freefallJoinRings(ys, oYLow, oYHigh);
  const y0 = ys[0]!;
  const y1 = ys[ys.length - 1]!;
  const span = Math.max(1e-3, y1 - y0);
  return {
    ys,
    vs: ys.map((y) => (y - y0) / span),
    joinLowRing: joins.joinLowRing,
    joinHighRing: joins.joinHighRing,
  };
}

export function wallFloorToAYs(oY: number, ringN: number): number[] {
  const n = Math.max(3, ringN | 0);
  const y0 = oY;
  const yA = oY + JOIN_RISE;
  const yTop = oY + WALL_HEIGHT;
  const joinA = Math.max(
    1,
    Math.min(n - 2, Math.round((JOIN_RISE / WALL_HEIGHT) * (n - 1)))
  );
  const ys: number[] = new Array(n);
  for (let r = 0; r < n; r++) {
    if (r === 0) ys[r] = y0;
    else if (r === joinA) ys[r] = yA;
    else if (r >= n - 1) ys[r] = yTop;
    else if (r < joinA) ys[r] = y0 + (yA - y0) * (r / joinA);
    else {
      ys[r] =
        yA + (yTop - yA) * ((r - joinA) / Math.max(1, n - 1 - joinA));
    }
  }
  ys[0] = y0;
  ys[joinA] = yA;
  ys[n - 1] = yTop;
  return ys;
}

export function blendCliffWallColumn(
  cliff: ShellColumn,
  wall: ShellColumn,
  t: number,
  pow = JOIN_POW
): ShellColumn {
  const u = Math.max(0, Math.min(1, t));
  const sm = u * u * (3 - 2 * u);
  const e = Math.pow(sm, Math.max(1, pow * 0.35));

  const ringN = Math.max(8, cliff.ys.length, wall.ys.length, 4);

  const cliffFace = buildFreefallFace(cliff.oYLow, cliff.oYHigh, ringN);
  const wallYs = wallFloorToAYs(wall.oYHigh, ringN);
  const joinA = ringN - 1;

  const ys: number[] = new Array(ringN);
  for (let r = 0; r < ringN; r++) {
    ys[r] = cliffFace.ys[r]! * (1 - e) + wallYs[r]! * e;
  }
  for (let r = 1; r < ringN; r++) {
    if (ys[r]! < ys[r - 1]! + 1e-5) ys[r] = ys[r - 1]! + 1e-5;
  }

  const oYHigh = cliff.oYHigh * (1 - e) + wall.oYHigh * e;
  const oYLow = cliff.oYLow * (1 - e) + wall.oYHigh * e;
  const dig = Math.max(0, oYHigh - oYLow);
  const x = cliff.x * (1 - e) + wall.x * e;
  const z = cliff.z * (1 - e) + wall.z * e;
  const uu = cliff.u * (1 - e) + wall.u * e;

  const wnl = Math.hypot(wall.nx, wall.nz) || 1;
  const wInX = wall.nx / wnl;
  const wInZ = wall.nz / wnl;
  const nBlend = Math.pow(e, 1.5);
  let nx = cliff.nx * (1 - nBlend) + wInX * nBlend;
  let nz = cliff.nz * (1 - nBlend) + wInZ * nBlend;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;

  const y0 = ys[0]!;
  const y1 = ys[ringN - 1]!;
  const span = Math.max(1e-3, y1 - y0);
  const freefall = isFreefallDig(dig);
  const taper = cliff.taper * (1 - e) + wall.taper * e;
  const boost = Math.max(cliff.concaveBoost ?? 0, wall.concaveBoost ?? 0);

  if (freefall) {
    const joins = freefallJoinRings(ys, oYLow, oYHigh);
    return {
      x,
      z,
      nx: cliff.nx,
      nz: cliff.nz,
      u: uu,
      ys,
      vs: ys.map((y) => (y - y0) / span),
      taper,
      oYLow,
      oYHigh,
      joinLowRing: joins.joinLowRing,
      joinHighRing: joins.joinHighRing,
      section: 'cliff',
      concaveBoost: boost,
    };
  }

  // Near wall: into-walk, A at apron ring, top = wall height
  return {
    x,
    z,
    nx: wInX,
    nz: wInZ,
    u: uu,
    ys,
    vs: ys.map((y) => (y - y0) / span),
    taper,
    oYLow: oYHigh,
    oYHigh,
    joinLowRing: joinA,
    joinHighRing: joinA,
    section: 'wall',
    concaveBoost: boost,
  };
}

export function easeInOutSmoother(t: number): number {
  const u = Math.max(0, Math.min(1, t));
  return u * u * u * (u * (u * 6 - 15) + 10);
}

export function dualEndedStraightCenterParam(
  t: number,
  easeFrac = 0.22
): number {
  const e = Math.max(0.1, Math.min(0.34, easeFrac));
  const u = Math.max(0, Math.min(1, t));
  if (u <= 1e-12) return 0;
  if (u >= 1 - 1e-12) return 1;
  if (u <= e) {
    // Dense near low A: ease-out of rest → climb into middle
    const x = u / e;
    const sm = Math.max(0, Math.min(1, easeInOutSmoother(x)));
    // Pull values toward 0 so first steps are shorter than linear
    return e * Math.pow(sm, 1.25);
  }
  if (u >= 1 - e) {
    // Dense near high A
    const x = (u - (1 - e)) / e;
    const sm = Math.max(0, Math.min(1, easeInOutSmoother(x)));
    return (1 - e) + e * (1 - Math.pow(1 - sm, 1.25));
  }
  // Long straight center — uniform Y
  return u;
}

export function freefallJoinRings(
  ys: readonly number[],
  oYLow: number,
  oYHigh: number
): { joinLowRing: number; joinHighRing: number } {
  const n = ys.length;
  if (n < 2) return { joinLowRing: 0, joinHighRing: Math.max(0, n - 1) };
  const lowA = oYLow + JOIN_RISE;
  const highA = oYHigh - JOIN_RISE;
  if (highA <= lowA + 1e-4) {
    return { joinLowRing: 0, joinHighRing: n - 1 };
  }
  let lo = 0;
  let hi = n - 1;
  let dLo = Infinity;
  let dHi = Infinity;
  for (let i = 0; i < n; i++) {
    const y = ys[i]!;
    const a = Math.abs(y - lowA);
    const b = Math.abs(y - highA);
    if (a < dLo) {
      dLo = a;
      lo = i;
    }
    if (b < dHi) {
      dHi = b;
      hi = i;
    }
  }
  if (hi <= lo) {
    lo = 0;
    hi = n - 1;
  }
  return { joinLowRing: lo, joinHighRing: hi };
}

export function freefallEaseYs(
  oYLow: number,
  oYHigh: number,
  ringN: number,
  easeFrac = 0.22
): number[] {
  const n = Math.max(2, ringN | 0);
  const span = oYHigh - oYLow;
  if (span <= 1e-4) {
    const mid = (oYLow + oYHigh) * 0.5;
    return Array.from({ length: n }, () => mid);
  }
  const ys: number[] = [];
  for (let r = 0; r < n; r++) {
    const t = n === 1 ? 0 : r / (n - 1);
    const s = dualEndedStraightCenterParam(t, easeFrac);
    ys.push(oYLow + span * s);
  }
  // Hard pin: face reaches floor below and height pad above.
  ys[0] = oYLow;
  ys[n - 1] = oYHigh;
  for (let r = 1; r < n; r++) {
    if (ys[r]! < ys[r - 1]! + 1e-5) ys[r] = ys[r - 1]! + 1e-5;
  }
  ys[n - 1] = oYHigh;

  // Pin dual A peaks on nearest interior rings (apron weld exact).
  const lowA = oYLow + JOIN_RISE;
  const highA = oYHigh - JOIN_RISE;
  if (n >= 4 && highA > lowA + 1e-4) {
    const { joinLowRing: lo, joinHighRing: hi } = freefallJoinRings(
      ys,
      oYLow,
      oYHigh
    );
    if (lo > 0 && hi < n - 1 && hi > lo) {
      ys[lo] = lowA;
      ys[hi] = highA;
      for (let r = 1; r < n; r++) {
        if (ys[r]! < ys[r - 1]! + 1e-5) ys[r] = ys[r - 1]! + 1e-5;
      }
      // Re-assert critical pins after mono fix
      ys[0] = oYLow;
      ys[lo] = lowA;
      ys[hi] = highA;
      ys[n - 1] = oYHigh;
      for (let r = 1; r < n; r++) {
        if (ys[r]! < ys[r - 1]! + 1e-5) ys[r] = ys[r - 1]! + 1e-5;
      }
      ys[n - 1] = oYHigh;
    }
  }
  return ys;
}

export function snapNeighborShellColumns(
  columns: readonly ShellColumn[],
  closed = false
): ShellColumn[] {
  const n = columns.length;
  if (n < 2) return columns.map((c) => ({ ...c, ys: c.ys.slice(), vs: c.vs.slice() }));

  const ringN = columns[0]!.ys.length;
  const out: ShellColumn[] = columns.map((c) => ({
    ...c,
    ys: c.ys.slice(),
    vs: c.vs.slice(),
  }));

  const neigh = (i: number, d: number): number => {
    if (closed) return (i + d + n) % n;
    return Math.max(0, Math.min(n - 1, i + d));
  };

  for (let i = 0; i < n; i++) {
    const L = columns[neigh(i, -1)]!;
    const C = columns[i]!;
    const R = columns[neigh(i, 1)]!;
    const end = !closed && (i === 0 || i === n - 1);
    const wC = end ? 0.65 : 0.5;
    const wN = end ? 0.35 : 0.25;
    const section = C.section ?? 'cliff';
    out[i]!.section =
      section === 'curb'
        ? 'wall'
        : section === 'freefall'
          ? 'cliff'
          : section;

    let oYLow = C.oYLow * wC + L.oYLow * wN + R.oYLow * (end ? 0 : wN);
    let oYHigh = C.oYHigh * wC + L.oYHigh * wN + R.oYHigh * (end ? 0 : wN);
    if (isCliffSection(section) && oYHigh - oYLow < 2 * JOIN_RISE + 0.12) {
      oYLow = C.oYLow;
      oYHigh = C.oYHigh;
    }
    if (!isCliffSection(section)) {
      oYLow = C.oYLow;
      oYHigh = C.oYHigh;
    }
    out[i]!.oYLow = oYLow;
    out[i]!.oYHigh = oYHigh;

    // Light plan blend so free-plan curve survives but shared verts don't gape
    const planW = end ? 0.1 : 0.07;
    if (isCliffSection(section)) {
      out[i]!.x = C.x * (1 - (end ? planW : 2 * planW)) + L.x * planW + R.x * (end ? 0 : planW);
      out[i]!.z = C.z * (1 - (end ? planW : 2 * planW)) + L.z * planW + R.z * (end ? 0 : planW);
    }

    const lo = C.joinLowRing;
    const hi = C.joinHighRing;
    if (!isCliffSection(section)) {
      // Rooted dig: freefall face. Flat wall: floor → A → WALL_HEIGHT.
      const dig = oYHigh - oYLow;
      if (isFreefallDig(dig) || dig > 0.12) {
        const face = buildFreefallFace(oYLow, oYHigh, ringN);
        for (let r = 0; r < ringN; r++) out[i]!.ys[r] = face.ys[r]!;
        out[i]!.joinLowRing = face.joinLowRing;
        out[i]!.joinHighRing = face.joinHighRing;
        out[i]!.vs = face.vs.slice();
      } else {
        const face = wallFloorToAYs(oYHigh, ringN);
        for (let r = 0; r < ringN; r++) out[i]!.ys[r] = face[r]!;
        const joinA = Math.min(Math.max(1, lo), ringN - 2);
        out[i]!.ys[joinA] = oYHigh + JOIN_RISE;
        out[i]!.joinLowRing = joinA;
        out[i]!.joinHighRing = joinA;
        const y0 = face[0]!;
        const span = Math.max(1e-3, face[ringN - 1]! - y0);
        out[i]!.vs = out[i]!.ys.map((y) => (y - y0) / span);
      }
    } else {
      // Rebuild full-dig freefall face from blended floors
      const face = buildFreefallFace(oYLow, oYHigh, ringN);
      for (let r = 0; r < ringN; r++) out[i]!.ys[r] = face.ys[r]!;
      out[i]!.joinLowRing = face.joinLowRing;
      out[i]!.joinHighRing = face.joinHighRing;
      out[i]!.vs = face.vs.slice();
      void lo;
      void hi;
    }

    let nx = C.nx * wC + L.nx * wN + R.nx * (end ? 0 : wN);
    let nz = C.nz * wC + L.nz * wN + R.nz * (end ? 0 : wN);
    const nl = Math.hypot(nx, nz) || 1;
    out[i]!.nx = nx / nl;
    out[i]!.nz = nz / nl;

    const y0 = out[i]!.ys[0]!;
    const y1 = out[i]!.ys[out[i]!.ys.length - 1]!;
    const span = Math.max(1e-3, y1 - y0);
    out[i]!.vs = out[i]!.ys.map((y) => (y - y0) / span);
  }
  return out;
}

export function shellFaceRings(
  yLo: number,
  yHi: number,
  faceBands: number,
  vScale: number,
  minFace = 0.12
): {
  ys: number[];
  vs: number[];
  joinLowRing: number;
  joinHighRing: number;
} | null {
  const lowA = yLo + JOIN_RISE;
  const highA = yHi - JOIN_RISE;
  if (highA - lowA < minFace) return null;
  const bands = Math.max(2, faceBands | 0);
  // bands = intermediate steps → ring count = bands + 1 (full dig including ends)
  const ringN = bands + 1;
  // Ease ends scale slightly with dig height (taller cliffs → longer straight mid)
  const digH = yHi - yLo;
  const easeFrac = Math.min(0.3, Math.max(0.16, 0.55 / Math.max(digH, 1)));
  const face = buildFreefallFace(yLo, yHi, ringN, easeFrac);
  const vs = face.ys.map((y) => y * vScale);
  return {
    ys: face.ys,
    vs,
    joinLowRing: face.joinLowRing,
    joinHighRing: face.joinHighRing,
  };
}

export const cliffEaseFaceRings = shellFaceRings;

export function cliffShellRings(
  faceYs: readonly number[],
  vScale: number
): {
  ys: number[];
  vs: number[];
  joinLowRing: number;
  joinHighRing: number;
} {
  const ys = faceYs.slice();
  const vs = ys.map((y) => y * vScale);
  return {
    ys,
    vs,
    joinLowRing: 0,
    joinHighRing: ys.length - 1,
  };
}

export function wallShellRings(
  baseY: number,
  aY: number,
  topY: number
): { ys: number[]; vs: number[]; joinLowRing: number } {
  const span = Math.max(1e-3, topY - baseY);
  return {
    ys: [baseY, aY, topY],
    vs: [0, (aY - baseY) / span, 1],
    joinLowRing: 1,
  };
}

export type WallShellColumn = ShellColumn;
export type CliffShellColumn = ShellColumn;
