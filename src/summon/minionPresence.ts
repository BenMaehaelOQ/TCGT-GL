/**
 * Shared spawn presence: tombstone + buried-body dirt mound.
 * Unit starts deep under dirt; Arise eases up late; clods pop during hold.
 * Dispose must always remove from scene (no sticky stones/clouds class bugs).
 */
import * as THREE from 'three';
import {
  SMOLDER_STONE_H,
  SMOLDER_STONE_W,
} from '../field/smolderGrave';

/** Offset from stone center toward face / crawl out (world units). */
export const MOUND_FRONT_OFFSET = 1.05;
/**
 * Feet-origin bury. Character is ~1.6–1.9m tall — 0.3 only covers ankles.
 * Deep bury keeps the mesh under the mound for most of Arise.
 */
export const MOUND_BURY_DEPTH = 1.15;
/** Progress 0–1 before root starts lifting (stay under dirt). */
export const ARISE_LIFT_START = 0.55;

export function forwardFromYaw(yaw: number): { x: number; z: number } {
  return { x: Math.sin(yaw), z: Math.cos(yaw) };
}

export function frontOfPlant(
  x: number,
  z: number,
  faceYaw: number,
  dist = MOUND_FRONT_OFFSET
): { x: number; z: number } {
  const f = forwardFromYaw(faceYaw);
  return { x: x + f.x * dist, z: z + f.z * dist };
}

/** Ease bury→floor: flat at buried until ARISE_LIFT_START, then ramp. */
export function ariseHeight(
  buriedY: number,
  floorY: number,
  progress01: number
): number {
  const p = Math.min(1, Math.max(0, progress01));
  if (p <= ARISE_LIFT_START) return buriedY;
  const t = (p - ARISE_LIFT_START) / (1 - ARISE_LIFT_START);
  // smoothstep
  const s = t * t * (3 - 2 * t);
  return buriedY + (floorY - buriedY) * s;
}

export function makeTombstone(color = 0x5a4a62): THREE.Group {
  const g = new THREE.Group();
  g.name = 'minion-tombstone';
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(
      SMOLDER_STONE_W * 0.72,
      SMOLDER_STONE_H * 0.92,
      0.28
    ),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.22,
      roughness: 0.88,
      metalness: 0.05,
    })
  );
  body.position.y = SMOLDER_STONE_H * 0.46;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);
  const cap = new THREE.Mesh(
    new THREE.BoxGeometry(SMOLDER_STONE_W * 0.55, 0.18, 0.22),
    body.material
  );
  cap.position.y = SMOLDER_STONE_H * 0.92;
  g.add(cap);
  return g;
}

/**
 * Grounded buried-body mound (not a floating bean).
 * rotation.y = faceYaw → +Z head toward foe. Bulk sits ON the floor plane.
 */
export function makeDirtMound(
  color = 0x6b5344,
  faceYaw = 0
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'minion-dirt-mound';
  g.rotation.y = faceYaw;

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: 0.94,
    metalness: 0.02,
    flatShading: true,
    emissive: 0x1a1008,
    emissiveIntensity: 0.1,
  });
  const clodMat = new THREE.MeshStandardMaterial({
    color: 0x4a3828,
    roughness: 1,
    flatShading: true,
  });

  // Half-ellipsoid body: bottom at y≈0, ridge along length
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.5, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
    mat
  );
  body.scale.set(0.95, 0.7, 1.75);
  body.position.set(0, 0.02, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Low lobes — still ground-kissing
  for (const [z, sx, sy, sz] of [
    [0.55, 0.7, 0.38, 0.55],
    [-0.5, 0.65, 0.36, 0.5],
    [-0.95, 0.45, 0.28, 0.4],
  ] as const) {
    const lobe = new THREE.Mesh(
      new THREE.SphereGeometry(0.42, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      mat
    );
    lobe.scale.set(sx, sy, sz);
    lobe.position.set(0, 0.01, z);
    lobe.castShadow = true;
    g.add(lobe);
  }

  const base = new THREE.Mesh(
    new THREE.CircleGeometry(1.2, 18),
    new THREE.MeshStandardMaterial({
      color: 0x2e2418,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
    })
  );
  base.scale.set(0.85, 1, 1.45);
  base.rotation.x = -Math.PI / 2;
  base.position.y = 0.015;
  base.receiveShadow = true;
  g.add(base);

  for (const [ox, oz, s] of [
    [0.28, 0.35, 0.14],
    [-0.28, -0.2, 0.12],
    [0.15, -0.7, 0.11],
    [-0.12, 0.75, 0.13],
  ] as const) {
    const c = new THREE.Mesh(
      new THREE.SphereGeometry(s, 6, 5, 0, Math.PI * 2, 0, Math.PI * 0.55),
      clodMat
    );
    c.position.set(ox, 0.02, oz);
    c.castShadow = true;
    g.add(c);
  }

  // Bubble greeble — small rounded pebbles for game-asset surface read
  const greebleMats = [
    clodMat,
    new THREE.MeshStandardMaterial({
      color: 0x5c4634,
      roughness: 1,
      flatShading: true,
    }),
    new THREE.MeshStandardMaterial({
      color: 0x3a2c20,
      roughness: 0.98,
      flatShading: true,
    }),
  ];
  const greebleSpecs: [number, number, number, number][] = [
    // x, z, radius, yLift
    [0.18, 0.12, 0.09, 0.18],
    [-0.22, 0.28, 0.07, 0.16],
    [0.32, -0.15, 0.08, 0.14],
    [-0.15, -0.35, 0.1, 0.2],
    [0.08, 0.55, 0.07, 0.15],
    [-0.35, -0.05, 0.06, 0.12],
    [0.25, 0.7, 0.08, 0.14],
    [-0.2, -0.65, 0.09, 0.13],
    [0.05, -0.1, 0.11, 0.22],
    [0.4, 0.2, 0.055, 0.11],
    [-0.38, 0.45, 0.065, 0.12],
    [0.12, -0.85, 0.07, 0.1],
    [-0.08, 0.9, 0.06, 0.1],
    [0.3, -0.45, 0.075, 0.13],
    [-0.28, 0.05, 0.05, 0.17],
  ];
  for (let i = 0; i < greebleSpecs.length; i++) {
    const [ox, oz, s, y] = greebleSpecs[i]!;
    const bubble = new THREE.Mesh(
      new THREE.SphereGeometry(s, 7, 6),
      greebleMats[i % greebleMats.length]!
    );
    bubble.position.set(ox, y * 0.55, oz);
    bubble.scale.set(
      0.9 + (i % 3) * 0.08,
      0.55 + (i % 2) * 0.12,
      0.9 + ((i + 1) % 3) * 0.06
    );
    bubble.castShadow = true;
    bubble.name = `dirt-greeble-${i}`;
    g.add(bubble);
  }

  return g;
}

interface FlyingClod {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
}

export interface MinionSpawnPresence {
  stone: THREE.Object3D;
  mound: THREE.Object3D;
  stonePos: THREE.Vector3;
  spawnPos: THREE.Vector3;
  buriedY: number;
  faceYaw: number;
  ariseFacing: number;
  parent: THREE.Object3D;
  clods: FlyingClod[];
  clodCd: number;
  ariseActive: boolean;
  ariseDur: number;
  /** Optional hard stone dispose (AbilityRuntime — prop meshes). */
  disposeStone?: (stone: THREE.Object3D) => void;
}

function stripFromScene(obj: THREE.Object3D): void {
  // Always detach — never require parent === expected root
  obj.removeFromParent();
}

function disposeMeshTree(obj: THREE.Object3D, disposeMats: boolean): void {
  stripFromScene(obj);
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.geometry?.dispose();
    if (!disposeMats) return;
    const mat = m.material;
    if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
    else (mat as THREE.Material | undefined)?.dispose?.();
  });
}

export function disposeDirtMound(
  mound: THREE.Object3D,
  _parent: THREE.Object3D
): void {
  disposeMeshTree(mound, true);
}

function clearClods(presence: MinionSpawnPresence): void {
  for (const c of presence.clods) {
    disposeMeshTree(c.mesh, true);
  }
  presence.clods.length = 0;
}

/**
 * Always remove stone+mound+clods from the scene.
 * Prop stones: use disposeStone hook (rt.dispose) without double-freeing cache mats
 * if the runtime path already handles it — we still force removeFromParent first.
 */
export function disposeMinionSpawnPresence(
  presence: MinionSpawnPresence | null | undefined,
  _parent?: THREE.Object3D
): void {
  if (!presence) return;
  clearClods(presence);
  if (presence.mound) {
    disposeMeshTree(presence.mound, true);
    (presence as { mound: THREE.Object3D | null }).mound = null as unknown as THREE.Object3D;
  }
  if (presence.stone) {
    const stone = presence.stone;
    if (presence.disposeStone) {
      // Spell prop path: detach only (mats shared with prop cache)
      try {
        presence.disposeStone(stone);
      } catch {
        stripFromScene(stone);
      }
      stripFromScene(stone);
    } else {
      // Procedural card stones — free geos+mats
      disposeMeshTree(stone, true);
    }
  }
}

function spawnClod(presence: MinionSpawnPresence, power: number): void {
  const origin = presence.spawnPos;
  const f = forwardFromYaw(presence.faceYaw);
  const along = (Math.random() - 0.45) * 1.2;
  const side = (Math.random() - 0.5) * 0.7;
  const px = origin.x + f.x * along + -f.z * side;
  const pz = origin.z + f.z * along + f.x * side;
  const py = origin.y + 0.35 + Math.random() * 0.35;

  const s = 0.07 + Math.random() * 0.12;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(s, 5, 4),
    new THREE.MeshStandardMaterial({
      color: Math.random() > 0.5 ? 0x5c4634 : 0x3e2e20,
      roughness: 1,
      flatShading: true,
    })
  );
  mesh.position.set(px, py, pz);
  presence.parent.add(mesh);

  const up = 2.0 + Math.random() * 2.6 * power;
  const out = 1.0 + Math.random() * 1.8 * power;
  const ang = Math.random() * Math.PI * 2;
  const life = 0.45 + Math.random() * 0.55;
  presence.clods.push({
    mesh,
    vx: Math.cos(ang) * out + f.x * (Math.random() - 0.3),
    vy: up,
    vz: Math.sin(ang) * out + f.z * (Math.random() - 0.3),
    life,
    maxLife: life,
  });
}

export function beginAriseDirt(
  presence: MinionSpawnPresence,
  ariseDur = 0.85
): void {
  presence.ariseActive = true;
  presence.ariseDur = Math.max(0.35, ariseDur);
  presence.clodCd = 0;
  for (let i = 0; i < 12; i++) spawnClod(presence, 1.2);
}

export function tickMinionSpawnPresence(
  presence: MinionSpawnPresence,
  dt: number
): void {
  if (presence.ariseActive) {
    presence.clodCd -= dt;
    if (presence.clodCd <= 0) {
      presence.clodCd = 0.05 + Math.random() * 0.07;
      const n = 1 + ((Math.random() * 2) | 0);
      for (let i = 0; i < n; i++) spawnClod(presence, 0.8);
    }
  }

  const g = 9.5;
  const still: FlyingClod[] = [];
  for (const c of presence.clods) {
    c.life -= dt;
    c.vy -= g * dt;
    c.mesh.position.x += c.vx * dt;
    c.mesh.position.y += c.vy * dt;
    c.mesh.position.z += c.vz * dt;
    c.mesh.rotation.x += dt * 6;
    c.mesh.rotation.z += dt * 4;
    const t = Math.max(0, c.life / c.maxLife);
    c.mesh.scale.setScalar(0.35 + t * 0.65);
    if (c.life > 0 && c.mesh.position.y > presence.spawnPos.y - 0.2) {
      still.push(c);
    } else {
      disposeMeshTree(c.mesh, true);
    }
  }
  presence.clods = still;
}

export function plantMinionSpawnPresence(
  parent: THREE.Object3D,
  stonePos: THREE.Vector3,
  faceYaw: number,
  opts?: {
    stoneColor?: number;
    disposeStone?: (stone: THREE.Object3D) => void;
  }
): MinionSpawnPresence {
  const stone = makeTombstone(opts?.stoneColor ?? 0x5a4a62);
  stone.position.copy(stonePos);
  stone.rotation.y = faceYaw;
  parent.add(stone);

  const front = frontOfPlant(stonePos.x, stonePos.z, faceYaw);
  const floorY = stonePos.y;
  const spawnPos = new THREE.Vector3(front.x, floorY, front.z);

  const mound = makeDirtMound(0x6b5344, faceYaw);
  mound.position.set(spawnPos.x, floorY, spawnPos.z);
  parent.add(mound);

  return {
    stone,
    mound,
    stonePos: stonePos.clone(),
    spawnPos,
    buriedY: floorY - MOUND_BURY_DEPTH,
    faceYaw,
    ariseFacing: faceYaw,
    parent,
    clods: [],
    clodCd: 0,
    ariseActive: false,
    ariseDur: 0.85,
    disposeStone: opts?.disposeStone,
  };
}
