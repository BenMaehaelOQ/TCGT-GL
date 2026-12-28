import type * as THREE from 'three';
import type { ActiveZone } from '../ability/abilityTypes';
import type { FieldOwner } from './fieldOwner';
import { INTERPLAY } from './interplay/balance';

/**
 * Pure zone queries — volume tests, bog slow, waterspout lift, fling, derail.
 *
 * Hit volumes are **XZ cylinders + height**, never 3D spheres.
 * Sphere tests made elevated tornado lift exit mid-pillar.
 */

export type ZoneVolume = {
  pos: { x: number; y: number; z: number };
  radius: number;
  /** Vertical extent from floor; omit → ground hazard band. */
  columnHeight?: number;
};

/** XZ distance² to zone center. */
export function distXZ2(
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/**
 * True if body is inside the zone cylinder.
 * @param pos body feet (or chest) world position
 * @param radiusScale expand/shrink XZ radius (waterspout 1.15 etc.)
 */
export function inZoneVolume(
  pos: { x: number; y: number; z: number },
  zone: ZoneVolume,
  opts?: { radiusScale?: number; heightPad?: number }
): boolean {
  const rs = opts?.radiusScale ?? 1;
  const r = zone.radius * rs;
  if (distXZ2(pos.x, pos.z, zone.pos.x, zone.pos.z) > r * r) return false;
  const h = zone.columnHeight ?? INTERPLAY.groundHazardHeight;
  const pad = opts?.heightPad ?? 0.35;
  const y0 = zone.pos.y - pad;
  const y1 = zone.pos.y + h + pad;
  return pos.y >= y0 && pos.y <= y1;
}

/** Canonical tornado pillar height from radius. */
export function tornadoColumnHeight(radius: number): number {
  return Math.max(
    radius * INTERPLAY.tornadoHeightMult,
    INTERPLAY.tornadoMinHeight
  );
}

export function playerSlowMultFromZones(
  zones: readonly ActiveZone[],
  pos: THREE.Vector3
): number {
  let mult = 1;
  for (const z of zones) {
    if (!inZoneVolume(pos, z)) continue;
    if (z.kind === 'bog') mult *= INTERPLAY.bogSlowMult;
  }
  return mult;
}

/** Same bog slow for any combatant (player or rival). */
export function bogSlowMultFromZones(
  zones: readonly ActiveZone[],
  pos: THREE.Vector3
): number {
  return playerSlowMultFromZones(zones, pos);
}

/**
 * Body side vs zone planter.
 * Air+Void: **caster** (owner === bodySide) keeps loft/fling;
 * **foe** of owner gets feeder suck into the void trap.
 */
export function isZoneCaster(
  zone: { owner?: FieldOwner },
  bodySide: FieldOwner
): boolean {
  return (zone.owner ?? 'player') === bodySide;
}

/** @deprecated use isZoneCaster — kept for any stale imports */
export type AirSubject = 'caster' | 'foe';

function foeOfFeed(zone: ActiveZone, bodySide: FieldOwner): boolean {
  return !!zone.suctionFeed && !isZoneCaster(zone, bodySide);
}

export function airLiftFromZones(
  zones: readonly ActiveZone[],
  pos: THREE.Vector3,
  bodySide: FieldOwner = 'player'
): number | null {
  let best: number | null = null;
  for (const z of zones) {
    if (z.kind !== 'air' && !(z.kind === 'water' && z.waterspout)) continue;
    const rScale = z.waterspout ? 1.15 : 1;
    if (!inZoneVolume(pos, z, { radiusScale: rScale })) continue;
    let lift: number;
    if (z.kind === 'air' && foeOfFeed(z, bodySide)) {
      lift = INTERPLAY.suctionFeedLift;
    } else {
      const pull = z.pull ?? 1.2;
      lift = 5.5 + pull * 2.5;
      if (z.waterspout) lift *= INTERPLAY.waterspoutLiftMult;
    }
    if (best == null || lift > best) best = lift;
  }
  return best;
}

/** Soft XZ suction toward waterspout / air vortex center. */
export function airPullFromZones(
  zones: readonly ActiveZone[],
  pos: THREE.Vector3,
  bodySide: FieldOwner = 'player'
): { x: number; z: number } | null {
  let ox = 0;
  let oz = 0;
  let n = 0;
  for (const z of zones) {
    if (!z.waterspout && z.kind !== 'air') continue;
    const rScale = z.waterspout ? 1.2 : 1;
    if (!inZoneVolume(pos, z, { radiusScale: rScale })) continue;
    const dx = z.pos.x - pos.x;
    const dz = z.pos.z - pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.15) continue;
    const r = z.radius * rScale;
    const str = z.waterspout
      ? INTERPLAY.waterspoutPull
      : foeOfFeed(z, bodySide)
        ? (z.pull ?? 1) * 3.4
        : (z.pull ?? 1) * 2.2;
    const f = str * (1 - d / r);
    ox += (dx / d) * f;
    oz += (dz / d) * f;
    n++;
  }
  if (!n) return null;
  return { x: ox, z: oz };
}

export function tryAirFlingFromZones(
  zones: ActiveZone[],
  pos: THREE.Vector3,
  bodySide: FieldOwner = 'player'
): { strength: number } | null {
  for (const z of zones) {
    if (z.kind !== 'air' || !z.fling || z.flung) continue;
    if (!inZoneVolume(pos, z)) continue;
    if (z.derailT != null && z.derailT > 0) continue;
    // Air+Void: foe of owner loses fling; caster keeps loft spit
    if (foeOfFeed(z, bodySide)) continue;
    z.flung = true;
    return { strength: z.fling };
  }
  return null;
}

/** Active storm-derail carry: stick foe to tornado center. */
export function derailCarryZone(
  zones: readonly ActiveZone[],
  pos: THREE.Vector3
): ActiveZone | null {
  for (const z of zones) {
    if (z.kind !== 'air') continue;
    if (z.derailT == null || z.derailT <= 0) continue;
    if (inZoneVolume(pos, z, { radiusScale: 1.05 })) return z;
  }
  return null;
}

/**
 * Combine air lift/pull from two zone stores (player CAS + rival CAS).
 * `bodySide` is the fighter being integrated.
 */
export function combineAirField(
  ownZones: readonly ActiveZone[],
  rivalZones: readonly ActiveZone[],
  pos: THREE.Vector3,
  bodySide: FieldOwner
): {
  lift: number | null;
  pull: { x: number; z: number } | null;
} {
  const liftA = airLiftFromZones(ownZones, pos, bodySide);
  const liftB = airLiftFromZones(rivalZones, pos, bodySide);
  const lift =
    liftA != null && liftB != null
      ? Math.max(liftA, liftB)
      : (liftA ?? liftB);
  const pullA = airPullFromZones(ownZones, pos, bodySide);
  const pullB = airPullFromZones(rivalZones, pos, bodySide);
  let pull: { x: number; z: number } | null = null;
  if (pullA && pullB) pull = { x: pullA.x + pullB.x, z: pullA.z + pullB.z };
  else pull = pullA ?? pullB;
  return { lift, pull };
}
