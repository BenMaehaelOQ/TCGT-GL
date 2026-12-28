/**
 * Freeform ExtrudeGeometry helpers for the hybrid arena lab.
 *
 * Zero-tolerance seating (aframe extrude language):
 *  - Floors + walls + hall pads: ExtrudeGeometry, bevelEnabled:true
 *  - Wall INNER face sits on floor rim; wall sinks WALL_FLOOR_OVERLAP into floor
 *  - 5u join origin is the floor×wall dihedral (rim @ floorTop) — no plan gap
 *  - Geometry bottom-pinned (no geo.center() float)
 */
import {
  BEVEL_SEGMENTS,
  FLOOR_BEVEL,
  FLOOR_H,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  PARAPET_H,
  SURFACE_CLIFF,
  SURFACE_FLOOR,
  SURFACE_JOIN,
  SURFACE_WALL,
  WALL_BEVEL,
  WALL_FLOOR_OVERLAP,
  WALL_T,
} from './config';
import type { Pt, Pt3 } from './types';

export {
  BEVEL_SEGMENTS,
  FLOOR_BEVEL,
  FLOOR_H,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  PARAPET_H,
  SURFACE_CLIFF,
  SURFACE_FLOOR,
  SURFACE_JOIN,
  SURFACE_WALL,
  WALL_BEVEL,
  WALL_FLOOR_OVERLAP,
  WALL_T,
};

// ── THREE surface (A-Frame window or global) ──────────────────────────────

type THREE_NS = {
  Shape: new () => {
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
    closePath: () => void;
  };
  ExtrudeGeometry: new (
    shape: unknown,
    opts: {
      depth: number;
      bevelEnabled?: boolean;
      bevelThickness?: number;
      bevelSize?: number;
      bevelOffset?: number;
      bevelSegments?: number;
      curveSegments?: number;
      steps?: number;
    }
  ) => {
    rotateX: (a: number) => void;
    rotateY: (a: number) => void;
    translate: (x: number, y: number, z: number) => void;
    center: () => void;
    scale: (x: number, y: number, z: number) => void;
    computeVertexNormals?: () => void;
    computeBoundingBox?: () => void;
    boundingBox?: {
      min: { x: number; y: number; z: number };
      max: { x: number; y: number; z: number };
    } | null;
  };
  BufferGeometry: new () => {
    setAttribute: (n: string, a: unknown) => void;
    setIndex: (a: number[]) => void;
    computeVertexNormals?: () => void;
    scale: (x: number, y: number, z: number) => void;
    translate: (x: number, y: number, z: number) => void;
  };
  Float32BufferAttribute: new (
    arr: number[] | Float32Array,
    itemSize: number
  ) => unknown;
  MeshStandardMaterial: new (opts: object) => {
    polygonOffset?: boolean;
    polygonOffsetFactor?: number;
    polygonOffsetUnits?: number;
  };
  Mesh: new (geo: unknown, mat: unknown) => {
    castShadow: boolean;
    receiveShadow: boolean;
    renderOrder: number;
  };
  DoubleSide: number;
  Color: new (c: string) => unknown;
  CanvasTexture?: new (c: HTMLCanvasElement) => {
    wrapS: number;
    wrapT: number;
    needsUpdate: boolean;
  };
  RepeatWrapping?: number;
};

function getTHREE(): THREE_NS | null {
  const w = window as unknown as {
    AFRAME?: { THREE?: THREE_NS };
    THREE?: THREE_NS;
  };
  return w.AFRAME?.THREE ?? w.THREE ?? null;
}

// ── Bevel ─────────────────────────────────────────────────────────────────

export type BevelOpts = {
  bevelEnabled: boolean;
  bevelThickness: number;
  bevelSize: number;
  bevelOffset: number;
  bevelSegments: number;
  /** Extrude depth so final span after end-bevels ≈ targetHeight. */
  depth: number;
};

/**
 * Safe ExtrudeGeometry bevel params (aframe algorithm).
 * Prefers bevelEnabled:true — only disables when the solid is too thin to
 * chamfer without inverting the contour.
 */
export function computeBevel(
  targetHeight: number,
  halfA: number,
  halfB: number,
  prefer = WALL_BEVEL
): BevelOpts {
  const minHalf = Math.min(Math.abs(halfA), Math.abs(halfB));
  // Stay well inside the shape so 90° miters don't self-intersect
  const maxSize = minHalf * 0.42;
  const maxThick = targetHeight * 0.35;
  let bs = Math.min(prefer, maxSize, maxThick);
  let bt = Math.min(prefer, maxSize, maxThick);

  // Push a minimal bevel whenever the solid can take it (user wants bevels on)
  if (bs < 0.012 && minHalf >= 0.04 && targetHeight >= 0.1) {
    bs = Math.min(0.012, maxSize, maxThick);
    bt = bs;
  }

  if (bs < 0.008 || bt < 0.008 || targetHeight < 0.05) {
    return {
      bevelEnabled: false,
      bevelThickness: 0,
      bevelSize: 0,
      bevelOffset: 0,
      bevelSegments: 0,
      depth: Math.max(0.04, targetHeight),
    };
  }

  return {
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: bs,
    // Negative offset → chamfer INTO the solid, mid silhouette stays put
    bevelOffset: -bs,
    bevelSegments: BEVEL_SEGMENTS,
    depth: Math.max(0.04, targetHeight - 2 * bt),
  };
}

// ── Materials ─────────────────────────────────────────────────────────────

export type MatLayer = 'floor' | 'wall' | 'join';

let sharedAlbedo: { wrapS: number; wrapT: number; needsUpdate: boolean } | null =
  null;

function getSharedAlbedo(THREE: THREE_NS) {
  if (sharedAlbedo) return sharedAlbedo;
  if (!THREE.CanvasTexture) return null;
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 4;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 4, 4);
  const tex = new THREE.CanvasTexture(c);
  if (THREE.RepeatWrapping != null) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  sharedAlbedo = tex;
  return tex;
}

function makeMat(THREE: THREE_NS, color: string, layer: MatLayer = 'floor') {
  const map = getSharedAlbedo(THREE);
  let polygonOffset = false;
  let polygonOffsetFactor = 0;
  let polygonOffsetUnits = 0;
  let renderOrder = 0;
  if (layer === 'wall') {
    polygonOffset = true;
    polygonOffsetFactor = 1;
    polygonOffsetUnits = 1;
    renderOrder = 1;
  } else if (layer === 'join') {
    polygonOffset = true;
    polygonOffsetFactor = 2;
    polygonOffsetUnits = 2;
    renderOrder = 0;
  }

  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    map: map ?? undefined,
    roughness: 0.88,
    metalness: 0.04,
    side: THREE.DoubleSide,
    polygonOffset,
    polygonOffsetFactor,
    polygonOffsetUnits,
  });
  return { mat, renderOrder };
}

function finishMesh(
  mesh: InstanceType<THREE_NS['Mesh']>,
  renderOrder: number
): void {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.renderOrder = renderOrder;
}

type AEntityEl = HTMLElement & {
  setObject3D: (n: string, o: object) => void;
};

function attachMesh(
  root: HTMLElement,
  mesh: InstanceType<THREE_NS['Mesh']>,
  x: number,
  y: number,
  z: number,
  dataAttrs: Record<string, string>,
  rotY = 0
): void {
  const el = document.createElement('a-entity') as AEntityEl;
  el.setAttribute('data-dungeon', '1');
  for (const [k, v] of Object.entries(dataAttrs)) {
    el.setAttribute(k, v);
  }
  el.setAttribute('position', `${x} ${y} ${z}`);
  if (rotY) el.setAttribute('rotation', `0 ${rotY} 0`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

// ── Plan geometry helpers ─────────────────────────────────────────────────

function dedupeClosedRing(pts: readonly Pt[]): Pt[] {
  if (pts.length === 0) return [];
  const out = pts.map((p) => ({ x: p.x, z: p.z }));
  const a = out[0]!;
  const b = out[out.length - 1]!;
  if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) out.pop();
  return out;
}

/** Plan centroid (average of ring vertices). */
function ringCentroid(pts: readonly Pt[]): Pt {
  if (pts.length === 0) return { x: 0, z: 0 };
  let sx = 0;
  let sz = 0;
  for (const p of pts) {
    sx += p.x;
    sz += p.z;
  }
  const n = pts.length;
  return { x: sx / n, z: sz / n };
}

/** Axis-aligned half extents of a plan ring (for computeBevel). */
function ringHalfExtents(pts: readonly Pt[]): { halfX: number; halfZ: number } {
  if (pts.length === 0) return { halfX: 0.1, halfZ: 0.1 };
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return {
    halfX: Math.max(0.04, (maxX - minX) * 0.5),
    halfZ: Math.max(0.04, (maxZ - minZ) * 0.5),
  };
}

/**
 * Closed freeform plan → Shape. Shape X = world X, Shape Y = world −Z.
 * Points are relative to (cx, cz) so the mesh centers at origin before place.
 */
function freeformPlanShape(
  THREE: THREE_NS,
  pts: readonly Pt[],
  cx: number,
  cz: number
): InstanceType<THREE_NS['Shape']> {
  const shape = new THREE.Shape();
  const p0 = pts[0]!;
  shape.moveTo(p0.x - cx, -(p0.z - cz));
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]!;
    shape.lineTo(p.x - cx, -(p.z - cz));
  }
  shape.closePath();
  return shape;
}

/**
 * Shape XY → horizontal XZ, extrude depth → +Y.
 * BOTTOM-PINNED at local y=0 (no geo.center() float).
 * Place entity at (x, yBot, z) so top lands at yBot + targetHeight.
 */
function extrudeUprightPinned(
  THREE: THREE_NS,
  shape: unknown,
  bevel: BevelOpts,
  targetHeight: number
): InstanceType<THREE_NS['ExtrudeGeometry']> {
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: bevel.depth,
    bevelEnabled: bevel.bevelEnabled,
    bevelThickness: bevel.bevelThickness,
    bevelSize: bevel.bevelSize,
    bevelOffset: bevel.bevelOffset,
    bevelSegments: bevel.bevelSegments,
    curveSegments: 1,
    steps: 1,
  });
  // Shape XY, extrude +Z → rotateX(-π/2) maps depth → +Y
  geo.rotateX(-Math.PI / 2);
  if (geo.computeBoundingBox) geo.computeBoundingBox();
  const box = geo.boundingBox;
  if (box) {
    // Pin bottom to y=0; keep plan centroid at local origin
    const midX = (box.min.x + box.max.x) * 0.5;
    const midZ = (box.min.z + box.max.z) * 0.5;
    geo.translate(-midX, -box.min.y, -midZ);
    // Force exact target height if bevel float left a hair of error
    if (geo.computeBoundingBox) geo.computeBoundingBox();
    const b2 = geo.boundingBox;
    if (b2) {
      const got = b2.max.y - b2.min.y;
      if (got > 1e-6 && Math.abs(got - targetHeight) > 1e-4) {
        const sy = targetHeight / got;
        geo.scale(1, sy, 1);
        if (geo.computeBoundingBox) geo.computeBoundingBox();
        const b3 = geo.boundingBox;
        if (b3) geo.translate(0, -b3.min.y, 0);
      }
    }
  }
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

function softFallbackBox(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    depth: number;
    color: string;
    dataAttrs: Record<string, string>;
    rotY?: number;
  }
): void {
  const el = document.createElement('a-box');
  el.setAttribute('data-dungeon', '1');
  for (const [k, v] of Object.entries(opts.dataAttrs)) {
    el.setAttribute(k, v);
  }
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  if (opts.rotY) el.setAttribute('rotation', `0 ${opts.rotY} 0`);
  el.setAttribute('width', String(opts.width));
  el.setAttribute('height', String(opts.height));
  el.setAttribute('depth', String(opts.depth));
  el.setAttribute(
    'material',
    `color: ${opts.color}; roughness: 0.88; metalness: 0.04`
  );
  el.setAttribute('shadow', 'cast: true; receive: true');
  root.appendChild(el);
}

// ── Freeform floor ────────────────────────────────────────────────────────

/**
 * Closed freeform plan polygon extruded upright (+Y) with computeBevel.
 * Never uses a rect shape — outline is the full plan ring.
 */
export function appendFreeformFloor(
  root: HTMLElement,
  opts: {
    outline: Pt[];
    y: number;
    height?: number;
    color?: string;
  }
): void {
  const ring = dedupeClosedRing(opts.outline);
  if (ring.length < 3) return;

  const h = Math.max(0.08, opts.height ?? FLOOR_H);
  const color = opts.color ?? SURFACE_FLOOR;
  const c = ringCentroid(ring);
  const { halfX, halfZ } = ringHalfExtents(ring);

  const THREE = getTHREE();
  if (!THREE?.ExtrudeGeometry) {
    softFallbackBox(root, {
      x: c.x,
      y: opts.y,
      z: c.z,
      width: halfX * 2,
      height: h,
      depth: halfZ * 2,
      color,
      dataAttrs: {
        'data-floor': '1',
        'data-freeform': '1',
      },
    });
    return;
  }

  const bevel = computeBevel(h, halfX, halfZ, FLOOR_BEVEL);
  const shape = freeformPlanShape(THREE, ring, c.x, c.z);
  // opts.y is mesh mid; pin bottom at mid - h/2
  const yBot = opts.y - h * 0.5;
  const geo = extrudeUprightPinned(THREE, shape, bevel, h);
  geo.translate(0, yBot, 0);
  const { mat, renderOrder } = makeMat(THREE, color, 'floor');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  attachMesh(root, mesh, c.x, 0, c.z, {
    'data-floor': '1',
    'data-freeform': '1',
  });
}

// ── Wall / cliff: vertical panels along freeform path ─────────────────────
//
// NOT a horizontal annulus extrude (that makes circular rooms look like
// cylinders). Each edge of the freeform floor rim becomes a vertical wall
// panel — faceted freeform walls rising from the floor outline.

function appendVerticalWallPanel(
  root: HTMLElement,
  opts: {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    yBot: number;
    height: number;
    thickness: number;
    color: string;
    dataAttrs: Record<string, string>;
    layer: MatLayer;
  }
): void {
  const dx = opts.bx - opts.ax;
  const dz = opts.bz - opts.az;
  const len = Math.hypot(dx, dz);
  if (len < 0.06) return;

  const h = Math.max(0.1, opts.height);
  const thick = Math.max(0.06, opts.thickness);
  const mx = (opts.ax + opts.bx) * 0.5;
  const mz = (opts.az + opts.bz) * 0.5;
  const yMid = opts.yBot + h * 0.5;
  // Yaw: panel length along X local → world along (dx,dz)
  const yaw = (Math.atan2(dx, dz) * 180) / Math.PI - 90;

  const THREE = getTHREE();
  if (!THREE?.ExtrudeGeometry) {
    softFallbackBox(root, {
      x: mx,
      y: yMid,
      z: mz,
      width: len,
      height: h,
      depth: thick,
      color: opts.color,
      rotY: yaw,
      dataAttrs: opts.dataAttrs,
    });
    return;
  }

  // Shape in XY: length × thickness (like aframe rect wall, per freeform edge)
  const hx = len * 0.5;
  const hy = thick * 0.5;
  const bevel = computeBevel(h, hx, hy, WALL_BEVEL);
  const shape = new THREE.Shape();
  shape.moveTo(-hx, -hy);
  shape.lineTo(-hx, hy);
  shape.lineTo(hx, hy);
  shape.lineTo(hx, -hy);
  shape.lineTo(-hx, -hy);
  const geo = extrudeUprightPinned(THREE, shape, bevel, h);
  geo.translate(0, opts.yBot, 0);
  const { mat, renderOrder } = makeMat(THREE, opts.color, opts.layer);
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  // Place at plan mid; Y already baked into geo
  void yMid;
  attachMesh(root, mesh, mx, 0, mz, opts.dataAttrs, yaw);
}

/**
 * Freeform wall along a plan path: vertical panels on each edge of the
 * freeform floor rim. Closed paths form a faceted freeform room shell —
 * not a horizontal-ring cylinder.
 */
export function appendFreeformWallRibbon(
  root: HTMLElement,
  opts: {
    path: Pt[];
    yBot: number;
    height: number;
    halfWidth?: number;
    color?: string;
    closed?: boolean;
    dataAttrs?: Record<string, string>;
  }
): void {
  let pts = opts.path.map((p) => ({ x: p.x, z: p.z }));
  const closed = opts.closed ?? false;
  if (closed) {
    pts = dedupeClosedRing(pts);
  }
  if (pts.length < 2) return;

  const thick = Math.max(0.06, (opts.halfWidth ?? WALL_T * 0.5) * 2);
  const color = opts.color ?? SURFACE_WALL;
  const h = Math.max(0.1, opts.height);
  const n = pts.length;
  const segs = closed ? n : n - 1;
  const attrs = {
    'data-edge-wall': '1',
    'data-freeform': '1',
    ...(opts.dataAttrs ?? {}),
  };

  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    appendVerticalWallPanel(root, {
      ax: a.x,
      az: a.z,
      bx: b.x,
      bz: b.z,
      yBot: opts.yBot,
      height: h,
      thickness: thick,
      color,
      dataAttrs: attrs,
      layer: 'wall',
    });
  }
}

/**
 * Cliff face — vertical freeform panels spanning yBot→yTop along the ledge.
 */
export function appendCliffFace(
  root: HTMLElement,
  opts: {
    path: Pt[];
    yBot: number;
    yTop: number;
    halfWidth?: number;
    color?: string;
  }
): void {
  const height = Math.max(0.1, opts.yTop - opts.yBot);
  appendFreeformWallRibbon(root, {
    path: opts.path,
    yBot: opts.yBot,
    height,
    halfWidth: opts.halfWidth ?? WALL_T * 0.5,
    color: opts.color ?? SURFACE_CLIFF,
    closed: false,
    dataAttrs: { 'data-cliff': '1' },
  });
}

// ── Slanted lofted ribbon (ramps / S-slopes) ───────────────────────────────

/**
 * Freeform corridor floor following a 3D centerline.
 * Lofted strip: left/right rails inherit Y from each centerline sample so
 * ramps actually slant. No a-box, no axis-aligned rect.
 */
export function appendSlantedRibbon(
  root: HTMLElement,
  opts: {
    centerline: Pt3[];
    halfWidth: number;
    height?: number;
    color?: string;
  }
): void {
  const cl = opts.centerline;
  if (cl.length < 2) return;

  const w = Math.max(0.04, opts.halfWidth);
  const h = Math.max(0.06, opts.height ?? FLOOR_H);
  const color = opts.color ?? SURFACE_FLOOR;

  // Rails: plan offset; Y follows centerline so ramps slant
  const left: Pt3[] = [];
  const right: Pt3[] = [];
  for (let i = 0; i < cl.length; i++) {
    const p = cl[i]!;
    const p0 = cl[Math.max(0, i - 1)]!;
    const p1 = cl[Math.min(cl.length - 1, i + 1)]!;
    let tx = p1.x - p0.x;
    let tz = p1.z - p0.z;
    const L = Math.hypot(tx, tz) || 1;
    tx /= L;
    tz /= L;
    const nx = -tz;
    const nz = tx;
    left.push({ x: p.x + nx * w, y: p.y, z: p.z + nz * w });
    right.push({ x: p.x - nx * w, y: p.y, z: p.z - nz * w });
  }

  // Entity at plan mean; Y = mean top − half thickness (centerline = floor top)
  let sx = 0;
  let sz = 0;
  let topYSum = 0;
  for (const p of cl) {
    sx += p.x;
    sz += p.z;
    topYSum += p.y;
  }
  const n = cl.length;
  const cx = sx / n;
  const cz = sz / n;
  const placeY = topYSum / n - h * 0.5;
  const pathLen =
    Math.hypot(cl[cl.length - 1]!.x - cl[0]!.x, cl[cl.length - 1]!.z - cl[0]!.z) ||
    1;

  const THREE = getTHREE();
  if (!THREE?.BufferGeometry) {
    softFallbackBox(root, {
      x: cx,
      y: placeY,
      z: cz,
      width: w * 2,
      height: h,
      depth: pathLen,
      color,
      dataAttrs: {
        'data-hall-floor': '1',
        'data-freeform': '1',
      },
    });
    return;
  }

  // Solid prism: top follows centerline Y, bottom = top − height
  // Vertex layout per station i: Ltop, Rtop, Lbot, Rbot
  const positions: number[] = [];
  const indices: number[] = [];
  const m = left.length;

  for (let i = 0; i < m; i++) {
    const Lt = left[i]!;
    const Rt = right[i]!;
    positions.push(Lt.x - cx, Lt.y - placeY, Lt.z - cz);
    positions.push(Rt.x - cx, Rt.y - placeY, Rt.z - cz);
    positions.push(Lt.x - cx, Lt.y - h - placeY, Lt.z - cz);
    positions.push(Rt.x - cx, Rt.y - h - placeY, Rt.z - cz);
  }

  for (let i = 0; i < m - 1; i++) {
    const b = i * 4;
    const b1 = (i + 1) * 4;
    // top
    indices.push(b + 0, b + 1, b1 + 1);
    indices.push(b + 0, b1 + 1, b1 + 0);
    // bottom
    indices.push(b + 2, b1 + 3, b + 3);
    indices.push(b + 2, b1 + 2, b1 + 3);
    // left side
    indices.push(b + 0, b1 + 0, b1 + 2);
    indices.push(b + 0, b1 + 2, b + 2);
    // right side
    indices.push(b + 1, b + 3, b1 + 3);
    indices.push(b + 1, b1 + 3, b1 + 1);
  }
  const last = (m - 1) * 4;
  indices.push(0, 2, 3, 0, 3, 1);
  indices.push(last + 0, last + 1, last + 3, last + 0, last + 3, last + 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();

  const { mat, renderOrder } = makeMat(THREE, color, 'floor');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  attachMesh(root, mesh, cx, placeY, cz, {
    'data-hall-floor': '1',
    'data-freeform': '1',
  });
}

// ── 5-segment parabolic joins ─────────────────────────────────────────────

/**
 * Shared parabolic join profile (XY):
 *   origin at the dihedral edge, +X along surface A, +Y along surface B.
 *   x = s(1-t)² ,  y = s t²   (horizontal at A, vertical at B)
 */
function buildParabolaJoinShape(
  THREE: THREE_NS,
  s: number,
  segs: number
): InstanceType<THREE_NS['Shape']> {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(s, 0);
  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const u = 1 - t;
    shape.lineTo(s * u * u, s * t * t);
  }
  shape.lineTo(0, 0);
  return shape;
}

function extrudeJoinProfile(
  THREE: THREE_NS,
  shape: unknown,
  depth: number
): InstanceType<THREE_NS['ExtrudeGeometry']> {
  // No ExtrudeGeometry bevel — free curve must stay the exact 5u parabola
  // so it matches the 3-way pocket faces (√p+√q=1).
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

/**
 * Dihedral surface join (floor↔wall, floor↔edge, etc.).
 * Local: +X into surface A, +Y along surface B, +Z extrude along the edge.
 */
export function appendSurfaceJoin(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    length: number;
    size: number;
    rotationY: number;
    color: string;
    segments?: number;
    /** When true, parabola goes −Y (floor top → floor outer side). */
    flipY?: boolean;
  }
): void {
  const THREE = getTHREE();
  const len = Math.max(0.08, opts.length);
  const s = Math.max(0.04, opts.size);
  const segs = Math.max(2, opts.segments ?? JOIN_PARABOLA_SEGMENTS);

  if (!THREE?.ExtrudeGeometry) {
    softFallbackBox(root, {
      x: opts.x,
      y: opts.y + s * 0.25,
      z: opts.z,
      width: s * 0.7,
      height: s * 0.7,
      depth: len,
      color: opts.color,
      rotY: opts.rotationY,
      dataAttrs: {
        'data-surface-join': '1',
        'data-freeform': '1',
      },
    });
    return;
  }

  const shape = buildParabolaJoinShape(THREE, s, segs);
  const geo = extrudeJoinProfile(THREE, shape, len);
  if (opts.flipY) geo.scale(1, -1, 1);

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'join');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  attachMesh(
    root,
    mesh,
    opts.x,
    opts.y,
    opts.z,
    {
      'data-surface-join': '1',
      'data-freeform': '1',
    },
    opts.rotationY
  );
}

/**
 * Vertical wall↔wall join at a corner (same parabola, extruded up).
 */
export function appendVerticalCornerJoin(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    height: number;
    size: number;
    rotationY: number;
    color: string;
    segments?: number;
  }
): void {
  const THREE = getTHREE();
  const h = Math.max(0.08, opts.height);
  const s = Math.max(0.04, opts.size);
  const segs = Math.max(2, opts.segments ?? JOIN_PARABOLA_SEGMENTS);

  if (!THREE?.ExtrudeGeometry) {
    return;
  }

  const shape = buildParabolaJoinShape(THREE, s, segs);
  const geo = extrudeJoinProfile(THREE, shape, h);
  geo.rotateX(-Math.PI / 2);
  if (geo.computeVertexNormals) geo.computeVertexNormals();

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'join');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  attachMesh(
    root,
    mesh,
    opts.x,
    opts.y,
    opts.z,
    {
      'data-surface-join': '1',
      'data-freeform': '1',
    },
    opts.rotationY
  );
}

/**
 * 3-way pocket: solid √(x/s)+√(y/s)+√(z/s) ≤ 1 matching 5u join edges.
 */
function createParabolic3WaySolid(
  THREE: THREE_NS,
  s: number,
  segs: number
): InstanceType<THREE_NS['BufferGeometry']> {
  const n = Math.max(2, segs);
  const vertIndex: number[][] = [];
  const positions: number[] = [0, 0, 0];

  let next = 1;
  for (let i = 0; i <= n; i++) {
    vertIndex[i] = [];
    for (let j = 0; j <= n - i; j++) {
      const u = i / n;
      const v = j / n;
      const w = 1 - u - v;
      positions.push(s * u * u, s * v * v, s * w * w);
      vertIndex[i]![j] = next++;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n - i; j++) {
      const a = vertIndex[i]![j]!;
      const b = vertIndex[i + 1]![j]!;
      const c = vertIndex[i]![j + 1]!;
      indices.push(a, b, c);
      indices.push(0, b, a);
      indices.push(0, c, b);
      indices.push(0, a, c);

      if (j + 1 <= n - (i + 1)) {
        const d = vertIndex[i + 1]![j + 1]!;
        indices.push(b, d, c);
        indices.push(0, d, b);
        indices.push(0, c, d);
        indices.push(0, b, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

function createParabolic2WaySolid(
  THREE: THREE_NS,
  s: number,
  segs: number
): InstanceType<THREE_NS['BufferGeometry']> {
  const n = Math.max(2, segs);
  const positions: number[] = [];
  const indices: number[] = [];
  const ring: { x: number; y: number }[] = [
    { x: 0, y: 0 },
    { x: s, y: 0 },
  ];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    ring.push({ x: s * u * u, y: s * t * t });
  }
  const half = 0.02;
  const m = ring.length;
  for (const p of ring) positions.push(p.x, p.y, 0);
  for (const p of ring) positions.push(p.x, p.y, half);
  for (let i = 1; i < m - 1; i++) {
    indices.push(0, i, i + 1);
    indices.push(m, m + i + 1, m + i);
  }
  for (let i = 0; i < m; i++) {
    const j = (i + 1) % m;
    indices.push(i, j, m + j);
    indices.push(i, m + j, m + i);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

export function appendJoinPocket(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    radius: number;
    rotationY: number;
    color: string;
    kind?: '2' | '3';
    flipY?: boolean;
    segments?: number;
  }
): void {
  const THREE = getTHREE();
  const r = Math.max(0.04, opts.radius);
  const segs = Math.max(2, opts.segments ?? JOIN_PARABOLA_SEGMENTS);
  const kind = opts.kind ?? '3';

  if (!THREE?.BufferGeometry) {
    return;
  }

  const geo =
    kind === '2'
      ? createParabolic2WaySolid(THREE, r, segs)
      : createParabolic3WaySolid(THREE, r, segs);

  if (kind === '3') {
    geo.scale(1, 1, -1);
  }
  if (opts.flipY) geo.scale(1, -1, 1);
  if (geo.computeVertexNormals) geo.computeVertexNormals();

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'join');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);

  const el = document.createElement('a-entity') as AEntityEl;
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-join-pocket', kind);
  el.setAttribute('data-freeform', '1');
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  if (opts.rotationY) el.setAttribute('rotation', `0 ${opts.rotationY} 0`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

// ── Joins along freeform path ─────────────────────────────────────────────

/** Only real corners get vertical poles — dense 12° outline samples never do. */
const TURN_MIN_DEG = 42;

function segTurnDeg(a: Pt, b: Pt, c: Pt): number {
  const ax = b.x - a.x;
  const az = b.z - a.z;
  const bx = c.x - b.x;
  const bz = c.z - b.z;
  const la = Math.hypot(ax, az) || 1;
  const lb = Math.hypot(bx, bz) || 1;
  const dot = Math.max(-1, Math.min(1, (ax * bx + az * bz) / (la * lb)));
  return (Math.acos(dot) * 180) / Math.PI;
}

/**
 * Normalize into-walk normal for a segment, preferring the path-level hint.
 */
function intoForSegment(
  a: Pt,
  b: Pt,
  hintX: number,
  hintZ: number
): { nx: number; nz: number } {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const L = Math.hypot(dx, dz) || 1;
  // Left normal of A→B
  let nx = -dz / L;
  let nz = dx / L;
  if (nx * hintX + nz * hintZ < 0) {
    nx = -nx;
    nz = -nz;
  }
  // Soft blend with path hint when hint is non-zero
  const hL = Math.hypot(hintX, hintZ);
  if (hL > 1e-6) {
    const hx = hintX / hL;
    const hz = hintZ / hL;
    nx = nx * 0.55 + hx * 0.45;
    nz = nz * 0.55 + hz * 0.45;
    const nL = Math.hypot(nx, nz) || 1;
    nx /= nL;
    nz /= nL;
  }
  return { nx, nz };
}

/**
 * Place 5u surface joins along a freeform path.
 *
 * Full segment length (no corner trim) so free curves reach the pocket —
 * the aframe lesson that partial runs left gaps.
 * At sharp turns (>25°): vertical corner join + 3-way pocket.
 */
export function emitJoinsAlongPath(
  root: HTMLElement,
  opts: {
    path: Pt[];
    y: number;
    intoX: number;
    intoZ: number;
    lengthMode: 'segments';
    size?: number;
    color?: string;
    closed?: boolean;
    /** Wall rise for vertical corner joins (default PARAPET_H). */
    wallHeight?: number;
  }
): void {
  // lengthMode 'segments' = full segment runs (no corner trim)
  if (opts.lengthMode !== 'segments') return;

  let pts = opts.path.map((p) => ({ x: p.x, z: p.z }));
  const closed = opts.closed ?? false;
  if (closed) {
    pts = dedupeClosedRing(pts);
    if (pts.length < 3) return;
  } else if (pts.length < 2) {
    return;
  }

  const s = Math.max(0.04, opts.size ?? FLOOR_WALL_JOIN);
  const color = opts.color ?? SURFACE_JOIN;
  const wallH = Math.max(0.2, opts.wallHeight ?? PARAPET_H);
  const n = pts.length;
  const segCount = closed ? n : n - 1;

  // Segment joins — full length, no trim
  for (let i = 0; i < segCount; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;

    const ux = dx / len;
    const uz = dz / len;
    const { nx, nz } = intoForSegment(a, b, opts.intoX, opts.intoZ);

    // Origin at segment start on the dihedral edge (into side of wall face)
    const ox = a.x + nx * WALL_T;
    const oz = a.z + nz * WALL_T;

    // yaw: local +X → into; flip 180 if extrude +Z runs against the segment
    // Three.js R_y(θ): local (0,0,1) → (sin θ, 0, cos θ)
    let jRot = (Math.atan2(-nz, nx) * 180) / Math.PI;
    const alongX = Math.sin((jRot * Math.PI) / 180);
    const alongZ = Math.cos((jRot * Math.PI) / 180);
    if (alongX * ux + alongZ * uz < 0) jRot += 180;

    appendSurfaceJoin(root, {
      x: ox,
      y: opts.y,
      z: oz,
      length: len,
      size: s,
      rotationY: jRot,
      color,
      segments: JOIN_PARABOLA_SEGMENTS,
    });
  }

  // Sharp turns only → soft 5u pocket (no full-height vertical pole posts).
  // Full-height corner extrudes looked like a forest of poles on blocky paths.
  const cornerIndices: number[] = [];
  if (closed) {
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n]!;
      const p = pts[i]!;
      const next = pts[(i + 1) % n]!;
      if (segTurnDeg(prev, p, next) >= TURN_MIN_DEG) cornerIndices.push(i);
    }
  } else {
    for (let i = 1; i < n - 1; i++) {
      if (segTurnDeg(pts[i - 1]!, pts[i]!, pts[i + 1]!) >= TURN_MIN_DEG) {
        cornerIndices.push(i);
      }
    }
  }

  for (const i of cornerIndices) {
    const p = pts[i]!;
    const prev = pts[(i - 1 + n) % n]!;
    const next = pts[(i + 1) % n]!;
    const n1 = intoForSegment(prev, p, opts.intoX, opts.intoZ);
    const n2 = intoForSegment(p, next, opts.intoX, opts.intoZ);
    let inx = n1.nx + n2.nx;
    let inz = n1.nz + n2.nz;
    const iL = Math.hypot(inx, inz) || 1;
    inx /= iL;
    inz /= iL;
    const rot = (Math.atan2(-inz, inx) * 180) / Math.PI;
    const px = p.x + inx * WALL_T;
    const pz = p.z + inz * WALL_T;

    // Short vertical fillet only (join size), not full wall-height pole
    appendVerticalCornerJoin(root, {
      x: px,
      y: opts.y,
      z: pz,
      height: Math.min(wallH, s * 2.2) + WALL_FLOOR_OVERLAP,
      size: s,
      rotationY: rot,
      color: opts.color ?? SURFACE_JOIN,
      segments: JOIN_PARABOLA_SEGMENTS,
    });
    appendJoinPocket(root, {
      x: px,
      y: opts.y,
      z: pz,
      radius: s,
      rotationY: rot,
      color,
      kind: '3',
      segments: JOIN_PARABOLA_SEGMENTS,
    });
  }
}
