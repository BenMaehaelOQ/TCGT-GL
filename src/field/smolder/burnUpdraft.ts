/**
 * Fire-risen body cloak — fal flame flipbook + stack.
 *
 * - Torso-biased anchors (not swinging arms)
 * - Shorter/wider tongues
 * - Travel-speed wind lean (flicker fan backward)
 * - Life cycle + underlay + flecks + smoke
 */
import * as THREE from 'three';
import {
  type MeshShell,
  shellNormal,
  shellPoint,
} from '../shock/shockMeshShell';
import { CAP_CY, CAP_HALF, CAP_R, SKIN } from '../shock/bodySurfaceCrackle';
import {
  FLAME_LOOP_FPS,
  FLAME_LOOP_FRAMES,
  loadFlameLoopTextures,
  loadVfxTexture,
  VFX_PARTICLES,
} from '../vfxAssets';

/** Dense cloak — less sparse / less whispy. */
const TONGUE_N = 14;
const SMOKE_N = 5;
const FLECK_N = 16;
const LIFT = 0.045;

const LIFE_MIN = 0.55;
const LIFE_MAX = 1.05;
const CLIMB = 0.1;

/** Torso band in feet-origin local Y (skip extremities / flailing limbs). */
const TORSO_Y_MIN = 0.55;
const TORSO_Y_MAX = 1.35;
const TORSO_R_MAX = 0.38;

const WIND_LEAN_MAX = 0.55;
const WIND_SPEED_REF = 2.8;

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();

export type BurnWind = {
  /** World XZ velocity */
  vx?: number;
  vz?: number;
  speed?: number;
  facing?: number;
};

type Tongue = {
  under: THREE.Sprite;
  core: THREE.Sprite;
  coreMat: THREE.SpriteMaterial;
  underMat: THREE.SpriteMaterial;
  phase: number;
  age: number;
  maxLife: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseW: number;
  baseH: number;
  rotBase: number;
  frameOff: number;
  hot: boolean;
};

type SmokePuff = {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  phase: number;
  age: number;
  maxLife: number;
  baseX: number;
  baseY: number;
  baseZ: number;
  baseS: number;
};

type Fleck = {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  age: number;
  maxLife: number;
  x: number;
  y: number;
  z: number;
  vy: number;
  vx: number;
  vz: number;
  size: number;
};

function getShell(mesh: THREE.Object3D): MeshShell | null {
  return (
    (mesh.userData.shockMeshShell as MeshShell | null | undefined) ??
    (mesh.userData.burnMeshShell as MeshShell | null | undefined) ??
    null
  );
}

function isTorsoLocal(x: number, y: number, z: number): boolean {
  if (y < TORSO_Y_MIN || y > TORSO_Y_MAX) return false;
  const r = Math.hypot(x, z);
  return r <= TORSO_R_MAX;
}

/** Prefer torso shell samples so arm swings don't yank flame angles. */
function sampleAnchor(
  mesh: THREE.Object3D,
  outP: THREE.Vector3,
  outN: THREE.Vector3
): void {
  const shell = getShell(mesh);
  if (shell && shell.nPts > 0) {
    let picked = -1;
    for (let tries = 0; tries < 24; tries++) {
      const i = (Math.random() * shell.nPts) | 0;
      const x = shell.p[i * 3]!;
      const y = shell.p[i * 3 + 1]!;
      const z = shell.p[i * 3 + 2]!;
      if (isTorsoLocal(x, y, z)) {
        picked = i;
        break;
      }
    }
    if (picked < 0) {
      // Fallback: nearest mid-torso height samples by random mid band
      let best = 0;
      let bestScore = Infinity;
      for (let k = 0; k < 12; k++) {
        const i = (Math.random() * shell.nPts) | 0;
        const y = shell.p[i * 3 + 1]!;
        const r = Math.hypot(shell.p[i * 3]!, shell.p[i * 3 + 2]!);
        const score = Math.abs(y - 0.95) + r * 0.5;
        if (score < bestScore) {
          bestScore = score;
          best = i;
        }
      }
      picked = best;
    }
    shellPoint(shell, picked, outP);
    shellNormal(shell, picked, outN);
    // Flatten normal to horizontal — flames stand up, not tilt with surface
    outN.y = 0;
    if (outN.lengthSq() < 1e-6) outN.set(outP.x, 0, outP.z);
    if (outN.lengthSq() < 1e-6) outN.set(1, 0, 0);
    else outN.normalize();
    return;
  }

  // Capsule torso band only
  const ly =
    (TORSO_Y_MIN + Math.random() * (TORSO_Y_MAX - TORSO_Y_MIN) - CAP_CY);
  const clamped = Math.max(-CAP_HALF * 0.7, Math.min(CAP_HALF * 0.75, ly));
  const a = Math.random() * Math.PI * 2;
  const rr = CAP_R * (0.75 + Math.random() * 0.25);
  outP.set(
    Math.cos(a) * (rr + SKIN),
    CAP_CY + clamped,
    Math.sin(a) * (rr + SKIN)
  );
  outN.set(Math.cos(a), 0, Math.sin(a)).normalize();
}

function makeSpriteMat(
  map: THREE.Texture | null,
  color: number,
  opacity: number,
  additive: boolean
): THREE.SpriteMaterial {
  return new THREE.SpriteMaterial({
    map,
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    sizeAttenuation: true,
  });
}

function lifeEnvelope(u: number): number {
  if (u < 0.15) return u / 0.15;
  if (u > 0.72) return Math.max(0, (1 - u) / 0.28);
  return 1;
}

function placeTongue(t: Tongue, mesh: THREE.Object3D): void {
  sampleAnchor(mesh, _p, _n);
  _p.addScaledVector(_n, LIFT);
  t.baseX = _p.x;
  t.baseY = _p.y;
  t.baseZ = _p.z;
  t.age = 0;
  t.maxLife = LIFE_MIN + Math.random() * (LIFE_MAX - LIFE_MIN);
  t.phase = Math.random() * Math.PI * 2;
  t.rotBase = (Math.random() - 0.5) * 0.12;
  t.frameOff = Math.random() * FLAME_LOOP_FRAMES.length;
  t.hot = Math.random() < 0.4;
  // Thick body flame — chunky teardrop, not whispy needle
  t.baseW = 0.48 + Math.random() * 0.22;
  t.baseH = 0.38 + Math.random() * 0.18;
  t.under.visible = true;
  t.core.visible = true;
  t.core.position.set(t.baseX, t.baseY, t.baseZ);
  t.under.position.set(t.baseX, t.baseY - 0.012, t.baseZ);
  t.core.scale.set(t.baseW, t.baseH, 1);
  t.under.scale.set(t.baseW * 1.7, t.baseH * 1.05, 1);
}

function placeSmoke(s: SmokePuff, mesh: THREE.Object3D): void {
  sampleAnchor(mesh, _p, _n);
  _p.addScaledVector(_n, LIFT * 1.1);
  s.baseX = _p.x;
  s.baseY = _p.y + 0.04;
  s.baseZ = _p.z;
  s.age = 0;
  s.maxLife = 0.85 + Math.random() * 0.7;
  s.phase = Math.random() * Math.PI * 2;
  s.baseS = 0.32 + Math.random() * 0.22;
  s.sprite.visible = true;
}

function spawnFleck(f: Fleck, mesh: THREE.Object3D): void {
  sampleAnchor(mesh, _p, _n);
  _p.addScaledVector(_n, LIFT * 0.5);
  f.x = _p.x;
  f.y = _p.y;
  f.z = _p.z;
  f.age = 0;
  f.maxLife = 0.35 + Math.random() * 0.45;
  f.vy = 0.5 + Math.random() * 0.65;
  f.vx = (Math.random() - 0.5) * 0.18;
  f.vz = (Math.random() - 0.5) * 0.18;
  f.size = 0.055 + Math.random() * 0.05;
  f.sprite.visible = true;
  f.sprite.position.set(f.x, f.y, f.z);
}

/**
 * Screen-space lean from travel. Sprite.rotation is about view axis —
 * approximate "blown back" with signed lean + position drag opposite velocity.
 * Mesh is feet-origin; velocity is world XZ — convert using facing for local drag.
 */
function windFromMotion(
  mesh: THREE.Object3D,
  wind?: BurnWind
): { lean: number; dragX: number; dragZ: number } {
  const speed = wind?.speed ?? 0;
  if (speed < 0.12) return { lean: 0, dragX: 0, dragZ: 0 };
  const amt = Math.min(1, speed / WIND_SPEED_REF);

  // World velocity → approximate local XZ under root yaw
  const facing = wind?.facing ?? mesh.rotation.y;
  const cos = Math.cos(-facing);
  const sin = Math.sin(-facing);
  const wvx = wind?.vx ?? 0;
  const wvz = wind?.vz ?? 0;
  const lx = wvx * cos - wvz * sin;
  const lz = wvx * sin + wvz * cos;
  const len = Math.hypot(lx, lz) || 1;
  // Drag opposite travel (flames trail behind)
  const dragX = (-lx / len) * amt * 0.07;
  const dragZ = (-lz / len) * amt * 0.07;
  // Lean: prefer side component for visible fan in view
  const lean = (-lx / len) * amt * WIND_LEAN_MAX;
  return { lean, dragX, dragZ };
}

export function initBurnUpdraft(fx: THREE.Group, mesh: THREE.Object3D): void {
  const tongues: Tongue[] = [];
  const smokes: SmokePuff[] = [];
  const flecks: Fleck[] = [];
  mesh.userData.burnTongues = tongues;
  mesh.userData.burnSmokes = smokes;
  mesh.userData.burnFlecks = flecks;
  mesh.userData.burnFlameMaps = null as THREE.Texture[] | null;
  mesh.userData.burnHeatMap = null as THREE.Texture | null;
  mesh.userData.burnMats = [] as THREE.Material[];

  for (let i = 0; i < TONGUE_N; i++) {
    const underMat = makeSpriteMat(null, 0xff8844, 0.35, true);
    const coreMat = makeSpriteMat(null, 0xffffff, 0.85, true);
    mesh.userData.burnMats.push(underMat, coreMat);

    const under = new THREE.Sprite(underMat);
    under.name = 'burn-under';
    under.center.set(0.5, 0.25);
    under.renderOrder = 1;
    under.frustumCulled = false;
    under.visible = false;
    fx.add(under);

    const core = new THREE.Sprite(coreMat);
    core.name = 'burn-sheet';
    core.center.set(0.5, 0.18);
    core.renderOrder = 3;
    core.frustumCulled = false;
    core.visible = false;
    fx.add(core);

    const tongue: Tongue = {
      under,
      core,
      coreMat,
      underMat,
      phase: 0,
      age: 0,
      maxLife: 1,
      baseX: 0,
      baseY: 0,
      baseZ: 0,
      baseW: 0.4,
      baseH: 0.35,
      rotBase: 0,
      frameOff: 0,
      hot: false,
    };
    placeTongue(tongue, mesh);
    tongue.age = Math.random() * tongue.maxLife * 0.65;
    tongues.push(tongue);
  }

  for (let i = 0; i < SMOKE_N; i++) {
    const mat = makeSpriteMat(null, 0x5a4a42, 0.32, false);
    mesh.userData.burnMats.push(mat);
    const sprite = new THREE.Sprite(mat);
    sprite.name = 'burn-sheet-smoke';
    sprite.center.set(0.5, 0.3);
    sprite.renderOrder = 0;
    sprite.frustumCulled = false;
    sprite.visible = false;
    fx.add(sprite);
    const s: SmokePuff = {
      sprite,
      mat,
      phase: 0,
      age: 0,
      maxLife: 1,
      baseX: 0,
      baseY: 0,
      baseZ: 0,
      baseS: 0.4,
    };
    placeSmoke(s, mesh);
    s.age = Math.random() * s.maxLife * 0.6;
    smokes.push(s);
  }

  for (let i = 0; i < FLECK_N; i++) {
    const mat = makeSpriteMat(null, 0xffcc66, 0.9, true);
    mesh.userData.burnMats.push(mat);
    const sprite = new THREE.Sprite(mat);
    sprite.name = 'burn-fleck';
    sprite.renderOrder = 4;
    sprite.frustumCulled = false;
    sprite.visible = false;
    sprite.scale.setScalar(0.05);
    fx.add(sprite);
    flecks.push({
      sprite,
      mat,
      age: 1,
      maxLife: 1,
      x: 0,
      y: 0,
      z: 0,
      vy: 0.5,
      vx: 0,
      vz: 0,
      size: 0.07,
    });
  }

  void Promise.all([
    loadFlameLoopTextures(),
    loadVfxTexture(VFX_PARTICLES.heat_glow),
    loadVfxTexture(VFX_PARTICLES.smoke_puff),
    loadVfxTexture(VFX_PARTICLES.ember),
  ]).then(([flameMaps, heatMap, smokeMap, emberMap]) => {
    mesh.userData.burnFlameMaps = flameMaps;
    mesh.userData.burnHeatMap = heatMap;
    for (const t of tongues) {
      t.underMat.map = heatMap;
      t.underMat.needsUpdate = true;
      t.coreMat.map = flameMaps[0] ?? null;
      t.coreMat.needsUpdate = true;
    }
    for (const s of smokes) {
      s.mat.map = smokeMap;
      s.mat.needsUpdate = true;
    }
    for (const f of flecks) {
      f.mat.map = emberMap;
      f.mat.needsUpdate = true;
    }
  });

  mesh.userData.burnFleckSpawn = 0;
  mesh.userData.burnWindSmoothed = 0;
}

export function tickBurnUpdraft(
  mesh: THREE.Object3D,
  dt: number,
  t: number,
  wind?: BurnWind
): void {
  const tongues = mesh.userData.burnTongues as Tongue[] | undefined;
  const smokes = mesh.userData.burnSmokes as SmokePuff[] | undefined;
  const flecks = mesh.userData.burnFlecks as Fleck[] | undefined;
  if (!tongues?.length) return;

  const flameMaps = mesh.userData.burnFlameMaps as THREE.Texture[] | null;
  const { lean, dragX, dragZ } = windFromMotion(mesh, wind);
  // Smooth lean so it fans, doesn't snap
  let smooth = (mesh.userData.burnWindSmoothed as number) ?? 0;
  smooth += (lean - smooth) * Math.min(1, dt * 8);
  mesh.userData.burnWindSmoothed = smooth;

  for (const tongue of tongues) {
    tongue.age += dt;
    if (tongue.age >= tongue.maxLife) {
      placeTongue(tongue, mesh);
    }
    const u = tongue.age / tongue.maxLife;
    const env = lifeEnvelope(u);
    const ph = tongue.phase + t * (tongue.hot ? 10 : 7.5);

    const climb = u * CLIMB;
    const bob = Math.sin(ph * 0.8) * 0.018;
    const flick = Math.sin(ph * 2.1) * 0.08 * Math.abs(smooth);
    const y = tongue.baseY + climb + bob;
    const x = tongue.baseX + dragX + Math.sin(ph * 0.55) * 0.01;
    const z = tongue.baseZ + dragZ + Math.cos(ph * 0.5) * 0.01;

    const breath = 1 + Math.sin(ph) * 0.1;
    const squash = 1 - Math.sin(ph * 1.3) * 0.07 * env;
    // Wind stretches tongues along lean
    const windStretch = 1 + Math.abs(smooth) * 0.25;
    const w = tongue.baseW * squash * (0.75 + env * 0.4) * (1 + Math.abs(smooth) * 0.08);
    const h = tongue.baseH * breath * (0.65 + env * 0.5) * windStretch;

    // Flicker fan: base lean + high-freq flutter
    const rot = tongue.rotBase + smooth + flick + Math.sin(ph * 0.9) * 0.1;

    if (tongue.hot) {
      tongue.coreMat.color.setHex(0xfff6d0);
    } else {
      const c = 0.5 + 0.5 * Math.sin(ph * 0.4);
      tongue.coreMat.color.setRGB(1, 0.55 + c * 0.35, 0.2 + c * 0.15);
    }
    tongue.coreMat.opacity = (tongue.hot ? 0.95 : 0.88) * env;
    tongue.underMat.opacity = 0.42 * env * (0.8 + Math.sin(ph * 1.1) * 0.2);
    tongue.underMat.color.setHex(0xff7722);

    if (flameMaps && flameMaps.length) {
      const fi =
        (Math.floor(tongue.frameOff + tongue.age * FLAME_LOOP_FPS) %
          flameMaps.length +
          flameMaps.length) %
        flameMaps.length;
      const map = flameMaps[fi]!;
      if (tongue.coreMat.map !== map) {
        tongue.coreMat.map = map;
        tongue.coreMat.needsUpdate = true;
      }
    }

    tongue.core.position.set(x, y, z);
    tongue.core.scale.set(w, h, 1);
    tongue.core.material.rotation = rot;

    tongue.under.position.set(x, y - 0.012, z);
    tongue.under.scale.set(w * 1.75, h * 1.05, 1);
    tongue.under.material.rotation = rot * 0.55;
  }

  if (smokes) {
    for (const s of smokes) {
      s.age += dt;
      if (s.age >= s.maxLife) placeSmoke(s, mesh);
      const u = s.age / s.maxLife;
      const env = lifeEnvelope(u);
      const ph = s.phase + t * 4.2;
      const rise = u * 0.22;
      s.sprite.position.set(
        s.baseX + dragX * 1.2 + Math.sin(ph) * 0.04,
        s.baseY + rise,
        s.baseZ + dragZ * 1.2 + Math.cos(ph * 0.8) * 0.04
      );
      const sc = s.baseS * (0.8 + u * 0.7) * (0.9 + Math.sin(ph) * 0.08);
      s.sprite.scale.set(sc * 1.15, sc, 1);
      s.mat.opacity = 0.28 * env;
      s.sprite.material.rotation = smooth * 0.4 + Math.sin(ph * 0.6) * 0.15;
    }
  }

  if (flecks) {
    let spawnCd = (mesh.userData.burnFleckSpawn as number) ?? 0;
    spawnCd -= dt;
    if (spawnCd <= 0) {
      spawnCd = 0.06 + Math.random() * 0.08;
      for (const f of flecks) {
        if (f.age >= f.maxLife) {
          spawnFleck(f, mesh);
          // Flecks inherit a bit of wind velocity
          f.vx += dragX * 4;
          f.vz += dragZ * 4;
          break;
        }
      }
    }
    mesh.userData.burnFleckSpawn = spawnCd;

    for (const f of flecks) {
      if (f.age >= f.maxLife) {
        f.sprite.visible = false;
        continue;
      }
      f.age += dt;
      const u = f.age / f.maxLife;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.z += f.vz * dt;
      f.sprite.position.set(f.x, f.y, f.z);
      const env = 1 - u;
      f.mat.opacity = 0.85 * env;
      const sc = f.size * (0.7 + env * 0.6);
      f.sprite.scale.set(sc, sc * 1.35, 1);
      f.mat.color.setRGB(1, 0.55 * env + 0.15, 0.08);
    }
  }
}

export function disposeBurnUpdraft(mesh: THREE.Object3D): void {
  const mats = mesh.userData.burnMats as THREE.Material[] | undefined;
  if (mats) {
    for (const m of mats) m.dispose();
  }
  mesh.userData.burnMats = undefined;
  mesh.userData.burnTongues = undefined;
  mesh.userData.burnSmokes = undefined;
  mesh.userData.burnFlecks = undefined;
  mesh.userData.burnFlameMaps = undefined;
  mesh.userData.burnHeatMap = undefined;
  mesh.userData.burnFleckSpawn = undefined;
  mesh.userData.burnWindSmoothed = undefined;
  mesh.userData.burnLastPos = undefined;
  mesh.userData.burnSheets = undefined;
  mesh.userData.burnReslotCd = undefined;
  mesh.userData.burnSheetMatCold = undefined;
  mesh.userData.burnSheetMatHot = undefined;
  mesh.userData.burnSheetMatSmoke = undefined;
}

export function countVisibleSheets(mesh: THREE.Object3D): number {
  const tongues = mesh.userData.burnTongues as Tongue[] | undefined;
  if (!tongues) return 0;
  return tongues.filter((t) => t.core.visible).length;
}

export function sheetHeightSpan(mesh: THREE.Object3D): number {
  const tongues = mesh.userData.burnTongues as Tongue[] | undefined;
  if (!tongues?.length) return 0;
  const ys = tongues.filter((t) => t.core.visible).map((t) => t.core.position.y);
  if (!ys.length) return 0;
  return Math.max(...ys) - Math.min(...ys);
}
