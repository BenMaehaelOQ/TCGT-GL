/**
 * Death+Void black hole.
 *
 * Floor read: open cone from event-horizon ring up to the singularity tip.
 * Particles stream into the pure-black core.
 */
import * as THREE from 'three';
import { INTERPLAY } from './interplay/balance';
import { loadVfxTexture, VFX_PLATES, VFX_PARTICLES } from './vfxAssets';

export type BlackHoleFx = {
  root: THREE.Group;
  setWorldPos: (x: number, y: number, z: number) => void;
  /** World Y of singularity tip (for limb-crunch pin). */
  singularityY: number;
  tick: (dt: number, t: number) => void;
  dispose: () => void;
};

const Y_UP = new THREE.Vector3(0, 1, 0);
const _mid = new THREE.Vector3();
const _dir = new THREE.Vector3();

const STREAK_N = 48;
const PARTICLE_N = 40;
/** Star motes riding the funnel surface in helical paths. */
const COSMOS_MOTE_N = 64;
/** Short bright ribbon segs that trace spiral arms on the cone. */
const COSMOS_ARM_N = 5;
const COSMOS_ARM_SEGS = 10;
const SING_Y = 1.15;
/** Must match makeExponentialFunnelGeo. */
const FUNNEL_K = 2.75;

function outerR(): number {
  return INTERPLAY.waterPoolRadius * INTERPLAY.blackHoleRadiusMult;
}

type Streak = {
  mesh: THREE.Mesh;
  dx: number;
  dy: number;
  dz: number;
  u: number;
  speed: number;
  len: number;
  thick: number;
};

type Infall = {
  sprite: THREE.Sprite;
  u: number;
  speed: number;
  size: number;
  dx: number;
  dy: number;
  dz: number;
};

/** Helical path on exponential funnel: t=0 tip → t=1 base. */
type CosmosMote = {
  sprite: THREE.Sprite;
  t: number;
  theta: number;
  spin: number;
  sink: number;
  size: number;
};

type CosmosArmSeg = {
  mesh: THREE.Mesh;
  arm: number;
  along: number; // 0..1 along arm
};

export function createBlackHoleFx(
  parent: THREE.Object3D,
  opts?: { x?: number; y?: number; z?: number }
): BlackHoleFx {
  const outer = outerR();
  const horizon = outer * INTERPLAY.blackHoleEventHorizonFrac;
  const root = new THREE.Group();
  root.name = 'black-hole-fx';
  root.position.set(opts?.x ?? 0, opts?.y ?? 0, opts?.z ?? 0);
  root.scale.setScalar(0.05);
  parent.add(root);

  const singY = SING_Y;
  const baseY = 0.08;

  // --- Exponential funnel: event horizon (base) → singularity (tip) ---
  // Lathe profile: radius grows exponentially with distance from tip (not linear cone).
  const slope = new THREE.Mesh(
    makeExponentialFunnelGeo(horizon, baseY, singY, 48),
    new THREE.MeshBasicMaterial({
      color: 0x140c1c,
      transparent: true,
      opacity: 0.9,
      depthWrite: true,
      side: THREE.DoubleSide,
    })
  );
  slope.name = 'bh-slope-cone';
  slope.renderOrder = 1;
  root.add(slope);

  const slopeGlow = new THREE.Mesh(
    makeExponentialFunnelGeo(horizon * 1.05, baseY - 0.01, singY + 0.02, 40),
    new THREE.MeshBasicMaterial({
      color: 0x6633aa,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  slopeGlow.name = 'bh-slope-glow';
  root.add(slopeGlow);

  // Whirling cosmos skin on the funnel (fal plate, spins + UV scroll)
  const cosmosMat = new THREE.MeshBasicMaterial({
    color: 0x8866cc,
    transparent: true,
    opacity: 0.55,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const cosmosShell = new THREE.Mesh(
    makeExponentialFunnelGeo(horizon * 1.02, baseY + 0.01, singY - 0.02, 56),
    cosmosMat
  );
  cosmosShell.name = 'bh-cosmos-shell';
  cosmosShell.renderOrder = 2;
  root.add(cosmosShell);

  void loadVfxTexture(VFX_PLATES.black_hole_cosmos)
    .then((tex) => {
      if (!root.parent) return;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      cosmosMat.map = tex;
      cosmosMat.color.setHex(0xffffff);
      cosmosMat.opacity = 0.75;
      cosmosMat.needsUpdate = true;
      cosmosShell.userData.cosmosTex = tex;
    })
    .catch(() => {});

  // Event-horizon ring at the base of the cone
  const ehRing = new THREE.Mesh(
    new THREE.RingGeometry(horizon * 0.94, horizon * 1.08, 64),
    new THREE.MeshBasicMaterial({
      color: 0xffcc77,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  ehRing.rotation.x = -Math.PI / 2;
  ehRing.position.y = baseY;
  ehRing.name = 'bh-horizon';
  ehRing.renderOrder = 3;
  root.add(ehRing);

  // Outer field rim
  const outerRim = new THREE.Mesh(
    new THREE.RingGeometry(outer * 0.9, outer * 1.02, 64),
    new THREE.MeshBasicMaterial({
      color: 0xaa66ff,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  outerRim.rotation.x = -Math.PI / 2;
  outerRim.position.y = 0.06;
  outerRim.name = 'bh-outer-rim';
  root.add(outerRim);

  void loadVfxTexture(VFX_PLATES.black_hole_disc)
    .then((tex) => {
      if (!root.parent) return;
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(horizon * 1.05, 64),
        new THREE.MeshBasicMaterial({
          map: tex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        })
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.y = 0.07;
      disc.name = 'bh-accretion-fal';
      disc.userData.spin = 0.65;
      root.add(disc);
    })
    .catch(() => {});

  // --- Pure black singularity at the tip ---
  const singularity = new THREE.Group();
  singularity.name = 'bh-singularity';
  singularity.position.y = singY;
  root.add(singularity);

  const core = new THREE.Mesh(
    new THREE.SphereGeometry(0.34, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x000000, depthWrite: true })
  );
  core.name = 'bh-core';
  singularity.add(core);

  const coreShell = new THREE.Mesh(
    new THREE.SphereGeometry(0.38, 24, 18),
    new THREE.MeshBasicMaterial({ color: 0x000000, depthWrite: true })
  );
  singularity.add(coreShell);

  // Photon rings outside black only
  const photon = new THREE.Mesh(
    new THREE.TorusGeometry(0.46, 0.038, 10, 48),
    new THREE.MeshBasicMaterial({
      color: 0xffdd99,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  photon.rotation.x = Math.PI / 2;
  singularity.add(photon);

  const photon2 = new THREE.Mesh(
    new THREE.TorusGeometry(0.52, 0.022, 8, 40),
    new THREE.MeshBasicMaterial({
      color: 0xcc88ff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  photon2.rotation.x = Math.PI / 2.3;
  photon2.rotation.z = 0.35;
  singularity.add(photon2);

  const wisps: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const w = new THREE.Mesh(
      new THREE.SphereGeometry(0.7 + i * 0.38, 20, 16),
      new THREE.MeshBasicMaterial({
        color: i === 0 ? 0xffaa66 : i === 1 ? 0xcc66ff : 0x5533aa,
        transparent: true,
        opacity: 0.26 - i * 0.06,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.BackSide,
      })
    );
    w.userData.phase = i * 1.7;
    singularity.add(w);
    wisps.push(w);
  }

  // --- Streaks + particles into tip ---
  const streakGeo = new THREE.CylinderGeometry(1, 1, 1, 5, 1);
  const streaks: Streak[] = [];
  const reach = Math.hypot(horizon, singY) * 1.05;

  for (let i = 0; i < STREAK_N; i++) {
    const y = 1 - (i / (STREAK_N - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = Math.PI * (1 + Math.sqrt(5)) * i;
    let dx = Math.cos(theta) * r;
    let dy = y * 0.9;
    let dz = Math.sin(theta) * r;
    const inv = 1 / Math.hypot(dx, dy, dz);
    dx *= inv;
    dy *= inv;
    dz *= inv;
    const mat = new THREE.MeshBasicMaterial({
      color: i % 3 === 0 ? 0xddaaee : 0xffeebb,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(streakGeo, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    root.add(mesh);
    streaks.push({
      mesh,
      dx,
      dy,
      dz,
      u: Math.random(),
      speed: 0.7 + Math.random() * 1.1,
      len: 0.5 + Math.random() * 0.85,
      thick: 0.014 + Math.random() * 0.022,
    });
  }

  const infalls: Infall[] = [];
  const seedInfall = (p: Infall) => {
    const a = Math.random() * Math.PI * 2;
    const elev = (Math.random() - 0.25) * Math.PI * 0.85;
    let dx = Math.cos(a) * Math.cos(elev);
    let dy = Math.sin(elev);
    let dz = Math.sin(a) * Math.cos(elev);
    const inv = 1 / Math.hypot(dx, dy, dz);
    p.dx = dx * inv;
    p.dy = dy * inv;
    p.dz = dz * inv;
    p.u = 0.75 + Math.random() * 0.25;
    p.speed = 0.55 + Math.random() * 0.75;
    p.size = 0.35 + Math.random() * 0.55;
  };

  for (let i = 0; i < PARTICLE_N; i++) {
    const mat = new THREE.SpriteMaterial({
      color: i % 2 === 0 ? 0xffddaa : 0xe0bbff,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 6;
    root.add(sprite);
    const p: Infall = {
      sprite,
      u: 1,
      speed: 1,
      size: 0.4,
      dx: 1,
      dy: 0,
      dz: 0,
    };
    seedInfall(p);
    infalls.push(p);
  }

  void loadVfxTexture(VFX_PARTICLES.accretion_spark)
    .then((tex) => {
      for (let i = 0; i < infalls.length; i += 2) {
        const m = infalls[i]!.sprite.material as THREE.SpriteMaterial;
        m.map = tex;
        m.color.setHex(0xffeecc);
        m.opacity = 0.95;
        m.needsUpdate = true;
      }
    })
    .catch(() => {});
  void loadVfxTexture(VFX_PARTICLES.void_swirl)
    .then((tex) => {
      for (let i = 1; i < infalls.length; i += 2) {
        const m = infalls[i]!.sprite.material as THREE.SpriteMaterial;
        m.map = tex;
        m.color.setHex(0xeeddff);
        m.opacity = 0.9;
        m.needsUpdate = true;
      }
    })
    .catch(() => {});

  // --- Whirling cosmos on funnel surface (helical sink into tip) ---
  const cosmosMotes: CosmosMote[] = [];
  const seedCosmos = (m: CosmosMote) => {
    m.t = 0.55 + Math.random() * 0.45; // spawn on lower/mid funnel
    m.theta = Math.random() * Math.PI * 2;
    // Angled entry: strong spin + steady sink toward tip
    m.spin = 1.8 + Math.random() * 2.4;
    m.sink = 0.28 + Math.random() * 0.35;
    m.size = 0.18 + Math.random() * 0.35;
  };

  for (let i = 0; i < COSMOS_MOTE_N; i++) {
    const mat = new THREE.SpriteMaterial({
      color: i % 3 === 0 ? 0xffeecc : i % 3 === 1 ? 0xaaddff : 0xeebbff,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.renderOrder = 5;
    sprite.frustumCulled = false;
    root.add(sprite);
    const m: CosmosMote = {
      sprite,
      t: 1,
      theta: 0,
      spin: 2,
      sink: 0.3,
      size: 0.25,
    };
    seedCosmos(m);
    cosmosMotes.push(m);
  }

  void loadVfxTexture(VFX_PARTICLES.star_mote)
    .then((tex) => {
      for (let i = 0; i < cosmosMotes.length; i += 2) {
        const mat = cosmosMotes[i]!.sprite.material as THREE.SpriteMaterial;
        mat.map = tex;
        mat.color.setHex(0xffffff);
        mat.opacity = 0.95;
        mat.needsUpdate = true;
      }
    })
    .catch(() => {});
  void loadVfxTexture(VFX_PARTICLES.accretion_spark)
    .then((tex) => {
      for (let i = 1; i < cosmosMotes.length; i += 2) {
        const mat = cosmosMotes[i]!.sprite.material as THREE.SpriteMaterial;
        mat.map = tex;
        mat.color.setHex(0xffddaa);
        mat.opacity = 0.9;
        mat.needsUpdate = true;
      }
    })
    .catch(() => {});

  // Spiral arm ribbons (fixed arms that spin as a rigid helix field)
  const armSegGeo = new THREE.CylinderGeometry(1, 1, 1, 4, 1);
  const armSegs: CosmosArmSeg[] = [];
  let armPhase = Math.random() * Math.PI * 2;
  for (let a = 0; a < COSMOS_ARM_N; a++) {
    for (let s = 0; s < COSMOS_ARM_SEGS; s++) {
      const mat = new THREE.MeshBasicMaterial({
        color: s % 2 === 0 ? 0x88ccff : 0xffcc88,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(armSegGeo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 4;
      root.add(mesh);
      armSegs.push({ mesh, arm: a, along: (s + 0.5) / COSMOS_ARM_SEGS });
    }
  }

  const placeOnFunnel = (t: number, theta: number, out: THREE.Vector3) => {
    const r = funnelRadiusAt(t, horizon);
    const y = funnelYAt(t, baseY, singY);
    out.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
  };

  const placeCosmosMote = (m: CosmosMote) => {
    placeOnFunnel(m.t, m.theta, _mid);
    // Slight lift off the surface so additive stars read cleanly
    m.sprite.position.set(_mid.x * 1.02, _mid.y + 0.04, _mid.z * 1.02);
    const sc = m.size * (0.45 + 0.55 * m.t);
    m.sprite.scale.setScalar(sc);
    const mat = m.sprite.material as THREE.SpriteMaterial;
    mat.opacity = 0.55 + 0.4 * m.t;
  };

  const placeArmSeg = (seg: CosmosArmSeg, phase: number) => {
    // along: 1 at horizon base → 0 near tip; spiral theta = arm offset + pitch * along
    const t0 = 0.12 + seg.along * 0.82;
    const t1 = Math.max(0.08, t0 - 0.09);
    const pitch = 2.6; // radians of twist from base→tip (angled entry)
    const th0 = phase + (seg.arm / COSMOS_ARM_N) * Math.PI * 2 + pitch * (1 - t0);
    const th1 = phase + (seg.arm / COSMOS_ARM_N) * Math.PI * 2 + pitch * (1 - t1);
    placeOnFunnel(t0, th0, _mid);
    const ax = _mid.x;
    const ay = _mid.y;
    const az = _mid.z;
    placeOnFunnel(t1, th1, _dir);
    const bx = _dir.x;
    const by = _dir.y;
    const bz = _dir.z;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) {
      seg.mesh.visible = false;
      return;
    }
    seg.mesh.position.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    seg.mesh.scale.set(0.018 + (1 - seg.along) * 0.012, len, 0.018);
    seg.mesh.quaternion.setFromUnitVectors(
      Y_UP,
      _dir.set(dx / len, dy / len, dz / len)
    );
    seg.mesh.visible = true;
    (seg.mesh.material as THREE.MeshBasicMaterial).opacity =
      0.4 + 0.5 * seg.along;
  };

  for (const m of cosmosMotes) placeCosmosMote(m);
  for (const s of armSegs) placeArmSeg(s, armPhase);

  let pop = 0.05;

  const placeStreak = (s: Streak) => {
    const u0 = Math.max(0.1, s.u);
    const u1 = Math.max(0.05, u0 - s.len / reach);
    const ax = s.dx * u0 * reach;
    const ay = singY + s.dy * u0 * reach;
    const az = s.dz * u0 * reach;
    const bx = s.dx * u1 * reach;
    const by = singY + s.dy * u1 * reach;
    const bz = s.dz * u1 * reach;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) {
      s.mesh.visible = false;
      return;
    }
    _mid.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
    _dir.set(dx / len, dy / len, dz / len);
    s.mesh.position.copy(_mid);
    s.mesh.scale.set(s.thick, len, s.thick);
    s.mesh.quaternion.setFromUnitVectors(Y_UP, _dir);
    s.mesh.visible = true;
    (s.mesh.material as THREE.MeshBasicMaterial).opacity =
      0.55 + 0.4 * Math.min(1, u0);
  };

  const placeInfall = (p: Infall) => {
    p.sprite.position.set(
      p.dx * p.u * reach,
      singY + p.dy * p.u * reach,
      p.dz * p.u * reach
    );
    p.sprite.scale.setScalar(p.size * (0.35 + 0.65 * p.u));
    (p.sprite.material as THREE.SpriteMaterial).opacity = 0.75 + 0.2 * p.u;
  };

  for (const s of streaks) placeStreak(s);
  for (const p of infalls) placeInfall(p);

  const setWorldPos = (x: number, y: number, z: number) => {
    root.position.set(x, y, z);
  };

  const tick = (dt: number, t: number) => {
    if (pop < 1) {
      pop = Math.min(1, pop + dt * 3.2);
      root.scale.setScalar(1 - Math.pow(1 - pop, 3));
    }

    ehRing.rotation.z += dt * 0.9;
    outerRim.rotation.z -= dt * 0.35;
    // Cosmos shell whirls on the funnel
    cosmosShell.rotation.y += dt * 0.85;
    const ctex = cosmosShell.userData.cosmosTex as THREE.Texture | undefined;
    if (ctex) {
      ctex.offset.x = (ctex.offset.x + dt * 0.22) % 1;
      ctex.offset.y = (ctex.offset.y + dt * 0.08) % 1;
    }
    cosmosMat.opacity = 0.55 + Math.sin(t * 2.2) * 0.12;

    for (const c of root.children) {
      const spin = c.userData.spin as number | undefined;
      if (typeof spin === 'number') c.rotation.z += spin * dt;
    }

    photon.rotation.z += dt * 1.4;
    photon2.rotation.z -= dt * 0.9;
    photon.scale.setScalar(1 + Math.sin(t * 7) * 0.08);
    (photon.material as THREE.MeshBasicMaterial).opacity =
      0.75 + Math.sin(t * 6) * 0.2;
    (ehRing.material as THREE.MeshBasicMaterial).opacity =
      0.75 + Math.sin(t * 5) * 0.2;

    for (const w of wisps) {
      const ph = (w.userData.phase as number) ?? 0;
      w.scale.setScalar(1 + Math.sin(t * 2.2 + ph) * 0.1);
      w.rotation.y += dt * (0.35 + ph * 0.08);
      (w.material as THREE.MeshBasicMaterial).opacity =
        0.14 + Math.sin(t * 3 + ph) * 0.08;
    }

    for (const s of streaks) {
      s.u -= s.speed * dt * 0.65;
      if (s.u < 0.08) {
        s.u = 0.9 + Math.random() * 0.1;
        s.speed = 0.7 + Math.random() * 1.1;
        const a = Math.random() * Math.PI * 2;
        const elev = (Math.random() - 0.3) * Math.PI * 0.95;
        s.dx = Math.cos(a) * Math.cos(elev);
        s.dy = Math.sin(elev);
        s.dz = Math.sin(a) * Math.cos(elev);
        const inv = 1 / Math.hypot(s.dx, s.dy, s.dz);
        s.dx *= inv;
        s.dy *= inv;
        s.dz *= inv;
      }
      placeStreak(s);
    }

    for (const p of infalls) {
      p.u -= p.speed * dt * 0.7;
      if (p.u < 0.06) seedInfall(p);
      placeInfall(p);
    }

    // Helical cosmos motes: whirl around funnel while sinking into the tip
    for (const m of cosmosMotes) {
      m.theta += m.spin * dt;
      m.t -= m.sink * dt;
      if (m.t < 0.08) seedCosmos(m);
      placeCosmosMote(m);
    }

    // Spiral arms rotate as a rigid field
    armPhase += dt * 1.15;
    for (const s of armSegs) placeArmSeg(s, armPhase);
  };

  const dispose = () => {
    root.traverse((o) => {
      const m = o as THREE.Mesh | THREE.Sprite;
      if ((m as THREE.Mesh).isMesh) (m as THREE.Mesh).geometry?.dispose();
      const mat = (m as THREE.Mesh).material as
        | THREE.Material
        | THREE.Material[]
        | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) mat.dispose();
    });
    root.removeFromParent();
  };

  return { root, setWorldPos, singularityY: singY, tick, dispose };
}

function funnelRadiusAt(t: number, baseR: number): number {
  const ek = Math.exp(FUNNEL_K);
  const tt = Math.max(0, Math.min(1, t));
  return baseR * ((Math.exp(FUNNEL_K * tt) - 1) / (ek - 1));
}

function funnelYAt(t: number, baseY: number, tipY: number): number {
  return tipY + (baseY - tipY) * Math.max(0, Math.min(1, t));
}

/**
 * Funnel surface from tip (y = tipY, r ≈ 0) to base (y = baseY, r = baseR).
 * Radius grows exponentially with normalized distance from tip so the wall
 * is steeper near the hole and flares hard near the event horizon.
 *
 * r(t) = baseR * (e^(k t) - 1) / (e^k - 1), t in [0,1] tip→base.
 */
function makeExponentialFunnelGeo(
  baseR: number,
  baseY: number,
  tipY: number,
  segments = 48
): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const t = i / n; // 0 tip → 1 base
    const r = funnelRadiusAt(t, baseR);
    const y = funnelYAt(t, baseY, tipY);
    pts.push(new THREE.Vector2(Math.max(0.02, r), y));
  }
  pts[0]!.x = 0.04;
  pts[0]!.y = tipY;
  pts[n]!.x = baseR;
  pts[n]!.y = baseY;
  return new THREE.LatheGeometry(pts, segments);
}
