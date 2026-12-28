/**
 * Structure prop registry — Meshy lowpoly GLBs + theme filters by surfaceBias.
 * Generate: `node scripts/meshy-arena-props.mjs`
 * Prop albedos: `node scripts/generate-prop-albedos-fal.mjs --write` (FAI_API_KEY)
 */

import type { MapPalette } from './mapPalette';

export type SurfaceBias = MapPalette['surfaceBias'];

export interface StructureEntry {
  id: string;
  glb: string | null;
  source: string;
  footprint: [number, number];
  yOffset: number;
  scale: number;
  tags: string[];
  /** Which map surfaceBias packs may place this prop. */
  biases: SurfaceBias[];
}

export const STRUCTURE_CATALOG: StructureEntry[] = [
  {
    id: 'shrine_small',
    glb: '/models/structures/shrine_small.glb',
    source: 'meshy text-to-3d lowpoly',
    footprint: [1.4, 1.4],
    yOffset: 0,
    scale: 1,
    tags: ['landmark', 'ritual'],
    biases: ['lush', 'arid', 'coast', 'ash'],
  },
  {
    id: 'ruin_pillar',
    glb: '/models/structures/ruin_pillar.glb',
    source: 'meshy text-to-3d lowpoly',
    footprint: [1.0, 1.0],
    yOffset: 0,
    scale: 1.1,
    tags: ['ruin'],
    biases: ['lush', 'arid', 'ash'],
  },
  {
    id: 'rock_cluster',
    glb: '/models/structures/rock_cluster.glb',
    source: 'meshy text-to-3d lowpoly',
    footprint: [1.2, 1.1],
    yOffset: 0,
    scale: 1,
    tags: ['ruin', 'clutter'],
    biases: ['lush', 'arid', 'coast', 'ash'],
  },
  {
    id: 'crate_stack',
    glb: '/models/structures/crate_stack.glb',
    source: 'meshy text-to-3d lowpoly',
    footprint: [0.9, 0.9],
    yOffset: 0,
    scale: 1,
    tags: ['clutter'],
    // Industrial / foundry; sparse on lush/coast via placement weights
    biases: ['arid', 'lush', 'coast'],
  },
];

export const FLORA_CATALOG = {
  tree_pine: '/models/flora/tree_pine.glb',
  tree_oak: '/models/flora/tree_oak.glb',
} as const;

/** Temperate trees only on lush (and rare arid scrub is procedural shrubs). */
export function floraAllowed(bias: SurfaceBias): boolean {
  return bias === 'lush';
}

export function structuresForBias(bias: SurfaceBias): StructureEntry[] {
  return STRUCTURE_CATALOG.filter((e) => e.biases.includes(bias));
}

/** FAL prop albedo URL if present on disk (runtime fetch may 404 → fallback). */
export function propAlbedoUrl(
  packId: string,
  propId: string
): string {
  return `/images/prop-albedos/${packId}/${propId}.png`;
}
