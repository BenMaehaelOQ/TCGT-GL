import * as THREE from 'three';
import type { CloakProfile } from './types';

/**
 * Tiny hem cloth parented to Hips. All sim in hips-local space.
 * Free verts spring to rest with hard max displacement — cannot explode.
 */
export interface HemSim {
  mesh: THREE.Mesh;
  update: (dt: number, windWorld: THREE.Vector3) => void;
  dispose: () => void;
}

export function tryCreateHemSim(
  skinned: THREE.SkinnedMesh,
  hips: THREE.Object3D,
  hemMask: Uint8Array,
  profile: CloakProfile
): HemSim | null {
  const geo = skinned.geometry as THREE.BufferGeometry;
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
  const nrmAttr = geo.getAttribute('normal') as THREE.BufferAttribute | null;
  const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | null;
  const idx = geo.getIndex();
  if (!posAttr || !idx) return null;

  const srcPos = posAttr.array as Float32Array;
  type Cand = { i: number; r: number; y: number };
  const cands: Cand[] = [];
  for (let i = 0; i < hemMask.length; i++) {
    if (!hemMask[i]) continue;
    const x = srcPos[i * 3]!;
    const y = srcPos[i * 3 + 1]!;
    const z = srcPos[i * 3 + 2]!;
    cands.push({ i, r: Math.hypot(x, z), y });
  }
  if (cands.length < 40) return null;

  // Prefer outer, then lower
  cands.sort((a, b) => b.r - a.r || a.y - b.y);
  const freeSrc = cands.slice(0, profile.maxHemVerts).map((c) => c.i);

  // Pin ring: highest free verts among candidates (connect to waist)
  const pinSrc = cands
    .slice()
    .sort((a, b) => b.y - a.y)
    .slice(0, Math.min(48, Math.floor(cands.length * 0.15)))
    .map((c) => c.i);

  const freeSet = new Set(freeSrc);
  const pinSet = new Set(pinSrc);
  // Pins win
  for (const p of pinSrc) freeSet.delete(p);

  const clothSrc = [...new Set([...freeSet, ...pinSet])];
  if (clothSrc.length < 50 || freeSet.size < 24 || pinSet.size < 8) return null;

  const remap = new Map<number, number>();
  clothSrc.forEach((si, ni) => remap.set(si, ni));
  const n = clothSrc.length;

  const positions = new Float32Array(n * 3);
  const normals = new Float32Array(n * 3);
  const uvs = new Float32Array(n * 2);
  const pinMask = new Uint8Array(n);
  const rest = new Float32Array(n * 3);
  const prev = new Float32Array(n * 3);

  // Bind → hips local (skinned at bind ≈ identity skin)
  skinned.updateWorldMatrix(true, true);
  hips.updateWorldMatrix(true, false);
  const hipsInv = new THREE.Matrix4().copy(hips.matrixWorld).invert();
  const tmp = new THREE.Vector3();

  for (let ni = 0; ni < n; ni++) {
    const si = clothSrc[ni]!;
    tmp.set(srcPos[si * 3]!, srcPos[si * 3 + 1]!, srcPos[si * 3 + 2]!);
    skinned.localToWorld(tmp);
    tmp.applyMatrix4(hipsInv);
    positions[ni * 3] = tmp.x;
    positions[ni * 3 + 1] = tmp.y;
    positions[ni * 3 + 2] = tmp.z;
    rest[ni * 3] = tmp.x;
    rest[ni * 3 + 1] = tmp.y;
    rest[ni * 3 + 2] = tmp.z;
    prev[ni * 3] = tmp.x;
    prev[ni * 3 + 1] = tmp.y;
    prev[ni * 3 + 2] = tmp.z;
    pinMask[ni] = pinSet.has(si) ? 1 : 0;
    if (nrmAttr) {
      normals[ni * 3] = nrmAttr.getX(si);
      normals[ni * 3 + 1] = nrmAttr.getY(si);
      normals[ni * 3 + 2] = nrmAttr.getZ(si);
    } else {
      normals[ni * 3 + 1] = 1;
    }
    if (uvAttr) {
      uvs[ni * 2] = uvAttr.getX(si);
      uvs[ni * 2 + 1] = uvAttr.getY(si);
    }
  }

  const srcIdx = idx.array;
  const tri: number[] = [];
  for (let t = 0; t < srcIdx.length; t += 3) {
    const a = remap.get(srcIdx[t]!);
    const b = remap.get(srcIdx[t + 1]!);
    const c = remap.get(srcIdx[t + 2]!);
    if (a == null || b == null || c == null) continue;
    tri.push(a, b, c);
  }
  if (tri.length < 60) return null;

  const clothGeo = new THREE.BufferGeometry();
  clothGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  clothGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  clothGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  clothGeo.setIndex(tri);

  const srcMat = skinned.material;
  const mat = (
    Array.isArray(srcMat) ? srcMat[0]! : srcMat
  ).clone() as THREE.MeshStandardMaterial;
  mat.side = THREE.DoubleSide;
  mat.transparent = true;
  mat.opacity = Math.min(0.94, mat.opacity ?? 1);
  mat.depthWrite = true;
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -1;
  mat.polygonOffsetUnits = -1;

  const mesh = new THREE.Mesh(clothGeo, mat);
  mesh.name = 'cloak-hem';
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  mesh.castShadow = false;
  // Parent to hips so rest frame tracks torso, not free armature
  hips.add(mesh);

  const windLocal = new THREE.Vector3();
  const wtmp = new THREE.Vector3();
  const hipsInvW = new THREE.Matrix4();

  const update = (dt: number, windWorld: THREE.Vector3) => {
    const h = Math.min(dt, 0.033);
    hips.updateWorldMatrix(true, false);
    hipsInvW.copy(hips.matrixWorld).invert();

    wtmp.copy(windWorld);
    wtmp.y = 0;
    const speed = wtmp.length();
    if (speed > 0.2) {
      wtmp.multiplyScalar(-1).applyMatrix4(hipsInvW);
      wtmp.y = 0;
      const mag = Math.min(speed * profile.windGain, 2.2);
      if (wtmp.lengthSq() > 1e-8) wtmp.normalize().multiplyScalar(mag);
      else wtmp.set(0, 0, 0);
    } else {
      wtmp.set(0, 0, 0);
    }
    windLocal.lerp(wtmp, 1 - Math.exp(-dt * 7));
    const wx = windLocal.x * h * h;
    const wz = windLocal.z * h * h;
    const loft = Math.min(speed * 0.05, 0.25) * h * h;
    const sp = profile.restSpring;
    const damp = profile.damping;
    const maxD = profile.maxDisplace;

    for (let i = 0; i < n; i++) {
      if (pinMask[i]) {
        positions[i * 3] = rest[i * 3]!;
        positions[i * 3 + 1] = rest[i * 3 + 1]!;
        positions[i * 3 + 2] = rest[i * 3 + 2]!;
        prev[i * 3] = rest[i * 3]!;
        prev[i * 3 + 1] = rest[i * 3 + 1]!;
        prev[i * 3 + 2] = rest[i * 3 + 2]!;
        continue;
      }
      const x = positions[i * 3]!;
      const y = positions[i * 3 + 1]!;
      const z = positions[i * 3 + 2]!;
      const px = prev[i * 3]!;
      const py = prev[i * 3 + 1]!;
      const pz = prev[i * 3 + 2]!;
      const rx = rest[i * 3]!;
      const ry = rest[i * 3 + 1]!;
      const rz = rest[i * 3 + 2]!;

      let vx = (x - px) * damp + (rx - x) * sp * h + wx;
      let vy =
        (y - py) * damp + (ry - y) * sp * h + profile.gravityY * h * h + loft;
      let vz = (z - pz) * damp + (rz - z) * sp * h + wz;

      prev[i * 3] = x;
      prev[i * 3 + 1] = y;
      prev[i * 3 + 2] = z;
      let nx = x + vx;
      let ny = y + vy;
      let nz = z + vz;

      const dx = nx - rx;
      const dy = ny - ry;
      const dz = nz - rz;
      const d = Math.hypot(dx, dy, dz);
      if (d > maxD) {
        const s = maxD / d;
        nx = rx + dx * s;
        ny = ry + dy * s;
        nz = rz + dz * s;
      }
      if (ny < rest[i * 3 + 1]! - maxD) ny = rest[i * 3 + 1]! - maxD;
      positions[i * 3] = nx;
      positions[i * 3 + 1] = ny;
      positions[i * 3 + 2] = nz;
    }

    (mesh.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate =
      true;
  };

  const dispose = () => {
    mesh.parent?.remove(mesh);
    mesh.geometry.dispose();
    const m = mesh.material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m.dispose();
  };

  return { mesh, update, dispose };
}
