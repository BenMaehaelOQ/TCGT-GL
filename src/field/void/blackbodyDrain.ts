/**
 * ARCH-009: Fire+Void blackbody drain while foe is void-locked.
 * Extra HP only — never folds status burn (CombatLoop ticks burn).
 */
import type { AbilityRuntime } from '../../ability/AbilityRuntime';
import type { FieldZoneSystem } from '../FieldZoneSystem';
import { INTERPLAY } from '../interplay/balance';
import { blackbodyExtraDps } from '../interplay/blackbodyDps';
import type { ZoneSnap } from '../interplay/types';
import { PunchyLoop } from '../vfx/PunchyVfx';
import type { ActiveVoid } from './activeVoid';

export interface BlackbodyDrainCtx {
  cur: ActiveVoid;
  ep: { x: number; z: number };
  dt: number;
  rt: AbilityRuntime;
  zones: FieldZoneSystem | null;
  /** Peer caster fire geometry (FieldWorld). */
  worldZones: () => ZoneSnap[];
  /** Ensure blackbody loop VFX (chargeBlackbody(-1)). */
  ensureBlackbodyVfx: () => void;
}

export function stepBlackbodyDrain(ctx: BlackbodyDrainCtx): void {
  const { cur, ep, dt, rt, zones } = ctx;
  if (!rt.cbs) return;

  const peer = ctx.worldZones();
  const patchAtFoe = zones?.firePatchDpsAtUnion(ep.x, ep.z, peer) ?? 0;
  let nearFire = zones?.firePatchDpsAtUnion(cur.cx, cur.cz, peer) ?? 0;
  const R = cur.portalRadius * INTERPLAY.blackbodyFireNearMult;

  if (zones) {
    for (const z of zones.list) {
      if (z.kind !== 'fire' && z.kind !== 'ash') continue;
      if (Math.hypot(z.pos.x - cur.cx, z.pos.z - cur.cz) <= R + z.radius) {
        nearFire = Math.max(nearFire, 3);
        cur.blackbodyCharged = true;
      }
    }
  }
  for (const z of peer) {
    if (z.kind !== 'fire' && z.kind !== 'ash') continue;
    if (Math.hypot(z.x - cur.cx, z.z - cur.cz) <= R + z.radius) {
      nearFire = Math.max(nearFire, 3);
      cur.blackbodyCharged = true;
    }
  }

  const fuel = cur.blackbodyCharged ? cur.blackbodyFuelDps : 0;
  const extraDps = blackbodyExtraDps({ patchAtFoe, nearFire, fuel });
  if (extraDps <= 0) return;

  cur.blackbodyCharged = true;
  rt.cbs.onDamageFoeHp(extraDps * dt);
  rt.cbs.onStatus?.('foe', 'burn', 1.4, INTERPLAY.blackbodyBurnStrength);
  if (!cur.blackbodyDrainToast) {
    cur.blackbodyDrainToast = true;
    rt.cbs.toast('Blackbody drain!');
  }
  if (!cur.blackbodyVfx) ctx.ensureBlackbodyVfx();
}

/** Attach blackbody loop VFX to plant group if missing. */
export function ensureBlackbodyLoopVfx(cur: ActiveVoid): void {
  if (cur.blackbodyVfx) return;
  const loop = new PunchyLoop({
    radius: cur.portalRadius * 1.1,
    plume: 'ember',
    fleck: 'void_swirl',
    plumeColor: 0xff5522,
    fleckColor: 0x9944ff,
    ringColor: 0xff3300,
    underglowColor: 0x6600aa,
    surfaceColor: 0xff4400,
    plumeCap: 22,
    fleckCap: 10,
    spawnEvery: 0.06,
    eruptEvery: 0.8,
    lift: 1.6,
    plumeSize: [0.9, 2.0],
  });
  loop.attach(cur.group);
  cur.blackbodyVfx = loop;
}
