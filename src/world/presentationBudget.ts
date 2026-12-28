/**
 * Arena presentation diagnostics — count tris only.
 * Map polygon budget removed (coverage > artificial caps).
 */

/** One shipped fighter poly class (reference unit). */
export const FIGHTER_TRI_CLASS = 10_000;

/**
 * @deprecated No longer enforced. Kept for callers/logs that still reference the name.
 */
export const ARENA_SHELL_TRI_BUDGET = Number.POSITIVE_INFINITY;

/** @deprecated No longer enforced. */
export const ARENA_CLUTTER_TRI_BUDGET = Number.POSITIVE_INFINITY;

/** Max albedo chunks resident per biome (VRAM discipline). */
export const BIOME_ALBEDO_CHUNK_MAX = 32;

/** @deprecated Budget removed — never warn. */
export const SHELL_BUDGET_WARN_RATIO = Number.POSITIVE_INFINITY;

export interface ArenaTriCounts {
  shell: number;
  clutter: number;
  floor: number;
  walls: number;
  other: number;
}

/** Count triangles under a root (instanced meshes × count). */
export function countArenaTris(root: {
  traverse: (fn: (o: unknown) => void) => void;
}): ArenaTriCounts {
  let floor = 0;
  let walls = 0;
  let clutter = 0;
  let other = 0;

  root.traverse((obj) => {
    const o = obj as {
      isMesh?: boolean;
      isInstancedMesh?: boolean;
      count?: number;
      name?: string;
      geometry?: {
        index?: { count: number } | null;
        attributes?: { position?: { count: number } };
      };
    };
    if (!o.isMesh && !o.isInstancedMesh) return;
    const geo = o.geometry;
    if (!geo) return;
    const idx = geo.index;
    const v = geo.attributes?.position?.count ?? 0;
    const unit = idx ? idx.count / 3 : v / 3;
    const mult = o.isInstancedMesh ? (o.count ?? 1) : 1;
    const t = unit * mult;
    const name = o.name ?? '';
    if (
      name.includes('floor') ||
      name.includes('arena-floor') ||
      name === 'hy5-arena-floor'
    )
      floor += t;
    else if (
      name.includes('wall') ||
      name.includes('arena-wall') ||
      name === 'hy5-arena' ||
      name === 'hy5-unified'
    )
      walls += t;
    else if (
      name.includes('flora') ||
      name.includes('struct') ||
      name.includes('pillar')
    )
      clutter += t;
    else other += t;
  });

  const shell = floor + walls + other;
  return {
    shell,
    clutter,
    floor,
    walls,
    other,
  };
}

export function logArenaBudget(
  counts: ArenaTriCounts,
  opts?: { seed?: number; paletteId?: string }
): void {
  if (!import.meta.env?.DEV) return;
  // eslint-disable-next-line no-console
  console.info(
    `[arena-tris] shell=${Math.round(counts.shell)} ` +
      `floor=${Math.round(counts.floor)} walls=${Math.round(counts.walls)} ` +
      `clutter=${Math.round(counts.clutter)}` +
      (opts?.seed != null ? ` seed=${opts.seed}` : '') +
      (opts?.paletteId ? ` pal=${opts.paletteId}` : '')
  );
}
