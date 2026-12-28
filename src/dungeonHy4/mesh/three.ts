/**
 * Minimal THREE surface (A-Frame window) + merge + wall end-cap bevel.
 */
import { BEVEL_SEGMENTS, FLOOR_BEVEL, WALL_BEVEL } from '../config';

export type BufferGeo = {
  setAttribute: (n: string, a: unknown) => void;
  setIndex: (a: number[] | unknown) => void;
  getAttribute: (n: string) => {
    count: number;
    getX: (i: number) => number;
    getY: (i: number) => number;
    getZ: (i: number) => number;
    setXYZ: (i: number, x: number, y: number, z: number) => void;
    needsUpdate?: boolean;
    array?: ArrayLike<number>;
  } | null;
  clone: () => BufferGeo;
  computeBoundingSphere?: () => void;
  index: {
    count: number;
    getX: (i: number) => number;
    array?: ArrayLike<number>;
  } | null;
  rotateX: (a: number) => void;
  rotateY: (a: number) => void;
  translate: (x: number, y: number, z: number) => void;
  scale: (x: number, y: number, z: number) => void;
  computeVertexNormals?: () => void;
  dispose?: () => void;
};

export type THREE_NS = {
  Shape: new () => {
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    closePath: () => void;
  };
  ExtrudeGeometry: new (shape: unknown, opts: Record<string, unknown>) => BufferGeo;
  BufferGeometry: new () => BufferGeo;
  Float32BufferAttribute: new (
    arr: number[] | Float32Array,
    itemSize: number
  ) => unknown;
  MeshStandardMaterial: new (opts: object) => unknown;
  MeshBasicMaterial: new (opts: object) => unknown;
  Mesh: new (geo: unknown, mat: unknown) => {
    name: string;
    visible: boolean;
    frustumCulled: boolean;
    castShadow: boolean;
    receiveShadow: boolean;
    geometry: BufferGeo;
  };
  Color: new (c: string) => unknown;
  DoubleSide: number;
};

export type BevelOpts = {
  bevelEnabled: boolean;
  bevelThickness: number;
  bevelSize: number;
  bevelOffset: number;
  bevelSegments: number;
  depth: number;
};

export function getTHREE(): THREE_NS | null {
  const w = window as unknown as {
    AFRAME?: { THREE?: THREE_NS };
    THREE?: THREE_NS;
  };
  return w.AFRAME?.THREE ?? w.THREE ?? null;
}

/**
 * End-cap softener for densified rim segments.
 * Floor↔wall 5u cove lives in the wall shape profile (XY), not here.
 * Cap end bevel so densify edges (~0.08m) stay mostly solid depth.
 */
export function wallSegmentBevel(
  edgeLen: number,
  halfA: number,
  halfB: number
): BevelOpts {
  const prefer = Math.max(WALL_BEVEL, FLOOR_BEVEL * 0.75);
  const maxEnd = Math.max(0.004, edgeLen * 0.06);
  const minHalf = Math.min(Math.abs(halfA), Math.abs(halfB));
  const maxSize = minHalf * 0.42;
  let bs = Math.min(prefer, maxSize, maxEnd);
  if (bs < 0.004 || edgeLen < 0.03) {
    return {
      bevelEnabled: false,
      bevelThickness: 0,
      bevelSize: 0,
      bevelOffset: 0,
      bevelSegments: 0,
      depth: Math.max(0.02, edgeLen),
    };
  }
  return {
    bevelEnabled: true,
    bevelThickness: bs,
    bevelSize: bs,
    bevelOffset: -bs,
    bevelSegments: BEVEL_SEGMENTS,
    depth: Math.max(0.02, edgeLen - 2 * bs),
  };
}

export type MergeGeoOpts = {
  /**
   * Weld coincident positions before normals.
   * Required for continuous lighting across wall segment seams — without
   * weld, each extrude keeps unique verts and lights as a separate facet.
   * Do **not** weld floors+walls together (softens the floor/wall hard edge).
   */
  weld?: boolean;
  /** Position quantize for weld keys (meters). Default 1mm. */
  weldEps?: number;
};

/**
 * Collapse positions within eps so shared edges average normals.
 * `computeVertexNormals` only smooths faces that share the same index —
 * concat-only merge leaves every wall segment as an independent light strip.
 */
function weldPositionBuffer(
  positions: number[],
  indices: number[],
  eps: number
): { positions: number[]; indices: number[] } {
  const inv = 1 / Math.max(1e-9, eps);
  const keyToNew = new Map<string, number>();
  const outPos: number[] = [];
  const remap = new Int32Array((positions.length / 3) | 0);
  for (let i = 0; i < remap.length; i++) {
    const x = positions[i * 3]!;
    const y = positions[i * 3 + 1]!;
    const z = positions[i * 3 + 2]!;
    const key = `${Math.round(x * inv)},${Math.round(y * inv)},${Math.round(z * inv)}`;
    let ni = keyToNew.get(key);
    if (ni == null) {
      ni = (outPos.length / 3) | 0;
      keyToNew.set(key, ni);
      outPos.push(x, y, z);
    }
    remap[i] = ni;
  }
  const outIdx: number[] = new Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    outIdx[i] = remap[indices[i]!]!;
  }
  return { positions: outPos, indices: outIdx };
}

export function mergeGeometries(
  THREE: THREE_NS,
  parts: BufferGeo[],
  opts?: MergeGeoOpts
): BufferGeo | null {
  if (!parts.length) return null;
  let positions: number[] = [];
  let indices: number[] = [];
  let base = 0;
  for (const g of parts) {
    const pos = g.getAttribute('position');
    if (!pos || pos.count < 3) {
      g.dispose?.();
      continue;
    }
    for (let i = 0; i < pos.count; i++) {
      positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    }
    const idx = g.index;
    if (idx && idx.count > 0) {
      for (let i = 0; i < idx.count; i++) {
        indices.push(idx.getX(i) + base);
      }
    } else {
      for (let i = 0; i + 2 < pos.count; i += 3) {
        indices.push(base + i, base + i + 1, base + i + 2);
      }
    }
    base += pos.count;
    g.dispose?.();
  }
  if (positions.length < 9 || indices.length < 3) return null;

  if (opts?.weld) {
    const welded = weldPositionBuffer(
      positions,
      indices,
      opts.weldEps ?? 1e-3
    );
    positions = welded.positions;
    indices = welded.indices;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  // Always recompute on the final index topology (welded or not)
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}
