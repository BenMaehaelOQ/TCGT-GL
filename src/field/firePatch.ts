/**
 * Fire class ground patch VFX — scorched floor indicator + rising plume loop.
 * No spinning flat disc (that banked through the floor via rotation.y on a
 * tilted CircleGeometry).
 */
import * as THREE from 'three';
import { makeTexturedDecalDisc } from './vfxAssets';
import { punchyBurst, PunchyLoop } from './vfx/PunchyVfx';

export function buildFirePatch(
  pos: THREE.Vector3,
  radius: number,
  parent: THREE.Object3D
): { root: THREE.Group; loop: PunchyLoop } {
  const r = Math.max(0.55, radius);
  const root = new THREE.Group();
  root.name = 'fire-patch';
  root.position.copy(pos);
  // Unrotated world host — floor children get a single ground tilt
  root.rotation.set(0, 0, 0);
  parent.add(root);

  // Char under-plate (solid AoE footprint)
  const under = new THREE.Mesh(
    new THREE.CircleGeometry(r * 1.02, 40),
    new THREE.MeshBasicMaterial({
      color: 0x1a0c06,
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
    })
  );
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.015;
  under.name = 'fire-under';
  under.renderOrder = 1;

  // Cracked scorched earth (reuse fal lava plate — warm-tinted for pure fire)
  const ground = makeTexturedDecalDisc('smolder_ground', r * 1.04, {
    y: 0.025,
    opacity: 1,
    fallbackColor: 0x3a1810,
    tint: 0xffc8a0,
    depthWrite: true,
  });
  ground.name = 'fire-ground';
  ground.renderOrder = 2;

  // Soft additive heat ring at edge — footprint read, not a solid orange disc
  const rim = new THREE.Mesh(
    new THREE.RingGeometry(r * 0.78, r * 1.02, 48),
    new THREE.MeshBasicMaterial({
      color: 0xff5511,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.04;
  rim.name = 'fire-rim';
  rim.renderOrder = 3;
  rim.userData.spin = 0.22;
  rim.userData.pulse = true;

  // Ember ring texture — additive so scorched ground shows through
  const embers = makeTexturedDecalDisc('smolder_ember_ring', r * 0.92, {
    y: 0.035,
    opacity: 0.55,
    fallbackColor: 0xff4400,
    depthWrite: false,
    additive: true,
  });
  embers.name = 'fire-embers';
  embers.renderOrder = 3;
  embers.userData.spin = -0.15;

  root.add(under, ground, embers, rim);

  // Plume-only loop — no flat underglow/surface plates
  const loop = new PunchyLoop({
    radius: r * 0.85,
    plume: 'ember',
    fleck: 'heat_glow',
    plumeColor: 0xff5522,
    fleckColor: 0xffcc66,
    ringColor: 0xff3300,
    plumeCap: 20,
    fleckCap: 10,
    spawnEvery: 0.07,
    eruptEvery: 0.85,
    lift: 2.6,
    spread: 0.95,
    plumeSize: [0.85, 1.9],
    fleckSize: [0.35, 0.8],
    ringLife: 0.55,
    ringEndMult: 1.15,
    groundPlates: false,
    eruptRing: false,
  });
  loop.attach(root);

  return { root, loop };
}

/** Impact plume when fireball lands (matches zombie smolder rise energy). */
export function fireImpactPlume(
  parent: THREE.Object3D,
  pos: { x: number; y: number; z: number },
  radius: number,
  power = 1.2
): void {
  punchyBurst(parent, {
    x: pos.x,
    y: pos.y + 0.12,
    z: pos.z,
    radius: Math.max(0.9, radius),
    plume: 'ember',
    fleck: 'heat_glow',
    plumeColor: 0xff5522,
    fleckColor: 0xffcc66,
    power,
    lift: 3.2,
    plumeN: Math.floor(14 + power * 6),
    fleckN: Math.floor(10 + power * 4),
    ring: false,
    flash: false,
  });
}

/** Tick rim pulse / in-plane spin on fire patch children. */
export function tickFirePatchDress(
  mesh: THREE.Object3D,
  dt: number,
  t: number
): void {
  if (mesh.name !== 'fire-patch' && !mesh.userData.firePatched) return;
  for (const c of mesh.children) {
    if (!c.name.startsWith('fire-')) continue;
    const spin = c.userData.spin as number | undefined;
    if (typeof spin === 'number') c.rotation.z += spin * dt;
    if (c.userData.pulse && (c as THREE.Mesh).isMesh) {
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.4 + Math.sin(t * 6) * 0.18;
    }
  }
}
