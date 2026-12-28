/**
 * Socket-growth planar dungeon + multi-level stack (2–3 stories).
 * Wall height policy lives in scene — generation only stamps stories.
 */
import {
  defaultCatalog,
  FACE_DX,
  FACE_DZ,
  placementOrigin,
  rotatedTemplate,
  templatesOf,
  type ModuleTemplate,
} from './modules';
import { mulberry32, pick, randInt, shuffleInPlace } from './rng';
import type {
  Connector,
  Dungeon,
  Facing,
  Module,
  ModuleKind,
  StoryBand,
} from './types';

export type GenOpts = {
  seed: number;
  width?: number;
  height?: number;
  cellSize?: number;
  minRooms?: number;
  maxRooms?: number;
  /**
   * Number of stacked floors: 2 = ground+upper, 3 = basement+ground+upper.
   * Default 3.
   */
  levels?: 2 | 3;
  /** Disable multi-level (single ground floor). */
  multiLevel?: boolean;
};

export const DEFAULT_MAP_CELLS = 32;
export const DEFAULT_MIN_ROOMS = 3;
/** Cap rooms placed per planar level (each story is its own gen run). */
export const DEFAULT_MAX_ROOMS = 4;
export const MULTI_MIN_ROOMS = 3;
export const MULTI_MAX_ROOMS = 4;

/**
 * Vertical gap between stacked floor bottoms (world meters).
 * Walls on a story extrude up to the next floor (this distance).
 */
export const STORY_RISE = 4.0;

/** Stable salts for wing re-rolls. */
const SALT_BASEMENT = 0x9e3779b9;
const SALT_UPPER = 0x85ebca6b;

type LiveSocket = Connector & { _mod?: Module };

type State = {
  modules: Module[];
  free: LiveSocket[];
  all: LiveSocket[];
  occupied: Set<string>;
  specialCounts: Map<string, number>;
  mapW: number;
  mapH: number;
};

function key(gx: number, gz: number): string {
  return `${gx},${gz}`;
}

function markOcc(state: State, m: Module): void {
  for (let gz = m.z0; gz <= m.z1; gz++) {
    for (let gx = m.x0; gx <= m.x1; gx++) {
      state.occupied.add(key(gx, gz));
    }
  }
}

function canPlace(
  state: State,
  x0: number,
  z0: number,
  w: number,
  d: number
): boolean {
  const x1 = x0 + w - 1;
  const z1 = z0 + d - 1;
  if (x0 < 1 || z0 < 1 || x1 >= state.mapW - 1 || z1 >= state.mapH - 1)
    return false;
  for (let gz = z0; gz <= z1; gz++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (state.occupied.has(key(gx, gz))) return false;
    }
  }
  return true;
}

function buildModule(
  id: number,
  tmpl: ModuleTemplate,
  rot: Facing,
  x0: number,
  z0: number,
  dist: number
): { mod: Module; sockets: LiveSocket[] } {
  const rt = rotatedTemplate(tmpl, rot);
  const mod: Module = {
    id,
    name: tmpl.name,
    kind: tmpl.kind,
    x0,
    z0,
    x1: x0 + rt.w - 1,
    z1: z0 + rt.d - 1,
    rot,
  };
  const sockets: LiveSocket[] = rt.sockets.map((s) => ({
    gx: x0 + s.lx,
    gz: z0 + s.lz,
    facing: s.facing,
    distanceFromStart: dist,
    free: true,
    moduleId: id,
  }));
  return { mod, sockets };
}

function isRoomLike(kind: ModuleKind): boolean {
  return (
    kind === 'room' ||
    kind === 'start' ||
    kind === 'end' ||
    kind === 'special'
  );
}

function retireSameFaceDoors(state: State, used: LiveSocket): void {
  const host = state.modules.find((m) => m.id === used.moduleId);
  if (!host || !isRoomLike(host.kind)) return;
  for (let i = state.free.length - 1; i >= 0; i--) {
    const s = state.free[i]!;
    if (s.moduleId !== used.moduleId || s.facing !== used.facing) continue;
    if (s === used) continue;
    s.free = false;
    state.free.splice(i, 1);
  }
  for (const s of state.all) {
    if (s.moduleId !== used.moduleId || s.facing !== used.facing) continue;
    if (s === used) continue;
    s.free = false;
  }
}

function commit(
  state: State,
  mod: Module,
  sockets: LiveSocket[],
  linkTarget?: LiveSocket,
  linkLocal?: LiveSocket
): void {
  state.modules.push(mod);
  markOcc(state, mod);
  for (const s of sockets) {
    state.all.push(s);
    if (linkLocal && s.gx === linkLocal.gx && s.gz === linkLocal.gz) {
      s.free = false;
      continue;
    }
    if (s.free) state.free.push(s);
  }
  if (linkTarget) {
    linkTarget.free = false;
    const i = state.free.indexOf(linkTarget);
    if (i >= 0) state.free.splice(i, 1);
    retireSameFaceDoors(state, linkTarget);
  }
  if (linkLocal) retireSameFaceDoors(state, linkLocal);
  if (isRoomLike(mod.kind)) {
    const seen = new Set<Facing>();
    for (const s of sockets) {
      if (seen.has(s.facing)) {
        s.free = false;
        const fi = state.free.indexOf(s);
        if (fi >= 0) state.free.splice(fi, 1);
      } else {
        seen.add(s.facing);
      }
    }
  }
}

function tryAttach(
  rng: () => number,
  state: State,
  tmpl: ModuleTemplate,
  nextId: () => number,
  preferKinds: ModuleKind[]
): boolean {
  if (tmpl.kind === 'special') {
    if (rng() * 100 > (tmpl.spawnChance ?? 100)) return false;
    const n = state.specialCounts.get(tmpl.name) ?? 0;
    if (tmpl.maxPerScene != null && n >= tmpl.maxPerScene) return false;
  }

  const candidates = state.free.filter((s) => {
    const host = state.modules.find((m) => m.id === s.moduleId);
    if (!host) return false;
    if (preferKinds.length && !preferKinds.includes(host.kind)) return false;
    if (
      tmpl.minDistanceFromStart != null &&
      s.distanceFromStart < tmpl.minDistanceFromStart
    ) {
      return false;
    }
    return true;
  });
  shuffleInPlace(rng, candidates);
  const rots: Facing[] = [0, 1, 2, 3];
  shuffleInPlace(rng, rots);

  for (const target of candidates) {
    const order = tmpl.sockets.map((_, i) => i);
    shuffleInPlace(rng, order);
    for (const rot of rots) {
      for (const si of order) {
        const place = placementOrigin(target, tmpl, rot, si);
        if (!place) continue;
        if (!canPlace(state, place.x0, place.z0, place.w, place.d)) continue;
        const id = nextId();
        const dist = target.distanceFromStart + 1;
        const { mod, sockets } = buildModule(
          id,
          tmpl,
          rot,
          place.x0,
          place.z0,
          dist
        );
        const attachGx = target.gx + FACE_DX[target.facing]!;
        const attachGz = target.gz + FACE_DZ[target.facing]!;
        const local = sockets.find(
          (s) => s.gx === attachGx && s.gz === attachGz
        );
        if (local) local.free = false;
        commit(state, mod, sockets, target, local);
        if (tmpl.kind === 'special') {
          state.specialCounts.set(
            tmpl.name,
            (state.specialCounts.get(tmpl.name) ?? 0) + 1
          );
        }
        return true;
      }
    }
  }
  return false;
}

function placeStart(
  rng: () => number,
  state: State,
  catalog: ModuleTemplate[],
  nextId: () => number
): boolean {
  const starts = templatesOf(catalog, 'start');
  const tmpl = pick(rng, starts.length ? starts : templatesOf(catalog, 'room'));
  const cx = Math.floor(state.mapW / 2);
  const cz = Math.floor(state.mapH / 2);
  for (let t = 0; t < 48; t++) {
    const rot = randInt(rng, 0, 3) as Facing;
    const rt = rotatedTemplate(tmpl, rot);
    const x0 =
      t < 8
        ? cx - Math.floor(rt.w / 2)
        : randInt(rng, 2, Math.max(2, state.mapW - rt.w - 2));
    const z0 =
      t < 8
        ? cz - Math.floor(rt.d / 2)
        : randInt(rng, 2, Math.max(2, state.mapH - rt.d - 2));
    if (!canPlace(state, x0, z0, rt.w, rt.d)) continue;
    const { mod, sockets } = buildModule(nextId(), tmpl, rot, x0, z0, 0);
    commit(state, mod, sockets);
    return true;
  }
  return false;
}

function placeEnd(
  rng: () => number,
  state: State,
  catalog: ModuleTemplate[],
  nextId: () => number
): void {
  const ends = templatesOf(catalog, 'end');
  if (!ends.length) return;
  const tmpl = pick(rng, ends);
  const candidates = [...state.free]
    .filter((s) => {
      const host = state.modules.find((m) => m.id === s.moduleId);
      return host?.kind === 'corridor';
    })
    .sort((a, b) => b.distanceFromStart - a.distanceFromStart);
  for (const target of candidates) {
    for (const rot of [0, 1, 2, 3] as Facing[]) {
      for (let si = 0; si < tmpl.sockets.length; si++) {
        const place = placementOrigin(target, tmpl, rot, si);
        if (!place) continue;
        if (!canPlace(state, place.x0, place.z0, place.w, place.d)) continue;
        const { mod, sockets } = buildModule(
          nextId(),
          tmpl,
          rot,
          place.x0,
          place.z0,
          target.distanceFromStart + 1
        );
        const attachGx = target.gx + FACE_DX[target.facing]!;
        const attachGz = target.gz + FACE_DZ[target.facing]!;
        const local = sockets.find(
          (s) => s.gx === attachGx && s.gz === attachGz
        );
        if (local) local.free = false;
        commit(state, mod, sockets, target, local);
        return;
      }
    }
  }
}

/** Single planar floor. */
export function generatePlanarDungeon(opts: GenOpts): Dungeon {
  const seed = opts.seed >>> 0 || 1;
  const rng = mulberry32(seed);
  const width = opts.width ?? DEFAULT_MAP_CELLS;
  const height = opts.height ?? DEFAULT_MAP_CELLS;
  const cellSize = opts.cellSize ?? 2.4;
  const minRooms = opts.minRooms ?? DEFAULT_MIN_ROOMS;
  const maxRooms = Math.max(
    minRooms,
    Math.min(opts.maxRooms ?? DEFAULT_MAX_ROOMS, DEFAULT_MAX_ROOMS)
  );

  const catalog = defaultCatalog();
  const state: State = {
    modules: [],
    free: [],
    all: [],
    occupied: new Set(),
    specialCounts: new Map(),
    mapW: width,
    mapH: height,
  };

  let idSeq = 1;
  const nextId = () => idSeq++;

  if (!placeStart(rng, state, catalog, nextId)) {
    return {
      seed,
      width,
      height,
      cellSize,
      modules: [],
      connectors: [],
      meta: 'failed to place start',
      stories: [0],
      storyY: { [0]: 0 },
    };
  }

  const iterations = randInt(rng, minRooms, maxRooms);
  const specials = templatesOf(catalog, 'special');
  const rooms = templatesOf(catalog, 'room');
  const corridors = templatesOf(catalog, 'corridor');

  const tryCorridor = (): boolean => {
    const cp = [...corridors];
    shuffleInPlace(rng, cp);
    for (const t of cp) {
      if (
        tryAttach(rng, state, t, nextId, ['room', 'start', 'special', 'end'])
      ) {
        return true;
      }
    }
    return false;
  };

  const roomLikeCount = () =>
    state.modules.filter(
      (m) => m.kind === 'room' || m.kind === 'special'
    ).length;

  const tryRoomOrSpecial = (): boolean => {
    // Hard cap: at most maxRooms room/special modules per level
    if (roomLikeCount() >= maxRooms) return false;
    const sp = [...specials];
    shuffleInPlace(rng, sp);
    for (const t of sp) {
      if (tryAttach(rng, state, t, nextId, ['corridor'])) return true;
    }
    const rp = [...rooms];
    shuffleInPlace(rng, rp);
    for (const t of rp) {
      if (tryAttach(rng, state, t, nextId, ['corridor'])) return true;
    }
    return false;
  };

  tryCorridor();
  tryCorridor();
  for (let i = 0; i < iterations; i++) {
    tryCorridor();
    tryRoomOrSpecial();
    tryCorridor();
  }
  placeEnd(rng, state, catalog, nextId);

  const nRooms = state.modules.filter((m) => m.kind === 'room').length;
  const nHalls = state.modules.filter((m) => m.kind === 'corridor').length;
  const linked = state.all.filter((c) => !c.free).length;
  const meta = `socket-growth · ${state.modules.length} mods · ${nRooms} rooms · ${nHalls} halls · ${linked}/${state.all.length} linked · seed ${seed}`;

  return {
    seed,
    width,
    height,
    cellSize,
    modules: state.modules,
    connectors: state.all.map(
      ({ gx, gz, facing, distanceFromStart, free, moduleId }) => ({
        gx,
        gz,
        facing,
        distanceFromStart,
        free,
        moduleId,
      })
    ),
    meta,
    stories: [0],
    storyY: { [0]: 0 },
  };
}

function stampStory(
  planar: Dungeon,
  story: StoryBand,
  idOffset: number
): { modules: Module[]; connectors: Connector[] } {
  return {
    modules: planar.modules.map((m) => ({
      ...m,
      id: m.id + idOffset,
      story,
    })),
    connectors: planar.connectors.map((c) => ({
      ...c,
      moduleId: c.moduleId + idOffset,
    })),
  };
}

/**
 * Full dungeon: 2 or 3 stacked generator runs.
 * Wall height / stacked-facade ownership is decided at present time.
 */
export function generateDungeon(opts: GenOpts): Dungeon {
  const multi = opts.multiLevel !== false;
  const seed = opts.seed >>> 0 || 1;
  const levels = opts.levels ?? 3;

  if (!multi) {
    return generatePlanarDungeon(opts);
  }

  const wingOpts: GenOpts = {
    ...opts,
    multiLevel: false,
    width: opts.width ?? DEFAULT_MAP_CELLS,
    height: opts.height ?? DEFAULT_MAP_CELLS,
    minRooms: opts.minRooms ?? MULTI_MIN_ROOMS,
    maxRooms: opts.maxRooms ?? MULTI_MAX_ROOMS,
  };

  const ground = generatePlanarDungeon({ ...wingOpts, seed });
  const upper = generatePlanarDungeon({
    ...wingOpts,
    seed: (seed ^ SALT_UPPER) >>> 0 || 1,
  });

  const stories: StoryBand[] = levels === 3 ? [-1, 0, 1] : [0, 1];
  const storyY: Partial<Record<StoryBand, number>> = {
    [0]: 0,
    [1]: STORY_RISE,
  };
  if (levels === 3) storyY[-1] = -STORY_RISE;

  let modules: Module[] = [];
  let connectors: Connector[] = [];

  if (levels === 3) {
    const basement = generatePlanarDungeon({
      ...wingOpts,
      seed: (seed ^ SALT_BASEMENT) >>> 0 || 1,
    });
    const b = stampStory(basement, -1, 10_000);
    modules.push(...b.modules);
    connectors.push(...b.connectors);
  }

  const g = stampStory(ground, 0, 0);
  const u = stampStory(upper, 1, 20_000);
  modules = [...modules, ...g.modules, ...u.modules];
  connectors = [...connectors, ...g.connectors, ...u.connectors];

  const meta = `multi-level ×${levels} · ground ${ground.modules.length} · upper ${upper.modules.length} · rise ${STORY_RISE}m · seed ${seed}`;

  return {
    seed,
    width: ground.width,
    height: ground.height,
    cellSize: ground.cellSize,
    modules,
    connectors,
    meta,
    stories,
    storyY,
  };
}

export function worldX(d: Dungeon, gx: number): number {
  return (gx - d.width * 0.5) * d.cellSize;
}

export function worldZ(d: Dungeon, gz: number): number {
  return (gz - d.height * 0.5) * d.cellSize;
}

export function moduleCenter(
  d: Dungeon,
  m: Module
): { x: number; y: number; z: number } {
  const cx = (m.x0 + m.x1) * 0.5;
  const cz = (m.z0 + m.z1) * 0.5;
  const story = m.story ?? 0;
  const y = d.storyY?.[story] ?? 0;
  return { x: worldX(d, cx), y, z: worldZ(d, cz) };
}
