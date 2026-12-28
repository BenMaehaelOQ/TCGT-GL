/**
 * mapGen detection only. Ship mesh = continuous floor + wall loops (ArenaMesh).
 * Debug Bezier present removed — layout is clearings+bands+ramps, not freeform sweeps.
 */
import type { DungeonMap } from '../dungeonTypes';

/** Detect mapGen dungeons via room kinds. */
export function isMapGenPresentDungeon(dungeon: DungeonMap): boolean {
  const rooms = dungeon.rooms ?? [];
  if (rooms.some((r) => r.kind === 'hallway' || r.kind === 'entrance')) {
    return true;
  }
  const hasCave = rooms.some((r) => r.kind === 'cave');
  if (hasCave && (dungeon.hasBasement || dungeon.storyCount > 1)) {
    return true;
  }
  return rooms.some((r) => r.kind === 'clearing');
}
