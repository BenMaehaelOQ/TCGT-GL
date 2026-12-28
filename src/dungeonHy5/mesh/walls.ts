/**
 * Hy5 walls — upright shell + rim collision slabs + plantable crowns.
 *
 * No 5u floor join into walk. Lateral = rim slabs (void-side thickness) +
 * solid free-end plugs (thin end faces alone are walk-through under ray
 * keep-out). Crowns = wide +Y strips merged into **floor** plant group so
 * jumping on parapets is reliable (slab tops alone are thin and miss ~50%).
 */
import { HY5_FLOOR_WALL_JOIN } from '../config';
import { buildFloorDeck, type FloorDeck } from '../floorDeck';
import type { Hy5Dungeon } from '../types';
import {
  extrudeFreeEndSolidPlug,
  extrudeWallCrown,
  extrudeWallSeg,
  extrudeWallSlab,
} from './extrude';
import {
  selectLiveWalls,
  type LiveWallSet,
  type UnionWallStats,
} from './liveWalls';
import type { BufferGeo, THREE_NS } from './three';

export type { UnionWallStats, LiveWall, LiveWallSet } from './liveWalls';
export { selectLiveWalls } from './liveWalls';

/**
 * Visual wall geos + collision slabs + free-end plugs + crown plant strips.
 */
export function buildHy5Walls(
  THREE: THREE_NS,
  d: Hy5Dungeon,
  deck?: FloorDeck,
  liveSet?: LiveWallSet
): {
  geos: BufferGeo[];
  /** Solid free-end plugs — also merged into collisionSlabs. */
  endcapPlugs: BufferGeo[];
  /** Rim upright slabs + free-end plugs for lateral. */
  collisionSlabs: BufferGeo[];
  /**
   * Parapet tops for plant — merge into collision **floors** (not walls)
   * so plant always finds them without wall-top land gates.
   */
  collisionCrowns: BufferGeo[];
  stats: UnionWallStats;
  live: LiveWallSet;
} {
  const live = liveSet ?? selectLiveWalls(d, deck ?? buildFloorDeck(d));
  const geos: BufferGeo[] = [];
  const endcapPlugs: BufferGeo[] = [];
  const collisionSlabs: BufferGeo[] = [];
  const collisionCrowns: BufferGeo[] = [];

  for (let i = 0; i < live.walls.length; i++) {
    const w = live.walls[i]!;
    if (w.h < 0.15) continue;
    const caps = live.endcaps[i]!;

    // Free ends (capA/B) get flat end faces — no semicylinders
    const g = extrudeWallSeg(
      THREE,
      w.e.ax,
      w.e.az,
      w.e.bx,
      w.e.bz,
      w.e.y0,
      w.e.y1,
      w.e.intoX,
      w.e.intoZ,
      w.h,
      HY5_FLOOR_WALL_JOIN,
      w.intoAX,
      w.intoAZ,
      w.intoBX,
      w.intoBZ,
      w.down,
      caps.capA,
      caps.capB
    );
    if (g) geos.push(g);

    const slab = extrudeWallSlab(
      THREE,
      w.e.ax,
      w.e.az,
      w.e.bx,
      w.e.bz,
      w.e.y0,
      w.e.y1,
      w.e.intoX,
      w.e.intoZ,
      w.h,
      w.down,
      w.intoAX,
      w.intoAZ,
      w.intoBX,
      w.intoBZ,
      caps.capA,
      caps.capB
    );
    if (slab) collisionSlabs.push(slab);

    // Solid plugs seal free ends for Trimesh lateral (paper faces slip)
    if (caps.capA || caps.capB) {
      const len = Math.hypot(w.e.bx - w.e.ax, w.e.bz - w.e.az);
      if (len >= 1e-4) {
        const ex = (w.e.bx - w.e.ax) / len;
        const ez = (w.e.bz - w.e.az) / len;
        const intoA = {
          x: w.intoAX ?? w.e.intoX,
          z: w.intoAZ ?? w.e.intoZ,
        };
        const intoB = {
          x: w.intoBX ?? w.e.intoX,
          z: w.intoBZ ?? w.e.intoZ,
        };
        if (caps.capA) {
          const p = extrudeFreeEndSolidPlug(
            THREE,
            w.e.ax,
            w.e.az,
            intoA.x,
            intoA.z,
            -ex,
            -ez,
            w.e.y0,
            w.h,
            w.down,
            HY5_FLOOR_WALL_JOIN
          );
          if (p) {
            endcapPlugs.push(p);
            collisionSlabs.push(p);
          }
        }
        if (caps.capB) {
          const p = extrudeFreeEndSolidPlug(
            THREE,
            w.e.bx,
            w.e.bz,
            intoB.x,
            intoB.z,
            ex,
            ez,
            w.e.y1,
            w.h,
            w.down,
            HY5_FLOOR_WALL_JOIN
          );
          if (p) {
            endcapPlugs.push(p);
            collisionSlabs.push(p);
          }
        }
      }
    }

    const crown = extrudeWallCrown(
      THREE,
      w.e.ax,
      w.e.az,
      w.e.bx,
      w.e.bz,
      w.e.y0,
      w.e.y1,
      w.e.intoX,
      w.e.intoZ,
      w.h,
      w.down,
      w.intoAX,
      w.intoAZ,
      w.intoBX,
      w.intoBZ
    );
    if (crown) collisionCrowns.push(crown);
  }

  return {
    geos,
    endcapPlugs,
    collisionSlabs,
    collisionCrowns,
    stats: live.stats,
    live,
  };
}

/** Diagnostics for tests (no THREE). */
export function hy5WallStats(d: Hy5Dungeon): UnionWallStats & {
  stories: number;
  unionCells: number;
  surfaces: number;
  hangToFloor: number;
  /** @deprecated alias for parapets */
  cliffs: number;
} {
  const live = selectLiveWalls(d);
  return {
    ...live.stats,
    stories: d.stories.length,
    unionCells: live.deck.surfaces.length,
    surfaces: live.deck.surfaces.length,
    hangToFloor: live.stats.hangs,
    cliffs: live.stats.parapets,
  };
}
