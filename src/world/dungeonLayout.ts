/**
 * 2D dungeon layout only — rooms, MST halls, shrines, pillars, shell walls.
 * No heights / stories. Pure enough to re-terrace without regenerating geometry.
 */
import {
  GRID_H,
  GRID_W,
  Tile,
  cellIndex,
  inInnerBounds,
  isWalkableTile,
  type Room,
  type RoomKind,
  type TileId,
} from './dungeonTypes';

export type Rng = () => number;

export interface DungeonLayout {
  tiles: Uint8Array;
  rooms: Room[];
  /** MST edges as room indices into `rooms`. */
  mstEdges: [number, number][];
  waterRoomId: number;
  fireRoomId: number;
  ritualCells: { gx: number; gz: number }[];
}

/**
 * Dig corridor into tiles (void → hall only).
 * Axis-straight when endpoints share a row/col; otherwise a single L-bend
 * (full run on one axis, then the other). Never stair-steps two headings
 * alternately — that wastes wall surface and reads as a minor wave.
 */
export function digCorridor(
  tiles: Uint8Array,
  rng: Rng,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  width: number
): void {
  const half = width >> 1;
  const at = (gx: number, gz: number) => tiles[cellIndex(gx, gz)] as TileId;
  const set = (gx: number, gz: number, t: TileId) => {
    tiles[cellIndex(gx, gz)] = t;
  };
  const stamp = (cx: number, cz: number) => {
    for (let dz = -half; dz <= half; dz++) {
      for (let dx = -half; dx <= half; dx++) {
        const px = cx + dx;
        const pz = cz + dz;
        if (!inInnerBounds(px, pz)) continue;
        if (at(px, pz) === Tile.Void) set(px, pz, Tile.Hall);
      }
    }
  };

  const digLine = (
    ax: number,
    az: number,
    bx: number,
    bz: number
  ): { x: number; z: number } => {
    let x = ax;
    let z = az;
    stamp(x, z);
    const sx = Math.sign(bx - ax);
    const sz = Math.sign(bz - az);
    let guard = 0;
    while ((x !== bx || z !== bz) && guard++ < 4000) {
      if (x !== bx) x += sx;
      else if (z !== bz) z += sz;
      stamp(x, z);
    }
    return { x, z };
  };

  // Colinear → pure straight; diagonal → single L (one heading switch).
  if (x0 === x1 || z0 === z1) {
    digLine(x0, z0, x1, z1);
    return;
  }
  // Randomize bend order once — never alternate mid-run.
  if (rng() < 0.5) {
    const mid = digLine(x0, z0, x1, z0);
    digLine(mid.x, mid.z, x1, z1);
  } else {
    const mid = digLine(x0, z0, x0, z1);
    digLine(mid.x, mid.z, x1, z1);
  }
}

/**
 * Seeded 2D layout. Story fields on rooms are left at 0; assignStories mutates later.
 */
export function generateLayout(rng: Rng): DungeonLayout {
  const tiles = new Uint8Array(GRID_W * GRID_H);
  tiles.fill(Tile.Void);
  const rooms: Room[] = [];
  let nextId = 0;

  const at = (gx: number, gz: number) => tiles[cellIndex(gx, gz)] as TileId;
  const set = (gx: number, gz: number, t: TileId) => {
    tiles[cellIndex(gx, gz)] = t;
  };

  const roomOverlaps = (x: number, z: number, w: number, h: number, gap = 2) => {
    for (const r of rooms) {
      if (
        x < r.x + r.w + gap &&
        x + w + gap > r.x &&
        z < r.z + r.h + gap &&
        z + h + gap > r.z
      ) {
        return true;
      }
    }
    return false;
  };

  const fillRect = (x: number, z: number, w: number, h: number, tile: TileId) => {
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        const gx = x + dx;
        const gz = z + dz;
        if (!inInnerBounds(gx, gz)) continue;
        const cur = at(gx, gz);
        if (cur === Tile.Pillar || cur === Tile.Ritual) continue;
        if (tile === Tile.Hall && cur === Tile.Room) continue;
        if (cur === Tile.Void || cur === Tile.Hall || cur === Tile.Room) {
          set(gx, gz, tile);
        }
      }
    }
  };

  const kinds: RoomKind[] = ['hall', 'chamber', 'alcove', 'vault', 'shrine'];
  const target = 18 + Math.floor(rng() * 14);

  for (let n = 0; n < 400 && rooms.length < target; n++) {
    const w = 4 + Math.floor(rng() * 9);
    const h = 4 + Math.floor(rng() * 8);
    const x = 2 + Math.floor(rng() * (GRID_W - w - 4));
    const z = 2 + Math.floor(rng() * (GRID_H - h - 4));
    if (roomOverlaps(x, z, w, h)) continue;
    const kind = kinds[Math.floor(rng() * kinds.length)]!;
    fillRect(x, z, w, h, Tile.Room);
    rooms.push({
      id: nextId++,
      x,
      z,
      w,
      h,
      cx: x + (w >> 1),
      cz: z + (h >> 1),
      kind,
      story: 0,
    });
  }

  const gw = 10 + Math.floor(rng() * 4);
  const gh = 8 + Math.floor(rng() * 4);
  const gx0 = (GRID_W - gw) >> 1;
  const gz0 = (GRID_H - gh) >> 1;
  fillRect(gx0, gz0, gw, gh, Tile.Room);
  rooms.push({
    id: nextId++,
    x: gx0,
    z: gz0,
    w: gw,
    h: gh,
    cx: gx0 + (gw >> 1),
    cz: gz0 + (gh >> 1),
    kind: 'hall',
    story: 0,
  });

  const dig = (x0: number, z0: number, x1: number, z1: number, w: number) =>
    digCorridor(tiles, rng, x0, z0, x1, z1, w);

  const mstEdges: [number, number][] = [];
  const linked = new Set<number>([0]);
  const open = new Set(rooms.map((_, i) => i).filter((i) => i !== 0));
  while (open.size > 0) {
    let best = Infinity;
    let pair: [number, number] | null = null;
    for (const a of linked) {
      for (const b of open) {
        const dx = rooms[a]!.cx - rooms[b]!.cx;
        const dz = rooms[a]!.cz - rooms[b]!.cz;
        const d = dx * dx + dz * dz;
        if (d < best) {
          best = d;
          pair = [a, b];
        }
      }
    }
    if (!pair) break;
    const [a, b] = pair;
    dig(
      rooms[a]!.cx,
      rooms[a]!.cz,
      rooms[b]!.cx,
      rooms[b]!.cz,
      2 + (rng() > 0.55 ? 1 : 0)
    );
    mstEdges.push([a, b]);
    linked.add(b);
    open.delete(b);
  }

  const extras = 4 + Math.floor(rng() * 8);
  for (let i = 0; i < extras; i++) {
    const a = rooms[Math.floor(rng() * rooms.length)]!;
    const b = rooms[Math.floor(rng() * rooms.length)]!;
    if (a.id === b.id) continue;
    dig(a.cx, a.cz, b.cx, b.cz, 2 + Math.floor(rng() * 2));
  }

  const byX = [...rooms].sort((a, b) => a.cx - b.cx);
  const west = byX.slice(0, Math.max(1, Math.ceil(byX.length * 0.3)));
  const east = byX.slice(-Math.max(1, Math.ceil(byX.length * 0.3)));
  const largest = (list: Room[]) =>
    list.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
  const waterRoom = largest(west);
  const eastPool = east.filter((r) => r.id !== waterRoom.id);
  const fireRoom = largest(
    eastPool.length > 0 ? eastPool : byX.filter((r) => r.id !== waterRoom.id)
  );

  const paintInterior = (room: Room, tile: TileId) => {
    for (let dz = 1; dz < room.h - 1; dz++) {
      for (let dx = 1; dx < room.w - 1; dx++) {
        const gx = room.x + dx;
        const gz = room.z + dz;
        const t = at(gx, gz);
        if (t === Tile.Room || t === Tile.Hall) set(gx, gz, tile);
      }
    }
  };
  paintInterior(waterRoom, Tile.Water);
  paintInterior(fireRoom, Tile.Fire);

  const ritualCells: { gx: number; gz: number }[] = [];
  const tryRitual = (gx: number, gz: number) => {
    if (!inInnerBounds(gx, gz)) return;
    const t = at(gx, gz);
    if (!isWalkableTile(t) || t === Tile.Water || t === Tile.Fire) return;
    set(gx, gz, Tile.Ritual);
    ritualCells.push({ gx, gz });
  };
  tryRitual(rooms[rooms.length - 1]!.cx, rooms[rooms.length - 1]!.cz);
  for (let i = 0; i < 5; i++) {
    const r = rooms[Math.floor(rng() * rooms.length)]!;
    tryRitual(r.cx + Math.floor(rng() * 3) - 1, r.cz + Math.floor(rng() * 3) - 1);
  }

  // No Tile.Pillar stamps — walls are free curved panels only.

  for (let gx = 0; gx < GRID_W; gx++) {
    set(gx, 0, Tile.Wall);
    set(gx, GRID_H - 1, Tile.Wall);
  }
  for (let gz = 0; gz < GRID_H; gz++) {
    set(0, gz, Tile.Wall);
    set(GRID_W - 1, gz, Tile.Wall);
  }
  const shell: number[] = [];
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      if (at(gx, gz) !== Tile.Void) continue;
      let near = false;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        if (isWalkableTile(at(gx + dx, gz + dz))) {
          near = true;
          break;
        }
      }
      if (near) shell.push(cellIndex(gx, gz));
    }
  }
  for (const i of shell) tiles[i] = Tile.Wall;

  return {
    tiles,
    rooms,
    mstEdges,
    waterRoomId: waterRoom.id,
    fireRoomId: fireRoom.id,
    ritualCells,
  };
}

export function roomById(rooms: Room[], id: number): Room {
  const r = rooms.find((x) => x.id === id);
  if (!r) throw new Error(`room id ${id} missing`);
  return r;
}
