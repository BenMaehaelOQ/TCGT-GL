/**
 * THREE ExtrudeGeometry helpers for floors + walls + outer-corner joints.
 *
 * Bevel strategy (A-Frame's THREE ExtrudeGeometry):
 * - bevelOffset = -bevelSize keeps the mid-body silhouette at the intended
 *   footprint (no outward grow that used to wreck wall flush).
 * - depth is reduced by 2×bevelThickness so final height after both end
 *   bevels still matches the requested height.
 * - bevelSize is clamped under min(half-width, half-depth) so thin walls
 *   don't invert the contour (the old "bevel disappeared / exploded" failure).
 */

export const FLOOR_H = 0.4;
export const WALL_T = 0.35;
/** Parapet height on the top story (no floor above). */
export const PARAPET_H = 2.6;
/**
 * Outer-corner planar chamfer size (meters). Full thickness → clean 45°
 * hypotenuse that melds the two wall ends.
 */
export const CORNER_BEVEL = WALL_T;

/** Preferred ExtrudeGeometry edge soft amount (floors). */
export const FLOOR_BEVEL = 0.08;
/** Preferred ExtrudeGeometry edge soft amount (walls / joints). */
export const WALL_BEVEL = 0.06;
/** Bevel layers — 2 is a clean chamfer, 3+ reads rounder. */
export const BEVEL_SEGMENTS = 2;
/**
 * Floor-top ↔ wall-bottom interior cove size (meters) — rise and run.
 * Fills the hard 90° where floor inside top meets wall inside bottom.
 */
export const FLOOR_WALL_JOIN = 0.4;
/** Quadratic segments on the cove parabola (floor-horizontal → wall-vertical). */
export const JOIN_PARABOLA_SEGMENTS = 5;
/** How far the wall sinks into the floor so bevels interpenetrate. */
export const WALL_FLOOR_OVERLAP = 0.03;

type THREE_NS = {
  Shape: new () => {
    moveTo: (x: number, y: number) => void;
    lineTo: (x: number, y: number) => void;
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
  };
  SphereGeometry: new (
    radius: number,
    widthSegments: number,
    heightSegments: number,
    phiStart?: number,
    phiLength?: number,
    thetaStart?: number,
    thetaLength?: number
  ) => {
    rotateX: (a: number) => void;
    rotateY: (a: number) => void;
    rotateZ: (a: number) => void;
    translate: (x: number, y: number, z: number) => void;
    scale: (x: number, y: number, z: number) => void;
    computeVertexNormals?: () => void;
    deleteAttribute?: (n: string) => void;
    attributes: {
      position: {
        count: number;
        getX: (i: number) => number;
        getY: (i: number) => number;
        getZ: (i: number) => number;
      };
    };
    index: {
      count: number;
      getX: (i: number) => number;
    } | null;
  };
  BufferGeometry: new () => {
    setAttribute: (n: string, a: unknown) => void;
    setIndex: (a: number[]) => void;
    computeVertexNormals?: () => void;
    rotateX: (a: number) => void;
    rotateY: (a: number) => void;
    scale: (x: number, y: number, z: number) => void;
    translate: (x: number, y: number, z: number) => void;
  };
  Float32BufferAttribute: new (arr: number[] | Float32Array, itemSize: number) => unknown;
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
 * Safe ExtrudeGeometry bevel params for a shape of given half-extents.
 * Returns bevelEnabled:false if the solid is too small to bevel cleanly.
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
  const bs = Math.min(prefer, maxSize, maxThick);
  const bt = Math.min(prefer, maxSize, maxThick);

  if (bs < 0.012 || bt < 0.012 || targetHeight < 0.06) {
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

function getTHREE(): THREE_NS | null {
  const w = window as unknown as {
    AFRAME?: { THREE?: THREE_NS };
    THREE?: THREE_NS;
  };
  return w.AFRAME?.THREE ?? w.THREE ?? null;
}

function attachMesh(
  root: HTMLElement,
  mesh: InstanceType<THREE_NS['Mesh']>,
  x: number,
  y: number,
  z: number,
  rotY = 0
): void {
  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('position', `${x} ${y} ${z}`);
  if (rotY) el.setAttribute('rotation', `0 ${rotY} 0`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

/**
 * Surface layer for depth bias / draw order.
 * Coplanar floor + join used to z-fight; shared params + polygonOffset clips that.
 */
export type MatLayer = 'floor' | 'wall' | 'join';

/** One shared white map so every mesh samples the same “texture”. */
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
  // Flat white — color tint does the work; identical map kills sampler variance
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

/**
 * Unified material: same map / roughness / metalness for every dungeon surface.
 * Layer only changes polygonOffset + renderOrder so coplanar overlaps resolve
 * (floor wins the pad plane; joins bias in front of walls where they climb).
 */
function makeMat(
  THREE: THREE_NS,
  color: string,
  layer: MatLayer = 'floor'
) {
  const map = getSharedAlbedo(THREE);
  // Depth bias: positive = push away from camera (behind), negative = pull forward
  let polygonOffset = false;
  let polygonOffsetFactor = 0;
  let polygonOffsetUnits = 0;
  let renderOrder = 0;
  if (layer === 'wall') {
    // Slightly behind floors at any shared lip
    polygonOffset = true;
    polygonOffsetFactor = 1;
    polygonOffsetUnits = 1;
    renderOrder = 1;
  } else if (layer === 'join') {
    // Push join depth back so coplanar floor/wall faces win (clips the
    // double-draw). Free curve still shows where it leaves the pad plane.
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

function rectShape(
  THREE: THREE_NS,
  halfX: number,
  halfY: number
): InstanceType<THREE_NS['Shape']> {
  const shape = new THREE.Shape();
  shape.moveTo(-halfX, -halfY);
  shape.lineTo(-halfX, halfY);
  shape.lineTo(halfX, halfY);
  shape.lineTo(halfX, -halfY);
  shape.lineTo(-halfX, -halfY);
  return shape;
}

function extrudeUpright(
  THREE: THREE_NS,
  shape: unknown,
  bevel: BevelOpts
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
  // Shape XY → horizontal XZ, extrude depth → +Y
  geo.rotateX(-Math.PI / 2);
  geo.center();
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

/** Floor pad — ExtrudeGeometry with soft top/bottom edge bevel. */
export function appendFloorTile(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    depth: number;
    height: number;
    color: string;
  }
): void {
  const THREE = getTHREE();
  const w = Math.max(0.08, opts.width);
  const d = Math.max(0.08, opts.depth);
  const h = Math.max(0.08, opts.height);

  if (!THREE?.ExtrudeGeometry) {
    const el = document.createElement('a-box');
    el.setAttribute('data-dungeon', '1');
    el.setAttribute('data-floor', '1');
    el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
    el.setAttribute('width', String(w));
    el.setAttribute('height', String(h));
    el.setAttribute('depth', String(d));
    el.setAttribute(
      'material',
      `color: ${opts.color}; roughness: 0.9; metalness: 0.04`
    );
    el.setAttribute('shadow', 'cast: true; receive: true');
    root.appendChild(el);
    return;
  }

  const hx = w * 0.5;
  const hy = d * 0.5;
  const bevel = computeBevel(h, hx, hy, FLOOR_BEVEL);
  const shape = rectShape(THREE, hx, hy);
  const geo = extrudeUpright(THREE, shape, bevel);

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'floor');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-floor', '1');
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

/**
 * Vertical wall panel — ExtrudeGeometry with soft edge bevels.
 * Callers shorten length at convex corners so a corner joint owns the turn.
 */
export function appendExtrudedWall(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    length: number;
    height: number;
    thickness: number;
    rotationY: number;
    color: string;
  }
): void {
  const THREE = getTHREE();
  const len = Math.max(0.08, opts.length);
  const thick = Math.max(0.06, opts.thickness);
  const h = Math.max(0.1, opts.height);

  if (!THREE?.ExtrudeGeometry) {
    const el = document.createElement('a-box');
    el.setAttribute('data-dungeon', '1');
    el.setAttribute('data-edge-wall', '1');
    el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
    el.setAttribute('rotation', `0 ${opts.rotationY} 0`);
    el.setAttribute('width', String(len));
    el.setAttribute('height', String(h));
    el.setAttribute('depth', String(thick));
    el.setAttribute(
      'material',
      `color: ${opts.color}; roughness: 0.88; metalness: 0.04`
    );
    el.setAttribute('shadow', 'cast: true; receive: true');
    root.appendChild(el);
    return;
  }

  const hx = len * 0.5;
  const hy = thick * 0.5;
  const bevel = computeBevel(h, hx, hy, WALL_BEVEL);
  const shape = rectShape(THREE, hx, hy);
  const geo = extrudeUpright(THREE, shape, bevel);

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'wall');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  attachMesh(root, mesh, opts.x, opts.y, opts.z, opts.rotationY);
}

/**
 * Convex outer-corner joint: WALL_T × WALL_T post with outer 45° planar
 * chamfer, plus ExtrudeGeometry bevels on the remaining edges.
 *
 * Default local outer faces +X / +Z (NE). rotationY maps that to SE/SW/NW.
 */
export function appendCornerJoint(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    height: number;
    thickness: number;
    /** Degrees: 0=NE, 90=SE, 180=SW, 270=NW */
    rotationY: number;
    color: string;
    bevel?: number;
  }
): void {
  const THREE = getTHREE();
  const T = Math.max(0.06, opts.thickness);
  const h = Math.max(0.1, opts.height);
  const planar = Math.min(T * 0.98, Math.max(0.04, opts.bevel ?? CORNER_BEVEL));

  if (!THREE?.ExtrudeGeometry) {
    const el = document.createElement('a-box');
    el.setAttribute('data-dungeon', '1');
    el.setAttribute('data-corner-joint', '1');
    el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
    el.setAttribute('rotation', `0 ${opts.rotationY} 0`);
    el.setAttribute('width', String(T));
    el.setAttribute('height', String(h));
    el.setAttribute('depth', String(T));
    el.setAttribute(
      'material',
      `color: ${opts.color}; roughness: 0.88; metalness: 0.04`
    );
    el.setAttribute('shadow', 'cast: true; receive: true');
    root.appendChild(el);
    return;
  }

  const half = T * 0.5;
  // Shape plane (sx, sy) → world (X, −Z) after rotateX(-π/2).
  // Outer NE corner in world (+X,+Z) = shape (+half, −half).
  const shape = new THREE.Shape();
  shape.moveTo(-half, -half); // NW
  shape.lineTo(-half, half); // SW
  shape.lineTo(half, half); // SE
  // Outer NE planar chamfer (hypotenuse meld face)
  shape.lineTo(half, -half + planar);
  shape.lineTo(half - planar, -half);
  shape.lineTo(-half, -half);

  // Triangle/pentagon is skinny — clamp bevel against inradius-ish half size
  const bevel = computeBevel(h, half * 0.55, half * 0.55, WALL_BEVEL * 0.85);
  const geo = extrudeUpright(THREE, shape, bevel);

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'wall');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);
  attachMesh(root, mesh, opts.x, opts.y, opts.z, opts.rotationY);
}

/**
 * Shared parabolic join profile (XY):
 *   origin at the dihedral edge, +X along surface A, +Y along surface B.
 *   Floor leg → quadratic Bezier (s,0)→(0,0)→(0,s) → close.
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
  depth: number,
  _s: number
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
 *
 * Local: +X along surface A (into room / along floor), +Y along surface B
 * (up the wall, or down the floor side if flipY), +Z extrude along the edge.
 *
 * flipY: open floor rims — roll over the lip instead of climbing a wall.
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
    const el = document.createElement('a-box');
    el.setAttribute('data-dungeon', '1');
    el.setAttribute('data-surface-join', '1');
    el.setAttribute('position', `${opts.x} ${opts.y + s * 0.25} ${opts.z}`);
    el.setAttribute('rotation', `0 ${opts.rotationY} 45`);
    el.setAttribute('width', String(s * 0.7));
    el.setAttribute('height', String(s * 0.7));
    el.setAttribute('depth', String(len));
    el.setAttribute(
      'material',
      `color: ${opts.color}; roughness: 0.9; metalness: 0.04`
    );
    el.setAttribute('shadow', 'cast: true; receive: true');
    root.appendChild(el);
    return;
  }

  const shape = buildParabolaJoinShape(THREE, s, segs);
  const geo = extrudeJoinProfile(THREE, shape, len, s);
  if (opts.flipY) geo.scale(1, -1, 1);

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'join');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);

  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-surface-join', '1');
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  if (opts.rotationY) el.setAttribute('rotation', `0 ${opts.rotationY} 0`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

/** @deprecated alias — floor↔wall uses appendSurfaceJoin */
export function appendFloorWallJoin(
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
  }
): void {
  appendSurfaceJoin(root, opts);
}

/**
 * Vertical wall↔wall join at a 90° corner (same parabola, extruded up).
 *
 * Local after rotateX(-90): profile in XZ, +Y = up.
 * Profile fills the interior angle: +X and −Z legs (before yaw).
 * Caller sets rotationY / position at the interior corner of the two walls.
 * Height should leave room for floor/ceiling pockets (trim by `size` ends).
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
  // Same 5u as horizontal joins + 3-way pocket
  const segs = Math.max(2, opts.segments ?? JOIN_PARABOLA_SEGMENTS);

  if (!THREE?.ExtrudeGeometry) {
    return;
  }

  // Profile = same 5u parabola; after rotateX(-90) it lies in the horizontal
  // plane as the wall↔wall fillet (intoA, intoB) — matches pocket floor face.
  const shape = buildParabolaJoinShape(THREE, s, segs);
  const geo = extrudeJoinProfile(THREE, shape, h, s);
  geo.rotateX(-Math.PI / 2);
  if (geo.computeVertexNormals) geo.computeVertexNormals();

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'join');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);

  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-surface-join', '1');
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  if (opts.rotationY) el.setAttribute('rotation', `0 ${opts.rotationY} 0`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

/**
 * 3-way pocket whose free edges are the same 5u parabolas as the joins.
 *
 * Linear join free curve (segs samples):
 *   t=i/segs → (s(1-t)², s t²)  with √(p/s)+√(q/s)=1
 *
 * Pocket free surface:
 *   √(x/s)+√(y/s)+√(z/s)=1
 *   x=s u², y=s v², z=s w², u+v+w=1
 *
 * Face match (why horizontals + vertical all lead in):
 *   y=0 (floor)     → √(x/s)+√(z/s)=1  = vertical join profile
 *   z=0 (wall B)    → √(x/s)+√(y/s)=1  = horizontal join A profile
 *   x=0 (wall A)    → √(y/s)+√(z/s)=1  = horizontal join B profile
 *
 * Boundary edges use u=i/n so vertices coincide with parabolaSamples of the runs.
 */
function createParabolic3WaySolid(
  THREE: THREE_NS,
  s: number,
  segs: number
): InstanceType<THREE_NS['BufferGeometry']> {
  const n = Math.max(2, segs);
  // Grid [i][j]: u=i/n, v=j/n, w=1-u-v  (same t-steps as buildParabolaJoinShape)
  const vertIndex: number[][] = [];
  const positions: number[] = [0, 0, 0]; // sharp corner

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

  // Verify edge i=0..n, j=0 is the horizontal-join parabola (x,y)=(s u², 0) wait
  // Edge w=0 (j = n-i): u+v=1 → (s u², s v², 0) with v=1-u — matches join (into, up)
  // Edge v=0 (j=0): u+w=1 → (s u², 0, s w²) — matches vertical join (intoA, intoB)
  // Edge u=0 (i=0): v+w=1 → (0, s v², s w²) — matches other horizontal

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
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

/**
 * 2-way pocket: same 5u parabola solid in one plane (√(x/s)+√(y/s)≤1),
 * thin extrude — used when only two join runs meet (mixed wall/open).
 */
function createParabolic2WaySolid(
  THREE: THREE_NS,
  s: number,
  segs: number
): InstanceType<THREE_NS['BufferGeometry']> {
  const n = Math.max(2, segs);
  // Build 2D solid in XY then extrude slightly in Z via prism
  const positions: number[] = [];
  const indices: number[] = [];
  // Front/back rings: origin + parabola samples + axes ends
  // Ring order: (0,0), (s,0), parabola to (0,s)
  const ring: { x: number; y: number }[] = [{ x: 0, y: 0 }, { x: s, y: 0 }];
  for (let i = 1; i <= n; i++) {
    const t = i / n;
    const u = 1 - t;
    ring.push({ x: s * u * u, y: s * t * t });
  }
  // close already at near (0,s); add (0,0) only once
  const half = 0.02; // thin prism
  const m = ring.length;
  for (const p of ring) {
    positions.push(p.x, p.y, 0);
  }
  for (const p of ring) {
    positions.push(p.x, p.y, half);
  }
  // fan front (z=0) and back (z=half), plus sides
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
  geo.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.setIndex(indices);
  if (geo.computeVertexNormals) geo.computeVertexNormals();
  return geo;
}

/**
 * Pocket where parabolic joins meet.
 *
 * 3-way: solid √(x/s)+√(y/s)+√(z/s) ≤ 1 — the two floor-wall 5u parabolas
 * melded with a 90° third 5u joint (same profile as the linear runs).
 *
 * Local axes (before yaw): +X / +Y / +Z from the sharp corner into the three
 * surfaces' bisector octant; then Z→−Z to match vertical-join frame.
 */
export function appendJoinPocket(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    radius: number;
    /** Degrees — orients local axes into the room corner */
    rotationY: number;
    color: string;
    /** '3' = three parabolas (default), '2' = two parabolas */
    kind?: '2' | '3';
    /** Open floor rim: pocket hangs below floor top */
    flipY?: boolean;
    segments?: number;
  }
): void {
  const THREE = getTHREE();
  const r = Math.max(0.04, opts.radius);
  // Match the linear joins' 5u sampling
  const segs = Math.max(2, opts.segments ?? JOIN_PARABOLA_SEGMENTS);
  const kind = opts.kind ?? '3';

  if (!THREE?.BufferGeometry) {
    return;
  }

  const geo =
    kind === '2'
      ? createParabolic2WaySolid(THREE, r, segs)
      : createParabolic3WaySolid(THREE, r, segs);

  // Match appendVerticalCornerJoin local frame (+X / +Y / −Z) then yaw
  if (kind === '3') {
    geo.scale(1, 1, -1);
  } else {
    // 2-way solid in XY; map into corner frame (+X into one run, +Y up/down)
    // leave as +X+Y thin +Z
  }

  if (opts.flipY) geo.scale(1, -1, 1);

  if (geo.computeVertexNormals) geo.computeVertexNormals();

  const { mat, renderOrder } = makeMat(THREE, opts.color, 'join');
  const mesh = new THREE.Mesh(geo, mat);
  finishMesh(mesh, renderOrder);

  const el = document.createElement('a-entity') as HTMLElement & {
    setObject3D: (n: string, o: object) => void;
  };
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('data-join-pocket', kind);
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  if (opts.rotationY) el.setAttribute('rotation', `0 ${opts.rotationY} 0`);
  root.appendChild(el);
  el.setObject3D('mesh', mesh);
}

export function appendSoftBox(
  root: HTMLElement,
  opts: {
    x: number;
    y: number;
    z: number;
    width: number;
    height: number;
    depth: number;
    color: string;
    roughness?: number;
    metalness?: number;
    shadow?: boolean;
  }
): void {
  const el = document.createElement('a-box');
  el.setAttribute('data-dungeon', '1');
  el.setAttribute('position', `${opts.x} ${opts.y} ${opts.z}`);
  el.setAttribute('width', String(opts.width));
  el.setAttribute('height', String(opts.height));
  el.setAttribute('depth', String(opts.depth));
  el.setAttribute(
    'material',
    `color: ${opts.color}; roughness: ${opts.roughness ?? 0.85}; metalness: ${opts.metalness ?? 0.04}`
  );
  if (opts.shadow !== false) {
    el.setAttribute('shadow', 'cast: true; receive: true');
  }
  root.appendChild(el);
}
