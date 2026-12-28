/**
 * Shrine centers + fighter spawns after vertical heights exist.
 */
import {
  MAX_WALK_STEP_UP,
  Tile,
  cellIndex,
  gridToWorld,
  isWalkableTile,
  type Room,
  type TileId,
} from './dungeonTypes';
import { roomById, type DungeonLayout } from './dungeonLayout';

export interface SpawnResult {
  waterCenter: { x: number; y: number; z: number };
  fireCenter: { x: number; y: number; z: number };
  playerSpawn: { x: number; y: number; z: number };
  opponentSpawn: { x: number; y: number; z: number };
  playerFacing: number;
  opponentFacing: number;
  ritualSites: { x: number; y: number; z: number }[];
  playerRoom: Room;
  opponentRoom: Room;
}

function largest(list: Room[]): Room {
  return list.reduce((a, b) => (a.w * a.h >= b.w * b.h ? a : b));
}

function spawnInRoom(
  tiles: Uint8Array,
  floorHeights: Float32Array,
  room: Room,
  storyRise: number,
  preferAwayFrom: { x: number; z: number }
): { x: number; y: number; z: number } {
  const roomY = room.story * storyRise;
  let best = gridToWorld(room.cx, room.cz, roomY);
  let bestScore = -1;
  for (let dz = 1; dz < room.h - 1; dz++) {
    for (let dx = 1; dx < room.w - 1; dx++) {
      const gx = room.x + dx;
      const gz = room.z + dz;
      const t = tiles[cellIndex(gx, gz)] as TileId;
      if (!isWalkableTile(t) || t === Tile.Stair || t === Tile.Slope) continue;
      const h = floorHeights[cellIndex(gx, gz)] ?? roomY;
      if (Math.abs(h - roomY) > MAX_WALK_STEP_UP) continue;
      const p = gridToWorld(gx, gz, h);
      const d =
        (p.x - preferAwayFrom.x) ** 2 + (p.z - preferAwayFrom.z) ** 2;
      if (d > bestScore) {
        bestScore = d;
        best = p;
      }
    }
  }
  return best;
}

/**
 * Place spawns. Prefer **opposite stories** when multi (vertical fantasy);
 * AI unstick covers terrace traps. Fall back to same-story if needed by caller.
 */
export function placeSpawns(
  layout: DungeonLayout,
  tiles: Uint8Array,
  floorHeights: Float32Array,
  storyCount: number,
  storyRise: number,
  opts?: { preferOppositeStories?: boolean }
): SpawnResult {
  const preferOpposite = opts?.preferOppositeStories ?? true;
  const rooms = layout.rooms;
  const waterRoom = roomById(rooms, layout.waterRoomId);
  const fireRoom = roomById(rooms, layout.fireRoomId);

  let playerRoom = waterRoom;
  let opponentRoom = fireRoom;

  if (storyCount > 1) {
    if (preferOpposite && fireRoom.story !== waterRoom.story) {
      playerRoom = waterRoom;
      opponentRoom = fireRoom;
    } else if (preferOpposite) {
      // Fire same story as water — pick largest room on a different story
      const otherStory = rooms.filter((r) => r.story !== waterRoom.story);
      playerRoom = waterRoom;
      opponentRoom =
        otherStory.length > 0 ? largest(otherStory) : fireRoom;
    } else {
      // Same-story AI-safe mode
      playerRoom = waterRoom;
      if (fireRoom.story === playerRoom.story) opponentRoom = fireRoom;
      else {
        const same = rooms.filter(
          (r) => r.story === playerRoom.story && r.id !== playerRoom.id
        );
        opponentRoom = same.length > 0 ? largest(same) : playerRoom;
      }
    }
  }

  const waterCenter = gridToWorld(
    waterRoom.cx,
    waterRoom.cz,
    floorHeights[cellIndex(waterRoom.cx, waterRoom.cz)] ?? 0
  );
  const fireCenter = gridToWorld(
    fireRoom.cx,
    fireRoom.cz,
    floorHeights[cellIndex(fireRoom.cx, fireRoom.cz)] ?? 0
  );

  const playerSpawn = spawnInRoom(
    tiles,
    floorHeights,
    playerRoom,
    storyRise,
    fireCenter
  );
  const opponentSpawn = spawnInRoom(
    tiles,
    floorHeights,
    opponentRoom,
    storyRise,
    waterCenter
  );

  const faceToward = (
    from: { x: number; z: number },
    to: { x: number; z: number }
  ) => Math.atan2(to.x - from.x, to.z - from.z);

  const ritualSites = layout.ritualCells.map((c) =>
    gridToWorld(c.gx, c.gz, floorHeights[cellIndex(c.gx, c.gz)] ?? 0)
  );

  return {
    waterCenter,
    fireCenter,
    playerSpawn,
    opponentSpawn,
    playerFacing: faceToward(playerSpawn, opponentSpawn),
    opponentFacing: faceToward(opponentSpawn, playerSpawn),
    ritualSites,
    playerRoom,
    opponentRoom,
  };
}
