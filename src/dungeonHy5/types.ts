/**
 * Hy5 IR = hy4 rooms IR + baked corridor paths.
 * Mesh policy differs (union walls + single path).
 */
import type { CorridorPath } from './path/types';
import type {
  Hy4Dungeon,
  Pt,
  Room,
  StoryBand,
} from '../dungeonHy4/types';

export type { Pt, Room, StoryBand };

/**
 * Hy5 dungeon: hy4 IR plus optional once-baked corridor paths
 * (`applySinglePathGeometry` fills `paths` after generate).
 */
export type Hy5Dungeon = Hy4Dungeon & {
  /**
   * Corridor id → once-baked path (stations, outline, grade band).
   * Set by `applySinglePathGeometry`; mesh/deck consumers read this
   * instead of re-calling `buildCorridorPath` per corridor.
   */
  paths?: Map<number, CorridorPath>;
};

export {
  dungeonWorldFns,
  isCorridor,
  isOpen,
  worldX,
  worldZ,
} from '../dungeonHy4/types';

export function isSloped(r: { y: number; yEnd?: number }): boolean {
  return r.yEnd != null && Math.abs(r.yEnd - r.y) > 1e-9;
}
