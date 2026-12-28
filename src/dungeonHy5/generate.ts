/**
 * Hy5 generate: hy4 corridor-first IR + single-path geometry rebuild + world scale.
 * Mesh (union walls) is separate — present/build.
 *
 * Hy4 already filled outlines during IR gen; hy5 rebuilds corridor outlines
 * from the once-baked densify path in applySinglePathGeometry (stores d.paths),
 * then applies anisotropic plan/height scale so floors/corridors are wide
 * without stretching story rise. Hy4 standalone is unaffected.
 */
import { generateHy4Dungeon } from '../dungeonHy4/generate';
import type { GenOpts } from '../dungeonHy4/generate';
import { HY5_XZ_SCALE, HY5_Y_SCALE } from './config';
import { applySinglePathGeometry } from './path';
import { applyHy5WorldScale } from './scale';
import type { Hy5Dungeon } from './types';

export type { GenOpts };

export function generateHy5Dungeon(
  seed: number,
  opts?: GenOpts
): Hy5Dungeon {
  const d = generateHy4Dungeon(seed, opts) as Hy5Dungeon;
  // Sole densify bake for corridors → d.paths + outline/Y lockstep
  applySinglePathGeometry(d);
  // Plan wider than heights; densify stays in unit space before this
  applyHy5WorldScale(d, { xz: HY5_XZ_SCALE, y: HY5_Y_SCALE });
  const s = d.stats;
  d.meta =
    `hy5 · single-deck · xz×${HY5_XZ_SCALE} y×${HY5_Y_SCALE} · ` +
    `stories ${d.stories.length} · open ${s.open} · corridors ${s.corridors} · ` +
    `sloped ${s.sloped} · seed ${d.seed}`;
  return d;
}
