/**
 * Vertical solid pair for mesh arenas: support plant + ceiling + one resolve.
 * Single Y author: tight grounded stick, no multi-meter teleports.
 */
import { SLOPE_STEP_MAX } from './dungeonTypes';
import {
  meshSampleCeilingY,
  meshSampleFloorY,
  type MeshCollisionWorld,
  type PlantSampleOpts,
} from './meshCollision';

/** Capsule head height (matches air occupy top slice ~1.7). */
export const MESH_HEAD_HEIGHT = 1.75;
/**
 * Base air land band above support (must clear first jump frames — no re-plant rising).
 * Dive/fastfall expand this via velocity (see resolveFeetAndHead).
 */
export const MESH_AIR_LAND_BAND = 0.12;
/** Feet disk radius for multi-sample plant (kills needle misses on crowns). */
export const MESH_FEET_DISK_R = 0.32;
/**
 * Walk/slide plant-gate only: max |supportY − bodyY| to allow an XZ step.
 * Not used for grounded Y stick (that was ±2.6m teleports).
 */
export const MESH_STEP_BUDGET = SLOPE_STEP_MAX + 0.2;
/**
 * Continuous contact while grounded: only stick if support is this close.
 * ~one frame of steep slope walk at sprint; never multi-story snaps.
 */
export const MESH_GROUND_STICK = 0.35;
/**
 * Max |ΔY| applied when sticking or air-landing (hard cap even if within band).
 * High-speed air land may use a larger one-shot snap (see resolveFeetAndHead).
 */
export const MESH_MAX_Y_SNAP = 0.4;
/**
 * Cap on velocity-expanded air land penetration / approach (meters).
 * Stops dive tunneling through wall crowns without multi-story teleports.
 */
export const MESH_AIR_LAND_CATCH_MAX = 0.9;

/** Center + 4 cardinals (unit offsets × radius). */
const DISK_UNIT: readonly [number, number][] = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * Pure disk sample pick. When preferY set: nearest feet wins (slope walls).
 * When null: highest (top skin vs underside).
 */
export function pickDiskSupportY(
  samples: readonly (number | null | undefined)[],
  preferY: number | null
): number | null {
  let best: number | null = null;
  let bestScore = Infinity;
  for (const y of samples) {
    if (y == null || !Number.isFinite(y)) continue;
    if (preferY == null) {
      if (best == null || y > best) best = y;
      continue;
    }
    const score = Math.abs(y - preferY);
    if (
      score < bestScore - 1e-4 ||
      (Math.abs(score - bestScore) <= 1e-4 && (best == null || y > best))
    ) {
      best = y;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Support under a feet disk — center + ring.
 * Prefers the sample **nearest bodyY** (not the absolute highest).
 * Highest-wins made slope-wall / hold-jump plant onto uphill faces and snap.
 * Point plant alone still falls through wall-top corners (ring recovers).
 */
export function meshSampleFloorYDisk(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  fromY: number,
  maxDrop = 14,
  opts?: PlantSampleOpts,
  radius = MESH_FEET_DISK_R
): number | null {
  const preferY =
    opts?.bodyY != null && Number.isFinite(opts.bodyY) ? opts.bodyY : null;
  const samples: (number | null)[] = [];
  for (const [ux, uz] of DISK_UNIT) {
    samples.push(
      meshSampleFloorY(
        cw,
        x + ux * radius,
        z + uz * radius,
        fromY,
        maxDrop,
        opts
      )
    );
  }
  return pickDiskSupportY(samples, preferY);
}

/**
 * Walkability gate for slide: support must exist near **current** feet Y.
 * Full plant (floor + wall crowns) — not floorOnly / any pad within 14m.
 */
export function meshSupportWithinStep(
  cw: MeshCollisionWorld,
  x: number,
  z: number,
  bodyY: number,
  stepBudget = MESH_STEP_BUDGET,
  radius = MESH_FEET_DISK_R
): boolean {
  const fromY = bodyY + 3;
  const h = meshSampleFloorYDisk(
    cw,
    x,
    z,
    fromY,
    14,
    { bodyY, grounded: true },
    radius
  );
  if (h == null) return false;
  return Math.abs(h - bodyY) <= stepBudget + 1e-4;
}

export type FeetAndHeadResolve = {
  y: number;
  vy: number;
  grounded: boolean;
  /** Support under feet after disk plant (null = void). */
  supportY: number | null;
};

export type ResolveFeetAndHeadOpts = {
  cw: MeshCollisionWorld;
  x: number;
  z: number;
  y: number;
  vy: number;
  /** Grounded at start of vertical resolve (after jump may be false). */
  wasGrounded: boolean;
  /**
   * Frame dt (s). Expands air land catch so dive/fastfall cannot tunnel
   * through thin wall crowns between samples. Defaults to 1/60.
   */
  dt?: number;
  headHeight?: number;
  feetRadius?: number;
  /** @deprecated walk budget — not used for stick; use groundStick */
  stepBudget?: number;
  groundStick?: number;
  maxYSnap?: number;
  airLandBand?: number;
  airLandCatchMax?: number;
};

/** Move y toward target by at most maxSnap; returns new y. */
export function snapYToward(
  y: number,
  target: number,
  maxSnap: number
): number {
  const err = target - y;
  if (Math.abs(err) <= maxSnap) return target;
  return y + Math.sign(err) * maxSnap;
}

/**
 * Air land window from fall speed: one frame step + stick pad, capped.
 * Without this, g=38 / fastfall / dive overshoots 0.12m band and falls through crowns.
 */
export function airLandCatchMeters(
  vy: number,
  stick: number,
  dt: number,
  catchMax: number
): { above: number; pen: number } {
  const frameDt = Number.isFinite(dt) && dt > 0 ? dt : 1 / 60;
  const fallStep = Math.abs(Math.min(0, vy)) * frameDt;
  // Pad stick so a post-step overshoot still seats; cap keeps multi-story out.
  const span = Math.min(catchMax, fallStep + stick);
  const pen = Math.max(stick, span);
  // Approach from above: base band, or up to span when falling hard
  const above = Math.max(MESH_AIR_LAND_BAND, Math.min(catchMax * 0.6, span));
  return { above, pen };
}

/**
 * One-shot vertical solid after kinematic Y integrate:
 * 1) Rising: ceiling / underside clamp (no jump-through decks)
 * 2) Support plant: tight stick if grounded; air land when vy ≤ 0
 * 3) Still airborne: ceiling rescue if head is through a surface
 *
 * **Falling must plant before ceiling.** Dive overshoot sits feet slightly
 * inside a wall crown; upward ceil ray hits the crown skin and used to shove
 * feet further down (headH below crown) past the land window → tunnel.
 *
 * Air land expands with |vy|·dt so fastfall/dive cannot skip the band.
 */
export function resolveFeetAndHead(
  opts: ResolveFeetAndHeadOpts
): FeetAndHeadResolve {
  const headH = opts.headHeight ?? MESH_HEAD_HEIGHT;
  const feetR = opts.feetRadius ?? MESH_FEET_DISK_R;
  const step = opts.stepBudget ?? MESH_STEP_BUDGET;
  const stick = opts.groundStick ?? MESH_GROUND_STICK;
  const maxSnap = opts.maxYSnap ?? MESH_MAX_Y_SNAP;
  const airBand = opts.airLandBand ?? MESH_AIR_LAND_BAND;
  const catchMax = opts.airLandCatchMax ?? MESH_AIR_LAND_CATCH_MAX;
  const { cw, x, z } = opts;
  let y = opts.y;
  let vy = opts.vy;
  const rising = vy > 0;

  const applyCeiling = (): void => {
    const headY = y + headH;
    const ceilFrom = y + Math.min(0.45, headH * 0.35);
    const ceilY = meshSampleCeilingY(cw, x, z, ceilFrom, 8);
    if (ceilY != null && headY > ceilY - 1e-4) {
      const targetY = ceilY - headH;
      y = snapYToward(y, targetY, maxSnap);
      // If still deep into ceiling after one snap, force out (penetration rescue)
      if (y + headH > ceilY + 1e-3) y = targetY;
      if (vy > 0) vy = 0;
    }
  };

  // Rising only: clamp head under decks before plant (plant would re-seat mid-jump)
  if (rising) applyCeiling();

  // —— Support plant (disk) ——
  const fromY = Math.max(y + 3, y + headH + 0.5);
  const supportY = meshSampleFloorYDisk(
    cw,
    x,
    z,
    fromY,
    14,
    { bodyY: y, grounded: opts.wasGrounded },
    feetR
  );

  if (supportY != null) {
    const dy = y - supportY;
    // Grounded: tight stick, or a slide-accepted walk step within step budget.
    // Air: velocity-aware band — dive can overshoot 0.12m by a full frame.
    let onSupport: boolean;
    let landSnap = maxSnap;
    if (opts.wasGrounded) {
      // Continuous contact uses the tight stick. Walk steps that the slide
      // gate already accepted stay grounded and seat within the step budget.
      if (Math.abs(dy) <= stick) {
        onSupport = true;
      } else if (Math.abs(dy) <= step) {
        onSupport = true;
        landSnap = step;
      } else {
        onSupport = false;
      }
    } else if (vy <= 0) {
      const { above, pen } = airLandCatchMeters(
        vy,
        stick,
        opts.dt ?? 1 / 60,
        catchMax
      );
      const airAbove = Math.max(airBand, above);
      onSupport = dy <= airAbove + 1e-4 && dy >= -pen - 1e-4;
      // One-shot seat on hard land: allow snap up to catch depth
      if (onSupport) landSnap = Math.max(maxSnap, Math.min(catchMax, pen));
    } else {
      onSupport = false;
    }

    if (onSupport) {
      y = snapYToward(y, supportY, landSnap);
      // Fully seated only when within residual epsilon of support
      const seated = Math.abs(y - supportY) <= 1e-3;
      return {
        y: seated ? supportY : y,
        vy: 0,
        grounded: true,
        supportY,
      };
    }
  }

  // Still airborne: ceiling rescue (wedged under a deck, etc.)
  if (!rising) applyCeiling();

  return { y, vy, grounded: false, supportY };
}
