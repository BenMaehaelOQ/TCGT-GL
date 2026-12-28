/**
 * Charged-stone storm field (cloud + micro-stun pulses).
 * Storm cloud mesh is shared with RaincloudSystem (`createStormCloud`).
 */
import * as THREE from 'three';
import { INTERPLAY } from '../interplay/balance';
import { punchyBurst } from '../vfx/PunchyVfx';
import { spawnArcCrackleBolt } from './lightningStroke';
import type { ShockPulseCbs } from './types';

/** Hover height of the storm mass above feet / aim floor. */
export const STORM_CLOUD_HOVER = 4.6;

/**
 * Thick dark pluming cloud — raincloud cast + shocked-field sky mass.
 * Local Y is already at STORM_CLOUD_HOVER; parent at ground.
 */
export function createStormCloud(
  radius: number,
  opts: { hoverY?: number } = {}
): THREE.Group {
  const R = Math.max(1.2, radius);
  const cloud = new THREE.Group();
  cloud.name = 'shock-storm-cloud';
  cloud.position.y = opts.hoverY ?? STORM_CLOUD_HOVER;
  cloud.userData.stormRadius = R;

  const puffGeo = new THREE.SphereGeometry(1, 14, 12);
  const darkMats = [0x14141c, 0x0c0c12, 0x1c1c28, 0x0a0a10, 0x181820];

  // Outer ring of puffs at ~R so the cloud footprint = field radius
  const nRing = 14;
  for (let i = 0; i < nRing; i++) {
    const a = (i / nRing) * Math.PI * 2 + Math.random() * 0.2;
    const rr = R * (0.78 + Math.random() * 0.18);
    const puff = new THREE.Mesh(
      puffGeo,
      new THREE.MeshBasicMaterial({
        color: darkMats[i % darkMats.length],
        transparent: true,
        opacity: 0.72 + Math.random() * 0.2,
        depthWrite: false,
      })
    );
    const s = 0.85 + Math.random() * 0.55;
    puff.scale.set(s * 1.35, s * 0.42, s * 1.35);
    puff.position.set(
      Math.cos(a) * rr,
      (Math.random() - 0.5) * 0.4,
      Math.sin(a) * rr
    );
    puff.name = 'shock-cloud-puff';
    puff.userData.baseY = puff.position.y;
    puff.userData.phase = Math.random() * Math.PI * 2;
    cloud.add(puff);
  }
  // Mid fill
  const nMid = 12;
  for (let i = 0; i < nMid; i++) {
    const a = (i / nMid) * Math.PI * 2 + Math.random() * 0.5;
    const rr = Math.sqrt(Math.random()) * R * 0.7;
    const puff = new THREE.Mesh(
      puffGeo,
      new THREE.MeshBasicMaterial({
        color: darkMats[(i + 2) % darkMats.length],
        transparent: true,
        opacity: 0.65 + Math.random() * 0.25,
        depthWrite: false,
      })
    );
    const s = 0.7 + Math.random() * 0.7;
    puff.scale.set(s * 1.25, s * 0.48, s * 1.2);
    puff.position.set(
      Math.cos(a) * rr,
      (Math.random() - 0.5) * 0.5,
      Math.sin(a) * rr
    );
    puff.name = 'shock-cloud-puff';
    puff.userData.baseY = puff.position.y;
    puff.userData.phase = Math.random() * Math.PI * 2;
    cloud.add(puff);
  }
  // Dense black core mass
  for (let i = 0; i < 8; i++) {
    const puff = new THREE.Mesh(
      puffGeo,
      new THREE.MeshBasicMaterial({
        color: 0x06060a,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
      })
    );
    const s = 1.0 + Math.random() * 0.55;
    puff.scale.set(s * 1.5, s * 0.55, s * 1.4);
    puff.position.set(
      (Math.random() - 0.5) * R * 0.45,
      (Math.random() - 0.5) * 0.28,
      (Math.random() - 0.5) * R * 0.45
    );
    puff.name = 'shock-cloud-puff';
    puff.userData.baseY = puff.position.y;
    puff.userData.phase = Math.random() * 6;
    cloud.add(puff);
  }
  // Soft disc silhouette so radius reads even from low camera angles
  const silhouette = new THREE.Mesh(
    new THREE.CircleGeometry(R, 48),
    new THREE.MeshBasicMaterial({
      color: 0x0a0a12,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  silhouette.rotation.x = Math.PI / 2;
  silhouette.position.y = 0.05;
  silhouette.name = 'shock-cloud-silhouette';
  cloud.add(silhouette);

  // Violet underglow on cloud belly (charged read)
  const belly = new THREE.Mesh(
    new THREE.CircleGeometry(R * 0.98, 40),
    new THREE.MeshBasicMaterial({
      color: 0x7744cc,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    })
  );
  belly.rotation.x = Math.PI / 2;
  belly.position.y = -0.4;
  belly.name = 'shock-cloud-belly';
  cloud.add(belly);

  return cloud;
}

/** Breathe puffs / belly on a createStormCloud root. */
export function tickStormCloud(cloud: THREE.Object3D, t: number): void {
  for (const c of cloud.children) {
    if (c.name === 'shock-cloud-puff') {
      const base = (c.userData.baseY as number) ?? 0;
      const phase = (c.userData.phase as number) ?? 0;
      c.position.y = base + Math.sin(t * 1.2 + phase) * 0.12;
    }
    if (c.name === 'shock-cloud-belly') {
      const mat = (c as THREE.Mesh).material as THREE.MeshBasicMaterial;
      if (mat) mat.opacity = 0.25 + Math.sin(t * 3) * 0.12;
    }
  }
}

/**
 * Charged-stone read: dark storm cloud at field radius (primary key).
 * No floor disc/rim — flat stamps read as residual indicators.
 * Micro-stun pulses from this host.
 */
export function attachShockField(
  root: THREE.Object3D,
  host: THREE.Object3D,
  pos: { x: number; y: number; z: number }
): void {
  if (host.userData.shockField) return;

  const R = INTERPLAY.shockFieldRadius;
  const fx = new THREE.Group();
  fx.name = 'shock-field-fx';
  fx.position.set(pos.x, pos.y, pos.z);
  root.add(fx);
  host.userData.shockField = fx;
  host.userData.shockPulseCd = 0.15;

  // Cloud is the charged key — no floor rim / purple indicator disc
  fx.add(createStormCloud(R));
}

export function tickShockField(
  host: THREE.Object3D,
  dt: number,
  t: number
): boolean {
  const fx = host.userData.shockField as THREE.Group | undefined;
  if (!fx) return false;

  const feetY =
    host.userData.shockFeetY != null
      ? (host.userData.shockFeetY as number)
      : host.position.y;
  fx.position.set(host.position.x, feetY, host.position.z);

  const cloud = fx.getObjectByName('shock-storm-cloud');
  if (cloud) tickStormCloud(cloud, t);

  let cd = (host.userData.shockPulseCd as number) ?? 0;
  cd -= dt;
  let pulse = false;
  if (cd <= 0) {
    cd = INTERPLAY.shockFieldPulseSec;
    pulse = true;
  }
  host.userData.shockPulseCd = cd;
  return pulse;
}

export function fireShockFieldPulse(
  root: THREE.Object3D,
  ox: number,
  oy: number,
  oz: number,
  cbs: ShockPulseCbs
): void {
  const R = INTERPLAY.shockFieldRadius;
  punchyBurst(root, {
    x: ox,
    y: oy + 0.2,
    z: oz,
    radius: R * 0.55,
    plume: 'spark',
    fleck: 'spark',
    plumeColor: 0xffff88,
    fleckColor: 0xcc88ff,
    power: 0.85,
    lift: 1.4,
    plumeN: 8,
    fleckN: 12,
    ring: false,
    flash: false,
  });

  // Cloud → ground lightning bolt (reads field as sky charge)
  const cloudY = oy + 4.6;
  // Shared crackle language (risen tips) — not fat tubes / 1px Line
  spawnArcCrackleBolt(
    root,
    ox + (Math.random() - 0.5) * 0.4,
    cloudY,
    oz + (Math.random() - 0.5) * 0.4,
    ox,
    oy + 0.12,
    oz,
    { ttlMs: 200, segs: 10, peakMult: 0.06 }
  );

  const stun = INTERPLAY.shockFieldMicroStun;
  const ep = cbs.foePos();
  if (Math.hypot(ep.x - ox, ep.z - oz) <= R) {
    cbs.onStunFoe(stun);
  }
  const pp = cbs.casterPos?.();
  if (pp && Math.hypot(pp.x - ox, pp.z - oz) <= R) {
    cbs.onStunPlayer?.(stun);
  }
}
