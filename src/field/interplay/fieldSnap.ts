/**
 * FieldSnap builders — pure-ish mapping from live systems to detect input.
 * Keeps ClassAbilitySystem out of snap plumbing.
 */
import type { ActiveZone } from '../../ability/abilityTypes';
import type { RisenPill } from '../../ability/abilityTypes';
import type { FieldSnap, RisenSnap, VoidSnap, ZoneSnap } from './types';

export function zoneToSnap(z: ActiveZone): ZoneSnap {
  return {
    id: z.id,
    kind: z.kind as ZoneSnap['kind'],
    x: z.pos.x,
    z: z.pos.z,
    y: z.pos.y,
    radius: z.radius,
    boiling: z.boiling,
    solidRim: z.solidRim,
    waterspout: z.waterspout,
    smoldering: z.smoldering,
    derailing: (z.derailT ?? 0) > 0,
    pull: z.pull,
  };
}

export function risenToSnap(r: RisenPill): RisenSnap {
  return {
    id: r.id,
    x: r.pos.x,
    z: r.pos.z,
    hp: r.hp,
    phoenixUsed: r.phoenixUsed,
    shockStun: r.shockStun,
    burning: r.burning,
  };
}

export function voidToSnap(v: {
  locked: boolean;
  cx: number;
  cz: number;
  portalRadius: number;
  ttl: number;
  pressureSeal: boolean;
  waterfall: boolean;
  electricNear: boolean;
}): VoidSnap {
  return {
    active: true,
    locked: v.locked,
    cx: v.cx,
    cz: v.cz,
    radius: v.portalRadius,
    ttl: v.ttl,
    pressureSeal: v.pressureSeal,
    waterfall: v.waterfall,
    electricNear: v.electricNear,
  };
}

/** Merge two full snaps (FieldWorld union for detect). */
export function mergeFieldSnaps(a: FieldSnap, b: FieldSnap): FieldSnap {
  return {
    zones: [...a.zones, ...b.zones],
    risen: [...a.risen, ...b.risen],
    voidShaft: a.voidShaft ?? b.voidShaft,
    voidShafts: [a.voidShaft, b.voidShaft].filter(Boolean) as VoidSnap[],
    foeX: a.foeX,
    foeZ: a.foeZ,
    foeY: a.foeY,
    foeHpFrac: a.foeHpFrac,
    foeCursed: a.foeCursed,
    foeBurnDps: a.foeBurnDps,
    foeFirePatchDps: Math.max(a.foeFirePatchDps, b.foeFirePatchDps),
  };
}
