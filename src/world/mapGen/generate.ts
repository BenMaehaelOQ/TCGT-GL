/**
 * mapGen pipeline (simple):
 *   place clearings (XY free, Y = band)
 *   → MST + chords (flat | ramp)
 *   → stamp pads + ribbons
 *   → DungeonMap
 */
import {
  CELL_SIZE,
  DROP_MIN,
  GRID_H,
  GRID_W,
  SLOPE_STEP_MAX,
  STORY_RISE,
  Tile,
  cellIndex,
  gridToWorld,
  inInnerBounds,
  insideEllipse,
  isWalkableTile,
  type DungeonMap,
  type Room,
  type TileId,
  type VerticalConnector,
} from '../dungeonTypes';
import { mulberry32 } from '../rng';
import { canStep, walkConnected } from '../walkable';
import { connectClearings } from './connect';
import { CAVE_Y_MAX, ensureCaveEntrances } from './caveEntrance';
import { digCardinal } from './curvedPath';
import { placeClearings } from './place';
import { stampGraph } from './stamp';
import type { MapGraph } from './types';

function recountWalkable(tiles: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (isWalkableTile(tiles[i] as TileId)) n++;
  }
  return n;
}

function roomsFromGraph(graph: MapGraph): Room[] {
  const rooms: Room[] = [];
  for (const c of graph.clearings) {
    const minX = Math.max(1, Math.floor(c.cx - c.rx));
    const maxX = Math.min(GRID_W - 2, Math.ceil(c.cx + c.rx));
    const minZ = Math.max(1, Math.floor(c.cz - c.rz));
    const maxZ = Math.min(GRID_H - 2, Math.ceil(c.cz + c.rz));
    rooms.push({
      id: c.id,
      x: minX,
      z: minZ,
      w: Math.max(1, maxX - minX + 1),
      h: Math.max(1, maxZ - minZ + 1),
      cx: Math.round(c.cx),
      cz: Math.round(c.cz),
      kind: c.kind,
      story: c.band < 0 ? -1 : c.band,
    });
  }
  for (const link of graph.links) {
    const mid = link.path[link.path.length >> 1] ?? link.path[0]!;
    rooms.push({
      id: 1000 + link.id,
      x: mid.gx,
      z: mid.gz,
      w: link.halfWidth * 2 + 1,
      h: Math.max(2, link.path.length),
      cx: mid.gx,
      cz: mid.gz,
      kind: 'hallway',
      story: 0,
      links: [link.a, link.b],
      flatWidth: link.halfWidth * 2 + 1,
      edgePath: link.path.slice(),
      gradeDeg: link.kind === 'ramp' ? 30 : 0,
    });
  }
  return rooms;
}

function synthesizeConnectors(
  graph: MapGraph,
  tiles: Uint8Array,
  heights: Float32Array
): VerticalConnector[] {
  const out: VerticalConnector[] = [];
  const byId = new Map(graph.clearings.map((c) => [c.id, c]));

  for (const link of graph.links) {
    if (link.kind !== 'ramp' || link.path.length < 2) continue;
    const path = link.path.filter(
      (p) =>
        inInnerBounds(p.gx, p.gz) &&
        isWalkableTile(tiles[cellIndex(p.gx, p.gz)] as TileId)
    );
    if (path.length < 2) continue;
    let ok = true;
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1]!;
      const b = path[i]!;
      if (Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz) !== 1) {
        ok = false;
        break;
      }
      const ya = heights[cellIndex(a.gx, a.gz)]!;
      const yb = heights[cellIndex(b.gx, b.gz)]!;
      if (!canStep(ya, yb)) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const a = path[0]!;
    const b = path[path.length - 1]!;
    const ya = heights[cellIndex(a.gx, a.gz)]!;
    const yb = heights[cellIndex(b.gx, b.gz)]!;
    if (Math.abs(ya - yb) < STORY_RISE * 0.45) continue;
    const low = ya <= yb ? a : b;
    const high = ya <= yb ? b : a;
    const ca = byId.get(link.a);
    const cb = byId.get(link.b);
    out.push({
      kind: 'slope',
      from: {
        gx: low.gx,
        gz: low.gz,
        story: Math.max(0, ca?.band === -1 ? 0 : ca?.band ?? 0),
      },
      to: {
        gx: high.gx,
        gz: high.gz,
        story: Math.max(0, cb?.band === -1 ? 0 : cb?.band ?? 0),
      },
      path: ya <= yb ? path : [...path].reverse(),
    });
  }

  // Cliff drops for chart
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      const hy = heights[i]!;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const ni = cellIndex(gx + dx, gz + dz);
        if (!isWalkableTile(tiles[ni] as TileId)) continue;
        const ny = heights[ni]!;
        const dy = hy - ny;
        if (Math.abs(dy) < DROP_MIN) continue;
        const fromGx = dy > 0 ? gx : gx + dx;
        const fromGz = dy > 0 ? gz : gz + dz;
        const toGx = dy > 0 ? gx + dx : gx;
        const toGz = dy > 0 ? gz + dz : gz;
        out.push({
          kind: 'drop',
          from: {
            gx: fromGx,
            gz: fromGz,
            story: Math.max(0, Math.round(heights[cellIndex(fromGx, fromGz)]! / STORY_RISE)),
          },
          to: {
            gx: toGx,
            gz: toGz,
            story: Math.max(0, Math.round(heights[cellIndex(toGx, toGz)]! / STORY_RISE)),
          },
          dropEdge: { fromGx, fromGz, toGx, toGz },
        });
      }
    }
  }
  return out;
}

export function buildGraph(seed: number): MapGraph {
  const clearings = placeClearings(seed);
  const graph: MapGraph = {
    seed: seed >>> 0 || 1,
    clearings,
    links: [],
  };
  connectClearings(graph);
  return graph;
}

/**
 * Full pipeline → ship DungeonMap.
 */
export function generateMapGenDungeon(seed: number): DungeonMap {
  const s = seed >>> 0 || 1;
  const rng = mulberry32(s);
  const graph = buildGraph(s);
  // Loop until cave pocket is canStep-reachable with ≥1 entrance mouth
  const stamped = ensureCaveEntrances(graph, stampGraph(graph));
  const { walk, floorHeights, supportHeights } = stamped;

  const tiles = new Uint8Array(GRID_W * GRID_H);
  tiles.fill(Tile.Void);

  // Border walls
  for (let gx = 0; gx < GRID_W; gx++) {
    tiles[cellIndex(gx, 0)] = Tile.Wall;
    tiles[cellIndex(gx, GRID_H - 1)] = Tile.Wall;
  }
  for (let gz = 0; gz < GRID_H; gz++) {
    tiles[cellIndex(0, gz)] = Tile.Wall;
    tiles[cellIndex(GRID_W - 1, gz)] = Tile.Wall;
  }

  // Walk → Room on pads, Hall on ribbons
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!walk[i]) continue;
      let onPad = false;
      for (const c of graph.clearings) {
        const dx = (gx + 0.5 - c.cx) / Math.max(0.5, c.rx);
        const dz = (gz + 0.5 - c.cz) / Math.max(0.5, c.rz);
        if (dx * dx + dz * dz <= 1) {
          onPad = true;
          break;
        }
      }
      tiles[i] = onPad ? Tile.Room : Tile.Hall;
    }
  }

  // Collision walls around walk
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const ni = cellIndex(gx + dx, gz + dz);
        if (tiles[ni] === Tile.Void) {
          tiles[ni] = Tile.Wall;
          floorHeights[ni] = floorHeights[i]!;
        }
      }
    }
  }

  const surface = graph.clearings
    .filter((c) => c.kind === 'clearing')
    .slice()
    .sort((a, b) => b.rx * b.rz - a.rx * a.rz);

  const stampBowl = (
    c: (typeof surface)[0] | undefined,
    tile: TileId,
    scale: number
  ) => {
    if (!c) return gridToWorld(GRID_W >> 1, GRID_H >> 1, 0);
    const brx = Math.max(1.4, c.rx * scale);
    const brz = Math.max(1.2, c.rz * scale);
    const bx = c.cx;
    const bz = c.cz;
    for (let gz = Math.floor(bz - brz - 1); gz <= Math.ceil(bz + brz + 1); gz++) {
      for (let gx = Math.floor(bx - brx - 1); gx <= Math.ceil(bx + brx + 1); gx++) {
        if (!inInnerBounds(gx, gz)) continue;
        if (!insideEllipse(gx, gz, bx, bz, brx, brz)) continue;
        const i = cellIndex(gx, gz);
        if (tiles[i] !== Tile.Room) continue;
        tiles[i] = tile;
      }
    }
    return gridToWorld(Math.round(bx), Math.round(bz), c.y);
  };

  const waterCenter = stampBowl(surface[0], Tile.Water, 0.3);
  const fireCenter = stampBowl(surface[1] ?? surface[0], Tile.Fire, 0.28);

  const ritualSites: { x: number; y: number; z: number }[] = [];
  if (surface[0]) {
    const rcx = Math.round(surface[0].cx);
    const rcz = Math.round(surface[0].cz);
    if (inInnerBounds(rcx, rcz) && tiles[cellIndex(rcx, rcz)] === Tile.Room) {
      tiles[cellIndex(rcx, rcz)] = Tile.Ritual;
    }
    ritualSites.push(gridToWorld(rcx, rcz, surface[0].y));
  }

  // No Tile.Pillar stamps — curved wall panels own the rim language.

  // Spawns on same canStep component
  const pick = (
    prefer: { cx: number; cz: number; y: number } | undefined,
    allowed: Set<number> | null,
    avoid?: { x: number; z: number }
  ) => {
    let best: {
      x: number;
      y: number;
      z: number;
      gx: number;
      gz: number;
    } | null = null;
    let bestScore = -1e9;
    const tcx = prefer?.cx ?? GRID_W * 0.5;
    const tcz = prefer?.cz ?? GRID_H * 0.5;
    for (let gz = 1; gz < GRID_H - 1; gz++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = cellIndex(gx, gz);
        if (allowed && !allowed.has(i)) continue;
        const t = tiles[i] as TileId;
        if (t !== Tile.Room && t !== Tile.Hall && t !== Tile.Ritual) continue;
        if (!isWalkableTile(t)) continue;
        let edge = 0;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const nt = tiles[cellIndex(gx + dx, gz + dz)] as TileId;
          if (nt === Tile.Void || nt === Tile.Wall) edge++;
        }
        if (edge > 0) continue;
        const w = gridToWorld(gx, gz, floorHeights[i] ?? 0);
        let score = -Math.hypot(gx - tcx, gz - tcz) * 2 + rng() * 0.3;
        if (avoid) score += Math.hypot(w.x - avoid.x, w.z - avoid.z) * 0.15;
        if (t === Tile.Room) score += 2;
        if (score > bestScore) {
          bestScore = score;
          best = { ...w, gx, gz };
        }
      }
    }
    return best;
  };

  let pPick = pick(surface[0], null);
  if (!pPick) {
    for (let i = 0; i < tiles.length; i++) {
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      const gx = i % GRID_W;
      const gz = (i / GRID_W) | 0;
      pPick = { ...gridToWorld(gx, gz, floorHeights[i]!), gx, gz };
      break;
    }
  }
  pPick = pPick ?? {
    ...gridToWorld(GRID_W >> 1, GRID_H >> 1, 0),
    gx: GRID_W >> 1,
    gz: GRID_H >> 1,
  };

  // Final cave access: pillars/spawns must not leave underground unreachable
  {
    let reached = walkConnected(
      tiles,
      floorHeights,
      pPick.gx,
      pPick.gz,
      GRID_W,
      GRID_H
    );
    let caveOk = false;
    for (const i of reached) {
      if (floorHeights[i]! < CAVE_Y_MAX) {
        caveOk = true;
        break;
      }
    }
    if (!caveOk && graph.clearings.some((c) => c.kind === 'cave')) {
      let caveGx = -1;
      let caveGz = -1;
      for (let i = 0; i < tiles.length; i++) {
        if (!isWalkableTile(tiles[i] as TileId)) continue;
        if (floorHeights[i]! >= CAVE_Y_MAX) continue;
        caveGx = i % GRID_W;
        caveGz = (i / GRID_W) | 0;
        break;
      }
      if (caveGx >= 0) {
        let path = digCardinal(pPick.gx, pPick.gz, caveGx, caveGz);
        const startY = floorHeights[cellIndex(pPick.gx, pPick.gz)] ?? 0;
        const caveY = floorHeights[cellIndex(caveGx, caveGz)] ?? -STORY_RISE;
        const need =
          Math.ceil(Math.abs(caveY - startY) / SLOPE_STEP_MAX) + 2;
        // Lengthen path so we can step full rise under 45°
        while (path.length < need) {
          const mid = path.length >> 1;
          const c = path[mid]!;
          path = [
            ...path.slice(0, mid + 1),
            {
              gx: Math.max(2, Math.min(GRID_W - 3, c.gx + (mid % 2 ? 1 : -1))),
              gz: c.gz,
            },
            ...path.slice(mid + 1),
          ];
        }
        let prevY = startY;
        for (let s = 0; s < path.length; s++) {
          const p = path[s]!;
          const i = cellIndex(p.gx, p.gz);
          const t = tiles[i] as TileId;
          if (t === Tile.Wall || t === Tile.Void || t === Tile.Pillar) {
            tiles[i] = Tile.Hall;
          }
          const u = path.length > 1 ? s / (path.length - 1) : 1;
          let hy = startY + (caveY - startY) * u;
          if (Math.abs(hy - prevY) > SLOPE_STEP_MAX) {
            hy = prevY + Math.sign(hy - prevY) * SLOPE_STEP_MAX;
          }
          floorHeights[i] = hy;
          prevY = hy;
          for (const [dx, dz] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
          ] as const) {
            const ni = cellIndex(p.gx + dx, p.gz + dz);
            if (tiles[ni] === Tile.Void) {
              tiles[ni] = Tile.Wall;
              floorHeights[ni] = hy;
            }
          }
        }
        floorHeights[cellIndex(caveGx, caveGz)] = caveY;
      }
    }
  }

  const reachable = walkConnected(
    tiles,
    floorHeights,
    pPick.gx,
    pPick.gz,
    GRID_W,
    GRID_H
  );
  let oPick =
    pick(surface[1] ?? surface[0], reachable.size >= 2 ? reachable : null, {
      x: pPick.x,
      z: pPick.z,
    }) ?? pPick;
  if (reachable.size >= 2 && !reachable.has(oPick.gz * GRID_W + oPick.gx)) {
    let far = pPick;
    let farD = -1;
    for (const i of reachable) {
      const gx = i % GRID_W;
      const gz = (i / GRID_W) | 0;
      const d = Math.hypot(gx - pPick.gx, gz - pPick.gz);
      if (d > farD) {
        farD = d;
        far = { ...gridToWorld(gx, gz, floorHeights[i]!), gx, gz };
      }
    }
    oPick = far;
  }

  const playerFacing = Math.atan2(oPick.x - pPick.x, oPick.z - pPick.z);
  const surfaceBands = new Set(
    graph.clearings.filter((c) => c.kind === 'clearing').map((c) => c.band)
  );
  const storyCount = Math.max(1, surfaceBands.size);
  const hasCave = graph.clearings.some((c) => c.kind === 'cave');
  const rooms = roomsFromGraph(graph);
  const connectors = synthesizeConnectors(graph, tiles, floorHeights);

  return {
    seed: s,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    supportHeights,
    rooms,
    waterCenter,
    fireCenter,
    playerSpawn: { x: pPick.x, y: pPick.y, z: pPick.z },
    opponentSpawn: { x: oPick.x, y: oPick.y, z: oPick.z },
    playerFacing,
    opponentFacing: playerFacing + Math.PI,
    ritualSites,
    walkableCount: recountWalkable(tiles),
    storyCount,
    storyRise: STORY_RISE,
    hasBasement: hasCave,
    connectors,
  };
}

export function mapGenFootprintMeters(): { w: number; d: number } {
  return { w: GRID_W * CELL_SIZE, d: GRID_H * CELL_SIZE };
}
