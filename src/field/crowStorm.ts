/**
 * Continuous crow storm (air∩death).
 * Orbit on fuse; when foe enters the tornado column, crows hunt (Swain-style).
 * Pecks drain foe HP/mana and steal a share back to the caster.
 */
import type { ActiveZone } from '../ability/abilityTypes';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import { createCrowFlock } from './crowFlock';
import { INTERPLAY } from './interplay/balance';
import { refreshZoneTtl } from './interplay/crossRefresh';
import { inZoneVolume, tornadoColumnHeight } from './fieldZoneQueries';
import { punchyBurst } from './vfx/PunchyVfx';

export type DeathSnap = { x: number; z: number; radius: number };

export function deathOverlapsAir(
  air: ActiveZone,
  deaths: readonly ActiveZone[]
): boolean {
  return deaths.some(
    (d) =>
      d.kind === 'death' &&
      d.pos.distanceTo(air.pos) <=
        d.radius + air.radius + INTERPLAY.zoneOverlapSlack
  );
}

export function deathSnapsNearAir(
  air: ActiveZone,
  worldDeath?: readonly DeathSnap[]
): boolean {
  if (!worldDeath?.length) return false;
  return worldDeath.some(
    (d) =>
      Math.hypot(d.x - air.pos.x, d.z - air.pos.z) <=
      d.radius + air.radius + INTERPLAY.zoneOverlapSlack
  );
}

/** True when air∩death fuse is active (local and/or world death snaps). */
export function airHasCrowFuse(
  air: ActiveZone,
  localZones: readonly ActiveZone[],
  worldDeath?: readonly DeathSnap[]
): boolean {
  if (air.crowFlock) return true;
  const localDeath = localZones.filter((z) => z.kind === 'death');
  return (
    deathOverlapsAir(air, localDeath) || deathSnapsNearAir(air, worldDeath)
  );
}

export interface CrowStormState {
  crowVfxCd: number;
  /** Remaining chase time after foe leaves the column. */
  huntLeash: number;
  huntToast: boolean;
}

export function createCrowStormState(): CrowStormState {
  return { crowVfxCd: 0, huntLeash: 0, huntToast: false };
}

/**
 * Continuous crow storm.
 * @param worldDeath death snaps (FieldWorld union or peer)
 */
export function tickCrowStorm(
  dt: number,
  zones: readonly ActiveZone[],
  rt: AbilityRuntime,
  state: CrowStormState,
  worldDeath?: readonly DeathSnap[]
): void {
  if (!rt.cbs) return;
  state.crowVfxCd = Math.max(0, state.crowVfxCd - dt);
  const airs = zones.filter((z) => z.kind === 'air');
  if (!airs.length) {
    state.huntLeash = 0;
    state.huntToast = false;
    return;
  }
  const localDeath = zones.filter((z) => z.kind === 'death');
  const ep = rt.cbs.foePos();
  const foeInAny = airs.some(
    (a) =>
      (deathOverlapsAir(a, localDeath) ||
        deathSnapsNearAir(a, worldDeath)) &&
      inZoneVolume(ep, a)
  );

  if (foeInAny) {
    state.huntLeash = INTERPLAY.crowHuntLeashSec;
  } else {
    state.huntLeash = Math.max(0, state.huntLeash - dt);
  }
  const hunting = foeInAny || state.huntLeash > 0;

  if (hunting && !state.huntToast) {
    state.huntToast = true;
    rt.cbs.toast('Crows hunting!');
  }
  if (!hunting) state.huntToast = false;

  for (const a of airs) {
    const deathNear =
      deathOverlapsAir(a, localDeath) || deathSnapsNearAir(a, worldDeath);

    if (!deathNear) {
      if (a.crowFlock) {
        a.crowFlock.dispose(rt.root);
        a.crowFlock = undefined;
      }
      continue;
    }

    if (!a.crowFlock) {
      a.crowFlock = createCrowFlock(
        a.mesh,
        () => a.radius,
        () => a.columnHeight ?? tornadoColumnHeight(a.radius)
      );
      refreshZoneTtl(a, INTERPLAY.crossRefreshSec);
      for (const d of localDeath) {
        if (
          d.pos.distanceTo(a.pos) <=
          d.radius + a.radius + INTERPLAY.zoneOverlapSlack
        ) {
          refreshZoneTtl(d, INTERPLAY.crossRefreshSec);
        }
      }
      rt.cbs.toast('Crow storm!');
    }

    const pecks = a.crowFlock.tick(dt, {
      hunt: hunting,
      foeWorld: ep,
    });

    // Apply pecks — drain foe, steal to caster (Swain-style)
    for (const hit of pecks) {
      const hp = INTERPLAY.crowHitHp;
      const mana = INTERPLAY.crowHitMana;
      rt.cbs.onDamageFoeHp(hp);
      rt.cbs.onDrainFoeMana(mana);
      const heal = hp * INTERPLAY.crowStealHpFrac;
      const manaGain = mana * INTERPLAY.crowStealManaFrac;
      if (heal > 0) rt.cbs.onHealCasterHp?.(heal);
      if (manaGain > 0) rt.cbs.onGrantCasterMana(manaGain);

      if (state.crowVfxCd <= 0) {
        state.crowVfxCd = 0.22;
        punchyBurst(rt.root, {
          x: hit.x,
          y: hit.y,
          z: hit.z,
          radius: 0.7,
          plume: 'miasma',
          fleck: 'curse_mote',
          plumeColor: 0x331144,
          fleckColor: 0xaa66ff,
          ringColor: 0x662288,
          power: 0.65,
          lift: 1.1,
          plumeN: 4,
          fleckN: 5,
          ring: false,
        });
      }
    }
  }
}
