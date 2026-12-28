/**
 * ARCH-018: one field world — single detect/apply, no partner/skipLocal dual path.
 *
 * Casters still own their plant systems + runtime/cbs (cast dispatch + presence).
 * Cross-owner geometry, strikes, and continuous void refresh live here only.
 */
import * as THREE from 'three';
import type { ClassAbilitySystem } from '../ability/ClassAbilitySystem';
import type { CombatLog } from '../combat/CombatLog';
import {
  crossToken,
  fieldOwnerToLogSide,
  reactionZoneId,
} from '../combat/combatLogTokens';
import {
  applyReaction as applyReactionCore,
  reactionKey,
} from './interplay/apply';
import { detectStrike, detectZonePairs } from './interplay/detect';
import { mergeFieldSnaps } from './interplay/fieldSnap';
import type { InterplayVfx } from './interplay/interplayVfx';
import { InterplayVfx as InterplayVfxImpl } from './interplay/interplayVfx';
import type {
  Reaction,
  StrikeEvent,
  ZoneSnap,
} from './interplay/types';
import {
  bindStrikeCasterCbs,
  buildApplyHost,
  type CasterSlice,
} from './interplay/applyHost';
import type { PoolWall } from './poolWall';
export type { FieldOwner } from './fieldOwner';

export class FieldWorld {
  private readonly casters: [ClassAbilitySystem, ClassAbilitySystem];
  private readonly vfx: InterplayVfxImpl;
  private combatLog: CombatLog | null = null;

  constructor(
    sceneRoot: THREE.Object3D,
    player: ClassAbilitySystem,
    rival: ClassAbilitySystem
  ) {
    this.vfx = new InterplayVfxImpl(sceneRoot);
    this.casters = [player, rival];
    player.bindFieldWorld(this, 'player');
    rival.bindFieldWorld(this, 'rival');
  }

  /** Optional FG chain for cross activations (both sides). */
  setCombatLog(log: CombatLog | null): void {
    this.combatLog = log;
  }

  get vfxBus(): InterplayVfx {
    return this.vfx;
  }

  clear(): void {
    this.vfx.clear();
  }

  /** All zone snaps across casters. */
  zoneSnaps(): ZoneSnap[] {
    return this.casters.flatMap((c) => c.exportZoneSnaps());
  }

  /** Zones planted by the other caster (not `self`). */
  peerZoneSnaps(self: ClassAbilitySystem): ZoneSnap[] {
    return this.casters
      .filter((c) => c !== self)
      .flatMap((c) => c.exportZoneSnaps());
  }

  allDeathSnaps(): ZoneSnap[] {
    return this.zoneSnaps().filter((z) => z.kind === 'death');
  }

  poolWalls(): PoolWall[] {
    return this.casters.flatMap((c) => c.getPoolWalls());
  }

  peerPoolWalls(self: ClassAbilitySystem): PoolWall[] {
    return this.casters
      .filter((c) => c !== self)
      .flatMap((c) => c.getPoolWalls());
  }

  sealWaterRim(id: number): boolean {
    for (const c of this.casters) {
      if (c.sealWaterRim(id)) return true;
    }
    return false;
  }

  consumeGravesNear(x: number, z: number, radius: number): void {
    for (const c of this.casters) {
      c.consumeGravesNear(x, z, radius);
    }
  }

  /**
   * After both casters finish system ticks: one detect, one apply, void refresh.
   */
  tick(dt: number): void {
    this.vfx.tick(dt);

    const snaps = this.casters
      .map((c) => c.buildFieldSnap())
      .filter((s): s is NonNullable<typeof s> => s != null);

    if (snaps.length === 0) {
      // Nobody ready — each caster may still solo-detect inside update if unbound
      return;
    }

    const merged =
      snaps.length === 1
        ? snaps[0]!
        : snaps.reduce((a, b) => mergeFieldSnaps(a, b));

    const reactions = detectZonePairs(merged);
    this.dispatch(reactions);

    for (const c of this.casters) {
      c.refreshContinuousVoidFromZones(merged.zones);
    }
  }

  /**
   * Raincloud / strike — full world snap, one apply (origin caster's foe for chip).
   */
  handleStrike(origin: ClassAbilitySystem, strike: StrikeEvent): void {
    const originSnap = origin.buildFieldSnap();
    if (!originSnap) return;

    const others = this.casters
      .filter((c) => c !== origin)
      .map((c) => c.buildFieldSnap())
      .filter((s): s is NonNullable<typeof s> => s != null);

    let snap = originSnap;
    for (const o of others) snap = mergeFieldSnaps(snap, o);

    // Electric near any void (discharge arm)
    for (const c of this.casters) {
      c.noteStrikeNearVoid(strike.x, strike.z);
    }

    const reactions = detectStrike(snap, strike);
    const cbs = origin.callbacks;
    this.dispatch(reactions, cbs ?? undefined);
  }

  private slices(): CasterSlice[] {
    return this.casters.map((c) => c.worldSlice());
  }

  private dispatch(
    reactions: Reaction[],
    strikeCbs?: import('../ability/abilityTypes').AbilityCallbacks
  ): void {
    let host = buildApplyHost(this.slices());
    if (!host) return;
    if (strikeCbs) host = bindStrikeCasterCbs(host, strikeCbs);

    const seen = new Set<string>();
    for (const r of reactions) {
      const key = reactionKey(r);
      if (seen.has(key)) continue;
      seen.add(key);
      if (applyReactionCore(host, r)) {
        this.vfx.pulseReaction(r, (id) => this.resolvePos(id));
        if (this.combatLog) {
          const { token, color } = crossToken(r);
          // Attribute to planter (one actor feed — not both, not "input type")
          const zid = reactionZoneId(r);
          const z = zid != null ? host.getZone(zid) : undefined;
          const side = fieldOwnerToLogSide(z?.owner);
          this.combatLog.action(side, 'cross', token, { color });
        }
      }
    }
  }

  private resolvePos(
    id: number
  ): { x: number; y: number; z: number; radius?: number } | null {
    for (const c of this.casters) {
      const z = c.getZoneById(id);
      if (z)
        return {
          x: z.pos.x,
          y: z.pos.y,
          z: z.pos.z,
          radius: z.radius,
        };
      const risen = c.getRisenById(id);
      if (risen)
        return {
          x: risen.pos.x,
          y: risen.pos.y,
          z: risen.pos.z,
          radius: 0.8,
        };
    }
    return null;
  }
}
