/**
 * Ghost overhead terrain shells (support undersides) when they sit above the
 * player head — readable undercroft without dual walk / X-ray of whole arena.
 *
 * Presentation only. Nav stays on floorHeights.
 *
 * FPS: cache overhead meshes once; only touch materials when opacity changes.
 * Hy5 ship has no overhead meshes → first pass is empty forever.
 */
import type * as THREE from 'three';

/** Residual opacity when fully overhead (matches wall ghost floor feel). */
export const OVERHEAD_GHOST_OPACITY = 0.22;
/** Fully opaque when player is above the shelf. */
export const OVERHEAD_OPAQUE = 1;
/** Soft band: start fading when shelf is this far above head. */
export const OVERHEAD_FADE_EPS = 0.15;

type OverheadEntry = {
  mesh: THREE.Mesh;
  shelfY: number;
  /** Last applied opacity (avoid mat.needsUpdate spam). */
  lastOpacity: number;
};

/** WeakMap so dispose/rebuild of root drops cache without manual teardown. */
const cacheByRoot = new WeakMap<object, OverheadEntry[] | null>();

export function isOverheadMesh(obj: THREE.Object3D): boolean {
  if (obj.userData?.overhead === true) return true;
  return obj.name === 'arena-support-underside';
}

function collectOverhead(root: THREE.Object3D): OverheadEntry[] {
  const out: OverheadEntry[] = [];
  root.traverse((obj) => {
    if (!isOverheadMesh(obj)) return;
    const mesh = obj as THREE.Mesh;
    const shelfY =
      typeof mesh.userData.shelfY === 'number' &&
      Number.isFinite(mesh.userData.shelfY)
        ? (mesh.userData.shelfY as number)
        : Number.NaN;
    out.push({ mesh, shelfY, lastOpacity: Number.NaN });
  });
  return out;
}

/**
 * Set opacity on overhead meshes under `root`.
 * When shelfY > headY + eps → ghost; otherwise opaque.
 */
export function applyOverheadFade(
  root: THREE.Object3D | null | undefined,
  headY: number
): void {
  if (!root) return;

  let list = cacheByRoot.get(root);
  if (list === undefined) {
    list = collectOverhead(root);
    // null sentinel: empty (hy5) — never traverse again
    cacheByRoot.set(root, list.length === 0 ? null : list);
    if (list.length === 0) return;
  } else if (list === null) {
    return;
  }

  for (const e of list) {
    const shelfY = Number.isFinite(e.shelfY) ? e.shelfY : headY + 1;
    const overhead = shelfY > headY + OVERHEAD_FADE_EPS;
    const opacity = overhead ? OVERHEAD_GHOST_OPACITY : OVERHEAD_OPAQUE;
    if (e.lastOpacity === opacity) continue;
    e.lastOpacity = opacity;

    const mats = Array.isArray(e.mesh.material)
      ? e.mesh.material
      : [e.mesh.material];
    for (const m of mats) {
      if (!m || typeof (m as THREE.Material).opacity !== 'number') continue;
      const mat = m as THREE.MeshLambertMaterial;
      mat.transparent = true;
      mat.opacity = opacity;
      // While ghosted, stop writing depth so undercroft draws through
      mat.depthWrite = !overhead;
      mat.needsUpdate = true;
    }
  }
}

/** Test / arena rebuild: drop cached overhead list for a root. */
export function clearOverheadFadeCache(
  root: THREE.Object3D | null | undefined
): void {
  if (root) cacheByRoot.delete(root);
}
