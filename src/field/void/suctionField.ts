/**
 * ARCH-009: Air+Void suction fuse — foe suck + event horizon; caster free.
 *
 * Differentiates from Death+Void black hole:
 * - No limb_crunch / execute / singularity VFX
 * - Caster still uses tornado loft/fling as escape (no-follow)
 * - Foe gets soft pull + shared event-horizon clamp into expanded catch
 */
import { INTERPLAY } from '../interplay/balance';
import type { ActiveVoid } from './activeVoid';
import { stepEventHorizon } from './eventHorizon';

export interface SuctionPorts {
  onKnockFoe?: (dirX: number, dirZ: number, speed: number) => void;
  onPlaceFoeXZ?: (x: number, z: number) => void;
}

/** Expanded catch radius while suction gate is armed. */
export function suctionCatchRadius(cur: ActiveVoid): number {
  return cur.portalRadius * 1.15 * cur.suctionMult;
}

/** Event horizon = catchR × blackHoleEventHorizonFrac (shared frac with BH). */
export function suctionHorizonRadius(cur: ActiveVoid): number {
  return suctionCatchRadius(cur) * INTERPLAY.blackHoleEventHorizonFrac;
}

/**
 * Soft XZ pull toward shaft while pullMode === 'suction' and foe not locked.
 */
export function stepSuctionPull(
  cur: ActiveVoid,
  ep: { x: number; z: number },
  ports: SuctionPorts
): void {
  if (cur.pullMode !== 'suction' || cur.locked) return;

  const catchR = suctionCatchRadius(cur);
  const outer = catchR * 2.2;
  const horizon = suctionHorizonRadius(cur);

  const hz = stepEventHorizon(
    { cx: cur.cx, cz: cur.cz, horizon },
    ep,
    { captured: cur.horizonCaptured }
  );
  cur.horizonCaptured = hz.captured;
  if (hz.placed) ports.onPlaceFoeXZ?.(hz.x, hz.z);

  let d = hz.d;
  let dx = cur.cx - hz.x;
  let dz = cur.cz - hz.z;

  if (d > 0.2 && d < outer) {
    const u = 1 - d / outer;
    const str =
      d <= horizon
        ? Math.max(INTERPLAY.suctionPull * 1.65, INTERPLAY.suctionPull * u * 1.2)
        : INTERPLAY.suctionPull * u;
    ports.onKnockFoe?.(dx / d, dz / d, str);
  } else if (cur.horizonCaptured && d <= 0.2) {
    ports.onPlaceFoeXZ?.(cur.cx, cur.cz);
  }
}
