/**
 * Posed mesh surface shell for crackle.
 *
 * Same skinning math as RadiantOutline's white mask pass
 * (`skinning_vertex` / bindMatrix + boneMatrices) — sample the **posed**
 * silhouette, not bind-pose verts (those collapse on Meshy zombies).
 *
 * ~100–140 points + k-NN. No per-frame 10K raycast.
 */
import * as THREE from 'three';

export interface MeshShell {
  p: Float32Array;
  n: Float32Array;
  nbr: Uint16Array;
  nPts: number;
  k: number;
  cy: number;
  minY: number;
  maxY: number;
}

const TARGET = 120;
const MIN_PTS = 32;
const NBR_K = 6;
const SKIN_LIFT = 0.022;

const _skinV = new THREE.Vector4();
const _acc = new THREE.Vector4();
const _tmp4 = new THREE.Vector4();
const _mat = new THREE.Matrix4();
const _base = new THREE.Vector3();
const _world = new THREE.Vector3();
const _rootInv = new THREE.Matrix4();
const _nor = new THREE.Vector3();

/**
 * Apply three.js skinning (matches WebGL skinning_vertex) → mesh-local posed pos.
 */
function skinnedVertexLocal(
  mesh: THREE.SkinnedMesh,
  index: number,
  out: THREE.Vector3
): void {
  const geo = mesh.geometry as THREE.BufferGeometry;
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const skinIndex = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const skinWeight = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const bm = mesh.skeleton.boneMatrices;
  if (!bm) {
    out.set(0, 0, 0);
    return;
  }

  _base.fromBufferAttribute(pos, index);
  _skinV.set(_base.x, _base.y, _base.z, 1).applyMatrix4(mesh.bindMatrix);
  _acc.set(0, 0, 0, 0);

  for (let j = 0; j < 4; j++) {
    const w =
      j === 0
        ? skinWeight.getX(index)
        : j === 1
          ? skinWeight.getY(index)
          : j === 2
            ? skinWeight.getZ(index)
            : skinWeight.getW(index);
    if (w === 0) continue;
    const bi =
      j === 0
        ? skinIndex.getX(index)
        : j === 1
          ? skinIndex.getY(index)
          : j === 2
            ? skinIndex.getZ(index)
            : skinIndex.getW(index);
    _mat.fromArray(bm as ArrayLike<number>, bi * 16);
    _tmp4.copy(_skinV).applyMatrix4(_mat).multiplyScalar(w);
    _acc.add(_tmp4);
  }
  _acc.applyMatrix4(mesh.bindMatrixInverse);
  out.set(_acc.x, _acc.y, _acc.z);
}

/**
 * Bake posed surface samples in rig-root local space.
 * Returns null if no skinned mesh or span too small (caller uses capsule).
 */
export function bakePosedMeshShell(root: THREE.Object3D): MeshShell | null {
  root.updateMatrixWorld(true);
  _rootInv.copy(root.matrixWorld).invert();

  const raw: number[] = []; // x,y,z,nx,ny,nz

  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton || !mesh.geometry) return;
    if (mesh.name.startsWith('shock-') || mesh.name.startsWith('burn-')) return;

    mesh.skeleton.update();
    const geo = mesh.geometry as THREE.BufferGeometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute | null;
    const skinIndex = geo.getAttribute('skinIndex');
    const skinWeight = geo.getAttribute('skinWeight');
    if (!pos || !skinIndex || !skinWeight || pos.count < 8) return;

    const norAttr = geo.getAttribute('normal') as THREE.BufferAttribute | null;
    const count = pos.count;
    // Sparse sample — outline silhouette density, not full 10k
    const stride = Math.max(1, Math.floor(count / 500));

    for (let i = 0; i < count; i += stride) {
      skinnedVertexLocal(mesh, i, _base);
      // mesh local → world → root local
      _world.copy(_base).applyMatrix4(mesh.matrixWorld).applyMatrix4(_rootInv);

      if (norAttr) {
        _nor.fromBufferAttribute(norAttr, i);
        // Approx: transform normal by mesh world (ignore skin for normal cost)
        _nor.transformDirection(mesh.matrixWorld);
        if (_nor.lengthSq() < 1e-8) {
          _nor.set(_world.x, 0, _world.z);
          if (_nor.lengthSq() < 1e-8) _nor.set(0, 1, 0);
          else _nor.normalize();
        }
      } else {
        _nor.set(_world.x, 0, _world.z);
        if (_nor.lengthSq() < 1e-8) _nor.set(0, 1, 0);
        else _nor.normalize();
      }

      if (!Number.isFinite(_world.x) || !Number.isFinite(_world.y)) continue;
      // Skin lift along outward normal
      raw.push(
        _world.x + _nor.x * SKIN_LIFT,
        _world.y + _nor.y * SKIN_LIFT,
        _world.z + _nor.z * SKIN_LIFT,
        _nor.x,
        _nor.y,
        _nor.z
      );
    }
  });

  const rawN = (raw.length / 6) | 0;
  if (rawN < MIN_PTS) return null;

  // Stratify by Y so feet/head/limbs aren't crushed by torso density
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < rawN; i++) {
    const y = raw[i * 6 + 1]!;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const ySpan = Math.max(1e-3, maxY - minY);
  if (ySpan < 0.5) return null; // collapsed — capsule fallback

  const bands = 10;
  const buckets: number[][] = Array.from({ length: bands }, () => []);
  for (let i = 0; i < rawN; i++) {
    const y = raw[i * 6 + 1]!;
    const b = Math.min(
      bands - 1,
      Math.max(0, Math.floor(((y - minY) / ySpan) * bands))
    );
    buckets[b]!.push(i);
  }

  const per = Math.max(3, Math.ceil(TARGET / bands));
  const picked: number[] = [];
  for (const band of buckets) {
    for (let i = band.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      const t = band[i]!;
      band[i] = band[j]!;
      band[j] = t;
    }
    for (let k = 0; k < Math.min(per, band.length); k++) {
      picked.push(band[k]!);
    }
  }
  while (picked.length > TARGET) {
    picked.splice((Math.random() * picked.length) | 0, 1);
  }
  if (picked.length < MIN_PTS) return null;

  const nPts = picked.length;
  const p = new Float32Array(nPts * 3);
  const nrm = new Float32Array(nPts * 3);
  let cySum = 0;
  minY = Infinity;
  maxY = -Infinity;
  for (let i = 0; i < nPts; i++) {
    const src = picked[i]!;
    const x = raw[src * 6]!;
    const y = raw[src * 6 + 1]!;
    const z = raw[src * 6 + 2]!;
    p[i * 3] = x;
    p[i * 3 + 1] = y;
    p[i * 3 + 2] = z;
    nrm[i * 3] = raw[src * 6 + 3]!;
    nrm[i * 3 + 1] = raw[src * 6 + 4]!;
    nrm[i * 3 + 2] = raw[src * 6 + 5]!;
    cySum += y;
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }

  const k = Math.min(NBR_K, nPts - 1);
  const nbr = new Uint16Array(nPts * k);
  const dist = new Float64Array(nPts);
  const order = new Uint16Array(nPts);
  for (let i = 0; i < nPts; i++) {
    const ix = p[i * 3]!;
    const iy = p[i * 3 + 1]!;
    const iz = p[i * 3 + 2]!;
    for (let j = 0; j < nPts; j++) {
      order[j] = j;
      if (j === i) {
        dist[j] = Infinity;
        continue;
      }
      const dx = p[j * 3]! - ix;
      const dy = p[j * 3 + 1]! - iy;
      const dz = p[j * 3 + 2]! - iz;
      dist[j] = dx * dx + dy * dy + dz * dz;
    }
    for (let s = 0; s < k; s++) {
      let best = s;
      for (let t = s + 1; t < nPts; t++) {
        if (dist[order[t]!]! < dist[order[best]!]!) best = t;
      }
      const tmp = order[s]!;
      order[s] = order[best]!;
      order[best] = tmp;
      nbr[i * k + s] = order[s]!;
    }
  }

  return {
    p,
    n: nrm,
    nbr,
    nPts,
    k,
    cy: cySum / nPts,
    minY,
    maxY,
  };
}

export function nearestShellIndex(
  shell: MeshShell,
  x: number,
  y: number,
  z: number
): number {
  let best = 0;
  let bestD = Infinity;
  for (let i = 0; i < shell.nPts; i++) {
    const dx = shell.p[i * 3]! - x;
    const dy = shell.p[i * 3 + 1]! - y;
    const dz = shell.p[i * 3 + 2]! - z;
    const d = dx * dx + dy * dy + dz * dz;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

export function shellPoint(
  shell: MeshShell,
  i: number,
  out: THREE.Vector3
): void {
  out.set(shell.p[i * 3]!, shell.p[i * 3 + 1]!, shell.p[i * 3 + 2]!);
}

export function shellNormal(
  shell: MeshShell,
  i: number,
  out: THREE.Vector3
): void {
  out.set(shell.n[i * 3]!, shell.n[i * 3 + 1]!, shell.n[i * 3 + 2]!);
}
