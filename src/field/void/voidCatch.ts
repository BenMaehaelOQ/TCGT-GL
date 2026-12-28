/**
 * ARCH-009: void catch entry — limb_crunch (BH) or void_loop + cursed execute.
 */
import type * as THREE from 'three';
import type { AbilityRuntime } from '../../ability/AbilityRuntime';
import type { FieldZoneSystem } from '../FieldZoneSystem';
import { detectVoidCatch } from '../interplay/detect';
import type { FieldSnap } from '../interplay/types';
import { INTERPLAY } from '../interplay/balance';
import { punchyBurst } from '../vfx/PunchyVfx';
import type { ActiveVoid } from './activeVoid';
import { tryBlackHoleExecute } from './blackHoleField';

export function beginVoidCatch(
  cur: ActiveVoid,
  ep: THREE.Vector3,
  bottomY: number,
  topY: number,
  rt: AbilityRuntime,
  zones: FieldZoneSystem | null
): void {
  if (!rt.cbs) return;
  cur.locked = true;
  cur.wasLocked = true;

  if (cur.blackHole) {
    const floorY = rt.floorY(cur.cx, cur.cz) ?? 0;
    const coreY = floorY + (cur.blackHoleFx?.singularityY ?? 1.15);
    rt.cbs.onFoeBodyLock({
      kind: 'limb_crunch',
      duration: cur.ttl,
      cx: cur.cx,
      cz: cur.cz,
      coreY,
    });
    rt.cbs.onDamageFoeHp(INTERPLAY.blackHoleCatchDmg);
    rt.cbs.toast('Limb crunch!');
    punchyBurst(rt.root, {
      x: cur.cx,
      y: coreY,
      z: cur.cz,
      radius: 1.6,
      plume: 'void_swirl',
      fleck: 'accretion_spark',
      plumeColor: 0x441166,
      fleckColor: 0xffaa66,
      ringColor: 0xffcc88,
      power: 1.4,
      lift: 1.2,
      plumeN: 14,
      fleckN: 16,
    });
    tryBlackHoleExecute(cur, ep, rt);
    return;
  }

  rt.cbs.onFoeBodyLock({
    kind: 'void_loop',
    duration: cur.ttl,
    cx: cur.cx,
    cz: cur.cz,
    portalBottomY: bottomY,
    portalTopY: topY,
    seedVy: cur.seedFallSpeed,
  });

  const snap = foeSnap(ep, cur, rt, zones);
  for (const r of detectVoidCatch(snap)) {
    if (r.kind === 'cursed_execute') {
      rt.cbs.onExecuteFoe?.();
      rt.cbs.toast('Cursed execute!');
      punchyBurst(rt.root, {
        x: cur.cx,
        y: ep.y,
        z: cur.cz,
        radius: 2.2,
        plume: 'void_swirl',
        fleck: 'curse_mote',
        plumeColor: 0xaa00ff,
        fleckColor: 0xff44cc,
        ringColor: 0xcc00ff,
        power: 1.75,
        lift: 3.0,
        plumeN: 18,
        fleckN: 14,
      });
    }
  }
}

export function foeSnap(
  ep: THREE.Vector3,
  cur: ActiveVoid,
  rt: AbilityRuntime,
  zones: FieldZoneSystem | null
): FieldSnap {
  return {
    zones: [],
    risen: [],
    voidShaft: {
      active: true,
      locked: cur.locked,
      cx: cur.cx,
      cz: cur.cz,
      radius: cur.portalRadius,
      ttl: cur.ttl,
      pressureSeal: cur.pressureSeal,
      waterfall: cur.waterfall,
      electricNear: cur.electricNear,
    },
    foeX: ep.x,
    foeZ: ep.z,
    foeY: ep.y,
    foeHpFrac: rt.cbs?.foeHpFraction?.() ?? 1,
    foeCursed: rt.cbs?.foeHasCurse?.() ?? false,
    foeBurnDps: rt.cbs?.foeBurnDps?.() ?? 0,
    foeFirePatchDps: zones?.firePatchDpsAt(ep.x, ep.z) ?? 0,
  };
}
