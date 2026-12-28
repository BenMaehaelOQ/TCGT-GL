/**
 * Plan footprints for dungeon rooms / caves / coves.
 * Variation beyond plain ellipses.
 */
export type RoomShape =
  | 'ellipse'
  | 'circle'
  | 'rect'
  | 'diamond'
  | 'blob'
  | 'cross';

export const ROOM_SHAPES: RoomShape[] = [
  'ellipse',
  'circle',
  'rect',
  'diamond',
  'blob',
  'cross',
];

export function pickRoomShape(rng: () => number, kind: 'clearing' | 'cave'): RoomShape {
  // Rounded pockets only — rect/cross were demo-box. Curve lives in the plan.
  if (kind === 'cave') {
    const bag: RoomShape[] = ['blob', 'ellipse', 'circle', 'blob', 'ellipse'];
    return bag[Math.floor(rng() * bag.length)]!;
  }
  // Clearings: mostly ellipse/circle/blob; rare diamond; no rect/cross
  const bag: RoomShape[] = [
    'ellipse',
    'ellipse',
    'circle',
    'circle',
    'blob',
    'blob',
    'diamond',
  ];
  return bag[Math.floor(rng() * bag.length)]!;
}

/**
 * Cell center inside room footprint.
 * `seed` stabilizes blob noise per vertex.
 */
export function insideRoomShape(
  gx: number,
  gz: number,
  cx: number,
  cz: number,
  rx: number,
  rz: number,
  shape: RoomShape,
  seed = 0
): boolean {
  const lx = gx + 0.5 - cx;
  const lz = gz + 0.5 - cz;
  const rxx = Math.max(0.5, rx);
  const rzz = Math.max(0.5, rz);

  switch (shape) {
    case 'circle': {
      const r = Math.min(rxx, rzz);
      return lx * lx + lz * lz <= r * r + 1e-9;
    }
    case 'ellipse': {
      const nx = lx / rxx;
      const nz = lz / rzz;
      return nx * nx + nz * nz <= 1 + 1e-9;
    }
    case 'rect': {
      return Math.abs(lx) <= rxx + 1e-9 && Math.abs(lz) <= rzz + 1e-9;
    }
    case 'diamond': {
      // Manhattan ellipse (rotated square)
      return Math.abs(lx) / rxx + Math.abs(lz) / rzz <= 1 + 1e-9;
    }
    case 'blob': {
      // Soft ellipse with angular radius wobble
      const ang = Math.atan2(lz, lx);
      const wobble =
        0.12 * Math.sin(ang * 3 + seed * 1.7) +
        0.08 * Math.cos(ang * 5 - seed * 0.9);
      const scale = 1 + wobble;
      const nx = lx / (rxx * scale);
      const nz = lz / (rzz * scale);
      return nx * nx + nz * nz <= 1 + 1e-9;
    }
    case 'cross': {
      // Plus-shaped: thick bars on axes
      const armX = rxx * 0.42;
      const armZ = rzz * 0.42;
      const inH = Math.abs(lz) <= armZ + 1e-9 && Math.abs(lx) <= rxx + 1e-9;
      const inV = Math.abs(lx) <= armX + 1e-9 && Math.abs(lz) <= rzz + 1e-9;
      return inH || inV;
    }
    default:
      return lx * lx / (rxx * rxx) + lz * lz / (rzz * rzz) <= 1 + 1e-9;
  }
}

type Pad = {
  id: number;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  shape?: RoomShape;
};

export function insideVertexCell(gx: number, gz: number, v: Pad): boolean {
  return insideRoomShape(
    gx,
    gz,
    v.cx,
    v.cz,
    v.rx,
    v.rz,
    v.shape ?? 'ellipse',
    v.id
  );
}

/** Approximate deep interior for pin (shrink radii). */
export function deepInsideVertexCell(
  gx: number,
  gz: number,
  v: Pad,
  shrink = 0.55
): boolean {
  return insideRoomShape(
    gx,
    gz,
    v.cx,
    v.cz,
    v.rx * shrink,
    v.rz * shrink,
    v.shape ?? 'ellipse',
    v.id
  );
}
