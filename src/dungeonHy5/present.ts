/**
 * Present Hy5Dungeon as one merged mesh (union walls).
 */
import { FLOOR_H } from './config';
import { mountUnifiedHy5Mesh } from './mesh/build';
import type { Hy5Dungeon, Pt } from './types';

function clearDungeon(root: HTMLElement): void {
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
      /* ignore */
    }
    n.remove();
  });
  root.querySelector('#dungeon-root')?.remove();
  root.querySelector('#hy5-unified-mesh')?.remove();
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

function emitGroundPlane(root: HTMLElement, d: Hy5Dungeon): void {
  const ground = document.createElement('a-plane');
  ground.setAttribute('data-dungeon', '1');
  ground.setAttribute('rotation', '-90 0 0');
  const minStoryY = Math.min(...d.stories.map((s) => d.storyY[s] ?? 0), 0);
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

export function mountHy5Scene(root: HTMLElement, dungeon: Hy5Dungeon): void {
  clearDungeon(root);
  const host = document.createElement('a-entity');
  host.setAttribute('data-dungeon', 'root');
  host.setAttribute('id', 'dungeon-root');
  emitLights(root);
  emitGroundPlane(host, dungeon);
  const built = mountUnifiedHy5Mesh(host, dungeon);
  if (!built) {
    console.warn('[hy5] unified mesh failed (THREE missing?)');
  } else {
    const w = built.wallStats;
    console.log(
      `[hy5] mesh · ${built.partCount} parts · ~${built.triCount} vis / ` +
        `~${built.collisionTriCount} coll tris · ` +
        `unionWalls ${w.storyWalls} · slopeWalls ${w.slopeWalls}` +
        (dungeon.stats.sloped ? ` · sloped ${dungeon.stats.sloped}` : '')
    );
  }
  root.appendChild(host);
}

export function hy5Focus(
  d: Hy5Dungeon
): { x: number; y: number; z: number } {
  const ground =
    d.rooms.find((c) => c.story === 0 && c.kind === 'open') ??
    d.rooms.find((c) => c.kind === 'open') ??
    d.rooms[0];
  if (!ground) return { x: 0, y: 2, z: 0 };
  const eyeY = ground.y + 2;
  const c = outlineCentroid(ground.outline);
  if (c) return { x: c.x, y: eyeY, z: c.z };
  return { x: 0, y: eyeY, z: 0 };
}

export function hy5StatusLine(d: Hy5Dungeon): string {
  if (d.meta?.trim()) return d.meta;
  const s = d.stats;
  return [
    `hy5 seed ${d.seed}`,
    `stories ${d.stories.length}`,
    `open ${s.open}`,
    `corridors ${s.corridors}`,
    `sloped ${s.sloped}`,
  ].join(' · ');
}
