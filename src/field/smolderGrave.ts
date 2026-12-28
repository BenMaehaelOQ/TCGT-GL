/**
 * Fire + Death → smoldering grave.
 * Cracked lava floor holds until zone TTL; no continuous rising-flame loop.
 * The fire∩death punch lives on zombie spawn (see smolderRisePlume).
 */
import * as THREE from 'three';
import type { AbilityRuntime } from '../ability/AbilityRuntime';
import type { ActiveZone } from '../ability/abilityTypes';
import { INTERPLAY } from './interplay/balance';
import { refreshZoneTtl } from './interplay/crossRefresh';
import { loadVfxTexture, makeTexturedDecalDisc, VFX_PLATES } from './vfxAssets';
import { punchyBurst } from './vfx/PunchyVfx';

/** Scorched face card + prop target size (world units). */
export const SMOLDER_STONE_W = 1.05;
export const SMOLDER_STONE_H = 1.55;

/**
 * Rising-edge smolder on a death miasma zone.
 * Floor only on death — fire is consumed by markSmolderGrave (ecology).
 * @returns true only the first time the zone is marked smoldering.
 */
export function markSmolderOnDeath(
  death: ActiveZone,
  rt: AbilityRuntime
): boolean {
  if (death.kind !== 'death') return false;
  if (death.smoldering) return false;
  death.smoldering = true;
  // Rising edge: floor so smolder isn't clipped by residual miasma TTL
  refreshZoneTtl(death, INTERPLAY.crossRefreshSec);

  // Kill miasma particle loop — cracked lava floor is the persistent read
  death.loopVfx?.dispose();
  death.loopVfx = undefined;

  dressSmolderGround(death, rt);

  rt.cbs?.toast('Smoldering grave!');
  return true;
}

/**
 * Vertical plume when a zombie rises from fire/smolder — particles only,
 * no ground rings / second floor kit.
 */
export function smolderRisePlume(
  parent: THREE.Object3D,
  pos: { x: number; y: number; z: number },
  opts?: { phoenix?: boolean }
): void {
  const phoenix = opts?.phoenix ?? false;
  punchyBurst(parent, {
    x: pos.x,
    y: pos.y + 0.15,
    z: pos.z,
    radius: 1.05,
    plume: 'ember',
    fleck: phoenix ? 'heat_glow' : 'curse_mote',
    plumeColor: phoenix ? 0xff6622 : 0xff4411,
    fleckColor: phoenix ? 0xffcc66 : 0xaa55cc,
    power: phoenix ? 1.75 : 1.5,
    lift: phoenix ? 4.0 : 3.5,
    plumeN: phoenix ? 24 : 18,
    fleckN: phoenix ? 14 : 12,
    ring: false,
    flash: false,
  });
  // Phoenix: dirt/ash clods as they climb out of the pile
  if (phoenix) {
    punchyBurst(parent, {
      x: pos.x,
      y: pos.y + 0.05,
      z: pos.z,
      radius: 0.85,
      plume: 'smoke_puff',
      fleck: 'ember',
      plumeColor: 0x5a4a40,
      fleckColor: 0xff8844,
      power: 1.1,
      lift: 1.8,
      plumeN: 14,
      fleckN: 10,
      ring: false,
      flash: false,
    });
  }
}

type RadiateOpts = {
  period: number;
  phase: number;
  minS: number;
  maxS: number;
  baseOpacity: number;
};

/**
 * Build smolder floor as an unrotated world Group.
 * Decals use the normal ground tilt (rot.x = -π/2) once — never parent under
 * the death disc (that was the double-tilt / slight-skew path).
 */
function dressSmolderGround(
  death: ActiveZone,
  rt: AbilityRuntime
): THREE.Group {
  // Tear down prior dress if any
  const prev = death.mesh.userData.smolderFloor as THREE.Object3D | undefined;
  if (prev) rt.dispose(prev);

  const r = death.radius;
  const floor = new THREE.Group();
  floor.name = 'smolder-floor';
  floor.position.set(death.pos.x, death.pos.y + 0.03, death.pos.z);
  // Explicit identity — no inherited tilt from death disc
  floor.rotation.set(0, 0, 0);
  rt.root.add(floor);

  // death.mesh is an empty Group anchor (no residual purple disc)

  // Char under-plate (single ground tilt)
  const under = new THREE.Mesh(
    new THREE.CircleGeometry(r * 1.02, 40),
    new THREE.MeshBasicMaterial({
      color: 0x140c08,
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
    })
  );
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.01;
  under.name = 'smolder-under';
  under.renderOrder = 1;

  // Cracked lava rock — opaque base the rings should blend over, not replace
  const ground = makeTexturedDecalDisc('smolder_ground', r * 1.05, {
    y: 0.02,
    opacity: 1,
    fallbackColor: 0x2a1810,
    depthWrite: true,
  });
  ground.name = 'smolder-ground';
  ground.renderOrder = 2;

  // Radiating ember rings: additive so lava rock reads through (black = 0 add)
  const ringA = makeRadiatingEmberRing(r, 0.035, {
    period: 1.35,
    phase: 0,
    minS: 0.42,
    maxS: 1.18,
    baseOpacity: 0.72,
  });
  ringA.name = 'smolder-ember-ring';

  const ringB = makeRadiatingEmberRing(r, 0.045, {
    period: 1.35,
    phase: 0.67,
    minS: 0.42,
    maxS: 1.18,
    baseOpacity: 0.55,
  });
  ringB.name = 'smolder-ember-ring-b';

  // Soft heat crack — additive, also radiates
  const crack = new THREE.Mesh(
    new THREE.RingGeometry(r * 0.35, r * 0.72, 40),
    new THREE.MeshBasicMaterial({
      color: 0xff6622,
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  crack.rotation.x = -Math.PI / 2;
  crack.position.y = 0.05;
  crack.name = 'smolder-crack';
  crack.renderOrder = 4;
  crack.userData.spin = -0.35;
  crack.userData.radiate = {
    period: 1.1,
    phase: 0.35,
    minS: 0.55,
    maxS: 1.35,
    baseOpacity: 0.36,
  } satisfies RadiateOpts;

  floor.add(under, ground, ringA, ringB, crack);

  death.mesh.userData.smolderFloor = floor;
  death.mesh.userData.smolderDressed = true;
  return floor;
}

function makeRadiatingEmberRing(
  radius: number,
  y: number,
  rad: RadiateOpts
): THREE.Mesh {
  // additive: true — heat glow over lava, not an opaque cover plate
  const ring = makeTexturedDecalDisc('smolder_ember_ring', radius * 1.05, {
    y,
    opacity: rad.baseOpacity,
    fallbackColor: 0xff4400,
    depthWrite: false,
    additive: true,
  });
  ring.renderOrder = 3;
  ring.userData.radiate = rad;
  ring.userData.spin = 0.12;
  const u0 = (rad.phase % rad.period) / rad.period;
  const s0 = rad.minS + (rad.maxS - rad.minS) * u0;
  ring.scale.setScalar(s0);
  return ring;
}

/** Dispose smolder floor host if present (call when death zone leaves). */
export function disposeSmolderFloor(
  mesh: THREE.Object3D,
  dispose: (o: THREE.Object3D) => void
): void {
  const floor = mesh.userData.smolderFloor as THREE.Object3D | undefined;
  if (floor) {
    dispose(floor);
    mesh.userData.smolderFloor = undefined;
  }
}

/** Tick radiate/spin on the unrotated smolder floor. */
export function tickSmolderDress(
  mesh: THREE.Object3D,
  dt: number,
  t: number
): void {
  if (!mesh.userData.smolderDressed) return;
  const host =
    (mesh.userData.smolderFloor as THREE.Object3D | undefined) ?? mesh;
  for (const c of host.children) {
    if (!c.name.startsWith('smolder-')) continue;
    const spin = c.userData.spin as number | undefined;
    // Ground discs use rot.x = -π/2; local Z spin = in-plane spin
    if (typeof spin === 'number') c.rotation.z += spin * dt;

    const rad = c.userData.radiate as RadiateOpts | undefined;
    if (rad && (c as THREE.Mesh).isMesh) {
      const u = ((t + rad.phase) % rad.period) / rad.period;
      const s = rad.minS + (rad.maxS - rad.minS) * u;
      c.scale.setScalar(s);
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) {
        // Soft attack, ease-out fade so lava rock reappears cleanly
        const attack = u < 0.1 ? u / 0.1 : 1;
        const fade = (1 - u) * (1 - u);
        mat.opacity = rad.baseOpacity * attack * fade;
      }
    }
  }
}

// --- tombstone on fire -------------------------------------------------------

type SavedMat = {
  mat: THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
  color: number;
  emissive?: number;
  ei?: number;
  map?: THREE.Texture | null;
  emissiveMap?: THREE.Texture | null;
};

/**
 * Apply scorched fal face + hot material tint to a gravestone group.
 * Face cards match SMOLDER_STONE_* — prop should already be fit to that height.
 * Idempotent.
 */
export function dressBurningTombstone(stoneRoot: THREE.Object3D): void {
  if (stoneRoot.userData.smolderBurning) return;
  stoneRoot.userData.smolderBurning = true;

  const saved: SavedMat[] = [];
  stoneRoot.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    if (m.name.startsWith('smolder-')) return;
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    for (const raw of mats) {
      const mat = raw as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
      if (!mat || !('color' in mat)) continue;
      const entry: SavedMat = {
        mat,
        color: mat.color.getHex(),
      };
      if ('emissive' in mat) {
        const sm = mat as THREE.MeshStandardMaterial;
        entry.emissive = sm.emissive.getHex();
        entry.ei = sm.emissiveIntensity;
        entry.map = sm.map;
        entry.emissiveMap = sm.emissiveMap;
      }
      saved.push(entry);
      mat.color.lerp(new THREE.Color(0x1a1008), 0.72);
      if ('emissive' in mat) {
        const sm = mat as THREE.MeshStandardMaterial;
        sm.emissive.setHex(0xff4400);
        sm.emissiveIntensity = Math.max(sm.emissiveIntensity, 0.85);
      }
    }
  });
  stoneRoot.userData.smolderSavedMats = saved;

  // Face cards = source of truth for stone size
  const mkCard = (z: number, name: string) => {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    });
    const card = new THREE.Mesh(
      new THREE.PlaneGeometry(SMOLDER_STONE_W, SMOLDER_STONE_H),
      mat
    );
    card.position.set(0, SMOLDER_STONE_H * 0.5, z);
    card.name = name;
    card.renderOrder = 4;
    stoneRoot.add(card);
    void loadVfxTexture(VFX_PLATES.smolder_tombstone).then((tex) => {
      if (!stoneRoot.userData.smolderBurning) return;
      mat.map = tex;
      mat.needsUpdate = true;
    });
    return card;
  };
  // Thin stone depth — cards sit just outside the prop faces
  const halfDepth = 0.18;
  mkCard(halfDepth, 'smolder-tomb-face');
  mkCard(-halfDepth, 'smolder-tomb-face-back');

  const crown = new THREE.Mesh(
    new THREE.RingGeometry(0.22, 0.48, 24),
    new THREE.MeshBasicMaterial({
      color: 0xff5511,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  crown.rotation.x = -Math.PI / 2;
  crown.position.y = SMOLDER_STONE_H + 0.04;
  crown.name = 'smolder-tomb-crown';
  crown.userData.spin = 1.8;
  stoneRoot.add(crown);
}

/** Pulse burning tombstone materials + spin crown while alight. */
export function tickBurningTombstone(
  stoneRoot: THREE.Object3D,
  dt: number,
  t: number
): void {
  if (!stoneRoot.userData.smolderBurning) return;
  const pulse = 0.65 + Math.sin(t * 7.5) * 0.35;
  const saved = stoneRoot.userData.smolderSavedMats as SavedMat[] | undefined;
  if (saved) {
    for (const s of saved) {
      if ('emissiveIntensity' in s.mat) {
        (s.mat as THREE.MeshStandardMaterial).emissiveIntensity =
          0.55 + pulse * 0.7;
      }
    }
  }
  for (const c of stoneRoot.children) {
    if (c.name === 'smolder-tomb-crown') {
      c.rotation.z += (c.userData.spin as number) * dt;
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.35 + pulse * 0.35;
    }
    if (c.name.startsWith('smolder-tomb-face')) {
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.75 + pulse * 0.2;
    }
  }
}

/**
 * Scale non-VFX children so the standing prop matches scorched face size.
 * Call after GLB attach (and after removing the box fallback).
 */
export function fitGravePropToScorchedSize(stoneRoot: THREE.Object3D): void {
  const props = stoneRoot.children.filter((c) => !c.name.startsWith('smolder-'));
  if (!props.length) return;

  stoneRoot.updateMatrixWorld(true);
  const box = new THREE.Box3();
  for (const c of props) box.expandByObject(c);
  if (box.isEmpty()) return;

  const size = new THREE.Vector3();
  box.getSize(size);
  if (size.y < 1e-3) return;

  // Height is the source of truth (scorched card is SMOLDER_STONE_H tall)
  let scale = SMOLDER_STONE_H / size.y;
  // Don't leave the stone wider than the face card
  if (size.x * scale > SMOLDER_STONE_W * 1.05) {
    scale *= (SMOLDER_STONE_W * 1.05) / (size.x * scale);
  }

  for (const c of props) c.scale.multiplyScalar(scale);

  stoneRoot.updateMatrixWorld(true);
  const b2 = new THREE.Box3();
  for (const c of props) b2.expandByObject(c);
  if (b2.isEmpty()) return;
  // World AABB; group sits on floor — lift local children so feet hit ground
  const localLift = stoneRoot.position.y - b2.min.y;
  for (const c of props) c.position.y += localLift;
}
