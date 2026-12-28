/**
 * Canonical flat XZ pursuit math.
 *
 * Used by: rival AI wish, raincloud, void portals, summons, field wisps.
 * Position steppers integrate here; body-driven AI only takes the unit wish
 * and lets FighterBody own speed/gait.
 */

/** Horizontal distance (ignores Y). */
export function xzDist(
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  return Math.hypot(bx - ax, bz - az);
}

/**
 * Unit wish toward target on XZ.
 * Zero wish when inside stopRadius (or coincident).
 */
export function wishTowardXZ(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  stopRadius = 0
): { wishX: number; wishZ: number; dist: number } {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const dist = Math.hypot(dx, dz);
  if (dist <= stopRadius || dist < 1e-8) {
    return { wishX: 0, wishZ: 0, dist };
  }
  return { wishX: dx / dist, wishZ: dz / dist, dist };
}

export interface StepTowardOpts {
  /** Treat as arrived / no micro-step (default 0.05). */
  epsilon?: number;
  /** Hold position when within this range (summons stop short). */
  stopRadius?: number;
}

/**
 * Advance a free point toward target at constant speed.
 * Does not do collision / floor — callers slide or snap after.
 */
export function stepTowardXZ(
  curX: number,
  curZ: number,
  targetX: number,
  targetZ: number,
  speed: number,
  dt: number,
  opts: StepTowardOpts = {}
): { x: number; z: number; dist: number; arrived: boolean } {
  const epsilon = opts.epsilon ?? 0.05;
  const stopRadius = opts.stopRadius ?? 0;
  const { wishX, wishZ, dist } = wishTowardXZ(
    curX,
    curZ,
    targetX,
    targetZ,
    0
  );

  if (dist <= stopRadius) {
    return { x: curX, z: curZ, dist, arrived: true };
  }
  if (dist <= epsilon || speed <= 0 || dt <= 0) {
    return { x: curX, z: curZ, dist, arrived: dist <= epsilon };
  }

  const step = Math.min(dist, speed * dt);
  return {
    x: curX + wishX * step,
    z: curZ + wishZ * step,
    dist,
    arrived: false,
  };
}
