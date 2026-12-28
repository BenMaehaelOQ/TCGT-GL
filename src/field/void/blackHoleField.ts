/**
 * ARCH-009: Death+Void black hole fuse — pull, horizon, catch tax, finish dmg.
 * VFX creation stays via createBlackHoleFx (blackHoleVfx.ts).
 */
import type { AbilityRuntime } from '../../ability/AbilityRuntime';
import { createBlackHoleFx } from '../blackHoleVfx';
import { INTERPLAY } from '../interplay/balance';
import { punchyBurst } from '../vfx/PunchyVfx';
import { blackHoleOuterRadius, type ActiveVoid } from './activeVoid';
import { stepEventHorizon } from './eventHorizon';

export interface BlackHolePorts {
  onKnockFoe?: (dirX: number, dirZ: number, speed: number) => void;
  onPlaceFoeXZ?: (x: number, z: number) => void;
  onBeginCatch: () => void;
}

/**
 * Pull stronger closer, hard event horizon clamp, arm catch near core.
 */
export function stepBlackHoleField(
  cur: ActiveVoid,
  ep: { x: number; y: number; z: number },
  ports: BlackHolePorts
): void {
  if (cur.pullMode !== 'blackHole') return;

  const outer = blackHoleOuterRadius();
  const horizon = outer * INTERPLAY.blackHoleEventHorizonFrac;

  const hz = stepEventHorizon(
    { cx: cur.cx, cz: cur.cz, horizon },
    ep,
    { captured: cur.horizonCaptured }
  );
  cur.horizonCaptured = hz.captured;
  if (hz.placed) ports.onPlaceFoeXZ?.(hz.x, hz.z);

  const d = hz.d;
  const dx = cur.cx - hz.x;
  const dz = cur.cz - hz.z;

  if (d > 0.12 && d < outer) {
    const u = d / outer;
    const t = 1 - u;
    const pull =
      INTERPLAY.blackHolePullAtEdge +
      (INTERPLAY.blackHolePullAtCore - INTERPLAY.blackHolePullAtEdge) *
        (t * t * (3 - 2 * t));
    const str =
      d <= horizon
        ? Math.max(pull, INTERPLAY.blackHolePullAtHorizon)
        : pull;
    ports.onKnockFoe?.(dx / d, dz / d, str);
  } else if (cur.horizonCaptured && d <= 0.12) {
    ports.onPlaceFoeXZ?.(cur.cx, cur.cz);
  }

  if (!cur.locked) {
    const catchR = Math.max(cur.portalRadius * 1.35, 1.4);
    if (d <= catchR) ports.onBeginCatch();
  }
}

/** ≤15% HP finish (14) — separate from catch tax (15). */
export function tryBlackHoleExecute(
  cur: ActiveVoid,
  ep: { x: number; y: number; z: number },
  rt: AbilityRuntime
): void {
  if (!rt.cbs || cur.blackHoleExecuted) return;
  const frac = rt.cbs.foeHpFraction?.() ?? 1;
  if (frac > INTERPLAY.executeHpFrac) return;
  cur.blackHoleExecuted = true;
  rt.cbs.onDamageFoeHp(INTERPLAY.blackHoleExecuteDmg);
  rt.cbs.toast('Event horizon!');
  punchyBurst(rt.root, {
    x: cur.cx,
    y: ep.y + 0.5,
    z: cur.cz,
    radius: 2.4,
    plume: 'void_swirl',
    fleck: 'accretion_spark',
    plumeColor: 0x110022,
    fleckColor: 0xffaa66,
    ringColor: 0xffcc88,
    power: 1.9,
    lift: 2.2,
    plumeN: 20,
    fleckN: 18,
  });
}

/** Consume portal cards + graves; spawn singularity FX (once). */
export function armBlackHoleSingularity(
  cur: ActiveVoid,
  rt: AbilityRuntime,
  consumeGravesNear:
    | ((x: number, z: number, radius: number) => void)
    | null
): void {
  if (cur.blackHoleFx) return;
  const outer = blackHoleOuterRadius();
  consumeGravesNear?.(cur.cx, cur.cz, outer);
  const floorY = rt.floorY(cur.cx, cur.cz) ?? 0;
  cur.blackHoleFx = createBlackHoleFx(rt.root, {
    x: cur.cx,
    y: floorY,
    z: cur.cz,
  });
  cur.blackHoleT = 0;
  punchyBurst(rt.root, {
    x: cur.cx,
    y: floorY + 0.4,
    z: cur.cz,
    radius: outer * 0.55,
    plume: 'void_swirl',
    fleck: 'accretion_spark',
    plumeColor: 0x220044,
    fleckColor: 0xffcc66,
    power: 1.6,
    lift: 1.8,
    plumeN: 16,
    fleckN: 14,
  });
}
