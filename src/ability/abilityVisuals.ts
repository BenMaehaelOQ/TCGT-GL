import * as THREE from 'three';

export function makeDisc(
  radius: number,
  color: number,
  opacity: number
): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.CircleGeometry(radius, 40),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
}

/**
 * Visible water-pool rim wall (annulus band) — jump over / step into bowl.
 */
export function makePoolRimWall(
  radius: number,
  color: number,
  height: number,
  innerFrac: number
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'pool-rim';
  const midR = radius * (innerFrac + 1) * 0.5;
  const tube = Math.max(0.08, radius * (1 - innerFrac) * 0.45);
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(midR, tube, 10, 48),
    new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.35,
      transparent: true,
      opacity: 0.55,
      roughness: 0.35,
      metalness: 0.15,
      side: THREE.DoubleSide,
    })
  );
  torus.rotation.x = -Math.PI / 2;
  torus.position.y = height * 0.45;
  g.add(torus);

  // Outer face so the wall reads in silhouette
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(radius, radius, height, 40, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  shell.position.y = height * 0.5;
  g.add(shell);
  return g;
}

/**
 * Tornado body: cone funnel + multiple helix tubes that spin on Y.
 * `userData.helixSpin` is the rotating helix group (tick this, not the whole
 * zone root — keeps totem props upright).
 *
 * Call {@link promoteTornadoUserData} on the zone root after parenting.
 */
export function makeHelix(
  radius: number,
  color: number,
  height = 2.4
): THREE.Group {
  return makeVortexCone(radius, color, height);
}

/** Parametric cone-helix as a thin tube (wide base → narrow top). */
function makeConeHelixTube(
  baseR: number,
  height: number,
  turns: number,
  phase: number,
  tubeR: number,
  color: number,
  opacity: number
): THREE.Mesh {
  const N = 120;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const y = t * height;
    // Taper: full base at ground → ~10% at apex
    const r = baseR * (1 - t * 0.9);
    const a = phase + t * turns * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, N, tubeR, 6, false);
  return new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
}

/** Tornado / waterspout: cone shell + rotating helix spiral arms. */
export function makeVortexCone(
  radius: number,
  color: number,
  height = 2.4
): THREE.Group {
  const g = new THREE.Group();
  g.name = 'vortex-cone';
  // No ground disc — helix/cone is the tornado read (flat ring was residual indicator)

  // ConeGeometry: base (wide) at minY, tip at maxY — wide ground, tip sky.
  // Do NOT flip with Math.PI (that inverted the funnel).
  const outer = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 1.08, height, 20, 1, true),
    new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  outer.position.y = height * 0.5;
  g.add(outer);

  // Mid mist shell
  const mid = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.72, height * 0.97, 14, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xccffff,
      transparent: true,
      opacity: 0.1,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  mid.position.y = height * 0.48;
  g.add(mid);

  // Bright core needle
  const inner = new THREE.Mesh(
    new THREE.ConeGeometry(radius * 0.28, height * 0.95, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.18,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  inner.position.y = height * 0.48;
  g.add(inner);

  // Spinning helix spiral bundle — readable tornado of air (keep arm count modest)
  const spin = new THREE.Group();
  spin.name = 'helixSpin';
  const arms = 3;
  for (let i = 0; i < arms; i++) {
    const phase = (i / arms) * Math.PI * 2;
    const turns = 2.6 + (i % 2) * 0.35;
    const tubeR = radius * (0.05 + (i % 2) * 0.015);
    const op = 0.7 - i * 0.08;
    spin.add(
      makeConeHelixTube(radius * 0.98, height, turns, phase, tubeR, color, op)
    );
    // One counter-phase ribbon for depth
    spin.add(
      makeConeHelixTube(
        radius * 0.7,
        height * 0.92,
        turns + 0.5,
        phase + 0.45,
        tubeR * 0.5,
        0xffffff,
        0.28
      )
    );
  }
  // Single core helix
  spin.add(
    makeConeHelixTube(
      radius * 0.36,
      height * 0.9,
      3.8,
      0.2,
      radius * 0.028,
      0xeeffff,
      0.42
    )
  );
  g.add(spin);
  g.userData.helixSpin = spin;
  g.userData.tornadoHeight = height;
  return g;
}

/**
 * Zone mesh is a parent Group; helix lives as a child. Tick looks at
 * `zone.mesh.userData.helixSpin` — promote so spin actually runs.
 */
export function promoteTornadoUserData(
  zoneRoot: THREE.Object3D,
  vortex: THREE.Object3D
): void {
  const spin = vortex.userData.helixSpin as THREE.Object3D | undefined;
  if (spin) zoneRoot.userData.helixSpin = spin;
  const h = vortex.userData.tornadoHeight as number | undefined;
  if (h != null) zoneRoot.userData.tornadoHeight = h;
}

/** Resolve helix spin from zone root or descendants. */
export function findHelixSpin(root: THREE.Object3D): THREE.Object3D | null {
  const direct = root.userData.helixSpin as THREE.Object3D | undefined;
  if (direct) return direct;
  let found: THREE.Object3D | null = null;
  root.traverse((o) => {
    if (found) return;
    if (o.name === 'helixSpin') found = o;
    const ud = o.userData.helixSpin as THREE.Object3D | undefined;
    if (ud) found = ud;
  });
  return found;
}

/** Remove from parent root and dispose mesh resources. */
export function disposeObject(
  root: THREE.Object3D,
  obj: THREE.Object3D
): void {
  root.remove(obj);
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) {
      m.geometry?.dispose();
      const mat = m.material;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else (mat as THREE.Material)?.dispose();
    }
  });
}
