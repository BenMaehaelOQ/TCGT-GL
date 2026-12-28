/**
 * Shared melee geometry + strike constants.
 * Player MeleeSystem and rival AI both resolve hits through this (no dual cones).
 */

export const MELEE = {
  range: 3.2,
  /** Slightly longer reach when cleaning summons. */
  summonRangeBonus: 0.35,
  halfCone: 1.65,
  cd: 0.55,
  /** Soft-cancel (ritual / ward) uses a shorter latch. */
  cancelCdMult: 0.55,
  manaSiphon: 2.8,
  /** Shared player + rival melee HP chip. */
  hpChip: 5.5,
  knockStrength: 3.8,
  attackAnim: 0.7,
  /** Ritual feet must be this close to interrupt. */
  ritualInterruptPad: 0.5,
} as const;

export interface MeleeOrigin {
  x: number;
  z: number;
  facing: number;
}

export interface MeleeTargetXZ {
  x: number;
  z: number;
}

/** Signed facing delta into (−π, π]. */
export function facingDelta(
  facing: number,
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): number {
  const ang = Math.atan2(toX - fromX, toZ - fromZ);
  let diff = ang - facing;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

export function xzDistance(
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  return Math.hypot(bx - ax, bz - az);
}

/** True if target is inside range + half-cone about origin facing. */
export function inMeleeArc(
  origin: MeleeOrigin,
  target: MeleeTargetXZ,
  range: number = MELEE.range,
  halfCone: number = MELEE.halfCone
): boolean {
  const dist = xzDistance(origin.x, origin.z, target.x, target.z);
  if (dist > range) return false;
  const diff = facingDelta(
    origin.facing,
    origin.x,
    origin.z,
    target.x,
    target.z
  );
  return Math.abs(diff) <= halfCone;
}

/** Unit XZ knock direction from attacker toward target (or zero). */
export function knockDirFromTo(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number
): { x: number; z: number } {
  const dx = toX - fromX;
  const dz = toZ - fromZ;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return { x: 0, z: 1 };
  return { x: dx / len, z: dz / len };
}
