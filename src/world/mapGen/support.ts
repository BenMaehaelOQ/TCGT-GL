/**
 * Solid terrain under elevated clearings (plateau mass).
 *
 * After stamp: each pad cell on a band above local lower walk gets a
 * support bottom Y. Mesh extrudes a closed shell (top + skirts + underside)
 * so high pads read as plateaus on mass, not thin slabs over void.
 *
 * Nav / feet stay on floorHeights only — one walk Y per cell.
 */
import {
  DROP_MIN,
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
  cellIndex,
  isWalkableTile,
  type TileId,
} from '../dungeonTypes';

/** Min column thickness before we emit under-mass geometry. */
export const SUPPORT_MIN_THICKNESS = 0.35;

/**
 * Per-cell solid base Y under the walk surface.
 * `supportHeights[i] === floorHeights[i]` → no extra mass (ground / ramp).
 * `supportHeights[i] < floorHeights[i]` → solid terrain shell for mesh.
 */
export function computeSupportHeights(
  walk: Uint8Array,
  floorHeights: Float32Array,
  padOwner: Int16Array,
  w = GRID_W,
  h = GRID_H
): Float32Array {
  const n = w * h;
  const support = new Float32Array(n);
  support.set(floorHeights);

  // Group pad cells by owner id
  const padCells = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    if (!walk[i]) continue;
    const oid = padOwner[i]!;
    if (oid < 0) continue;
    let list = padCells.get(oid);
    if (!list) {
      list = [];
      padCells.set(oid, list);
    }
    list.push(i);
  }

  const cliffMin = Math.max(DROP_MIN - 1e-3, SLOPE_STEP_MAX + 0.1);

  for (const [, cells] of padCells) {
    let base = Infinity;
    let padY = -Infinity;
    let hasLowerWalk = false;
    for (const i of cells) {
      const y = floorHeights[i]!;
      padY = Math.max(padY, y);
      const gx = i % w;
      const gz = (i / w) | 0;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const j = nz * w + nx;
        if (!walk[j]) continue;
        const ny = floorHeights[j]!;
        // Only lower cliff neighbors define the terrain shelf under this pad
        if (y - ny >= cliffMin - 1e-6) {
          base = Math.min(base, ny);
          hasLowerWalk = true;
        }
      }
    }

    // Island pad over pure void (no lower walk) → solid shell to ground
    if (!hasLowerWalk) {
      if (padY <= SLOPE_STEP_MAX + 1e-4) continue;
      base = 0;
    }
    if (!Number.isFinite(base)) continue;
    if (padY - base < SUPPORT_MIN_THICKNESS) continue;

    for (const i of cells) {
      const y = floorHeights[i]!;
      if (y - base >= SUPPORT_MIN_THICKNESS) {
        support[i] = Math.min(y, base);
      }
    }
  }

  return support;
}

/**
 * Derive support bottoms from tiles + heights when padOwner is unavailable
 * (toy maps / legacy generators). Floods only across near-flat walk
 * (|ΔY| ≤ flatEps) so continuous ramps are not filled as plateaus.
 */
export function deriveSupportHeightsFromTiles(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  w: number,
  h: number,
  flatEps = 0.2
): Float32Array {
  const n = w * h;
  const walk = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    walk[i] = isWalkableTile(tiles[i] as TileId) ? 1 : 0;
  }

  // Synthetic pad owner: flat continuous components that have a cliff down
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (a: number): number => {
    let x = a;
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]!]!;
      x = parent[x]!;
    }
    return x;
  };
  const unite = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  for (let gz = 0; gz < h; gz++) {
    for (let gx = 0; gx < w; gx++) {
      const i = cellIndex(gx, gz, w);
      if (!walk[i]) continue;
      const y = floorHeights[i]!;
      if (gx + 1 < w) {
        const j = cellIndex(gx + 1, gz, w);
        if (walk[j] && Math.abs(floorHeights[j]! - y) <= flatEps) unite(i, j);
      }
      if (gz + 1 < h) {
        const j = cellIndex(gx, gz + 1, w);
        if (walk[j] && Math.abs(floorHeights[j]! - y) <= flatEps) unite(i, j);
      }
    }
  }

  // Fake padOwner from flat-component roots (only elevated roots kept)
  const padOwner = new Int16Array(n);
  padOwner.fill(-1);
  const rootToId = new Map<number, number>();
  let nextId = 0;
  const cliffMin = Math.max(DROP_MIN - 1e-3, SLOPE_STEP_MAX + 0.1);

  for (let i = 0; i < n; i++) {
    if (!walk[i]) continue;
    const r = find(i);
    const y = floorHeights[i]!;
    const gx = i % w;
    const gz = (i / w) | 0;
    let elevated = false;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const nx = gx + dx;
      const nz = gz + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) {
        if (y > SLOPE_STEP_MAX + 1e-4) elevated = true;
        continue;
      }
      const j = cellIndex(nx, nz, w);
      if (!walk[j]) {
        if (y > SLOPE_STEP_MAX + 1e-4) elevated = true;
        continue;
      }
      if (y - floorHeights[j]! >= cliffMin - 1e-6) elevated = true;
    }
    if (!elevated) continue;
    let id = rootToId.get(r);
    if (id == null) {
      id = nextId++;
      rootToId.set(r, id);
    }
    // Mark whole flat component as this synthetic pad
    // (assign only roots first; second pass paints members)
  }

  // Paint all members of elevated roots
  for (let i = 0; i < n; i++) {
    if (!walk[i]) continue;
    const id = rootToId.get(find(i));
    if (id != null) padOwner[i] = id;
  }

  return computeSupportHeights(walk, floorHeights, padOwner, w, h);
}
