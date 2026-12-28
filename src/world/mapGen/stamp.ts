/**
 * Stamp clearings + hall/ramp/ledge ribbons into walk mask + floorHeights.
 * Ramps: S-curve height along path (walk-safe steps).
 * jump_ledge / cliff_ledge: adjacent high/low shelves (protected from smooth).
 */
import {
  DROP_MIN,
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
  STORY_RISE,
  cellIndex,
  inInnerBounds,
} from '../dungeonTypes';
import { jumpApexHeight } from '../heightJump';
import { fillSCurveHeights } from './heightProfile';
import { insideRoomShape } from './roomShapes';
import { computeSupportHeights } from './support';
import type { Clearing, Link, MapGraph } from './types';

export interface StampResult {
  walk: Uint8Array;
  floorHeights: Float32Array;
  /** Owner clearing id, or -1; link stamps leave -1 or keep pad. */
  padOwner: Int16Array;
  /**
   * Solid terrain base under elevated pads (presentation mass).
   * Equal to floorHeights where no under-fill; lower on high plateaus.
   */
  supportHeights: Float32Array;
  /** Cells stamped as forced jump/cliff ledges — smooth must not erase. */
  ledgeProtect: Uint8Array;
}

function stampPad(
  walk: Uint8Array,
  heights: Float32Array,
  owner: Int16Array,
  c: Clearing
): void {
  const x0 = Math.floor(c.cx - c.rx - 1);
  const x1 = Math.ceil(c.cx + c.rx + 1);
  const z0 = Math.floor(c.cz - c.rz - 1);
  const z1 = Math.ceil(c.cz + c.rz + 1);
  for (let gz = z0; gz <= z1; gz++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (!inInnerBounds(gx, gz)) continue;
      if (!insideRoomShape(gx, gz, c.cx, c.cz, c.rx, c.rz, c.shape, c.id)) {
        continue;
      }
      const i = cellIndex(gx, gz);
      walk[i] = 1;
      heights[i] = c.y;
      owner[i] = c.id;
    }
  }
}

/**
 * Target rise for a ledge link: jumpable (≤apex) or unjumpable (>apex).
 * Uses pad Y when already in range; otherwise boosts the higher pad side stamp.
 */
function ledgeHeights(
  ca: Clearing,
  cb: Clearing,
  kind: 'jump_ledge' | 'cliff_ledge'
): { yLo: number; yHi: number } {
  const yA = ca.y;
  const yB = cb.y;
  let yLo = Math.min(yA, yB);
  let yHi = Math.max(yA, yB);
  let rise = yHi - yLo;
  const apex = jumpApexHeight() + 0.08;
  const step = SLOPE_STEP_MAX;

  if (kind === 'jump_ledge') {
    // Need step < rise ≤ apex
    if (rise <= step + 1e-3) {
      yHi = yLo + Math.min(STORY_RISE, apex);
    } else if (rise > apex) {
      yHi = yLo + Math.min(STORY_RISE, apex * 0.98);
    }
  } else {
    // cliff: rise > apex
    if (rise <= apex) {
      yHi = yLo + Math.max(STORY_RISE * 2, apex + 0.5);
    }
  }
  return { yLo, yHi };
}

function stampRibbonCell(
  walk: Uint8Array,
  heights: Float32Array,
  owner: Int16Array,
  protect: Uint8Array,
  gx: number,
  gz: number,
  yy: number,
  idA: number,
  idB: number,
  protectCell: boolean,
  allowOverwriteStep: number
): void {
  if (!inInnerBounds(gx, gz)) return;
  const i = cellIndex(gx, gz);
  const oi = owner[i]!;
  if (oi >= 0 && oi !== idA && oi !== idB) return;
  if (oi === idA || oi === idB) {
    // Keep pad Y; still protect boundary contact for ledges
    if (protectCell) protect[i] = 1;
    walk[i] = 1;
    return;
  }
  if (
    walk[i] &&
    Math.abs(heights[i]! - yy) > allowOverwriteStep + 1e-3 &&
    !protectCell
  ) {
    return;
  }
  walk[i] = 1;
  heights[i] = yy;
  if (protectCell) protect[i] = 1;
}

function stampLink(
  walk: Uint8Array,
  heights: Float32Array,
  owner: Int16Array,
  protect: Uint8Array,
  link: Link,
  clearings: readonly Clearing[]
): void {
  const byId = new Map(clearings.map((c) => [c.id, c]));
  const ca = byId.get(link.a);
  const cb = byId.get(link.b);
  if (!ca || !cb || link.path.length < 2) return;

  const n = link.path.length;
  const half = link.halfWidth;
  const idA = ca.id;
  const idB = cb.id;
  const isLedge =
    link.kind === 'jump_ledge' || link.kind === 'cliff_ledge';

  const centerY = new Float32Array(n);

  if (isLedge) {
    const { yLo, yHi } = ledgeHeights(
      ca,
      cb,
      link.kind as 'jump_ledge' | 'cliff_ledge'
    );
    // Which pad is high?
    const aIsHigh = ca.y >= cb.y;
    // First half of path → pad A height (or low/high matching pad), second → B
    // Force hard break at mid: adjacent cells get yLo vs yHi
    const mid = Math.floor(n / 2);
    for (let s = 0; s < n; s++) {
      if (s < mid) {
        centerY[s] = aIsHigh ? yHi : yLo;
      } else {
        centerY[s] = aIsHigh ? yLo : yHi;
      }
    }
    // Ensure exact adjacent jump/cliff at mid-1 | mid
    if (mid > 0 && mid < n) {
      centerY[mid - 1] = aIsHigh ? yHi : yLo;
      centerY[mid] = aIsHigh ? yLo : yHi;
    }
  } else if (link.kind === 'ramp') {
    // S-curve along full path (walk-safe by construction length)
    fillSCurveHeights(ca.y, cb.y, n, centerY);
    // On pad cells, snap to pad Y for clean plateaus
    for (let s = 0; s < n; s++) {
      const p = link.path[s]!;
      if (!inInnerBounds(p.gx, p.gz)) continue;
      const oi = owner[cellIndex(p.gx, p.gz)]!;
      if (oi === idA) centerY[s] = ca.y;
      else if (oi === idB) centerY[s] = cb.y;
    }
  } else {
    // flat — mostly pad A height, approach B if needed
    for (let s = 0; s < n; s++) {
      const p = link.path[s]!;
      const oi = inInnerBounds(p.gx, p.gz)
        ? owner[cellIndex(p.gx, p.gz)]!
        : -1;
      if (oi === idA) centerY[s] = ca.y;
      else if (oi === idB) centerY[s] = cb.y;
      else centerY[s] = ca.y;
    }
  }

  const allowStep = isLedge ? 1e9 : SLOPE_STEP_MAX;

  for (let s = 0; s < n; s++) {
    const p = link.path[s]!;
    const yy = centerY[s]!;
    for (let dz = -half; dz <= half; dz++) {
      for (let dx = -half; dx <= half; dx++) {
        if (Math.hypot(dx, dz) > half + 0.35) continue;
        stampRibbonCell(
          walk,
          heights,
          owner,
          protect,
          p.gx + dx,
          p.gz + dz,
          yy,
          idA,
          idB,
          isLedge,
          allowStep
        );
      }
    }
  }

  // Ledge: also stamp pad rims facing each other so contact is on pad edges
  if (isLedge) {
    const { yLo, yHi } = ledgeHeights(
      ca,
      cb,
      link.kind as 'jump_ledge' | 'cliff_ledge'
    );
    // Tag a ring of pad boundary cells as protected so smooth cannot melt
    for (const c of [ca, cb]) {
      const isHigh = c.y >= Math.max(ca.y, cb.y) - 1e-3;
      const yy = isHigh ? yHi : yLo;
      // If pad native Y doesn't match forced ledge Y, boost pad surface for high
      if (isHigh && Math.abs(c.y - yHi) > 0.5) {
        // Elevate entire pad to yHi for unjumpable multi-story force
        const x0 = Math.floor(c.cx - c.rx - 1);
        const x1 = Math.ceil(c.cx + c.rx + 1);
        const z0 = Math.floor(c.cz - c.rz - 1);
        const z1 = Math.ceil(c.cz + c.rz + 1);
        for (let gz = z0; gz <= z1; gz++) {
          for (let gx = x0; gx <= x1; gx++) {
            if (!inInnerBounds(gx, gz)) continue;
            if (
              !insideRoomShape(gx, gz, c.cx, c.cz, c.rx, c.rz, c.shape, c.id)
            ) {
              continue;
            }
            const i = cellIndex(gx, gz);
            if (owner[i] !== c.id) continue;
            heights[i] = yy;
            protect[i] = 1;
            walk[i] = 1;
          }
        }
      } else {
        // Protect pad rim only
        const x0 = Math.floor(c.cx - c.rx - 1);
        const x1 = Math.ceil(c.cx + c.rx + 1);
        const z0 = Math.floor(c.cz - c.rz - 1);
        const z1 = Math.ceil(c.cz + c.rz + 1);
        for (let gz = z0; gz <= z1; gz++) {
          for (let gx = x0; gx <= x1; gx++) {
            if (!inInnerBounds(gx, gz)) continue;
            const i = cellIndex(gx, gz);
            if (owner[i] !== c.id) continue;
            // rim: has non-pad or void neighbor
            let rim = false;
            for (const [dx, dz] of [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ] as const) {
              const ni = cellIndex(gx + dx, gz + dz);
              if (!inInnerBounds(gx + dx, gz + dz) || owner[ni] !== c.id) {
                rim = true;
                break;
              }
            }
            if (rim) protect[i] = 1;
          }
        }
      }
    }
  }
}

/**
 * Floor smooth: continuous band only. Ledge-protected cells and true cliffs
 * (|ΔY| ≥ DROP_MIN or either end protected with large rise) stay discontinuous.
 */
function smoothFloors(
  walk: Uint8Array,
  heights: Float32Array,
  owner: Int16Array,
  protect: Uint8Array
): void {
  const maxStep = SLOPE_STEP_MAX;
  const cliffMin = DROP_MIN;

  const isProtectedPair = (i: number, ni: number): boolean => {
    if (protect[i] || protect[ni]) {
      const ady = Math.abs(heights[i]! - heights[ni]!);
      // Protected ledges: never clamp intentional non-walk rises
      if (ady > maxStep + 1e-6) return true;
    }
    return false;
  };

  // 1) Clamp illegal steep connections into continuous band
  for (let pass = 0; pass < 24; pass++) {
    let changed = 0;
    for (let gz = 1; gz < GRID_H - 1; gz++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = cellIndex(gx, gz);
        if (!walk[i]) continue;
        if (protect[i]) continue; // never move protected ledge cells
        let y = heights[i]!;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const ni = cellIndex(gx + dx, gz + dz);
          if (!walk[ni]) continue;
          if (isProtectedPair(i, ni)) continue;
          const ny = heights[ni]!;
          const dy = y - ny;
          const ady = Math.abs(dy);
          if (ady <= maxStep + 1e-6) continue;
          if (ady >= cliffMin) continue;
          y = ny + Math.sign(dy) * maxStep;
          changed++;
        }
        if (Math.abs(y - heights[i]!) > 1e-6) {
          heights[i] = y;
        }
      }
    }
    if (!changed) break;
  }

  // 2) Free Laplacian among continuous neighbors
  for (let pass = 0; pass < 8; pass++) {
    const next = new Float32Array(heights);
    for (let gz = 1; gz < GRID_H - 1; gz++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = cellIndex(gx, gz);
        if (!walk[i]) continue;
        if (protect[i]) continue;
        if (owner[i]! >= 0) {
          let voidN = 0;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const ni = cellIndex(gx + dx, gz + dz);
            if (!walk[ni] || Math.abs(heights[ni]! - heights[i]!) > maxStep) {
              voidN++;
            }
          }
          if (voidN === 0) continue;
        }
        let sum = heights[i]!;
        let n = 1;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const ni = cellIndex(gx + dx, gz + dz);
          if (!walk[ni]) continue;
          if (isProtectedPair(i, ni)) continue;
          const ny = heights[ni]!;
          if (Math.abs(ny - heights[i]!) > maxStep + 1e-6) continue;
          sum += ny;
          n++;
        }
        if (n > 1) {
          const avg = sum / n;
          let y = heights[i]! * 0.55 + avg * 0.45;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const ni = cellIndex(gx + dx, gz + dz);
            if (!walk[ni]) continue;
            if (isProtectedPair(i, ni)) continue;
            const ny = heights[ni]!;
            if (Math.abs(ny - heights[i]!) >= cliffMin) continue;
            const dy = y - ny;
            if (Math.abs(dy) > maxStep) y = ny + Math.sign(dy) * maxStep;
          }
          next[i] = y;
        }
      }
    }
    heights.set(next);
  }

  // 3) Hard-kill half-ledges — skip protected pairs
  for (let pass = 0; pass < 8; pass++) {
    let changed = 0;
    for (let gz = 1; gz < GRID_H - 1; gz++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = cellIndex(gx, gz);
        if (!walk[i]) continue;
        for (const [dx, dz] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const ni = cellIndex(gx + dx, gz + dz);
          if (!walk[ni]) continue;
          if (isProtectedPair(i, ni)) continue;
          if (protect[i] || protect[ni]) continue;
          const y = heights[i]!;
          const ny = heights[ni]!;
          const ady = Math.abs(y - ny);
          if (ady <= maxStep + 1e-6) continue;
          if (ady >= cliffMin - 1e-6) continue;
          if (y > ny) {
            heights[i] = ny + maxStep;
            changed++;
          } else {
            heights[ni] = y + maxStep;
            changed++;
          }
        }
      }
    }
    if (!changed) break;
  }
}

export function stampGraph(graph: MapGraph): StampResult {
  const nCells = GRID_W * GRID_H;
  const walk = new Uint8Array(nCells);
  const floorHeights = new Float32Array(nCells);
  const padOwner = new Int16Array(nCells);
  const ledgeProtect = new Uint8Array(nCells);
  padOwner.fill(-1);

  for (const c of graph.clearings) {
    stampPad(walk, floorHeights, padOwner, c);
  }
  for (const link of graph.links) {
    stampLink(
      walk,
      floorHeights,
      padOwner,
      ledgeProtect,
      link,
      graph.clearings
    );
  }

  smoothFloors(walk, floorHeights, padOwner, ledgeProtect);

  const supportHeights = computeSupportHeights(walk, floorHeights, padOwner);

  return {
    walk,
    floorHeights,
    padOwner,
    supportHeights,
    ledgeProtect,
  };
}

/** Expose for tests / debug stamping of a single link. */
export { stampLink as stampLinkForTest };
