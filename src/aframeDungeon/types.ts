/**
 * A-Frame multi-level dungeon lab — types.
 * Floors stack on Y; walls extrude up to the floor above only.
 */

/** Facing: 0=+Z north, 1=+X east, 2=-Z south, 3=-X west */
export type Facing = 0 | 1 | 2 | 3;

export type ModuleKind = 'start' | 'end' | 'room' | 'corridor' | 'special';

/** Story band. 0 = ground; +1 = upper; optional -1 = basement. */
export type StoryBand = -1 | 0 | 1;

export type Connector = {
  gx: number;
  gz: number;
  facing: Facing;
  distanceFromStart: number;
  free: boolean;
  moduleId: number;
};

export type Module = {
  id: number;
  name: string;
  kind: ModuleKind;
  /** Inclusive grid bounds */
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  rot: Facing;
  story?: StoryBand;
};

export type Dungeon = {
  seed: number;
  width: number;
  height: number;
  cellSize: number;
  modules: Module[];
  connectors: Connector[];
  meta: string;
  stories: StoryBand[];
  /** World Y of each story floor bottom. */
  storyY: Partial<Record<StoryBand, number>>;
};

export function moduleW(m: Module): number {
  return m.x1 - m.x0 + 1;
}

export function moduleD(m: Module): number {
  return m.z1 - m.z0 + 1;
}

export function moduleStory(m: Module): StoryBand {
  return m.story ?? 0;
}

export function storyFloorY(d: Dungeon, story: StoryBand = 0): number {
  return d.storyY?.[story] ?? 0;
}
