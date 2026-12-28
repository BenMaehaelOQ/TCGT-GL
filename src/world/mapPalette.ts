/**
 * Map visual packs — tile hexes, scene lighting, optional FAL textures/sky.
 * Seed-stable via paletteForSeed.
 */

import { Tile } from './dungeonTypes';

export type MapPaletteId =
  | 'abyss_tide'
  | 'brass_foundry'
  | 'coral_shoal'
  | 'obsidian_rift';

export interface MapTileColors {
  hall: number;
  room: number;
  water: number;
  fire: number;
  ritual: number;
  wall: number;
  pillar: number;
  stair: number;
  slope: number;
}

export interface MapPaletteAccents {
  riser: number;
  lip: number;
  waterEmis: number;
  fireEmis: number;
  ritualEmis: number;
  spawnPlayer: number;
  spawnRival: number;
  shrineWater: number;
  shrineFire: number;
}

export interface MapPaletteScene {
  background: number;
  fog: number;
  hemiSky: number;
  hemiGround: number;
  key: number;
  fill: number;
  rim: number;
}

/** Ground / structure albedos — grass/dirt/sand give walkable variance. */
export interface MapPaletteTextures {
  grass?: string;
  dirt?: string;
  sand?: string;
  water?: string;
  wall?: string;
  /** Legacy / path stone (halls). */
  hall?: string;
  room?: string;
  fire?: string;
  ritual?: string;
}

/** Chunk role for splat blend (composition uniqueness, not wallpaper). */
export type BiomeChunkRole =
  | 'ground'
  | 'grit'
  | 'stone'
  | 'wet'
  | 'wall'
  | 'cliff'
  | 'decal'
  /** Soft gradient between two surface families (splat mid-weights). */
  | 'blend';

export interface BiomeChunk {
  id: string;
  url: string;
  role: BiomeChunkRole;
  uvScale?: number;
}

export interface MapFloraTint {
  trunk: number;
  canopy: number;
  shrub: number;
}

export interface MapPalette {
  id: MapPaletteId;
  label: string;
  tiles: MapTileColors;
  accents: MapPaletteAccents;
  scene: MapPaletteScene;
  /** Optional albedo URLs (fal / legacy singles). */
  textures?: MapPaletteTextures;
  /**
   * Multi-chunk library for splat blend (unique composition, shared VRAM).
   * When empty, blend material falls back to textures.*.
   */
  chunks?: BiomeChunk[];
  /** Equirect skybox URL (fal); solid scene.background if missing. */
  skybox?: string | null;
  flora: MapFloraTint;
  /**
   * Which surface textures dominate walkables:
   * room→grass (or sand), hall→dirt, slope→sand, etc.
   */
  surfaceBias: 'lush' | 'arid' | 'ash' | 'coast';
}

const PACK_IDS: MapPaletteId[] = [
  'abyss_tide',
  'brass_foundry',
  'coral_shoal',
  'obsidian_rift',
];

const TEX = (id: MapPaletteId, name: string) =>
  `/images/map-palettes/${id}/${name}.png`;

/** Conventional chunk layout under map-palettes/{id}/chunks/. */
const CHUNK_LAYOUT: Array<{
  file: string;
  role: BiomeChunkRole;
  uvScale: number;
}> = [
  { file: 'ground_a', role: 'ground', uvScale: 0.08 },
  { file: 'ground_b', role: 'ground', uvScale: 0.14 },
  { file: 'ground_c', role: 'ground', uvScale: 0.22 },
  { file: 'ground_d', role: 'ground', uvScale: 0.11 },
  { file: 'grit_a', role: 'grit', uvScale: 0.12 },
  { file: 'grit_b', role: 'grit', uvScale: 0.19 },
  { file: 'grit_c', role: 'grit', uvScale: 0.27 },
  { file: 'stone_a', role: 'stone', uvScale: 0.1 },
  { file: 'stone_b', role: 'stone', uvScale: 0.16 },
  { file: 'stone_c', role: 'stone', uvScale: 0.24 },
  { file: 'wet_a', role: 'wet', uvScale: 0.07 },
  { file: 'wet_b', role: 'wet', uvScale: 0.13 },
  { file: 'wall_a', role: 'wall', uvScale: 0.15 },
  { file: 'wall_b', role: 'wall', uvScale: 0.22 },
  { file: 'wall_c', role: 'wall', uvScale: 0.3 },
  { file: 'cliff_a', role: 'cliff', uvScale: 0.18 },
  { file: 'cliff_b', role: 'cliff', uvScale: 0.26 },
  { file: 'decal_stain', role: 'decal', uvScale: 0.2 },
  { file: 'decal_crack', role: 'decal', uvScale: 0.25 },
  { file: 'decal_mark', role: 'decal', uvScale: 0.18 },
  // In-between tile gradients (Imagine image_edit from parent albedos)
  { file: 'blend_ground_grit', role: 'blend', uvScale: 0.11 },
  { file: 'blend_grit_stone', role: 'blend', uvScale: 0.13 },
  { file: 'blend_ground_wet', role: 'blend', uvScale: 0.1 },
  { file: 'blend_stone_organic', role: 'blend', uvScale: 0.12 },
];

function defaultChunks(id: MapPaletteId): BiomeChunk[] {
  return CHUNK_LAYOUT.map((c) => ({
    id: c.file,
    url: `/images/map-palettes/${id}/chunks/${c.file}.png`,
    role: c.role,
    uvScale: c.uvScale,
  }));
}

function withAssetUrls(p: MapPalette): MapPalette {
  const id = p.id;
  return {
    ...p,
    textures: {
      grass: TEX(id, 'grass'),
      dirt: TEX(id, 'dirt'),
      sand: TEX(id, 'sand'),
      water: TEX(id, 'water'),
      wall: TEX(id, 'wall'),
      hall: TEX(id, 'hall'),
      room: TEX(id, 'room'),
      ...p.textures,
    },
    // Chunks: use authored list, else conventional layout (files filled by Imagine packs).
    // Missing files just fail texture load; blend falls back per-map via hasA/B/C once loaded.
    // Prefer attach when pack.json exists — see preferChunksIfPackPresent.
    chunks: p.chunks?.length ? p.chunks : preferChunksIfPackPresent(id),
    skybox: p.skybox ?? TEX(id, 'sky_equirect'),
  };
}

/** Apply conventional chunk layout after files exist on disk. */
export function attachDefaultChunks(p: MapPalette): MapPalette {
  return { ...p, chunks: defaultChunks(p.id) };
}

/**
 * Sync check for pack.json via import.meta.url is unavailable in browser for arbitrary
 * public files. We always expose conventional chunk URLs; TextureLoader 404s are
 * acceptable once packs land. Set VITE_MAP_CHUNKS=0 to force legacy-only.
 */
function preferChunksIfPackPresent(id: MapPaletteId): BiomeChunk[] {
  try {
    if (
      typeof import.meta !== 'undefined' &&
      import.meta.env?.VITE_MAP_CHUNKS === '0'
    ) {
      return [];
    }
  } catch {
    /* ignore */
  }
  return defaultChunks(id);
}

/** Hand-authored hex packs (always available). */
const BASE: Record<MapPaletteId, MapPalette> = {
  abyss_tide: {
    id: 'abyss_tide',
    label: 'Abyss Tide',
    tiles: {
      hall: 0x1e2a40,
      room: 0x243550,
      water: 0x0e3a62,
      fire: 0x6a2818,
      ritual: 0x2e2458,
      wall: 0x12182a,
      pillar: 0x3a4860,
      stair: 0x2a3a52,
      slope: 0x263848,
    },
    accents: {
      riser: 0x1a2438,
      lip: 0xc4a35a,
      waterEmis: 0x0a3868,
      fireEmis: 0x501008,
      ritualEmis: 0x2a1850,
      spawnPlayer: 0x4a8cff,
      spawnRival: 0xff5a7a,
      shrineWater: 0x3ab0ff,
      shrineFire: 0xff6030,
    },
    scene: {
      background: 0x0a1428,
      fog: 0x0c1830,
      hemiSky: 0xa8c8ff,
      hemiGround: 0x1a2030,
      key: 0xe8f0ff,
      fill: 0x6080b0,
      rim: 0x90b0e0,
    },
    flora: { trunk: 0x3a2a18, canopy: 0x1a4a38, shrub: 0x2a5030 },
    surfaceBias: 'lush',
  },
  brass_foundry: {
    id: 'brass_foundry',
    label: 'Brass Foundry',
    tiles: {
      hall: 0x3a3228,
      room: 0x453a2e,
      water: 0x2a3a48,
      fire: 0x7a2a10,
      ritual: 0x4a3828,
      wall: 0x1e1814,
      pillar: 0x6a5840,
      stair: 0x4a4034,
      slope: 0x40362c,
    },
    accents: {
      riser: 0x2a2218,
      lip: 0xc4a35a,
      waterEmis: 0x1a3040,
      fireEmis: 0x601808,
      ritualEmis: 0x3a2818,
      spawnPlayer: 0xd4a040,
      spawnRival: 0xc05030,
      shrineWater: 0x5a90a0,
      shrineFire: 0xff7020,
    },
    scene: {
      background: 0x18140e,
      fog: 0x1c1610,
      hemiSky: 0xe0c8a0,
      hemiGround: 0x2a2018,
      key: 0xffe8c8,
      fill: 0xa08060,
      rim: 0xc4a070,
    },
    flora: { trunk: 0x4a3020, canopy: 0x3a5028, shrub: 0x5a4820 },
    surfaceBias: 'arid',
  },
  coral_shoal: {
    id: 'coral_shoal',
    label: 'Coral Shoal',
    tiles: {
      hall: 0x2a4850,
      room: 0x3a5860,
      water: 0x1a8090,
      fire: 0x804030,
      ritual: 0x405868,
      wall: 0x183038,
      pillar: 0xd0b890,
      stair: 0x4a6870,
      slope: 0xc8b090,
    },
    accents: {
      riser: 0xb8a078,
      lip: 0xe8d0a0,
      waterEmis: 0x0a6070,
      fireEmis: 0x602010,
      ritualEmis: 0x204050,
      spawnPlayer: 0x40d0c0,
      spawnRival: 0xff7090,
      shrineWater: 0x30d0e0,
      shrineFire: 0xff8060,
    },
    scene: {
      background: 0x184858,
      fog: 0x1a5060,
      hemiSky: 0xffd0c8,
      hemiGround: 0x306060,
      key: 0xfff0e0,
      fill: 0x60b0c0,
      rim: 0xffb0c0,
    },
    flora: { trunk: 0x5a4030, canopy: 0x208060, shrub: 0xc08060 },
    surfaceBias: 'coast',
  },
  obsidian_rift: {
    id: 'obsidian_rift',
    label: 'Obsidian Rift',
    // Void purple — lifted so floors/walls stay legible under dark skybox
    // (was crushing to near-black under ACES + fog).
    tiles: {
      hall: 0x2e2a3c,
      room: 0x3a3448,
      water: 0x2a3458,
      fire: 0x9a3020,
      ritual: 0x4a2860,
      wall: 0x1e1a2a,
      pillar: 0x3e3850,
      stair: 0x383444,
      slope: 0x322e40,
    },
    accents: {
      riser: 0x221c30,
      lip: 0x8a60a0,
      waterEmis: 0x203050,
      fireEmis: 0x802018,
      ritualEmis: 0x582878,
      spawnPlayer: 0x9880ff,
      spawnRival: 0xff5050,
      shrineWater: 0x5880c0,
      shrineFire: 0xff5020,
    },
    scene: {
      background: 0x14101c,
      fog: 0x1a1624,
      hemiSky: 0xb898e0,
      hemiGround: 0x2c2438,
      key: 0xffe4c8,
      fill: 0x8870b0,
      rim: 0xc090b8,
    },
    flora: { trunk: 0x2a1820, canopy: 0x3a2850, shrub: 0x4a3040 },
    surfaceBias: 'ash',
  },
};

export const MAP_PALETTE_IDS: readonly MapPaletteId[] = PACK_IDS;

export function getMapPalette(id: MapPaletteId): MapPalette {
  return withAssetUrls(BASE[id]);
}

export function paletteForSeed(seed: number): MapPalette {
  const i = Math.abs(seed | 0) % PACK_IDS.length;
  return getMapPalette(PACK_IDS[i]!);
}

export function isMapPaletteId(id: string): id is MapPaletteId {
  return Object.prototype.hasOwnProperty.call(BASE, id);
}

/** Tile enum → palette tile color. */
export function tileColor(p: MapPalette, tile: number): number {
  switch (tile) {
    case Tile.Hall:
      return p.tiles.hall;
    case Tile.Room:
      return p.tiles.room;
    case Tile.Water:
      return p.tiles.water;
    case Tile.Fire:
      return p.tiles.fire;
    case Tile.Ritual:
      return p.tiles.ritual;
    case Tile.Wall:
      return p.tiles.wall;
    case Tile.Pillar:
      return p.tiles.pillar;
    case Tile.Stair:
      return p.tiles.stair;
    case Tile.Slope:
      return p.tiles.slope;
    default:
      return p.tiles.hall;
  }
}

export function tileEmissive(p: MapPalette, tile: number): number {
  if (tile === Tile.Water) return p.accents.waterEmis;
  if (tile === Tile.Fire) return p.accents.fireEmis;
  if (tile === Tile.Ritual) return p.accents.ritualEmis;
  return 0;
}

/**
 * Map dungeon tile → ground/structure albedo.
 * Prefer grass/dirt/sand/water so walkables aren't one stone plate.
 */
export function textureForTile(
  p: MapPalette,
  tile: number
): string | undefined {
  const t = p.textures;
  if (!t) return undefined;

  if (tile === Tile.Wall || tile === Tile.Pillar) {
    return t.wall ?? t.hall;
  }
  if (tile === Tile.Water) return t.water ?? t.hall;
  if (tile === Tile.Fire) return t.dirt ?? t.hall;
  if (tile === Tile.Ritual) return t.dirt ?? t.hall;

  // Walkable variance by pack bias
  const bias = p.surfaceBias;
  if (tile === Tile.Room) {
    if (bias === 'coast' || bias === 'arid') return t.sand ?? t.grass ?? t.room;
    if (bias === 'ash') return t.dirt ?? t.room;
    return t.grass ?? t.room ?? t.hall;
  }
  if (tile === Tile.Hall || tile === Tile.Stair) {
    return t.dirt ?? t.hall ?? t.room;
  }
  if (tile === Tile.Slope) {
    return t.sand ?? t.dirt ?? t.hall;
  }
  return t.dirt ?? t.hall;
}

/**
 * Base tint before gain. Maps use near-white so fal albedo isn't crushed;
 * actual brightness is multiplied further in arenaFloorMesh (gain ~2.4).
 */
export function materialColorWithMap(baseHex: number, hasMap: boolean): number {
  if (hasMap) {
    // 8% pack hue only — almost pure white multiply
    const r = (baseHex >> 16) & 0xff;
    const g = (baseHex >> 8) & 0xff;
    const b = baseHex & 0xff;
    const mix = (v: number) => Math.min(255, Math.floor(v * 0.08 + 255 * 0.92));
    return (mix(r) << 16) | (mix(g) << 8) | mix(b);
  }
  const r = (baseHex >> 16) & 0xff;
  const g = (baseHex >> 8) & 0xff;
  const b = baseHex & 0xff;
  const lift = (v: number) => Math.min(255, Math.floor(v * 0.35 + 255 * 0.75));
  return (lift(r) << 16) | (lift(g) << 8) | lift(b);
}
