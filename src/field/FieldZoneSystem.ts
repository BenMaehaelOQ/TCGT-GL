import * as THREE from 'three';
import { FEEL } from '../data/feel';
import { GEAR_UNLOCK } from '../combat/gearUnlocks';
import type { ClassDef } from '../ability/AbilityCatalog';
import type { ActiveZone, SteamWisp } from '../ability/abilityTypes';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import {
  findHelixSpin,
  makeHelix,
  makePoolRimWall,
  promoteTornadoUserData,
} from '../ability/abilityVisuals';
import {
  createCrowStormState,
  type DeathSnap,
  tickCrowStorm,
} from './crowStorm';
import { arcaneFireLabel } from './elementInteractions';
import {
  airLiftFromZones,
  airPullFromZones,
  inZoneVolume,
  playerSlowMultFromZones,
  tornadoColumnHeight,
  tryAirFlingFromZones,
} from './fieldZoneQueries';
import { INTERPLAY } from './interplay/balance';
import { airNearVoid } from './interplay/voidProximity';
import {
  POOL_WALL_HEIGHT,
  POOL_WALL_INNER_FRAC,
  type PoolWall,
} from './poolWall';
import {
  resolveSpellPropUrl,
  type TornadoSpell,
  type WaterPoolSpell,
} from '../ability/spellTypes';
import type { SmokeSurfaceVfx } from './smokeDome';
import { buildFirePatch, tickFirePatchDress } from './firePatch';
import { tickAshPile } from './phoenixAsh';
import { disposeSmolderFloor, tickSmolderDress } from './smolderGrave';
import { punchyBurst, PunchyLoop } from './vfx/PunchyVfx';
import * as eco from './zoneEcology';
import type { ZoneEcologyStore } from './zoneEcology';
import { applyZonePresence } from './zonePresenceTick';
import { allocFieldId, type FieldOwner } from './fieldOwner';

function disposeSmokeSurface(mesh: THREE.Object3D): void {
  const s = mesh.userData.smokeSurface as SmokeSurfaceVfx | undefined;
  s?.dispose();
  mesh.userData.smokeSurface = undefined;
}

/**
 * Ground zones + wisps + spawns (ARCH-010 store).
 *
 * **Store (this file):** CRUD / TTL / dispose / spawn / visual tick / derail.
 * **Fuse products:** `zoneEcology` — boil/spout/bog/smoke/smolder/derail mutators.
 * **Presence:** `zonePresenceTick` — bodies in volumes → damage/status/mana.
 * **Crow:** `setWorldDeathSnaps` then `tickCrowStorm` (hunt, not aura).
 */
export class FieldZoneSystem implements ZoneEcologyStore {
  private zones: ActiveZone[] = [];
  private wisps: SteamWisp[] = [];
  readonly rt: AbilityRuntime;
  /** Planter identity stamped on every push (Air+Void role). */
  private owner: FieldOwner = 'player';
  /**
   * ARCH-018: death snaps for crow fuse (world union or solo local).
   * Set each frame before tick — not a partner wire.
   */
  private worldDeath: readonly DeathSnap[] = [];
  private readonly crowState = createCrowStormState();

  constructor(rt: AbilityRuntime) {
    this.rt = rt;
  }

  setOwner(owner: FieldOwner): void {
    this.owner = owner;
  }

  get list(): readonly ActiveZone[] {
    return this.zones;
  }

  /** Mutable list for steppers that need to mark flung etc. */
  get mutableList(): ActiveZone[] {
    return this.zones;
  }

  /** Crow fuse death geometry (FieldWorld all-death or solo local). */
  setWorldDeathSnaps(snaps: readonly DeathSnap[]): void {
    this.worldDeath = snaps;
  }

  getZone(id: number): ActiveZone | undefined {
    return this.zones.find((z) => z.id === id);
  }

  push(zone: Omit<ActiveZone, 'id'> & { id?: number }): ActiveZone {
    const full: ActiveZone = {
      ...zone,
      id: zone.id ?? allocFieldId(),
      owner: zone.owner ?? this.owner,
      solidRim: zone.solidRim ?? zone.kind === 'water',
    };
    this.zones.push(full);
    return full;
  }

  /**
   * Tear down all zone-owned VFX + mesh. Single path so loopVfx never leaks
   * (dispel / arcane / ttl used to skip PunchyLoop dispose).
   */
  private disposeZoneVisuals(z: ActiveZone): void {
    z.boilVfx?.dispose();
    z.boilVfx = undefined;
    z.loopVfx?.dispose();
    z.loopVfx = undefined;
    z.crowFlock?.dispose(this.rt.root);
    z.crowFlock = undefined;
    disposeSmokeSurface(z.mesh);
    disposeSmolderFloor(z.mesh, (o) => this.rt.dispose(o));
    this.rt.dispose(z.mesh);
  }

  removeZone(id: number): ActiveZone | null {
    const i = this.zones.findIndex((z) => z.id === id);
    if (i < 0) return null;
    const [z] = this.zones.splice(i, 1);
    if (z) this.disposeZoneVisuals(z);
    return z ?? null;
  }

  /** Remove fire patches inside a circle (tornado dispel). */
  dispelFireNear(pos: THREE.Vector3, radius: number): void {
    this.zones = this.zones.filter((z) => {
      if (z.kind === 'fire' && z.pos.distanceTo(pos) <= radius) {
        this.disposeZoneVisuals(z);
        return false;
      }
      return true;
    });
  }

  clear(): void {
    for (const z of this.zones) this.disposeZoneVisuals(z);
    this.zones = [];
    for (const w of this.wisps) this.rt.dispose(w.mesh);
    this.wisps = [];
    this.worldDeath = [];
  }

  tick(dt: number): void {
    this.tickZones(dt);
    this.tickWisps(dt);
  }

  playerSlowMult(pos: THREE.Vector3): number {
    return playerSlowMultFromZones(this.zones, pos);
  }

  airLift(pos: THREE.Vector3, bodySide: FieldOwner = 'player'): number | null {
    return airLiftFromZones(this.zones, pos, bodySide);
  }

  airPull(
    pos: THREE.Vector3,
    bodySide: FieldOwner = 'player'
  ): { x: number; z: number } | null {
    return airPullFromZones(this.zones, pos, bodySide);
  }

  tryAirFling(
    pos: THREE.Vector3,
    bodySide: FieldOwner = 'player'
  ): { strength: number } | null {
    return tryAirFlingFromZones(this.zones, pos, bodySide);
  }

  /**
   * Air+Void: mark tornadoes near the suction-armed shaft as feeders
   * (no loft-fling / hard lift). `voidGeom` null clears all feed tags.
   */
  syncSuctionFeedAir(
    voidGeom: { cx: number; cz: number; radius: number } | null
  ): void {
    for (const z of this.zones) {
      if (z.kind !== 'air') continue;
      if (!voidGeom) {
        z.suctionFeed = false;
        continue;
      }
      z.suctionFeed = airNearVoid(
        { x: z.pos.x, z: z.pos.z, radius: z.radius },
        voidGeom
      );
    }
  }

  /** True if body is inside any smoke dome volume (XZ + height). */
  isInsideSmoke(pos: THREE.Vector3): boolean {
    for (const d of this.zones) {
      if (d.kind !== 'smoke') continue;
      if (inZoneVolume(pos, d)) return true;
    }
    return false;
  }

  /**
   * Smoke vision 0..1 (1 = clear).
   * Outside a dome looking in/through: nearly blind.
   * Both inside: murky but playable.
   */
  smokeVisibility(viewer: THREE.Vector3, subject: THREE.Vector3): number {
    const domes = this.zones.filter((z) => z.kind === 'smoke');
    if (!domes.length) return 1;
    let viewerIn = false;
    let subjectIn = false;
    let near = false;
    for (const d of domes) {
      if (inZoneVolume(viewer, d)) viewerIn = true;
      if (inZoneVolume(subject, d)) subjectIn = true;
      // Near: XZ within 1.4× dome radius (LOS fog regardless of height band)
      const dxV = viewer.x - d.pos.x;
      const dzV = viewer.z - d.pos.z;
      const dxS = subject.x - d.pos.x;
      const dzS = subject.z - d.pos.z;
      const r2 = d.radius * d.radius * 1.4 * 1.4;
      if (dxV * dxV + dzV * dzV < r2 || dxS * dxS + dzS * dzS < r2) near = true;
    }
    if (viewerIn && subjectIn) return 0.28;
    if (!viewerIn && subjectIn) return 0.02;
    if (viewerIn && !subjectIn) return 0.06;
    if (near) return 0.12;
    return 0.04;
  }

  getZoneSnapshot(): ReadonlyArray<{
    kind: string;
    pos: THREE.Vector3;
    radius: number;
  }> {
    return this.zones.map((z) => ({
      kind: z.kind,
      pos: z.pos,
      radius: z.radius,
    }));
  }

  getPoolWalls(): PoolWall[] {
    const out: PoolWall[] = [];
    for (const z of this.zones) {
      if (z.kind !== 'water') continue;
      if (z.solidRim === false) continue;
      out.push({
        x: z.pos.x,
        y: z.pos.y,
        z: z.pos.z,
        radius: z.radius,
        innerFrac: POOL_WALL_INNER_FRAC,
        wallHeight: POOL_WALL_HEIGHT,
      });
    }
    return out;
  }

  spawnWaterPool(def: ClassDef, target: THREE.Vector3, frac: number): boolean {
    if (!this.rt.cbs) return false;
    if (def.spell.system !== 'water_pool') return false;
    const spell = def.spell as WaterPoolSpell;
    const baseR = spell.radius;
    const radius = baseR * (0.55 + 0.45 * frac);
    const duration = spell.duration * this.rt.gear.poolDurationMult;
    const f = Math.max(0, Math.min(1, frac));
    const manaRestoreFrac =
      spell.manaRestoreMin + f * (spell.manaRestoreMax - spell.manaRestoreMin);

    const pos = target.clone();
    this.rt.snapFloor(pos);

    const group = new THREE.Group();
    group.position.copy(pos);
    // Rim wall + basin prop only — no flat color disc footprint
    const rim = makePoolRimWall(
      radius,
      def.color,
      POOL_WALL_HEIGHT,
      POOL_WALL_INNER_FRAC
    );
    group.add(rim);
    group.userData.poolRim = rim;
    group.userData.poolBaseRadius = radius;
    const prop = resolveSpellPropUrl(spell);
    if (prop) void this.rt.attachWaterBasin(group, radius, prop);
    this.rt.root.add(group);
    this.push({
      kind: 'water',
      pos,
      radius,
      ttl: duration,
      mesh: group,
      manaRestoreFrac,
      restored: false,
      solidRim: true,
    });
    punchyBurst(this.rt.root, {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius,
      plume: 'bubble',
      fleck: 'steam_puff',
      plumeColor: 0x66ddff,
      fleckColor: 0xaaffee,
      power: 0.9 + frac * 0.4,
      lift: 1.4,
      plumeN: 8,
      fleckN: 6,
      ring: false,
      flash: false,
    });
    this.rt.cbs.toast(
      `Water Pool ${(frac * 100).toFixed(0)}% · r${radius.toFixed(1)} · jump the rim`
    );
    return true;
  }

  spawnTornado(def: ClassDef, target: THREE.Vector3, frac: number): boolean {
    if (!this.rt.cbs) return false;
    if (def.spell.system !== 'tornado') return false;
    const spell = def.spell as TornadoSpell;
    const radius =
      spell.radius * (0.85 + 0.15 * frac) * this.rt.gear.tornadoRadiusMult;
    const colH = tornadoColumnHeight(radius);
    const duration = spell.duration;
    const pos = target.clone();
    this.rt.snapFloor(pos);
    const group = new THREE.Group();
    group.name = 'tornado-zone';
    group.position.copy(pos);
    const helix = makeHelix(radius, def.color, colH);
    group.add(helix);
    // Critical: tick looks at zone root userData, not the child helix
    promoteTornadoUserData(group, helix);
    const prop = resolveSpellPropUrl(spell);
    // Base totem — keep small so the helix reads as the tornado, not the prop
    if (prop) void this.rt.attachProp(group, prop, radius * 0.55);
    this.rt.root.add(group);
    const z = this.push({
      kind: 'air',
      pos,
      radius,
      columnHeight: colH,
      ttl: duration,
      mesh: group,
      pull: spell.pullStrength * (1 + frac * 0.4),
      chipMana: spell.chipManaDrainPerSec,
      fling: spell.flingStrength || 6,
      flung: false,
    });
    const loop = new PunchyLoop({
      radius,
      plume: 'wind_ribbon',
      fleck: 'steam_puff',
      plumeColor: 0xccffff,
      fleckColor: 0xffffff,
      plumeCap: 34,
      fleckCap: 14,
      spawnEvery: 0.045,
      eruptEvery: 0.85,
      // Plumes climb most of the pillar (boil-class motion, not ground mist)
      lift: colH * 0.55,
      spread: 1.55,
      plumeSize: [1.0, 2.6],
      groundPlates: false,
      eruptRing: false,
    });
    loop.attach(group);
    z.loopVfx = loop;
    punchyBurst(this.rt.root, {
      x: pos.x,
      y: pos.y,
      z: pos.z,
      radius,
      plume: 'wind_ribbon',
      fleck: 'steam_puff',
      plumeColor: 0xeeffff,
      fleckColor: 0xffffff,
      power: 1.25,
      lift: colH * 0.7,
      ring: false,
      flash: false,
    });
    this.dispelFireNear(pos, radius);
    this.rt.cbs.toast(`Tornado ${(frac * 100).toFixed(0)}%`);
    return true;
  }

  /** Fire patch from fireball impact — scorched floor + plume, no spinning disc. */
  pushFirePatch(pos: THREE.Vector3, radius: number, ttl: number): ActiveZone {
    const p = pos.clone();
    this.rt.snapFloor(p);
    const { root, loop } = buildFirePatch(p, radius, this.rt.root);
    root.userData.firePatched = true;
    const z = this.push({
      kind: 'fire',
      pos: p,
      radius,
      ttl,
      mesh: root,
    });
    z.loopVfx = loop;
    return z;
  }

  // --- fuse products (zoneEcology) — thin store surface for apply host ---

  markBoiling(waterId: number, fireId: number): void {
    eco.markBoiling(this, waterId, fireId);
  }

  markWaterspout(waterId: number, airId: number): boolean {
    return eco.markWaterspout(this, waterId, airId);
  }

  spawnBogFrom(waterId: number, deathId: number): boolean {
    return eco.spawnBogFrom(this, waterId, deathId);
  }

  hasSmokeNearAir(airId: number): boolean {
    return eco.hasSmokeNearAir(this, airId);
  }

  refreshSmokeNearAir(airId: number): void {
    eco.refreshSmokeNearAir(airId);
  }

  markSmolderGrave(fireId: number, deathId: number): boolean {
    return eco.markSmolderGrave(this, fireId, deathId);
  }

  sealWaterRim(waterId: number): boolean {
    return eco.sealWaterRim(this, waterId);
  }

  spawnSmokeDome(fireId: number, airId: number): void {
    eco.spawnSmokeDome(this, fireId, airId);
  }

  beginStormDerail(airId: number): void {
    eco.beginStormDerail(this, airId);
  }

  spawnAsh(pos: THREE.Vector3): ReturnType<typeof eco.spawnAsh> {
    return eco.spawnAsh(this, pos);
  }

  /** Phoenix death residue (oblong body-scale pile). */
  spawnPhoenixAshPile(
    pos: THREE.Vector3,
    facing = 0
  ): ReturnType<typeof eco.spawnPhoenixAshPile> {
    return eco.spawnPhoenixAshPile(this, pos, facing);
  }

  /** Phoenix re-birth: clear ash piles at the rise point. */
  clearAshNear(pos: THREE.Vector3, radius = 1.4): number {
    return eco.clearAshNear(this, pos, radius);
  }

  firePatchDpsAt(x: number, z: number): number {
    let dps = 0;
    for (const z0 of this.zones) {
      if (z0.kind !== 'fire' && z0.kind !== 'ash') continue;
      const dx = x - z0.pos.x;
      const dz = z - z0.pos.z;
      if (dx * dx + dz * dz <= z0.radius * z0.radius) dps += 3;
    }
    return dps;
  }

  private tickZones(dt: number): void {
    const still: ActiveZone[] = [];
    for (const z of this.zones) {
      z.ttl -= dt;
      if (z.kind === 'air') {
        // Spin helix arms only — never the zone root (keeps totem upright)
        const spin = findHelixSpin(z.mesh);
        const rate = z.derailT && z.derailT > 0 ? 10.5 : 6.2;
        if (spin) spin.rotation.y += dt * rate;
      } else if (z.kind === 'fire') {
        // Never spin the fire root (tilted disc + rot.y banked through floor)
        tickFirePatchDress(z.mesh, dt, performance.now() * 0.001);
      } else if (z.kind === 'ash') {
        if (z.mesh.userData.ashPile) {
          tickAshPile(z.mesh, dt, performance.now() * 0.001);
        } else {
          // Ecology ash plate: spin decal layers
          for (const c of z.mesh.children) {
            const s = c.userData.spin as number | undefined;
            if (typeof s === 'number') c.rotation.z += s * dt;
          }
        }
      } else if (z.kind === 'bog') {
        for (const c of z.mesh.children) {
          const s = c.userData.spin as number | undefined;
          if (typeof s === 'number') c.rotation.z += s * dt;
        }
      } else if (z.kind === 'death' && z.smoldering) {
        tickSmolderDress(z.mesh, dt, performance.now() * 0.001);
      } else if (z.kind !== 'smoke') {
        z.mesh.rotation.y += dt * 0.4;
      }

      // Bog: rim melts so spill water can “leak” (collision + visual)
      if (z.kind === 'water' && z.wallDecayT != null && z.wallDecayT > 0) {
        const maxT = INTERPLAY.bogWallDecaySec;
        z.wallDecayT -= dt;
        const u = Math.min(1, 1 - Math.max(0, z.wallDecayT) / maxT);
        const rim =
          (z.mesh.userData.poolRim as THREE.Object3D | undefined) ??
          z.mesh.getObjectByName('pool-rim');
        if (rim) {
          rim.scale.set(1, Math.max(0.04, 1 - u * 0.95), 1);
          rim.position.y = -u * 0.12;
          rim.traverse((o) => {
            const m = o as THREE.Mesh;
            if (!m.isMesh) return;
            const mat = m.material as THREE.Material & { opacity?: number };
            if (!mat || !('opacity' in mat)) return;
            if (mat.userData.baseOp == null) mat.userData.baseOp = mat.opacity ?? 0.5;
            mat.transparent = true;
            mat.opacity = Math.max(0, (mat.userData.baseOp as number) * (1 - u));
          });
        }
        if (z.wallDecayT <= 0) {
          z.solidRim = false;
          z.wallDecayT = 0;
          if (rim) {
            z.mesh.remove(rim);
            rim.traverse((o) => {
              const m = o as THREE.Mesh;
              if (!m.isMesh) return;
              m.geometry?.dispose();
              const mat = m.material;
              if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
              else (mat as THREE.Material)?.dispose();
            });
            z.mesh.userData.poolRim = undefined;
          }
          // Rim is already gone — spill read comes from bog zone mesh
        }
      }

      if (z.kind === 'air' && z.derailT != null && z.derailT > 0) {
        z.derailT -= dt;
        z.pos.x += (z.derailVx ?? 0) * dt;
        z.pos.z += (z.derailVz ?? 0) * dt;
        this.rt.snapFloor(z.pos);
        z.mesh.position.x = z.pos.x;
        z.mesh.position.z = z.pos.z;
        z.mesh.position.y = z.pos.y;
        const turn = dt * 1.1;
        const c = Math.cos(turn);
        const s = Math.sin(turn);
        const vx = z.derailVx ?? 0;
        const vz = z.derailVz ?? 0;
        z.derailVx = vx * c - vz * s;
        z.derailVz = vx * s + vz * c;
      }

      if (z.kind === 'smoke') {
        const surf = z.mesh.userData.smokeSurface as
          | SmokeSurfaceVfx
          | undefined;
        surf?.tick(dt);
      }

      if (z.boilTtl != null && z.boilTtl > 0) {
        z.boilTtl -= dt;
        if (z.boilTtl <= 0) {
          z.boiling = false;
          z.boilVfx?.dispose();
          z.boilVfx = undefined;
        }
      }
      if (z.boiling && z.boilVfx) z.boilVfx.tick(dt);
      if (z.loopVfx) z.loopVfx.tick(dt);

      if (z.ttl <= 0) {
        this.disposeZoneVisuals(z);
        continue;
      }

      still.push(z);
    }

    // Presence: bodies in volumes → damage/status (ARCH-010)
    if (this.rt.cbs) {
      applyZonePresence(still, dt, this.rt.cbs, this.worldDeath);
    }

    // Arcane+fire gear only (store mutation, not pure presence)
    const kept: ActiveZone[] = [];
    for (const z of still) {
      if (
        z.kind === 'fire' &&
        this.rt.gear.hasUnlock(GEAR_UNLOCK.ARCANE_IGNITION) &&
        this.rt.cbs
      ) {
        const ritualPos = this.rt.cbs.casterRitualPos?.() ?? null;
        if (
          ritualPos &&
          ritualPos.distanceTo(z.pos) <= z.radius + FEEL.ritualRadius * 1.2
        ) {
          this.spawnSteamPuff(z.pos, z.radius);
          this.spawnRuneEmber(z.pos.clone().lerp(ritualPos, 0.4));
          this.disposeZoneVisuals(z);
          this.rt.cbs.toast(arcaneFireLabel());
          continue;
        }
      }
      kept.push(z);
    }
    this.zones = kept;
  }

  /**
   * Continuous crow storm (air∩death hunt). Not zone presence DoT.
   * Call after setWorldDeathSnaps; CAS order: zones.tick → tickCrowStorm.
   */
  tickCrowStorm(dt: number, worldDeath?: readonly DeathSnap[]): void {
    const snaps = worldDeath ?? this.worldDeath;
    tickCrowStorm(dt, this.zones, this.rt, this.crowState, snaps);
  }

  firePatchDpsAtUnion(
    x: number,
    z: number,
    peer?: ReadonlyArray<{
      kind: string;
      x: number;
      z: number;
      radius: number;
    }>
  ): number {
    let dps = this.firePatchDpsAt(x, z);
    if (!peer) return dps;
    for (const z0 of peer) {
      if (z0.kind !== 'fire' && z0.kind !== 'ash') continue;
      const dx = x - z0.x;
      const dz = z - z0.z;
      if (dx * dx + dz * dz <= z0.radius * z0.radius) dps += 3;
    }
    return dps;
  }

  spawnRuneEmber(pos: THREE.Vector3): void {
    this.pushWisp(pos, 0xff8844, 0xff2200, 7.5, 4.0, 0.55);
  }

  pushWisp(
    pos: THREE.Vector3,
    coreCol: number,
    hazeCol: number,
    ttl: number,
    hpDmg: number,
    manaDrain: number
  ): void {
    if (this.wisps.length >= 2) {
      const old = this.wisps.shift();
      if (old) this.rt.dispose(old.mesh);
    }
    this.rt.snapFloor(pos);
    const group = new THREE.Group();
    group.position.copy(pos);
    group.position.y += 0.9;
    const core = new THREE.Mesh(
      new THREE.SphereGeometry(0.28, 12, 10),
      new THREE.MeshBasicMaterial({
        color: coreCol,
        transparent: true,
        opacity: 0.75,
        depthWrite: false,
      })
    );
    const haze = new THREE.Mesh(
      new THREE.SphereGeometry(0.48, 12, 10),
      new THREE.MeshBasicMaterial({
        color: hazeCol,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    group.add(core, haze);
    this.rt.root.add(group);
    this.wisps.push({
      mesh: group,
      pos: pos.clone(),
      ttl,
      attackCd: 0.4,
      hpDmg,
      manaDrain,
    });
  }

  /** Stationary wisps — pulse in place (no chase). */
  tickWisps(dt: number): void {
    if (!this.rt.cbs) return;
    const still: SteamWisp[] = [];
    const ep = this.rt.cbs.foePos();
    for (const w of this.wisps) {
      w.ttl -= dt;
      w.attackCd -= dt;
      if (w.ttl <= 0) {
        this.rt.dispose(w.mesh);
        continue;
      }
      w.mesh.position.y =
        w.pos.y + 0.9 + Math.sin(performance.now() * 0.004) * 0.12;
      w.mesh.rotation.y += dt * 2.5;
      const dist = Math.hypot(ep.x - w.pos.x, ep.z - w.pos.z);
      if (w.attackCd <= 0 && dist < 1.6) {
        w.attackCd = 1.1;
        this.rt.cbs.onDamageFoeHp(w.hpDmg);
        this.rt.cbs.onDrainFoeMana(w.manaDrain);
      }
      still.push(w);
    }
    this.wisps = still;
  }

  spawnSteamPuff(pos: THREE.Vector3, radius: number): void {
    const n = 28;
    const positions = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      positions[i * 3] = pos.x + (Math.random() - 0.5) * radius;
      positions[i * 3 + 1] = pos.y + 0.15;
      positions[i * 3 + 2] = pos.z + (Math.random() - 0.5) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const pts = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0xcceeff,
        size: 0.28,
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
      })
    );
    this.rt.root.add(pts);
    let t = 0;
    const step = () => {
      t += 1 / 60;
      const attr = pts.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      for (let i = 0; i < n; i++) {
        attr.setY(i, attr.getY(i) + 1.4 / 60);
      }
      attr.needsUpdate = true;
      (pts.material as THREE.PointsMaterial).opacity = Math.max(
        0,
        0.7 * (1 - t / 0.7)
      );
      if (t < 0.7) requestAnimationFrame(step);
      else this.rt.dispose(pts);
    };
    requestAnimationFrame(step);
  }
}
