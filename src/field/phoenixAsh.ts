/**
 * Phoenix death residue — oblong tapered ash mound + subtle coals / embers / smoke.
 * Geometry is one lathed heap that comes to a soft point (no bolt-on cone).
 */
import * as THREE from 'three';
import { loadVfxTexture, VFX_PARTICLES } from './vfxAssets';

const EMBER_N = 20;
const SMOKE_N = 3;
const ASH_GREY = 0xc8c4be;

/**
 * Prone-body footprint: lathe profile is unit-ish, then scale oblong.
 * ~1.7m long × ~0.7m wide × ~0.45m tall.
 */
const HEAP_SX = 0.72;
const HEAP_SY = 0.9;
const HEAP_SZ = 1.55;

function makeTaperedAshGeo(): THREE.LatheGeometry {
  // Profile: wide base → soft shoulders → little point (Y up)
  // Vector2(x = radius, y = height)
  const pts = [
    new THREE.Vector2(0.52, 0.0),
    new THREE.Vector2(0.5, 0.04),
    new THREE.Vector2(0.46, 0.1),
    new THREE.Vector2(0.38, 0.18),
    new THREE.Vector2(0.28, 0.26),
    new THREE.Vector2(0.18, 0.33),
    new THREE.Vector2(0.1, 0.39),
    new THREE.Vector2(0.045, 0.44),
    new THREE.Vector2(0.015, 0.48),
    new THREE.Vector2(0.0, 0.5),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Oblong tapered ash pile.
 * @param facing — corpse yaw; long axis aligns with body.
 */
export function buildAshPile(
  pos: THREE.Vector3,
  facing = 0
): THREE.Group {
  const root = new THREE.Group();
  root.name = 'ash-pile';
  root.position.copy(pos);
  root.rotation.y = facing;
  root.userData.ashPile = true;
  root.userData.ashFacing = facing;

  const mat = new THREE.MeshStandardMaterial({
    color: ASH_GREY,
    roughness: 0.96,
    metalness: 0.02,
    emissive: 0x1a1008,
    emissiveIntensity: 0.08,
  });

  const heap = new THREE.Mesh(makeTaperedAshGeo(), mat);
  heap.scale.set(HEAP_SX, HEAP_SY, HEAP_SZ);
  heap.position.y = 0.0;
  heap.castShadow = true;
  heap.receiveShadow = true;
  heap.name = 'ash-heap';
  root.add(heap);

  // Soft ground contact (same mat once textured)
  const collar = new THREE.Mesh(
    new THREE.CircleGeometry(0.55, 20),
    new THREE.MeshStandardMaterial({
      color: 0x6a6a6a,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
    })
  );
  collar.scale.set(HEAP_SX * 1.05, 1, HEAP_SZ * 0.72);
  collar.rotation.x = -Math.PI / 2;
  collar.position.y = 0.01;
  collar.receiveShadow = true;
  collar.name = 'ash-collar';
  root.add(collar);

  void loadVfxTexture(VFX_PARTICLES.ash_static).then((tex) => {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2.2, 2.2);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    mat.map = tex;
    mat.needsUpdate = true;
    const cMat = collar.material as THREE.MeshStandardMaterial;
    cMat.map = tex;
    cMat.needsUpdate = true;
  });

  // Small dark cinders nestled on the slope — not yellow lightbulbs
  const coalGeo = new THREE.SphereGeometry(1, 7, 5);
  for (let i = 0; i < 7; i++) {
    const t = i / 6;
    const ang = t * Math.PI * 2 + 0.4;
    const rr = 0.14 + (i % 3) * 0.05;
    const coal = new THREE.Mesh(
      coalGeo,
      new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0x3a2a22 : 0x2a1a14,
        roughness: 0.7,
        metalness: 0.05,
        emissive: 0x441808,
        emissiveIntensity: 0.35 + (i % 3) * 0.1,
      })
    );
    coal.scale.setScalar(0.04 + (i % 3) * 0.012);
    // On lathe surface roughly mid-height of scaled mound
    coal.position.set(
      Math.cos(ang) * rr * HEAP_SX,
      0.12 + Math.random() * 0.12,
      Math.sin(ang) * rr * HEAP_SZ * 0.55
    );
    coal.name = 'ash-coal';
    coal.userData.pulsePhase = i * 0.7;
    coal.userData.baseScale = coal.scale.x;
    root.add(coal);
  }

  // Rising ember flecks
  const posArr = new Float32Array(EMBER_N * 3);
  const ages = new Float32Array(EMBER_N);
  for (let i = 0; i < EMBER_N; i++) {
    ages[i] = i / EMBER_N;
    seedEmber(posArr, i, ages[i]!);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
  const pts = new THREE.Points(
    geo,
    new THREE.PointsMaterial({
      color: 0xff7722,
      size: 0.16,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      sizeAttenuation: true,
    })
  );
  pts.name = 'ash-embers';
  pts.userData.ages = ages;
  pts.frustumCulled = false;
  root.add(pts);

  void loadVfxTexture(VFX_PARTICLES.ember).then((tex) => {
    const matPts = pts.material as THREE.PointsMaterial;
    matPts.map = tex;
    matPts.needsUpdate = true;
  });

  // Sparse soft smoke
  const smokes: {
    sprite: THREE.Sprite;
    mat: THREE.SpriteMaterial;
    phase: number;
    age: number;
    maxLife: number;
    bx: number;
    bz: number;
  }[] = [];
  for (let i = 0; i < SMOKE_N; i++) {
    const sMat = new THREE.SpriteMaterial({
      map: null,
      color: 0x8a7a70,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.NormalBlending,
      sizeAttenuation: true,
    });
    const sprite = new THREE.Sprite(sMat);
    sprite.name = 'ash-smoke';
    sprite.center.set(0.5, 0.2);
    sprite.frustumCulled = false;
    sprite.renderOrder = 2;
    sprite.visible = false;
    const bx = (Math.random() - 0.5) * 0.35;
    const bz = (Math.random() - 0.5) * 0.7;
    sprite.position.set(bx, 0.2, bz);
    sprite.scale.set(0.5, 0.6, 1);
    root.add(sprite);
    smokes.push({
      sprite,
      mat: sMat,
      phase: Math.random() * Math.PI * 2,
      age: Math.random() * 0.8,
      maxLife: 1.6 + Math.random() * 0.9,
      bx,
      bz,
    });
  }
  root.userData.ashSmokes = smokes;
  void loadVfxTexture(VFX_PARTICLES.smoke_puff).then((tex) => {
    for (const s of smokes) {
      s.mat.map = tex;
      s.mat.needsUpdate = true;
      s.sprite.visible = true;
    }
  });

  root.userData.ashClods = [] as AshClod[];
  root.userData.ashClodCd = 0;
  root.userData.ashClodActive = false;

  return root;
}

type AshClod = {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
};

function seedEmber(pos: Float32Array, i: number, age: number): void {
  pos[i * 3] = (Math.random() - 0.5) * 0.5;
  pos[i * 3 + 1] = 0.18 + age * 0.55;
  pos[i * 3 + 2] = (Math.random() - 0.5) * 1.1;
}

function spawnAshClod(root: THREE.Group, power: number): void {
  const clods = root.userData.ashClods as AshClod[];
  if (!clods) return;
  const s = 0.07 + Math.random() * 0.12;
  const mesh = new THREE.Mesh(
    new THREE.SphereGeometry(s, 5, 4),
    new THREE.MeshStandardMaterial({
      color: Math.random() > 0.45 ? 0x9a9a9a : 0x6a6a6a,
      roughness: 1,
      flatShading: true,
      emissive: 0x1a1008,
      emissiveIntensity: 0.1,
    })
  );
  mesh.position.set(
    (Math.random() - 0.5) * 0.55,
    0.15 + Math.random() * 0.12,
    (Math.random() - 0.5) * 1.1
  );
  root.add(mesh);
  const ang = Math.random() * Math.PI * 2;
  const out = 0.9 + Math.random() * 1.8 * power;
  const life = 0.4 + Math.random() * 0.55;
  clods.push({
    mesh,
    vx: Math.cos(ang) * out,
    vy: 1.8 + Math.random() * 2.5 * power,
    vz: Math.sin(ang) * out,
    life,
    maxLife: life,
  });
}

export function beginAshAriseClods(ashRoot: THREE.Object3D, burst = 10): void {
  if (!ashRoot.userData.ashPile) return;
  ashRoot.userData.ashClodActive = true;
  ashRoot.userData.ashClodCd = 0;
  const g = ashRoot as THREE.Group;
  for (let i = 0; i < burst; i++) spawnAshClod(g, 1.15);
}

export function tickAshPile(mesh: THREE.Object3D, dt: number, t: number): void {
  if (!mesh.userData.ashPile) return;
  const g = mesh as THREE.Group;

  for (const c of mesh.children) {
    if (c.name === 'ash-coal' && (c as THREE.Mesh).isMesh) {
      const phase = (c.userData.pulsePhase as number) ?? 0;
      const base = (c.userData.baseScale as number) ?? 0.05;
      const mat = (c as THREE.Mesh).material as THREE.MeshStandardMaterial;
      if (mat && 'emissiveIntensity' in mat) {
        mat.emissiveIntensity = 0.25 + Math.sin(t * 7 + phase) * 0.15;
      }
      c.scale.setScalar(base * (0.92 + Math.sin(t * 5 + phase) * 0.1));
    }
    if (c.name === 'ash-embers' && (c as THREE.Points).isPoints) {
      const pts = c as THREE.Points;
      const attr = pts.geometry.getAttribute(
        'position'
      ) as THREE.BufferAttribute;
      const ages = pts.userData.ages as Float32Array;
      const arr = attr.array as Float32Array;
      for (let i = 0; i < EMBER_N; i++) {
        ages[i]! += dt * (0.55 + (i % 3) * 0.12);
        if (ages[i]! >= 1) {
          ages[i] = 0;
          seedEmber(arr, i, 0);
        } else {
          arr[i * 3 + 1]! += dt * 0.5;
          arr[i * 3]! += Math.sin(t * 3 + i) * dt * 0.05;
        }
      }
      attr.needsUpdate = true;
      const mat = pts.material as THREE.PointsMaterial;
      mat.opacity = 0.75 + Math.sin(t * 5) * 0.12;
      mat.size = 0.14 + Math.sin(t * 7) * 0.03;
    }
  }

  const smokes = mesh.userData.ashSmokes as
    | {
        sprite: THREE.Sprite;
        mat: THREE.SpriteMaterial;
        phase: number;
        age: number;
        maxLife: number;
        bx: number;
        bz: number;
      }[]
    | undefined;
  if (smokes) {
    for (const s of smokes) {
      s.age += dt;
      if (s.age >= s.maxLife) {
        s.age = 0;
        s.bx = (Math.random() - 0.5) * 0.4;
        s.bz = (Math.random() - 0.5) * 0.8;
        s.maxLife = 1.4 + Math.random() * 0.9;
      }
      if (!s.mat.map) {
        s.mat.opacity = 0;
        continue;
      }
      const u = s.age / s.maxLife;
      const ph = s.phase + t * 3.2;
      s.sprite.position.set(
        s.bx + Math.sin(ph) * 0.05,
        0.2 + u * 0.75,
        s.bz + Math.cos(ph * 0.8) * 0.04
      );
      const sc = 0.45 + u * 0.4;
      s.sprite.scale.set(sc * 1.1, sc * 1.25, 1);
      const env = u < 0.25 ? u / 0.25 : u > 0.6 ? (1 - u) / 0.4 : 1;
      s.mat.opacity = 0.26 * Math.max(0, env);
      s.sprite.material.rotation = Math.sin(ph * 0.5) * 0.12;
    }
  }

  if (mesh.userData.ashClodActive) {
    let cd = (mesh.userData.ashClodCd as number) ?? 0;
    cd -= dt;
    if (cd <= 0) {
      cd = 0.05 + Math.random() * 0.07;
      spawnAshClod(g, 0.95);
      if (Math.random() < 0.45) spawnAshClod(g, 0.7);
    }
    mesh.userData.ashClodCd = cd;
  }

  const clods = mesh.userData.ashClods as AshClod[] | undefined;
  if (clods?.length) {
    const still: AshClod[] = [];
    for (const c of clods) {
      c.life -= dt;
      if (c.life <= 0) {
        c.mesh.removeFromParent();
        c.mesh.geometry.dispose();
        (c.mesh.material as THREE.Material).dispose();
        continue;
      }
      c.vy -= 9.5 * dt;
      c.mesh.position.x += c.vx * dt;
      c.mesh.position.y += c.vy * dt;
      c.mesh.position.z += c.vz * dt;
      c.mesh.rotation.x += dt * 4;
      c.mesh.rotation.z += dt * 3;
      const u = c.life / c.maxLife;
      c.mesh.scale.setScalar(0.6 + u * 0.6);
      still.push(c);
    }
    mesh.userData.ashClods = still;
  }
}

export function stopAshAriseClods(ashRoot: THREE.Object3D): void {
  ashRoot.userData.ashClodActive = false;
}
