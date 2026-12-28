/**
 * ARCH-009: void shaft plant (skill-shot) — mesh group + pressure seal scale.
 */
import * as THREE from 'three';
import type { ClassDef } from '../../ability/AbilityCatalog';
import type { AbilityRuntime } from '../../ability/AbilityRuntime';
import type { FieldZoneSystem } from '../FieldZoneSystem';
import { findHostWater } from '../interplay/detect';
import type { ZoneSnap } from '../interplay/types';
import type { VoidPortalSpell } from '../../ability/spellTypes';
import { createWaterfallColumn, type WaterfallColumn } from '../voidWaterfall';
import { punchyBurst, PunchyLoop } from '../vfx/PunchyVfx';
import { POOL_INNER, type ActiveVoid } from './activeVoid';
import { makePortalVisual } from './voidPortalVisuals';

export function plantVoidShaft(
  rt: AbilityRuntime,
  def: ClassDef,
  castTarget: THREE.Vector3,
  zones: FieldZoneSystem | null,
  worldZones: (() => ZoneSnap[]) | null,
  sealWaterById: ((id: number) => boolean) | null
): ActiveVoid | null {
  if (!rt.cbs) return null;
  if (def.spell.system !== 'void_portal') return null;
  const spell = def.spell as VoidPortalSpell;

  const origin = castTarget.clone();
  rt.snapFloor(origin);

  let radius = spell.portalRadius;
  let pressureSeal = false;
  let waterfall = false;
  let hostWaterId: number | null = null;

  if (zones) {
    const snaps: ZoneSnap[] = [
      ...zones.list.map((z) => ({
        id: z.id,
        kind: z.kind as ZoneSnap['kind'],
        x: z.pos.x,
        z: z.pos.z,
        y: z.pos.y,
        radius: z.radius,
      })),
      ...(worldZones?.() ?? []),
    ];
    const host = findHostWater(snaps, origin.x, origin.z);
    if (host) {
      radius = Math.max(spell.portalRadius * 0.85, host.radius * POOL_INNER);
      pressureSeal = true;
      waterfall = true;
      hostWaterId = host.id;
      origin.x = host.x;
      origin.z = host.z;
      rt.snapFloor(origin);
      const local = zones.sealWaterRim(host.id);
      if (!local) sealWaterById?.(host.id);
      rt.cbs.toast('Pressure seal · portal scaled to pool');
    }
  }

  const group = new THREE.Group();
  group.name = 'void-shaft';
  group.position.copy(origin);
  const color = def.color;
  const topPortal = makePortalVisual(radius, color, 0xaa66ff);
  const bottomPortal = makePortalVisual(radius, color, 0x4411aa);
  topPortal.position.set(0, spell.portalGap, 0);
  bottomPortal.position.set(0, 0.04, 0);
  group.add(topPortal, bottomPortal);
  rt.root.add(group);

  const loop = new PunchyLoop({
    radius,
    plume: 'void_swirl',
    fleck: 'curse_mote',
    plumeColor: 0xaa66ff,
    fleckColor: 0xff66cc,
    plumeCap: 20,
    fleckCap: 10,
    spawnEvery: 0.07,
    eruptEvery: 1.0,
    lift: 1.2,
    spread: 1.2,
    plumeSize: [0.9, 1.9],
    groundPlates: false,
    eruptRing: false,
  });
  loop.attach(group);

  let waterfallVfx: PunchyLoop | undefined;
  let waterfallCol: WaterfallColumn | undefined;
  if (waterfall) {
    waterfallCol = createWaterfallColumn(radius, spell.portalGap);
    group.add(waterfallCol.mesh);
    waterfallVfx = new PunchyLoop({
      radius: radius * 0.7,
      plume: 'bubble',
      fleck: 'steam_puff',
      plumeColor: 0x66aaff,
      fleckColor: 0xaaddff,
      plumeCap: 10,
      fleckCap: 6,
      spawnEvery: 0.12,
      eruptEvery: 1.4,
      lift: spell.portalGap * 0.35,
      plumeSize: [0.8, 1.6],
      groundPlates: false,
      eruptRing: false,
    });
    waterfallVfx.attach(group);
  }

  const active: ActiveVoid = {
    group,
    topPortal,
    bottomPortal,
    ttl: spell.duration,
    portalGap: spell.portalGap,
    portalRadius: radius,
    seedFallSpeed: spell.seedFallSpeed,
    cx: origin.x,
    cz: origin.z,
    locked: false,
    pressureSeal,
    waterfall,
    hostWaterId,
    electricNear: false,
    suctionMult: 1,
    blackHole: false,
    pullMode: 'none',
    horizonCaptured: false,
    wasLocked: false,
    blackbodyCharged: false,
    blackbodyFuelDps: 0,
    blackbodyToastShown: false,
    blackbodyDrainToast: false,
    blackHoleExecuted: false,
    blackHoleT: 0,
    loopVfx: loop,
    waterfallVfx,
    waterfallCol,
  };

  punchyBurst(rt.root, {
    x: origin.x,
    y: origin.y,
    z: origin.z,
    radius,
    plume: 'void_swirl',
    fleck: pressureSeal ? 'bubble' : 'curse_mote',
    plumeColor: 0xbb77ff,
    fleckColor: pressureSeal ? 0x66ccff : 0xff66aa,
    power: pressureSeal ? 1.35 : 1.15,
    lift: 2.0,
    ring: false,
    flash: false,
  });

  rt.cbs.toast(
    pressureSeal ? 'Void portal · sealed basin' : 'Void portal'
  );
  return active;
}
