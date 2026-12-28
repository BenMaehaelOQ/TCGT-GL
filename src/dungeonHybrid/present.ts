/**
 * Present HybridDungeon as ONE ExtrudeGeometry-merged mesh.
 * Floors + walls (including sloped corridor rooms) weld in unifiedMesh.
 */
import { FLOOR_H } from './config';
import type { HybridDungeon, Pt, Pt3 } from './types';
import { mountUnifiedHybridMesh } from './unifiedMesh';

function clearDungeon(root: HTMLElement): void {
  // Dispose THREE meshes so remount/HMR doesn't leave an outdated ghost pathway
  root.querySelectorAll('[data-dungeon]').forEach((n) => {
    const el = n as HTMLElement & {
      object3D?: { traverse: (fn: (o: unknown) => void) => void };
      removeObject3D?: (name: string) => void;
    };
    try {
      el.removeObject3D?.('mesh');
      el.object3D?.traverse((obj) => {
        const o = obj as {
          geometry?: { dispose?: () => void };
          material?:
            | { dispose?: () => void }
            | Array<{ dispose?: () => void }>;
        };
        o.geometry?.dispose?.();
        if (Array.isArray(o.material)) {
          for (const m of o.material) m.dispose?.();
        } else {
          o.material?.dispose?.();
        }
      });
    } catch {
      /* ignore dispose races */
    }
    n.remove();
  });
  root.querySelector('#dungeon-root')?.remove();
  root.querySelector('#hybrid-unified-mesh')?.remove();
}

function outlineCentroid(outline: Pt[]): { x: number; z: number } | null {
  if (outline.length === 0) return null;
  let sx = 0;
  let sz = 0;
  for (const p of outline) {
    sx += p.x;
    sz += p.z;
  }
  const n = outline.length;
  return { x: sx / n, z: sz / n };
}

function emitLights(sceneEl: HTMLElement): void {
  const amb = document.createElement('a-entity');
  amb.setAttribute('data-dungeon', '1');
  amb.setAttribute(
    'light',
    'type: ambient; color: #a0a8b8; intensity: 0.75'
  );
  sceneEl.appendChild(amb);

  const key = document.createElement('a-entity');
  key.setAttribute('data-dungeon', '1');
  key.setAttribute(
    'light',
    'type: directional; color: #fff0d8; intensity: 1.05; castShadow: true'
  );
  key.setAttribute('position', '18 28 14');
  sceneEl.appendChild(key);
}

function emitGroundPlane(root: HTMLElement, d: HybridDungeon): void {
  const ground = document.createElement('a-plane');
  ground.setAttribute('data-dungeon', '1');
  ground.setAttribute('rotation', '-90 0 0');
  // Sit below lowest story floor bottom
  const minStoryY = Math.min(
    ...d.stories.map((s) => d.storyY[s] ?? 0),
    0
  );
  ground.setAttribute('position', `0 ${minStoryY - FLOOR_H - 0.2} 0`);
  const gs = Math.max(d.width, d.height) * d.cellSize * 1.25;
  ground.setAttribute('width', String(gs));
  ground.setAttribute('height', String(gs));
  ground.setAttribute(
    'material',
    'color: #2a3040; roughness: 1; metalness: 0'
  );
  root.appendChild(ground);
}

/**
 * Mount hybrid world: lights + ground + unified room mesh (sloped corridors included).
 */
export function mountHybridScene(
  root: HTMLElement,
  dungeon: HybridDungeon
): void {
  clearDungeon(root);

  const host = document.createElement('a-entity');
  host.setAttribute('data-dungeon', 'root');
  host.setAttribute('id', 'dungeon-root');

  emitLights(root);
  emitGroundPlane(host, dungeon);

  const built = mountUnifiedHybridMesh(host, dungeon);
  if (!built) {
    console.warn(
      '[hybrid] unified mesh failed (THREE ExtrudeGeometry missing?)'
    );
  } else {
    console.log(
      `[hybrid] unified mesh · ${built.partCount} extrude parts · ~${built.triCount} tris` +
        (dungeon.stats.rampCount
          ? ` · sloped corridors ${dungeon.stats.rampCount}`
          : '')
    );
  }

  root.appendChild(host);
}

/**
 * Offset a centerline sideways — kept for unit tests.
 */
export function offsetCenterline(
  centerline: Pt3[],
  halfWidth: number,
  side: 1 | -1
): { path: Pt[]; intoX: number; intoZ: number } | null {
  if (centerline.length < 2) return null;
  const path: Pt[] = [];
  let sumIntoX = 0;
  let sumIntoZ = 0;

  for (let i = 0; i < centerline.length; i++) {
    const p = centerline[i]!;
    const prev = centerline[Math.max(0, i - 1)]!;
    const next = centerline[Math.min(centerline.length - 1, i + 1)]!;
    let dx = next.x - prev.x;
    let dz = next.z - prev.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-8) {
      dx = 1;
      dz = 0;
    } else {
      dx /= len;
      dz /= len;
    }
    const nx = -dz * side;
    const nz = dx * side;
    path.push({
      x: p.x + nx * halfWidth,
      z: p.z + nz * halfWidth,
    });
    sumIntoX += -nx;
    sumIntoZ += -nz;
  }

  const iL = Math.hypot(sumIntoX, sumIntoZ) || 1;
  return {
    path,
    intoX: sumIntoX / iL,
    intoZ: sumIntoZ / iL,
  };
}

export function hybridFocus(
  d: HybridDungeon
): { x: number; y: number; z: number } {
  const ground =
    d.clearings.find(
      (c) =>
        c.story === 0 && (c.kind === 'clearing' || c.kind === 'cave')
    ) ??
    d.clearings.find((c) => c.kind === 'clearing' || c.kind === 'cave') ??
    d.clearings[0];

  if (!ground) {
    return { x: 0, y: 2, z: 0 };
  }

  const eyeY = ground.y + 2;
  const c = outlineCentroid(ground.outline);
  if (c) {
    return { x: c.x, y: eyeY, z: c.z };
  }

  const halfW = d.width * d.cellSize * 0.5;
  const halfH = d.height * d.cellSize * 0.5;
  return {
    x: (ground.cx + 0.5) * d.cellSize - halfW,
    y: eyeY,
    z: (ground.cz + 0.5) * d.cellSize - halfH,
  };
}

export function hybridStatusLine(d: HybridDungeon): string {
  if (d.meta && d.meta.trim().length > 0) return d.meta;
  const s = d.stats;
  return [
    `hybrid seed ${d.seed}`,
    `stories ${d.stories.length}`,
    `rooms ${s.roomCount}`,
    `corridor-rooms ${s.corridorRoomCount}`,
    `sloped ${s.rampCount}`,
    `pillars ${s.pillarCount}`,
    `walls ${s.wallPathCount}`,
  ].join(' · ');
}
