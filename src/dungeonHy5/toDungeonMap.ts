/**
 * Rasterize Hy5Dungeon → ship DungeonMap (nav heightfield + spawns).
 * Present uses continuous hy5 mesh separately via dungeon.hy5.
 */
import {
  CELL_SIZE as SHIP_CELL,
  DROP_MIN,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  Tile,
  cellIndex,
  gridToWorld,
  isWalkableTile,
  type DungeonMap,
  type Room,
  type TileId,
  type VerticalConnector,
} from '../world/dungeonTypes';
import { mulberry32 } from '../world/rng';
import { canStep, walkConnected } from '../world/walkable';
import { STORY_RISE } from './config';
import { pointInPoly } from './geom2';
import { corridorFloorYAt } from './path';
import type { Hy5Dungeon } from './types';
import { isCorridor, isOpen, isSloped } from './types';

function shipWorld(gx: number, gz: number): { x: number; z: number } {
  return {
    x: -HALF_W + (gx + 0.5) * SHIP_CELL,
    z: -HALF_D + (gz + 0.5) * SHIP_CELL,
  };
}

function paintCell(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  supportHeights: Float32Array,
  gx: number,
  gz: number,
  y: number,
  tile: TileId,
  force: boolean
): void {
  if (gx < 1 || gx >= GRID_W - 1 || gz < 1 || gz >= GRID_H - 1) return;
  const i = cellIndex(gx, gz);
  if (!force && isWalkableTile(tiles[i] as TileId)) return;
  tiles[i] = tile;
  floorHeights[i] = y;
  supportHeights[i] = y - 0.35;
}

function paintDisk(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  supportHeights: Float32Array,
  x: number,
  z: number,
  radius: number,
  y: number,
  tile: TileId,
  force: boolean
): void {
  const r = Math.max(radius, SHIP_CELL * 0.55);
  const gx0 = Math.floor((x - r + HALF_W) / SHIP_CELL);
  const gx1 = Math.floor((x + r + HALF_W) / SHIP_CELL);
  const gz0 = Math.floor((z - r + HALF_D) / SHIP_CELL);
  const gz1 = Math.floor((z + r + HALF_D) / SHIP_CELL);
  const r2 = r * r;
  for (let gz = gz0; gz <= gz1; gz++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      const { x: cx, z: cz } = shipWorld(gx, gz);
      if ((cx - x) * (cx - x) + (cz - z) * (cz - z) > r2) continue;
      paintCell(tiles, floorHeights, supportHeights, gx, gz, y, tile, force);
    }
  }
}

function recountWalkable(tiles: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (isWalkableTile(tiles[i] as TileId)) n++;
  }
  return n;
}

function roomsFromHy5(d: Hy5Dungeon): Room[] {
  const out: Room[] = [];
  for (const r of d.rooms) {
    if (isOpen(r)) {
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (const p of r.outline) {
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minZ = Math.min(minZ, p.z);
        maxZ = Math.max(maxZ, p.z);
      }
      const gx0 = Math.floor((minX + HALF_W) / SHIP_CELL);
      const gz0 = Math.floor((minZ + HALF_D) / SHIP_CELL);
      const gx1 = Math.ceil((maxX + HALF_W) / SHIP_CELL);
      const gz1 = Math.ceil((maxZ + HALF_D) / SHIP_CELL);
      out.push({
        id: r.id,
        x: gx0,
        z: gz0,
        w: Math.max(1, gx1 - gx0),
        h: Math.max(1, gz1 - gz0),
        cx: (gx0 + gx1) * 0.5,
        cz: (gz0 + gz1) * 0.5,
        kind: r.story < 0 ? 'cave' : 'clearing',
        story: r.story,
        roofed: false,
      });
    } else if (isCorridor(r)) {
      const path = d.paths?.get(r.id);
      const edgePath: { gx: number; gz: number }[] = [];
      if (path) {
        for (const st of path.stations) {
          const gx = Math.floor((st.c.x + HALF_W) / SHIP_CELL);
          const gz = Math.floor((st.c.z + HALF_D) / SHIP_CELL);
          const last = edgePath[edgePath.length - 1];
          if (!last || last.gx !== gx || last.gz !== gz) {
            edgePath.push({ gx, gz });
          }
        }
      }
      const a = edgePath[0];
      const b = edgePath[edgePath.length - 1];
      out.push({
        id: r.id,
        x: a?.gx ?? 0,
        z: a?.gz ?? 0,
        w: 1,
        h: 1,
        cx: a && b ? (a.gx + b.gx) * 0.5 : 0,
        cz: a && b ? (a.gz + b.gz) * 0.5 : 0,
        kind: 'hallway',
        story: r.story,
        links:
          r.linkA != null && r.linkB != null ? [r.linkA, r.linkB] : undefined,
        edgePath: edgePath.length >= 2 ? edgePath : undefined,
      });
    }
  }
  return out;
}

function connectorsFromHy5(
  d: Hy5Dungeon,
  tiles: Uint8Array,
  floorHeights: Float32Array
): VerticalConnector[] {
  const out: VerticalConnector[] = [];
  for (const r of d.rooms) {
    if (!isCorridor(r) || !isSloped(r)) continue;
    const path = d.paths?.get(r.id);
    if (!path || path.stations.length < 2) continue;
    const cells: { gx: number; gz: number }[] = [];
    for (const st of path.stations) {
      const gx = Math.floor((st.c.x + HALF_W) / SHIP_CELL);
      const gz = Math.floor((st.c.z + HALF_D) / SHIP_CELL);
      if (gx < 1 || gx >= GRID_W - 1 || gz < 1 || gz >= GRID_H - 1) continue;
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      if (!canStep(floorHeights[i]!, st.y, 2.5)) continue;
      const last = cells[cells.length - 1];
      if (!last || last.gx !== gx || last.gz !== gz) cells.push({ gx, gz });
    }
    if (cells.length < 2) continue;
    const ordered: { gx: number; gz: number }[] = [cells[0]!];
    let broken = false;
    for (let i = 1; i < cells.length; i++) {
      let cur = ordered[ordered.length - 1]!;
      const t = cells[i]!;
      let guard = 0;
      while ((cur.gx !== t.gx || cur.gz !== t.gz) && guard++ < 64) {
        const opts: { gx: number; gz: number }[] = [];
        if (cur.gx !== t.gx)
          opts.push({ gx: cur.gx + Math.sign(t.gx - cur.gx), gz: cur.gz });
        if (cur.gz !== t.gz)
          opts.push({ gx: cur.gx, gz: cur.gz + Math.sign(t.gz - cur.gz) });
        let next: { gx: number; gz: number } | null = null;
        const cy = floorHeights[cellIndex(cur.gx, cur.gz)]!;
        for (const o of opts) {
          if (o.gx < 1 || o.gx >= GRID_W - 1 || o.gz < 1 || o.gz >= GRID_H - 1)
            continue;
          const ni = cellIndex(o.gx, o.gz);
          if (!isWalkableTile(tiles[ni] as TileId)) continue;
          if (!canStep(cy, floorHeights[ni]!)) continue;
          next = o;
          break;
        }
        if (!next) {
          broken = true;
          break;
        }
        ordered.push(next);
        cur = next;
      }
      if (broken) break;
    }
    if (broken || ordered.length < 2) continue;
    let ok = true;
    for (let k = 0; k < ordered.length - 1; k++) {
      const a = ordered[k]!;
      const b = ordered[k + 1]!;
      if (Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz) !== 1) {
        ok = false;
        break;
      }
      if (
        !canStep(
          floorHeights[cellIndex(a.gx, a.gz)]!,
          floorHeights[cellIndex(b.gx, b.gz)]!
        )
      ) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const y0 = floorHeights[cellIndex(ordered[0]!.gx, ordered[0]!.gz)]!;
    const y1 =
      floorHeights[
        cellIndex(
          ordered[ordered.length - 1]!.gx,
          ordered[ordered.length - 1]!.gz
        )
      ]!;
    const pathCells = y0 <= y1 ? ordered : [...ordered].reverse();
    const from = pathCells[0]!;
    const to = pathCells[pathCells.length - 1]!;
    out.push({
      kind: 'slope',
      from: {
        gx: from.gx,
        gz: from.gz,
        story: Math.round(floorHeights[cellIndex(from.gx, from.gz)]! / STORY_RISE),
      },
      to: {
        gx: to.gx,
        gz: to.gz,
        story: Math.round(floorHeights[cellIndex(to.gx, to.gz)]! / STORY_RISE),
      },
      path: pathCells,
    });
  }

  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      const y = floorHeights[i]!;
      for (const [dx, dz] of [
        [1, 0],
        [0, 1],
      ] as const) {
        const ni = cellIndex(gx + dx, gz + dz);
        if (!isWalkableTile(tiles[ni] as TileId)) continue;
        const ny = floorHeights[ni]!;
        if (Math.abs(y - ny) < DROP_MIN) continue;
        if (y > ny) {
          out.push({
            kind: 'drop',
            from: { gx, gz, story: Math.round(y / STORY_RISE) },
            to: {
              gx: gx + dx,
              gz: gz + dz,
              story: Math.round(ny / STORY_RISE),
            },
            dropEdge: {
              fromGx: gx,
              fromGz: gz,
              toGx: gx + dx,
              toGz: gz + dz,
            },
          });
        } else {
          out.push({
            kind: 'drop',
            from: {
              gx: gx + dx,
              gz: gz + dz,
              story: Math.round(ny / STORY_RISE),
            },
            to: { gx, gz, story: Math.round(y / STORY_RISE) },
            dropEdge: {
              fromGx: gx + dx,
              fromGz: gz + dz,
              toGx: gx,
              toGz: gz,
            },
          });
        }
      }
    }
  }
  return out;
}

export function hy5ToDungeonMap(d: Hy5Dungeon): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n);
  tiles.fill(Tile.Void);
  const floorHeights = new Float32Array(n);
  const supportHeights = new Float32Array(n);

  // Opens
  for (let gz = 0; gz < GRID_H; gz++) {
    for (let gx = 0; gx < GRID_W; gx++) {
      const { x, z } = shipWorld(gx, gz);
      let bestY: number | null = null;
      for (const r of d.rooms) {
        if (!isOpen(r) || r.outline.length < 3) continue;
        if (!pointInPoly(x, z, r.outline)) continue;
        if (bestY == null || r.y > bestY) bestY = r.y;
      }
      if (bestY == null) continue;
      paintCell(tiles, floorHeights, supportHeights, gx, gz, bestY, Tile.Room, true);
    }
  }

  // Flat corridors — centerline force + disk
  for (const r of d.rooms) {
    if (!isCorridor(r) || isSloped(r)) continue;
    const path = d.paths?.get(r.id);
    if (!path || path.stations.length < 2) continue;
    const yFlat = path.stations[0]!.y;
    const rad = Math.max(path.hw * 1.1, SHIP_CELL * 0.7);
    for (let i = 0; i < path.stations.length; i++) {
      const st = path.stations[i]!;
      const gx = Math.floor((st.c.x + HALF_W) / SHIP_CELL);
      const gz = Math.floor((st.c.z + HALF_D) / SHIP_CELL);
      paintCell(tiles, floorHeights, supportHeights, gx, gz, yFlat, Tile.Hall, true);
      if (i > 0) {
        const prev = path.stations[i - 1]!;
        let cx = Math.floor((prev.c.x + HALF_W) / SHIP_CELL);
        let cz = Math.floor((prev.c.z + HALF_D) / SHIP_CELL);
        let guard = 0;
        while ((cx !== gx || cz !== gz) && guard++ < 80) {
          if (cx !== gx) cx += Math.sign(gx - cx);
          else cz += Math.sign(gz - cz);
          paintCell(
            tiles,
            floorHeights,
            supportHeights,
            cx,
            cz,
            yFlat,
            Tile.Hall,
            true
          );
        }
      }
      paintDisk(
        tiles,
        floorHeights,
        supportHeights,
        st.c.x,
        st.c.z,
        rad,
        yFlat,
        Tile.Hall,
        false
      );
    }
  }

  // Slopes — mark ribbon, Y from path sample
  for (const r of d.rooms) {
    if (!isCorridor(r) || !isSloped(r)) continue;
    const path = d.paths?.get(r.id);
    if (!path || path.stations.length < 2) continue;
    const rad = Math.max(path.hw * 1.1, SHIP_CELL * 0.75);
    const marked = new Set<number>();
    const markDisk = (x: number, z: number) => {
      const gx0 = Math.floor((x - rad + HALF_W) / SHIP_CELL);
      const gx1 = Math.floor((x + rad + HALF_W) / SHIP_CELL);
      const gz0 = Math.floor((z - rad + HALF_D) / SHIP_CELL);
      const gz1 = Math.floor((z + rad + HALF_D) / SHIP_CELL);
      const r2 = rad * rad;
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          if (gx < 1 || gx >= GRID_W - 1 || gz < 1 || gz >= GRID_H - 1) continue;
          const { x: cx, z: cz } = shipWorld(gx, gz);
          if ((cx - x) * (cx - x) + (cz - z) * (cz - z) > r2) continue;
          marked.add(cellIndex(gx, gz));
        }
      }
    };
    for (let i = 0; i < path.stations.length; i++) {
      const st = path.stations[i]!;
      markDisk(st.c.x, st.c.z);
      if (i > 0) {
        const prev = path.stations[i - 1]!;
        const dist = Math.hypot(st.c.x - prev.c.x, st.c.z - prev.c.z);
        const steps = Math.max(1, Math.ceil(dist / (SHIP_CELL * 0.4)));
        for (let s = 1; s < steps; s++) {
          const t = s / steps;
          markDisk(
            prev.c.x + (st.c.x - prev.c.x) * t,
            prev.c.z + (st.c.z - prev.c.z) * t
          );
        }
      }
    }
    for (const i of marked) {
      const gx = i % GRID_W;
      const gz = (i / GRID_W) | 0;
      const { x, z } = shipWorld(gx, gz);
      const sy = corridorFloorYAt(path, x, z, 1.25, false, 0.3);
      if (sy == null) continue;
      paintCell(
        tiles,
        floorHeights,
        supportHeights,
        gx,
        gz,
        sy,
        Tile.Slope,
        true
      );
    }
    // Centerline with station Y
    for (let i = 0; i < path.stations.length; i++) {
      const st = path.stations[i]!;
      const gx = Math.floor((st.c.x + HALF_W) / SHIP_CELL);
      const gz = Math.floor((st.c.z + HALF_D) / SHIP_CELL);
      paintCell(
        tiles,
        floorHeights,
        supportHeights,
        gx,
        gz,
        st.y,
        Tile.Slope,
        true
      );
      if (i > 0) {
        const prev = path.stations[i - 1]!;
        let cx = Math.floor((prev.c.x + HALF_W) / SHIP_CELL);
        let cz = Math.floor((prev.c.z + HALF_D) / SHIP_CELL);
        const tx = gx;
        const tz = gz;
        const manh = Math.abs(tx - cx) + Math.abs(tz - cz);
        let step = 0;
        while ((cx !== tx || cz !== tz) && step++ < 80) {
          if (cx !== tx) cx += Math.sign(tx - cx);
          else cz += Math.sign(tz - cz);
          const t = manh <= 0 ? 1 : step / manh;
          paintCell(
            tiles,
            floorHeights,
            supportHeights,
            cx,
            cz,
            prev.y + (st.y - prev.y) * t,
            Tile.Slope,
            true
          );
        }
      }
    }
  }

  // Borders + collision walls
  for (let gx = 0; gx < GRID_W; gx++) {
    tiles[cellIndex(gx, 0)] = Tile.Wall;
    tiles[cellIndex(gx, GRID_H - 1)] = Tile.Wall;
  }
  for (let gz = 0; gz < GRID_H; gz++) {
    tiles[cellIndex(0, gz)] = Tile.Wall;
    tiles[cellIndex(GRID_W - 1, gz)] = Tile.Wall;
  }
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
          supportHeights[ni] = supportHeights[i]!;
        }
      }
    }
  }

  const rng = mulberry32(d.seed >>> 0 || 1);
  const opens = d.rooms
    .filter(isOpen)
    .slice()
    .sort((a, b) => b.rx * b.rz - a.rx * a.rz);
  const surfaceOpens = opens.filter((r) => r.story >= 0);
  const propOpens = surfaceOpens.length ? surfaceOpens : opens;

  const stampBowl = (
    open: (typeof opens)[0] | undefined,
    tile: TileId,
    scale: number
  ): { x: number; y: number; z: number } => {
    if (!open || open.outline.length < 3) {
      return gridToWorld(GRID_W >> 1, GRID_H >> 1, 0);
    }
    let sx = 0,
      sz = 0;
    for (const p of open.outline) {
      sx += p.x;
      sz += p.z;
    }
    const cx = sx / open.outline.length;
    const cz = sz / open.outline.length;
    const shrunk = open.outline.map((p) => ({
      x: cx + (p.x - cx) * scale,
      z: cz + (p.z - cz) * scale,
    }));
    let stamped = 0;
    for (let gz = 1; gz < GRID_H - 1; gz++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = cellIndex(gx, gz);
        if (tiles[i] !== Tile.Room && tiles[i] !== Tile.Hall) continue;
        const { x, z } = shipWorld(gx, gz);
        if (pointInPoly(x, z, shrunk)) {
          tiles[i] = tile;
          stamped++;
        }
      }
    }
    if (stamped === 0) {
      const gx = Math.max(
        1,
        Math.min(GRID_W - 2, Math.floor((cx + HALF_W) / SHIP_CELL))
      );
      const gz = Math.max(
        1,
        Math.min(GRID_H - 2, Math.floor((cz + HALF_D) / SHIP_CELL))
      );
      const i = cellIndex(gx, gz);
      if (!isWalkableTile(tiles[i] as TileId)) {
        floorHeights[i] = open.y;
        supportHeights[i] = open.y - 0.35;
      }
      tiles[i] = tile;
    }
    return { x: cx, y: open.y, z: cz };
  };

  const waterCenter = stampBowl(propOpens[0], Tile.Water, 0.32);
  const fireCenter = stampBowl(propOpens[1] ?? propOpens[0], Tile.Fire, 0.28);
  const ritualSites: { x: number; y: number; z: number }[] = [];
  if (propOpens[0]) {
    const o = propOpens[0];
    let sx = 0,
      sz = 0;
    for (const p of o.outline) {
      sx += p.x;
      sz += p.z;
    }
    const cx = sx / o.outline.length;
    const cz = sz / o.outline.length;
    const gx = Math.max(
      1,
      Math.min(GRID_W - 2, Math.floor((cx + HALF_W) / SHIP_CELL))
    );
    const gz = Math.max(
      1,
      Math.min(GRID_H - 2, Math.floor((cz + HALF_D) / SHIP_CELL))
    );
    const i = cellIndex(gx, gz);
    if (tiles[i] === Tile.Room || tiles[i] === Tile.Water) tiles[i] = Tile.Ritual;
    ritualSites.push({ x: cx, y: o.y, z: cz });
  }

  // Largest multi-story component for spawns
  const seenComp = new Uint8Array(n);
  type Comp = { cells: Set<number>; size: number; span: number };
  let bestComp: Comp | null = null;
  for (let i = 0; i < n; i++) {
    if (seenComp[i] || !isWalkableTile(tiles[i] as TileId)) continue;
    const cells = new Set<number>();
    const q = [i];
    seenComp[i] = 1;
    let minY = Infinity,
      maxY = -Infinity;
    while (q.length) {
      const cur = q.pop()!;
      cells.add(cur);
      const y = floorHeights[cur]!;
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      const gx = cur % GRID_W;
      const gz = (cur / GRID_W) | 0;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nx = gx + dx;
        const nz = gz + dz;
        if (nx < 0 || nz < 0 || nx >= GRID_W || nz >= GRID_H) continue;
        const ni = cellIndex(nx, nz);
        if (seenComp[ni] || !isWalkableTile(tiles[ni] as TileId)) continue;
        if (!canStep(y, floorHeights[ni]!)) continue;
        seenComp[ni] = 1;
        q.push(ni);
      }
    }
    const span = maxY - minY;
    const comp = { cells, size: cells.size, span };
    if (
      !bestComp ||
      span > bestComp.span + 0.5 ||
      (Math.abs(span - bestComp.span) <= 0.5 && comp.size > bestComp.size)
    ) {
      bestComp = comp;
    }
  }

  const arena = bestComp && bestComp.size >= 2 ? bestComp.cells : null;
  const pick = (allowed: Set<number> | null, avoid?: { x: number; z: number }) => {
    let best: {
      x: number;
      y: number;
      z: number;
      gx: number;
      gz: number;
    } | null = null;
    let bestScore = -1e9;
    for (let gz = 1; gz < GRID_H - 1; gz++) {
      for (let gx = 1; gx < GRID_W - 1; gx++) {
        const i = cellIndex(gx, gz);
        if (allowed && !allowed.has(i)) continue;
        const t = tiles[i] as TileId;
        if (
          t !== Tile.Room &&
          t !== Tile.Hall &&
          t !== Tile.Ritual &&
          t !== Tile.Slope
        )
          continue;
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
        let score = rng() * 0.3;
        if (avoid) score += Math.hypot(w.x - avoid.x, w.z - avoid.z) * 0.12;
        if (t === Tile.Room || t === Tile.Ritual) score += 2;
        if (Math.abs(floorHeights[i]!) < 1.5) score += 1.5;
        if (score > bestScore) {
          bestScore = score;
          best = { ...w, gx, gz };
        }
      }
    }
    return best;
  };

  let pPick = pick(arena);
  if (!pPick && arena) {
    for (const i of arena) {
      pPick = {
        ...gridToWorld(i % GRID_W, (i / GRID_W) | 0, floorHeights[i]!),
        gx: i % GRID_W,
        gz: (i / GRID_W) | 0,
      };
      break;
    }
  }
  if (!pPick) {
    for (let i = 0; i < tiles.length; i++) {
      if (!isWalkableTile(tiles[i] as TileId)) continue;
      pPick = {
        ...gridToWorld(i % GRID_W, (i / GRID_W) | 0, floorHeights[i]!),
        gx: i % GRID_W,
        gz: (i / GRID_W) | 0,
      };
      break;
    }
  }
  pPick = pPick ?? {
    ...gridToWorld(GRID_W >> 1, GRID_H >> 1, 0),
    gx: GRID_W >> 1,
    gz: GRID_H >> 1,
  };

  const reachable =
    arena ??
    walkConnected(tiles, floorHeights, pPick.gx, pPick.gz, GRID_W, GRID_H);

  let oPick =
    pick(reachable.size >= 2 ? reachable : null, {
      x: pPick.x,
      z: pPick.z,
    }) ?? pPick;
  if (reachable.size >= 2 && !reachable.has(oPick.gz * GRID_W + oPick.gx)) {
    let far = pPick;
    let farD = -1;
    for (const i of reachable) {
      const gx = i % GRID_W;
      const gz = (i / GRID_W) | 0;
      const dist = Math.hypot(gx - pPick.gx, gz - pPick.gz);
      if (dist > farD) {
        farD = dist;
        far = { ...gridToWorld(gx, gz, floorHeights[i]!), gx, gz };
      }
    }
    oPick = far;
  }

  const playerFacing = Math.atan2(oPick.x - pPick.x, oPick.z - pPick.z);
  const storyBands = new Set(d.stories.filter((s) => s >= 0));
  const storyCount = Math.max(1, storyBands.size);
  const hasCave =
    d.stories.some((s) => s < 0) || opens.some((r) => r.story < 0);

  return {
    seed: d.seed >>> 0 || 1,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    supportHeights,
    rooms: roomsFromHy5(d),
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
    connectors: connectorsFromHy5(d, tiles, floorHeights),
  };
}
