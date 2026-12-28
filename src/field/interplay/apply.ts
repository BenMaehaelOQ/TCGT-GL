/**
 * Reaction apply — side effects for detect → Reaction[].
 * Continuous pairs (crow) are not applied here; suction is rising-edge only.
 */
import * as THREE from 'three';
import type { ActiveZone } from '../../ability/abilityTypes';
import { spawnDetonateExplosion } from '../vfx/detonateBurst';
import { INTERPLAY } from './balance';
import {
  drawWaterElectricStrike,
  orderDaisyChain,
  type ChainPoint,
} from './chainBolt';
import type { Reaction } from './types';

/** A combatant / unit inside a water pool for chain splash. */
export interface WaterConductor {
  x: number;
  y: number;
  z: number;
  kind: 'foe' | 'summon' | 'risen';
  /** Display name for toast (summons). */
  label?: string;
  /** Risen id when kind === 'risen'. */
  risenId?: number;
}

/** Zone product mutators (boil / spout / bog / smoke / derail / smolder). */
export interface ZoneProductPorts {
  getZone(id: number): ActiveZone | undefined;
  removeZone(id: number): ActiveZone | null;
  markBoiling(waterId: number, fireId: number): void;
  markWaterspout(waterId: number, airId: number): boolean;
  spawnBogFrom(waterId: number, deathId: number): boolean;
  spawnSmokeDome(fireId: number, airId: number): void;
  hasSmokeNearAir(airId: number): boolean;
  refreshSmokeNearAir(airId: number): void;
  markSmolderGrave(fireId: number, deathId: number): boolean;
  beginStormDerail(airId: number): void;
  refreshZoneTtl(id: number, minSec?: number): void;
}

/** Grave / risen / summon damage + shock tags. */
export interface UnitDamagePorts {
  hasRisen(id: number): boolean;
  tagShockVolume(x: number, z: number, radius: number, stun: number): boolean;
  /** @deprecated use tagShockVolume */
  tagShock(risenId: number, stun: number): void;
  damageRisenNear(ox: number, oz: number, radius: number, dmg: number): void;
  damageSummonsNear(
    ox: number,
    oz: number,
    radius: number,
    dmg: number
  ): { killed: string[] } | null | undefined;
  listWaterConductors(ox: number, oz: number, radius: number): WaterConductor[];
  damageSummonAt(x: number, z: number, dmg: number): string | null;
  damageRisenId(id: number, dmg: number): void;
}

/** Void continuous fuses. */
export interface VoidFusePorts {
  hasVoid(): boolean;
  setSuction(active: boolean): boolean;
  setBlackHole(active: boolean): boolean;
  chargeBlackbody(fireId: number): boolean;
}

/** Combat sink (damage, knock, toast, scene root). */
export interface CombatSinkPorts {
  foePos(): THREE.Vector3;
  onDamageFoeHp(n: number): void;
  onKnockFoe?: (dirX: number, dirZ: number, speed: number) => void;
  onFlingFoe?: (dirX: number, dirZ: number, strength: number) => void;
  onStunFoe?(seconds: number): void;
  toast(msg: string): void;
  root: THREE.Object3D;
}

/**
 * Apply host = composed ports (single builder in applyHost.ts).
 * No ClassAbilitySystem import — slices only.
 */
export type InterplayApplyHost = ZoneProductPorts &
  UnitDamagePorts &
  VoidFusePorts &
  CombatSinkPorts;

/** Stable key for reaction dedupe (no JSON.stringify). */
export function reactionKey(r: Reaction): string {
  switch (r.kind) {
    case 'boil_pool':
      return `boil:${r.waterId}:${r.fireId}`;
    case 'chain_splash':
      return `chain:${r.waterId}:${r.ox.toFixed(2)}:${r.oz.toFixed(2)}`;
    case 'waterspout':
      return `spout:${r.waterId}:${r.airId}`;
    case 'bog':
      return `bog:${r.waterId}:${r.deathId}`;
    case 'detonate_patch':
      return `det:${r.fireId}:${r.strikeX.toFixed(2)}:${r.strikeZ.toFixed(2)}`;
    case 'smoke_dome':
      return `smoke:${r.fireId}:${r.airId}`;
    case 'smolder_grave':
      return `smolder:${r.fireId}:${r.deathId}`;
    case 'phoenix_fail':
      return `phx:${r.risenId}:${r.x.toFixed(1)}:${r.z.toFixed(1)}`;
    case 'blackbody_charge':
      return `bb:${r.fireId}`;
    case 'storm_derail':
      return `derail:${r.airId}`;
    case 'shocked_dead':
      return `shock:${r.x.toFixed(1)}:${r.z.toFixed(1)}`;
    case 'discharge_exit':
      return `dis:${r.x.toFixed(1)}:${r.z.toFixed(1)}`;
    case 'crow_storm':
      return `crow:${r.airId}:${r.deathId}`;
    case 'suction_gate':
      return `suction:${r.airId}`;
    case 'black_hole':
      return `bh:${r.deathId}`;
    case 'cursed_execute':
      return 'execute';
    default: {
      const _e: never = r;
      void _e;
      return 'unknown';
    }
  }
}

/**
 * Ingredient consume policy (INTERPLAY_SPEC + fire-floor lessons):
 *
 * | Fuse              | Consumed ingredients     | Host / product stays        |
 * |-------------------|--------------------------|-----------------------------|
 * | boil_pool         | fire                     | water (boiling tag)         |
 * | smoke_dome        | fire                     | air + new smoke dome        |
 * | smolder_grave     | fire                     | death (smolder dress)       |
 * | blackbody_charge  | fire (→ shaft fuel DPS)  | void shaft + residual fuel  |
 * | detonate_patch    | fire                     | (burst, no product zone)    |
 * | bog               | death miasma             | water (rim decay) + bog     |
 * | waterspout        | — continuous tag         | water + air                 |
 * | crow_storm        | — continuous             | air + death                 |
 * | suction_gate      | — continuous tag         | air + void                  |
 * | black_hole        | death miasma (+ stones)  | void shaft → singularity    |
 * | chain_splash      | — strike, not a fuse     | water                       |
 * | storm_derail      | — strike tag             | air                         |
 *
 * Always call consumeZone from apply on every host (cross-owner safe).
 */
export function consumeZone(host: InterplayApplyHost, zoneId: number): void {
  if (zoneId >= 0) host.removeZone(zoneId);
}

/** @deprecated prefer consumeZone — kept as named alias for fire paths/tests */
export function consumeFire(host: InterplayApplyHost, fireId: number): void {
  consumeZone(host, fireId);
}

/**
 * Apply one reaction owned by this host.
 * Returns true when a one-shot mutation / edge VFX should fire.
 */
export function applyReaction(
  host: InterplayApplyHost,
  r: Reaction
): boolean {
  switch (r.kind) {
    case 'boil_pool': {
      // Fire + Water → boiling water; consume fire
      const w = host.getZone(r.waterId);
      const hasFire = !!host.getZone(r.fireId);
      let applied = false;
      if (w && !w.boiling) {
        host.markBoiling(r.waterId, hasFire ? r.fireId : -1);
        applied = true;
      } else if (hasFire || (w && w.boiling)) {
        applied = hasFire;
      }
      consumeZone(host, r.fireId);
      return applied;
    }

    case 'waterspout':
      // Water + Air — continuous tag on both parents (neither consumed)
      return host.markWaterspout(r.waterId, r.airId);

    case 'bog': {
      // Water + Death → bog product; consume death plate (water keeps rim decay)
      const ok = host.spawnBogFrom(r.waterId, r.deathId);
      consumeZone(host, r.deathId);
      return ok;
    }

    case 'smoke_dome': {
      // Fire + Air → smoke product; consume fire (air hosts the dome)
      const a = host.getZone(r.airId);
      const f = host.getZone(r.fireId);
      let applied = false;
      if (!a) {
        applied = !!f;
      } else if (host.hasSmokeNearAir(r.airId)) {
        // Already fused — keep the screen alive while parents re-overlap
        host.refreshSmokeNearAir(r.airId);
        applied = false;
      } else if (f) {
        host.spawnSmokeDome(r.fireId, r.airId);
        applied = true;
      } else {
        host.spawnSmokeDome(-1, r.airId);
        applied = true;
      }
      consumeZone(host, r.fireId);
      return applied;
    }

    case 'chain_splash': {
      if (!host.getZone(r.waterId)) return false;

      // Conductors in the pool: foe, summons, risen
      const conductors = host.listWaterConductors(r.ox, r.oz, r.radius);
      const hops: ChainPoint[] = conductors.map((c) => ({
        x: c.x,
        y: c.y,
        z: c.z,
        role: c.kind,
        label: c.label,
      }));

      // Daisy-chain order from lightning impact → nearest → next …
      const chain = orderDaisyChain(r.strikeX, r.strikeZ, hops);

      // Visual: 7 cloud→ground streams (center+hex) then ground crawl to conductors.
      // Raincloud may already have fired hex on this strike — still OK if denser.
      const visualChain: ChainPoint[] =
        chain.length > 0
          ? chain
          : [{ x: r.ox, y: 0, z: r.oz, role: 'anchor' }];

      drawWaterElectricStrike(host.root, visualChain, {
        poolX: r.ox,
        poolZ: r.oz,
        poolY: 0.045,
        poolRadius: r.radius,
        cloudY: r.strikeY + 4.6,
      });

      const killed: string[] = [];
      let hitFoe = false;
      let hitUnits = 0;

      for (const c of conductors) {
        if (c.kind === 'foe') {
          host.onDamageFoeHp(INTERPLAY.chainSplashFoeHp);
          host.onStunFoe?.(INTERPLAY.chainSplashFoeStun);
          hitFoe = true;
        } else if (c.kind === 'summon') {
          const name = host.damageSummonAt(
            c.x,
            c.z,
            INTERPLAY.chainSplashSummonHp
          );
          hitUnits += 1;
          if (name) killed.push(name);
        } else if (c.kind === 'risen' && c.risenId != null) {
          host.damageRisenId(c.risenId, INTERPLAY.chainSplashSummonHp);
          hitUnits += 1;
        }
      }

      const bits: string[] = ['Chain splash'];
      if (hitFoe) bits.push('foe');
      if (hitUnits) bits.push(`${hitUnits} unit${hitUnits > 1 ? 's' : ''}`);
      if (killed.length) bits.push(`killed ${killed.join(', ')}`);
      host.toast(bits.join(' · '));
      return true;
    }

    case 'detonate_patch': {
      // Fire + Electric (lightning strike) — boom at patch + intense knock
      const fire = host.getZone(r.fireId);
      if (!fire) return false;
      const px = fire.pos.x;
      const py = fire.pos.y;
      const pz = fire.pos.z;
      const pr = fire.radius;
      consumeZone(host, r.fireId);
      host.onDamageFoeHp(INTERPLAY.detonateBurstHp);

      // Knock away from **blast center** (patch), not strike rim
      const ep = host.foePos();
      let dx = ep.x - px;
      let dz = ep.z - pz;
      let len = Math.hypot(dx, dz);
      const blastR = pr * INTERPLAY.detonateBlastMult;
      if (len <= blastR + INTERPLAY.detonateSlack) {
        if (len < 1e-3) {
          // Colocated: shove along strike → patch, else +Z
          dx = px - r.strikeX;
          dz = pz - r.strikeZ;
          len = Math.hypot(dx, dz);
          if (len < 1e-3) {
            dx = 0;
            dz = 1;
            len = 1;
          }
        }
        const nx = dx / len;
        const nz = dz / len;
        // Dual impulse (v0.11.28 feel): fling loft + AirDodge, then blast XZ shove.
        // Body.knockLinear composes with active air-dodge (no knockT stomp).
        host.onFlingFoe?.(nx, nz, INTERPLAY.detonateFlingStrength);
        host.onKnockFoe?.(nx, nz, INTERPLAY.detonateKnockSpeed);
      }
      spawnDetonateExplosion(
        host.root,
        { x: px, y: py, z: pz },
        pr
      );
      host.toast('Detonate patch!');
      return true;
    }

    case 'storm_derail': {
      const a = host.getZone(r.airId);
      if (!a) return false;
      if (a.derailT != null && a.derailT > 0) return false;
      host.beginStormDerail(r.airId);
      return true;
    }

    case 'shocked_dead': {
      // Volume tag — works with risen, stones mid-rise, and death miasma aim
      const hit = host.tagShockVolume(r.x, r.z, r.radius, r.stun);
      if (!hit) return false;
      host.toast('Shocked dead!');
      return true;
    }

    case 'smolder_grave': {
      // Fire + Death — smolder on death; consume fire
      const edge = host.markSmolderGrave(r.fireId, r.deathId);
      consumeZone(host, r.fireId);
      return edge;
    }

    case 'blackbody_charge': {
      // Fire + Void — charge on void host; consume fire on every host
      let edge = false;
      if (host.hasVoid()) edge = host.chargeBlackbody(r.fireId);
      consumeZone(host, r.fireId);
      return edge;
    }

    case 'suction_gate':
      // Air+Void — rising edge toast; continuous clear via refreshSuction
      if (!host.hasVoid()) return false;
      if (host.setSuction(true)) {
        host.refreshZoneTtl(r.airId, INTERPLAY.crossRefreshSec);
        return true;
      }
      return false;

    case 'black_hole': {
      // Death+Void — arm singularity on void host; consume death miasma
      let edge = false;
      if (host.hasVoid()) edge = host.setBlackHole(true);
      consumeZone(host, r.deathId);
      return edge;
    }

    case 'crow_storm':
      // Continuous damage + VFX in tickCrowStorm
      return false;

    case 'phoenix_fail':
    case 'discharge_exit':
    case 'cursed_execute':
      // Lifecycle-owned (grave death / void end / plant) — not apply-layer
      return false;

    default: {
      const _e: never = r;
      void _e;
      return false;
    }
  }
}

export function applyReactions(
  host: InterplayApplyHost,
  reactions: Reaction[],
  onApplied?: (r: Reaction) => void
): void {
  const seen = new Set<string>();
  for (const r of reactions) {
    const key = reactionKey(r);
    if (seen.has(key)) continue;
    seen.add(key);
    if (applyReaction(host, r)) onApplied?.(r);
  }
}
