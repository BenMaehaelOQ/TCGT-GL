/**
 * ARCH-010: bodies-in-volumes → damage/status/mana (presence tick).
 * Pure over zone list + callback ports — no store mutation.
 * HP goes through AbilityCallbacks (DamageService sink via factory).
 *
 * Crow: continuous hunt is **not** here — `crowStorm.tickCrowStorm` after
 * FieldZoneSystem.tick, with world death snaps set by ClassAbilitySystem.
 */
import type { ActiveZone } from '../ability/abilityTypes';
import type { AbilityCallbacks } from '../ability/abilityTypes';
import { airHasCrowFuse, type DeathSnap } from './crowStorm';
import { inZoneVolume } from './fieldZoneQueries';
import { INTERPLAY } from './interplay/balance';

/** Minimal port for presence (matches AbilityCallbacks subset). */
export type PresenceCallbacks = Pick<
  AbilityCallbacks,
  | 'casterPos'
  | 'foePos'
  | 'casterMana'
  | 'casterMaxMana'
  | 'onGrantCasterMana'
  | 'onDrainFoeMana'
  | 'onDamageFoeHp'
  | 'onDamageCasterHp'
  | 'onStatus'
>;

/**
 * Apply one frame of presence effects for all live zones.
 * Does not tick TTL, VFX, or derail motion.
 */
export function applyZonePresence(
  zones: readonly ActiveZone[],
  dt: number,
  cbs: PresenceCallbacks,
  worldDeath: readonly DeathSnap[] = []
): void {
  for (const z of zones) {
    applyOneZonePresence(z, zones, dt, cbs, worldDeath);
  }
}

export function applyOneZonePresence(
  z: ActiveZone,
  allZones: readonly ActiveZone[],
  dt: number,
  cbs: PresenceCallbacks,
  worldDeath: readonly DeathSnap[] = []
): void {
  // Water mana restore — one-shot on first caster step-in
  if (z.kind === 'water' && !z.restored) {
    const pp = cbs.casterPos();
    if (inZoneVolume(pp, z)) {
      z.restored = true;
      const frac = z.manaRestoreFrac ?? 0.35;
      const cur = cbs.casterMana();
      const max = cbs.casterMaxMana();
      const grant = Math.max(0, max - cur) * frac;
      if (grant > 0.05) cbs.onGrantCasterMana(grant);
    }
  }

  // Air mana chip — full column; suppressed while crow fuse (hunt owns drain)
  if (
    z.kind === 'air' &&
    z.chipMana &&
    !airHasCrowFuse(z, allZones, worldDeath)
  ) {
    const ep = cbs.foePos();
    if (inZoneVolume(ep, z)) {
      cbs.onDrainFoeMana(z.chipMana * dt);
    }
  }

  if (z.kind === 'fire' || z.kind === 'ash') {
    const ep = cbs.foePos();
    if (inZoneVolume(ep, z)) {
      cbs.onDamageFoeHp(3 * dt);
      cbs.onStatus?.('foe', 'burn', 1.2, 4);
    }
    const pp = cbs.casterPos();
    if (inZoneVolume(pp, z)) {
      cbs.onDamageCasterHp(2 * dt);
      cbs.onStatus?.('caster', 'burn', 1.0, 3);
    }
  }

  if (z.kind === 'water' && z.boiling) {
    const ep = cbs.foePos();
    if (inZoneVolume(ep, z)) {
      cbs.onDamageFoeHp(INTERPLAY.boilFoeHpPerSec * dt);
    }
    const pp = cbs.casterPos();
    if (inZoneVolume(pp, z)) {
      cbs.onDamageCasterHp(INTERPLAY.boilSelfHpPerSec * dt);
    }
  }

  if (z.kind === 'air') {
    const pp = cbs.casterPos();
    if (inZoneVolume(pp, z)) {
      cbs.onStatus?.('caster', 'haste', 0.35, 1.22);
    }
  }
}
