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
    array?: ArrayLike<number>;
  } | null;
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
  Mesh: new (geo: unknown, mat: unknown) => {
    castShadow: boolean;
    receiveShadow: boolean;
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

export function mergeGeometries(
  THREE: THREE_NS,
  parts: BufferGeo[]
): BufferGeo | null {
  if (!parts.length) return null;
  const positions: number[] = [];
  const indices: number[] = [];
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
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(new Float32Array(positions), 3)
  );
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}
