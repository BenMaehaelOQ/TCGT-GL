import * as THREE from 'three';
import type { Raincloud } from '../ability/abilityTypes';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import type { ClassDef } from '../ability/AbilityCatalog';
import type { FieldZoneSystem } from './FieldZoneSystem';
import type { GraveSystem } from './GraveSystem';
import { INTERPLAY } from './interplay/balance';
import {
  raincloudStrikesFromFrac,
  type RaincloudSpell,
} from '../ability/spellTypes';
import type { StrikeEvent } from './interplay/types';
import {
  createStormCloud,
  STORM_CLOUD_HOVER,
  tickStormCloud,
} from './shock/fieldCloud';
import { spawnHexCloudStrikes } from './shock/lightningStroke';

/** Same geometry as detectStrike detonate_patch — fire under bolt. */
function strikeOverlapsFire(
  zones: FieldZoneSystem | null,
  sx: number,
  sz: number,
  strikeR: number
): boolean {
  if (!zones) return false;
  for (const z of zones.list) {
    if (z.kind !== 'fire') continue;
    const lim = z.radius + strikeR * 0.5 + INTERPLAY.detonateSlack;
    const dx = sx - z.pos.x;
    const dz = sz - z.pos.z;
    if (dx * dx + dz * dz <= lim * lim) return true;
  }
  return false;
}

export type StrikeHandler = (strike: StrikeEvent) => void;

/**
 * Electric — skill-shot storm cloud at cast aim (no chase).
 * Cloud width tracks water×electric FOE when over a pool, else strike radius.
 * Strikes: 7 streams (center + hex) → ground crackle crawl.
 */
export class RaincloudSystem {
  private cloud: Raincloud | null = null;
  private readonly rt: AbilityRuntime;
  private zones: FieldZoneSystem | null = null;
  private onStrike: StrikeHandler | null = null;
  private elapsed = 0;
  /** Current visual FOE radius (cloud footprint). */
  private footprint = 2;

  constructor(rt: AbilityRuntime) {
    this.rt = rt;
  }

  wire(
    zones: FieldZoneSystem,
    _grave: GraveSystem,
    onStrike: StrikeHandler
  ): void {
    this.zones = zones;
    this.onStrike = onStrike;
  }

  get hasCloud(): boolean {
    return this.cloud != null;
  }

  clear(): void {
    if (this.cloud) {
      this.rt.dispose(this.cloud.mesh);
      this.cloud = null;
    }
    this.elapsed = 0;
  }

  /**
   * FOE disc under the cloud: if a water pool covers aim, use chain-splash
   * expand (water×electric); otherwise bare strike radius.
   */
  private resolveFoeRadius(aimX: number, aimZ: number, strikeR: number): number {
    const zones = this.zones?.list;
    if (zones) {
      for (const z of zones) {
        if (z.kind !== 'water') continue;
        if (Math.hypot(z.pos.x - aimX, z.pos.z - aimZ) <= z.radius + 0.15) {
          return Math.max(
            strikeR,
            z.radius * INTERPLAY.chainSplashRadiusMult
          );
        }
      }
    }
    return Math.max(1.6, strikeR);
  }

  private rebuildCloudMesh(group: THREE.Group, foeR: number): void {
    const old = group.getObjectByName('shock-storm-cloud');
    if (old) {
      group.remove(old);
      this.rt.dispose(old);
    }
    group.add(createStormCloud(foeR));
    this.footprint = foeR;
    group.userData.cloudFootprint = foeR;
  }

  spawn(def: ClassDef, castTarget: THREE.Vector3, frac = 1): boolean {
    if (!this.rt.cbs || this.cloud) return false;
    if (def.spell.system !== 'raincloud') return false;
    const spell = def.spell as RaincloudSpell;
    const strikes = raincloudStrikesFromFrac(frac, spell.channelMaxSeconds);
    const every =
      spell.strikeIntervalMin +
      Math.random() * (spell.strikeIntervalMax - spell.strikeIntervalMin);
    const life = Math.max(spell.cloudLifetimeMin, strikes * every + 0.8);

    const aim = castTarget.clone();
    this.rt.snapFloor(aim);
    const floor = this.rt.floorY(aim.x, aim.z) ?? aim.y;
    aim.y = floor;

    const foeR = this.resolveFoeRadius(aim.x, aim.z, spell.strikeRadius);
    const group = new THREE.Group();
    group.name = 'raincloud';
    group.position.set(aim.x, floor, aim.z);
    this.rebuildCloudMesh(group, foeR);
    this.rt.root.add(group);

    this.elapsed = 0;
    this.cloud = {
      mesh: group,
      aim,
      ttl: life,
      strikeCd: 0.12,
      strikeEvery: every,
      strikeR: spell.strikeRadius,
      damage: spell.directHp,
      stun: spell.stunDuration,
      strikesLeft: strikes,
    };
    this.rt.cbs.toast(`Raincloud · ${strikes} strike${strikes > 1 ? 's' : ''}`);
    return true;
  }

  tick(dt: number): void {
    if (!this.cloud || !this.rt.cbs) return;
    this.elapsed += dt;
    this.cloud.ttl -= dt;
    if (this.cloud.ttl <= 0 || this.cloud.strikesLeft <= 0) {
      this.rt.dispose(this.cloud.mesh);
      this.cloud = null;
      return;
    }

    const aim = this.cloud.aim;
    const floor = this.rt.floorY(aim.x, aim.z) ?? aim.y;
    aim.y = floor;
    this.cloud.mesh.position.set(aim.x, floor, aim.z);

    // Resize cloud if water FOE under us changed (walk into / out of pool)
    const foeR = this.resolveFoeRadius(aim.x, aim.z, this.cloud.strikeR);
    if (Math.abs(foeR - this.footprint) > 0.35) {
      this.rebuildCloudMesh(this.cloud.mesh as THREE.Group, foeR);
    }

    const storm = this.cloud.mesh.getObjectByName('shock-storm-cloud');
    if (storm) tickStormCloud(storm, this.elapsed);

    this.cloud.strikeCd -= dt;
    if (this.cloud.strikeCd > 0) return;
    this.cloud.strikeCd = this.cloud.strikeEvery;
    this.fireStrike();
  }

  private fireStrike(): void {
    if (!this.cloud || !this.rt.cbs) return;
    const c = this.cloud;
    c.strikesLeft -= 1;

    // Damage / detect use gameplay strike radius; visual FOE may be wider on water
    const strike: StrikeEvent = {
      x: c.aim.x,
      z: c.aim.z,
      y: c.aim.y,
      radius: c.strikeR,
      damage: c.damage,
      stun: c.stun,
    };

    const ep = this.rt.cbs.foePos();
    const inStrike =
      Math.hypot(ep.x - strike.x, ep.z - strike.z) <= strike.radius;
    // Fire+Electric detonate owns the hit — dry stun would zero blast loft next frame
    const detonating = strikeOverlapsFire(
      this.zones,
      strike.x,
      strike.z,
      strike.radius
    );
    if (inStrike && !detonating) {
      this.rt.cbs.onDamageFoeHp(strike.damage);
      this.rt.cbs.onFoeBodyLock({ kind: 'stun', duration: strike.stun });
    }

    const foeR = this.footprint;
    const cloudY = strike.y + STORM_CLOUD_HOVER;
    const overWater = foeR > c.strikeR + 0.2;
    // Foe as arc target when dry (chain_splash owns water crawl + arcs)
    const targets: { x: number; z: number; y?: number }[] = [];
    if (
      !overWater &&
      Math.hypot(ep.x - strike.x, ep.z - strike.z) <= foeR + 0.5
    ) {
      targets.push({ x: ep.x, z: ep.z, y: ep.y + 1.05 });
    }

    // 7 cloud→ground streams; ground crawl + air arc to foe when dry
    spawnHexCloudStrikes(this.rt.root, strike.x, strike.y, strike.z, foeR, {
      cloudY,
      targets: targets.length ? targets : undefined,
      groundDurationMs: overWater ? 0 : 480,
    });

    // After dry resolve so detonate fling is not followed by stun same frame
    this.onStrike?.(strike);

    if (c.strikesLeft <= 0) {
      this.rt.dispose(c.mesh);
      this.cloud = null;
    }
  }
}
