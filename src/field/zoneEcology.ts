/**
 * Zone ecology — fuse-product mutators that plant/tag zones
 * (boil, spout, bog, smoke, smolder, derail, ash).
 *
 * Lives beside FieldZoneSystem (store/tick/spawn), not inside it, so product
 * fuse logic can grow without owning zone TTL/presence/FOW. Single store
 * implementer today; interface keeps mutators pure and unit-testable.
 */
import * as THREE from 'three';
import type { ActiveZone } from '../ability/abilityTypes';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import { makeDisc } from '../ability/abilityVisuals';
import { BoilVfx } from './BoilVfx';
import { INTERPLAY } from './interplay/balance';
import { refreshZoneTtl, refreshZonesTtl } from './interplay/crossRefresh';
import { buildAshPile } from './phoenixAsh';
import { markSmolderOnDeath } from './smolderGrave';
import { buildSmokeDome } from './smokeDome';
import { makeTexturedDecalDisc } from './vfxAssets';
import { punchyBurst, PunchyLoop } from './vfx/PunchyVfx';

/** Minimal store surface ecology mutators need. */
export interface ZoneEcologyStore {
  getZone(id: number): ActiveZone | undefined;
  removeZone(id: number): ActiveZone | null;
  push(zone: Omit<ActiveZone, 'id'> & { id?: number }): ActiveZone;
  readonly list: readonly ActiveZone[];
  pushFirePatch(pos: THREE.Vector3, radius: number, ttl: number): ActiveZone;
  readonly rt: AbilityRuntime;
}

export function markBoiling(
  store: ZoneEcologyStore,
  waterId: number,
  fireId: number
): void {
  const w = store.getZone(waterId);
  if (!w || w.kind !== 'water') return;
  if (w.boiling) {
    // Already fused — consume fire only; do not re-floor water forever
    if (fireId >= 0) store.removeZone(fireId);
    return;
  }
  // Rising edge: floor host so boil isn't clipped by a dying pool
  refreshZoneTtl(w, INTERPLAY.crossRefreshSec);
  w.boiling = true;
  w.boilTtl = INTERPLAY.boilDuration;
  if (fireId >= 0) store.removeZone(fireId);
  if (!w.boilVfx) {
    const vfx = new BoilVfx();
    vfx.attach(w.mesh, w.radius);
    w.boilVfx = vfx;
  }
  store.rt.cbs?.toast('Boiling pool!');
}

/**
 * Tag owned water/air for waterspout. TTL floor only on first tag.
 * Returns true when any local zone was newly tagged.
 * Toast/burst only when local water is involved — avoids dual-owner spam
 * when water lives on system A and air on system B.
 */
export function markWaterspout(
  store: ZoneEcologyStore,
  waterId: number,
  airId: number
): boolean {
  const w = store.getZone(waterId);
  const a = store.getZone(airId);
  if (!w && !a) return false;

  let taggedWater = false;
  let taggedAir = false;
  if (w && !w.waterspout) {
    w.waterspout = true;
    taggedWater = true;
  }
  if (a && !a.waterspout) {
    a.waterspout = true;
    taggedAir = true;
  }
  if (!taggedWater && !taggedAir) return false;

  // Rising edge only
  refreshZonesTtl([w, a], INTERPLAY.crossRefreshSec);

  // Feedback: water owner only (canonical host). Air-only owner is silent
  // so cross-field dual-apply doesn't double toast.
  const feedback = taggedWater || (!!a && !w && taggedAir);
  if (!feedback) return true;

  // Raise column so lift volume matches taller spout visual
  for (const host of [a, w]) {
    if (!host) continue;
    const base =
      host.columnHeight ??
      (host.kind === 'air'
        ? host.radius * INTERPLAY.tornadoHeightMult
        : INTERPLAY.groundHazardHeight);
    host.columnHeight = Math.max(
      base * INTERPLAY.waterspoutHeightMult,
      INTERPLAY.tornadoMinHeight * INTERPLAY.waterspoutHeightMult
    );
  }

  // Prefer air host — tornado already has PunchyLoop; don't stack a second
  // particle furnace on the pool (was killing framerate on water+air).
  const host = a ?? w;
  if (host && !host.loopVfx) {
    const lift = host.columnHeight ?? 5;
    const loop = new PunchyLoop({
      radius: host.radius,
      plume: 'wind_ribbon',
      fleck: 'bubble',
      plumeColor: 0xaaffff,
      fleckColor: 0x88ddff,
      ringColor: 0x66ccee,
      underglowColor: 0x44aadd,
      surfaceColor: 0x88e0ff,
      // Light pass — spout is a tag, not a second tornado sim
      plumeCap: 12,
      fleckCap: 6,
      spawnEvery: 0.1,
      eruptEvery: 1.4,
      lift: lift * 0.4,
      spread: 1.1,
      plumeSize: [0.9, 1.8],
    });
    loop.attach(host.mesh);
    host.loopVfx = loop;
  } else if (a?.loopVfx) {
    // Re-tint existing tornado loop slightly wetter (no extra particle budget)
    a.loopVfx.setRadius(a.radius);
  }
  if (host) {
    // One modest burst — not a full boil-class eruption
    punchyBurst(store.rt.root, {
      x: host.pos.x,
      y: host.pos.y,
      z: host.pos.z,
      radius: host.radius * 0.85,
      plume: 'wind_ribbon',
      fleck: 'bubble',
      plumeColor: 0xccffff,
      fleckColor: 0x88eeff,
      ringColor: 0x66ddff,
      power: 0.75,
      lift: Math.min(host.columnHeight ?? 4, 4) * 0.45,
      plumeN: 8,
      fleckN: 6,
    });
  }
  store.rt.cbs?.toast('Waterspout!');
  return true;
}

/** Returns true when bog newly spawned. Existing bog: no re-floor. */
export function spawnBogFrom(
  store: ZoneEcologyStore,
  waterId: number,
  deathId: number
): boolean {
  const w = store.getZone(waterId);
  if (!w || w.kind !== 'water') return false;
  const death = store.getZone(deathId);

  const existing = store.list.find(
    (z) =>
      z.kind === 'bog' && z.pos.distanceTo(w.pos) < w.radius * 0.5
  );
  if (existing) return false;

  refreshZonesTtl([w, death], INTERPLAY.crossRefreshSec);
  // Host pool rim starts melting — collision + visual decay in FieldZoneSystem
  w.wallDecayT = INTERPLAY.bogWallDecaySec;
  w.solidRim = true;

  // Same spill footprint as Water+Electric chain splash
  const r = w.radius * INTERPLAY.bogRadiusMult;

  // Fal-textured swamp: solid under-plate + opaque decals (no see-through “wireframe”)
  const group = new THREE.Group();
  group.name = 'bog-zone';
  group.position.copy(w.pos);
  const under = makeDisc(r, 0x1a2410, 1);
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.015;
  under.renderOrder = 1;
  const matUnder = under.material as THREE.MeshBasicMaterial;
  matUnder.transparent = false;
  matUnder.depthWrite = true;
  matUnder.opacity = 1;

  const outer = makeTexturedDecalDisc('bog_surface', r, {
    y: 0.025,
    opacity: 1,
    fallbackColor: 0x2a3a18,
    additive: false,
    depthWrite: true,
  });
  const scum = makeTexturedDecalDisc('bog_scum', r * 0.94, {
    y: 0.04,
    opacity: 1,
    fallbackColor: 0x3a4a20,
    additive: false,
    depthWrite: false,
  });
  // Slow counter-spin so the two layers don't look glued
  scum.userData.spin = 0.1;
  outer.userData.spin = -0.04;
  group.add(under, outer, scum);
  store.rt.root.add(group);

  const z = store.push({
    kind: 'bog',
    pos: w.pos.clone(),
    radius: r,
    columnHeight: INTERPLAY.groundHazardHeight,
    ttl: INTERPLAY.bogTtl,
    mesh: group,
    solidRim: false,
  });

  // Punchy + fal particles (miasma / curse / bubble) — was undercooked vs boil
  const loop = new PunchyLoop({
    radius: r,
    plume: 'miasma',
    fleck: 'curse_mote',
    plumeColor: 0x88aa44,
    fleckColor: 0x9966cc,
    ringColor: 0x556622,
    underglowColor: 0x223311,
    surfaceColor: 0x445522,
    plumeCap: 20,
    fleckCap: 10,
    spawnEvery: 0.075,
    eruptEvery: 1.0,
    lift: 0.85,
    spread: 1.35,
    plumeSize: [1.1, 2.4],
    fleckSize: [0.35, 0.75],
  });
  loop.attach(group);
  z.loopVfx = loop;

  punchyBurst(store.rt.root, {
    x: w.pos.x,
    y: w.pos.y,
    z: w.pos.z,
    radius: r,
    plume: 'miasma',
    fleck: 'bubble',
    plumeColor: 0x99bb55,
    fleckColor: 0x66aa88,
    ringColor: 0x667733,
    power: 1.25,
    lift: 1.4,
    plumeN: 14,
    fleckN: 12,
  });
  // Second beat — curse flecks so death half of the pair reads
  punchyBurst(store.rt.root, {
    x: w.pos.x,
    y: w.pos.y + 0.15,
    z: w.pos.z,
    radius: r * 0.7,
    plume: 'curse_mote',
    fleck: 'miasma',
    plumeColor: 0xaa66cc,
    fleckColor: 0x668844,
    ringColor: 0x553366,
    power: 0.9,
    lift: 1.0,
    plumeN: 8,
    fleckN: 8,
    ring: false,
  });
  store.rt.cbs?.toast('Bog! · wall crumbling');
  // Death miasma plate is consumed into the bog (apply also consumeZone for cross-owner)
  if (deathId >= 0) store.removeZone(deathId);
  return true;
}

export function findSmokeNearAir(
  store: ZoneEcologyStore,
  airId: number
): ActiveZone | undefined {
  const a = store.getZone(airId);
  if (!a) return undefined;
  return store.list.find(
    (z) => z.kind === 'smoke' && z.pos.distanceTo(a.pos) < a.radius * 1.2
  );
}

export function hasSmokeNearAir(
  store: ZoneEcologyStore,
  airId: number
): boolean {
  return findSmokeNearAir(store, airId) != null;
}

/**
 * Re-detect smoke∩air while already fused — intentionally no TTL re-floor.
 * Continuous re-floor made multi-cross immortal.
 */
export function refreshSmokeNearAir(_airId: number): void {
  // no-op by design (see apply smoke_dome re-detect path)
}

/**
 * Fire + Death: smolder the miasma and **consume fire** (mirror boil/smoke).
 * One scorch owner — death smolder floor — no co-located fireball plate.
 * @returns true only on first smolder mark (for ignite / toast edge).
 */
export function markSmolderGrave(
  store: ZoneEcologyStore,
  fireId: number,
  deathId: number
): boolean {
  const d = store.getZone(deathId);
  if (!d || d.kind !== 'death') return false;
  if (d.smoldering) {
    // Already fused — eat any new fire that re-overlaps (mirror boil)
    if (fireId >= 0) store.removeZone(fireId);
    return false;
  }
  const first = markSmolderOnDeath(d, store.rt);
  // Consume fire on rising edge so we don't double-floor scorched earth
  if (fireId >= 0) store.removeZone(fireId);
  return first;
}

export function spawnSmokeDome(
  store: ZoneEcologyStore,
  fireId: number,
  airId: number
): void {
  const a = store.getZone(airId);
  if (!a) return;
  if (fireId >= 0) store.removeZone(fireId);
  store.push(buildSmokeDome(a, store.rt));
}

export function beginStormDerail(
  store: ZoneEcologyStore,
  airId: number
): void {
  const a = store.getZone(airId);
  if (!a || a.kind !== 'air') return;
  a.radius *= INTERPLAY.stormGrowMult;
  // Keep column height in sync with grown radius
  a.columnHeight = Math.max(
    a.radius * INTERPLAY.tornadoHeightMult,
    INTERPLAY.tornadoMinHeight
  );
  a.derailT = INTERPLAY.stormDerailSec;
  const ang = Math.random() * Math.PI * 2;
  a.derailVx = Math.cos(ang) * INTERPLAY.stormWanderSpeed;
  a.derailVz = Math.sin(ang) * INTERPLAY.stormWanderSpeed;
  refreshZoneTtl(a, INTERPLAY.stormDerailSec + INTERPLAY.crossRefreshSec);
  a.loopVfx?.setRadius(a.radius);
  const colH = a.columnHeight;
  punchyBurst(store.rt.root, {
    x: a.pos.x,
    y: a.pos.y,
    z: a.pos.z,
    radius: a.radius,
    plume: 'wind_ribbon',
    fleck: 'spark',
    plumeColor: 0xeeffff,
    fleckColor: 0xffff66,
    ringColor: 0xffee44,
    power: 1.45,
    lift: colH * 0.65,
    plumeN: 14,
    fleckN: 16,
  });
  store.rt.cbs?.toast('Storm derail!');
}

/**
 * Phoenix death: tapered ash cone + embers (cleared on re-rise by GraveSystem).
 * Not a scorched-earth floor plate.
 */
export function spawnPhoenixAshPile(
  store: ZoneEcologyStore,
  pos: THREE.Vector3,
  facing = 0
): ActiveZone {
  const p = pos.clone();
  store.rt.snapFloor(p);
  const pile = buildAshPile(p, facing);
  store.rt.root.add(pile);
  return store.push({
    kind: 'ash',
    pos: p,
    // Body-scale oblong (~0.9 long half-extent) + slack
    radius: 1.15,
    columnHeight: INTERPLAY.groundHazardHeight,
    ttl:
      (INTERPLAY.phoenixAshHoldSec ?? INTERPLAY.phoenixRiseDelaySec) + 2.5,
    mesh: pile,
  });
}

/**
 * Ecology ash plate (non-phoenix). Prefer spawnPhoenixAshPile for grave deaths.
 */
export function spawnAsh(
  store: ZoneEcologyStore,
  pos: THREE.Vector3
): ActiveZone {
  const p = pos.clone();
  store.rt.snapFloor(p);
  const r = 1.05;
  const group = new THREE.Group();
  group.name = 'ash-zone';
  group.position.copy(p);
  const under = makeDisc(r, 0x1a1008, 1);
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.02;
  const mat = under.material as THREE.MeshBasicMaterial;
  mat.transparent = false;
  mat.depthWrite = true;
  const ground = makeTexturedDecalDisc('smolder_ground', r, {
    y: 0.03,
    opacity: 1,
    fallbackColor: 0x332211,
    depthWrite: true,
  });
  const embers = makeTexturedDecalDisc('smolder_ember_ring', r * 0.95, {
    y: 0.045,
    opacity: 0.95,
    fallbackColor: 0xaa3300,
    depthWrite: false,
  });
  embers.userData.spin = 0.35;
  group.add(under, ground, embers);
  store.rt.root.add(group);

  const z = store.push({
    kind: 'ash',
    pos: p,
    radius: r,
    columnHeight: INTERPLAY.groundHazardHeight,
    ttl: 4.2,
    mesh: group,
  });

  const loop = new PunchyLoop({
    radius: r * 0.9,
    plume: 'ember',
    fleck: 'heat_glow',
    plumeColor: 0xff5511,
    fleckColor: 0xffaa44,
    ringColor: 0xff3300,
    underglowColor: 0x441100,
    surfaceColor: 0x883311,
    plumeCap: 14,
    fleckCap: 8,
    spawnEvery: 0.08,
    eruptEvery: 1.1,
    lift: 1.1,
    plumeSize: [0.7, 1.5],
  });
  loop.attach(group);
  z.loopVfx = loop;

  punchyBurst(store.rt.root, {
    x: p.x,
    y: p.y,
    z: p.z,
    radius: r,
    plume: 'ember',
    fleck: 'curse_mote',
    plumeColor: 0xff4400,
    fleckColor: 0xaa55cc,
    ringColor: 0xff2200,
    power: 1.1,
    lift: 1.6,
    plumeN: 10,
    fleckN: 8,
  });

  const alreadyHot = store.list.some(
    (zn) =>
      (zn.kind === 'fire' || zn.kind === 'ash') &&
      zn !== z &&
      Math.hypot(zn.pos.x - p.x, zn.pos.z - p.z) <= zn.radius + r * 0.5
  );
  if (!alreadyHot) {
    store.pushFirePatch(p, 0.85, 2.5);
  }
  return z;
}

/** Remove ash piles/zones near a point (phoenix re-birth clears residue). */
export function clearAshNear(
  store: ZoneEcologyStore,
  pos: THREE.Vector3,
  radius = 1.4
): number {
  let n = 0;
  const ids: number[] = [];
  for (const z of store.list) {
    if (z.kind !== 'ash') continue;
    if (z.pos.distanceTo(pos) <= radius) ids.push(z.id);
  }
  for (const id of ids) {
    if (store.removeZone(id)) n++;
  }
  return n;
}

export function sealWaterRim(
  store: ZoneEcologyStore,
  waterId: number
): boolean {
  const w = store.getZone(waterId);
  if (!w || w.kind !== 'water') return false;
  w.solidRim = true;
  return true;
}
