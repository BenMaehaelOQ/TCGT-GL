/**
 * ARCH-004: single geometry path for continuous void fuses.
 * Detect tags and frame refresh both use these helpers — no Cross/CAS dual math.
 */
import { INTERPLAY } from './balance';
import type { ZoneSnap } from './types';

/** Minimal XZ + radius (zone snap or void shaft). */
export interface XzRadius {
  x: number;
  z: number;
  radius: number;
}

/** Void shaft geometry (ActiveVoid.portalRadius or VoidSnap.radius). */
export interface VoidGeom {
  cx: number;
  cz: number;
  radius: number;
}

function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

/** Black hole outer radius (pool r × mult). */
export function blackHoleOuterRadius(): number {
  return INTERPLAY.waterPoolRadius * INTERPLAY.blackHoleRadiusMult;
}

/**
 * Air+Void suction gate distance.
 * r = air.radius + void.radius × suctionCatchMult + slack
 */
export function airNearVoid(air: XzRadius, v: VoidGeom): boolean {
  const r =
    air.radius +
    v.radius * INTERPLAY.suctionCatchMult +
    INTERPLAY.zoneOverlapSlack;
  return dist2(air.x, air.z, v.cx, v.cz) <= r * r;
}

/**
 * Death+Void black hole arm distance.
 * r = blackHoleOuter + death.radius × 0.35 + slack
 */
export function deathNearVoid(death: XzRadius, v: VoidGeom): boolean {
  const r =
    blackHoleOuterRadius() + death.radius * 0.35 + INTERPLAY.zoneOverlapSlack;
  return dist2(death.x, death.z, v.cx, v.cz) <= r * r;
}

/**
 * Fire+Void blackbody charge distance.
 * r = fire.radius + void.radius × blackbodyFireNearMult + slack
 */
export function fireNearVoid(fire: XzRadius, v: VoidGeom): boolean {
  const r =
    fire.radius +
    v.radius * INTERPLAY.blackbodyFireNearMult +
    INTERPLAY.zoneOverlapSlack;
  return dist2(fire.x, fire.z, v.cx, v.cz) <= r * r;
}

export function anyAirNearVoid(
  airs: readonly XzRadius[],
  v: VoidGeom
): boolean {
  return airs.some((a) => airNearVoid(a, v));
}

export function anyDeathNearVoid(
  deaths: readonly XzRadius[],
  v: VoidGeom
): boolean {
  return deaths.some((d) => deathNearVoid(d, v));
}

/** Zone snaps → continuous suction wants (air near this shaft). */
export function suctionWantsFromZones(
  zones: readonly ZoneSnap[],
  v: VoidGeom
): boolean {
  const airs = zones.filter((z) => z.kind === 'air');
  return anyAirNearVoid(airs, v);
}

/** Zone snaps → black hole arm wants (death near this shaft). */
export function blackHoleWantsFromZones(
  zones: readonly ZoneSnap[],
  v: VoidGeom
): boolean {
  const deaths = zones.filter((z) => z.kind === 'death');
  return anyDeathNearVoid(deaths, v);
}

/** ZoneSnap → XzRadius. */
export function zoneToXz(z: ZoneSnap): XzRadius {
  return { x: z.x, z: z.z, radius: z.radius };
}
