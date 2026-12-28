/**
 * Pure rival cast aim. Brain decides *whether* to cast; this picks *where*.
 * Reuse pattern for any unit that plants skill-shots (not only the rival mage).
 */
import type { SpellSystemId } from '../ability/spellTypes';

export interface AimPoint {
  x: number;
  y: number;
  z: number;
}

export interface EnemyAimSit {
  system: SpellSystemId;
  caster: AimPoint;
  foe: AimPoint;
  /** Foe planar velocity for lead. */
  foeVel?: { x: number; z: number };
  /** 0..1 channel/charge fraction at release (hold_charge scales lead). */
  channelFrac?: number;
  /** Optional ritual feet (grave / hunt). */
  foeRitual?: AimPoint | null;
}

/** Lead time seconds by system (tuned for readability, not aimbot). */
const LEAD: Partial<Record<SpellSystemId, number>> = {
  fireball: 0.35,
  raincloud: 0.2,
  void_portal: 0.15,
  grave: 0.1,
};

/**
 * World aim point for a rival cast.
 * - Projectiles / skill-shots lead foe motion.
 * - Zones (water/tornado) bias slightly toward foe from caster (cutoff).
 * - Air self-escape: aim at caster feet (tornado under self when fleeing — caller sets system).
 */
export function pickEnemyAim(sit: EnemyAimSit): AimPoint {
  const { system, caster, foe } = sit;
  const y = caster.y;
  const leadT = (LEAD[system] ?? 0) * (0.65 + 0.35 * (sit.channelFrac ?? 0.7));
  const vx = sit.foeVel?.x ?? 0;
  const vz = sit.foeVel?.z ?? 0;

  switch (system) {
    case 'fireball':
    case 'raincloud':
    case 'void_portal':
      return {
        x: foe.x + vx * leadT,
        y,
        z: foe.z + vz * leadT,
      };
    case 'grave': {
      const r = sit.foeRitual;
      if (r) return { x: r.x, y, z: r.z };
      return {
        x: foe.x + vx * leadT,
        y,
        z: foe.z + vz * leadT,
      };
    }
    case 'water_pool': {
      // Plant between caster and foe — cutoff / boil setup, not under own feet.
      const t = 0.55;
      return {
        x: caster.x + (foe.x - caster.x) * t,
        y,
        z: caster.z + (foe.z - caster.z) * t,
      };
    }
    case 'tornado': {
      // Default: on foe. Caller may pass system with foe≈caster for self loft.
      return { x: foe.x, y, z: foe.z };
    }
    default: {
      const _x: never = system;
      void _x;
      return { x: foe.x, y, z: foe.z };
    }
  }
}
