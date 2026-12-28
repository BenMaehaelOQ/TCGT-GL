/**
 * Solid horizontal structure via THREE.ExtrudeGeometry + bevel.
 *
 * Review #8: terrace pads / wall ribbons with thickness extrude along −Y
 * (or +Y) from an XZ Shape — **no path Frenet issue**. Use this for flat-top
 * solid bands; freeform 3D slope corridors use custom loft + Bishop frames
 * (shellFrames.ts), not ExtrudeGeometry.extrudePath.
 */
import * as THREE from 'three';

export type SolidBevelOpts = {
  /** Extrude depth (world m). Default 0.35 */
  depth?: number;
  /** Bevel size / thickness (world m). Default 0.06 */
  bevelSize?: number;
  bevelThickness?: number;
  bevelSegments?: number;
  /** Extrude direction: default −Y (down from top surface). */
  direction?: 'down' | 'up';
};

/**
 * Extrude a closed XZ plan polygon into a beveled solid.
 * Shape is built in XY of Shape space then rotated so shape-Y → world −Z
 * and extrude depth → world Y.
 *
 * @param planPts closed or open polyline in world XZ (last may equal first)
 * @param topY world Y of the top face
 */
export function extrudePlanSolid(
  planPts: readonly { x: number; z: number }[],
  topY: number,
  opts: SolidBevelOpts = {}
): THREE.BufferGeometry | null {
  if (planPts.length < 3) return null;
  const depth = opts.depth ?? 0.35;
  const bevelSize = opts.bevelSize ?? 0.06;
  const bevelThickness = opts.bevelThickness ?? bevelSize;
  const bevelSegments = opts.bevelSegments ?? 2;
  const down = opts.direction !== 'up';

  // Dedup closing point
  const pts = planPts.map((p) => ({ x: p.x, z: p.z }));
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) pts.pop();
  if (pts.length < 3) return null;

  const shape = new THREE.Shape();
  // Shape XY: X = world X, Y = world −Z (right-handed after rot)
  shape.moveTo(pts[0]!.x, -pts[0]!.z);
  for (let i = 1; i < pts.length; i++) {
    shape.lineTo(pts[i]!.x, -pts[i]!.z);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelSize,
    bevelThickness,
    bevelSegments,
    curveSegments: 1,
  });

  // ExtrudeGeometry: shape in XY, depth along +Z.
  // Map: shapeX→worldX, shapeY→world−Z, depthZ→world±Y
  geo.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
  if (down) {
    // Top face was at z=0 before rot; after rotX(+90) top is at y=0 local
    geo.translate(0, topY, 0);
  } else {
    geo.translate(0, topY, 0);
  }

  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Wall ribbon: thick solid along a plan polyline with rectangular cross-section
 * (width × height) via Shape extrude along −Y from top — for **horizontal**
 * runs only. Slope paths should use custom BufferGeometry + Bishop frames.
 */
export function extrudeHorizontalWallRibbon(
  planPts: readonly { x: number; z: number }[],
  opts: {
    topY: number;
    height: number;
    halfWidth: number;
    bevelSize?: number;
  }
): THREE.BufferGeometry | null {
  if (planPts.length < 2) return null;
  // Build offset polygon left/right of polyline
  const left: { x: number; z: number }[] = [];
  const right: { x: number; z: number }[] = [];
  const w = opts.halfWidth;
  for (let i = 0; i < planPts.length; i++) {
    const p = planPts[i]!;
    const p0 = planPts[Math.max(0, i - 1)]!;
    const p1 = planPts[Math.min(planPts.length - 1, i + 1)]!;
    let tx = p1.x - p0.x;
    let tz = p1.z - p0.z;
    const L = Math.hypot(tx, tz) || 1;
    tx /= L;
    tz /= L;
    const nx = -tz;
    const nz = tx;
    left.push({ x: p.x + nx * w, z: p.z + nz * w });
    right.push({ x: p.x - nx * w, z: p.z - nz * w });
  }
  const poly = [...left, ...right.reverse()];
  return extrudePlanSolid(poly, opts.topY, {
    depth: opts.height,
    bevelSize: opts.bevelSize ?? 0.04,
    bevelThickness: opts.bevelSize ?? 0.04,
    direction: 'down',
  });
}
