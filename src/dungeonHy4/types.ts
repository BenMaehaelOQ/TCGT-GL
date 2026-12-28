/**
 * Hy4 IR — rooms only (open + corridor). No zombie floors/corridors/walls arrays.
 */
export type StoryBand = -1 | 0 | 1;
/**
 * Plan point (world XZ meters).
 * Optional `t` ∈ [0,1] = spine arc parameter for corridor rims so L/R
 * share elevation (level cross-section; slope only along the run).
 */
export type Pt = { x: number; z: number; t?: number };

export type Room = {
  id: number;
  kind: 'open' | 'corridor';
  story: StoryBand;
  cx: number;
  cz: number;
  rx: number;
  rz: number;
  rot: number;
  /** Floor top Y at pad / spine A. */
  y: number;
  /** Floor top at spine B when sloped. */
  yEnd?: number;
  outline: Pt[];
  linkA?: number;
  linkB?: number;
  spine?: {
    ax: number;
    az: number;
    bx: number;
    bz: number;
    cx: number;
    cz: number;
    halfW: number;
    waypoints: { x: number; z: number }[];
    /**
     * Arc-length fractions [0,1] where grade runs.
     * Outside: flat tails at y (t&lt;gradeT0) and yEnd (t&gt;gradeT1) —
     * center→freeRim landings into each linked pad.
     * Default full span when omitted.
     */
    gradeT0?: number;
    gradeT1?: number;
  };
};

export type Hy4Dungeon = {
  seed: number;
  width: number;
  height: number;
  cellSize: number;
  stories: StoryBand[];
  storyY: Partial<Record<StoryBand, number>>;
  rooms: Room[];
  meta: string;
  stats: { open: number; corridors: number; sloped: number; roomCount: number };
};

export function worldX(width: number, cellSize: number, gx: number): number {
  return (gx - width * 0.5 + 0.5) * cellSize;
}
export function worldZ(height: number, cellSize: number, gz: number): number {
  return (gz - height * 0.5 + 0.5) * cellSize;
}
export function dungeonWorldFns(d: Pick<Hy4Dungeon, 'width' | 'height' | 'cellSize'>) {
  return {
    worldX: (gx: number) => worldX(d.width, d.cellSize, gx),
    worldZ: (gz: number) => worldZ(d.height, d.cellSize, gz),
  };
}
export function isOpen(r: Room): boolean {
  return r.kind === 'open';
}
export function isCorridor(r: Room): boolean {
  return r.kind === 'corridor';
}
