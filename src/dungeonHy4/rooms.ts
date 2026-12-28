/**
 * Grow open rooms at corridor junctions (after corridors are planned).
 */
import { ROOM_R_MAX, ROOM_R_MIN } from './config';
import type { Junction } from './junctions';
import type { Room } from './types';

type Rng = () => number;

/**
 * One open blob per junction. Room id is written back to junction.roomId.
 */
export function placeRoomsAtJunctions(
  junctions: Junction[],
  nextId: { id: number },
  rng: Rng
): Room[] {
  const out: Room[] = [];

  for (const j of junctions) {
    const base = ROOM_R_MIN + rng() * (ROOM_R_MAX - ROOM_R_MIN);
    const aspect = 0.55 + rng() * 0.9;
    let rx = base;
    let rz = Math.max(ROOM_R_MIN * 0.9, base * aspect);
    if (rng() < 0.5) {
      const swap = rx;
      rx = rz;
      rz = swap;
    }

    const rot = rng() * Math.PI * 2;
    const room: Room = {
      id: nextId.id++,
      kind: 'open',
      story: j.story,
      cx: j.x,
      cz: j.z,
      rx,
      rz,
      rot,
      y: j.y,
      outline: [],
    };
    j.roomId = room.id;
    j.rx = rx;
    j.rz = rz;
    j.rot = rot;
    out.push(room);
  }

  return out;
}
