/**
 * Place simple structures (procedural shells + optional Meshy free GLBs).
 * Seed-stable; avoids spawns and hazard centers.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  HALF_D,
  HALF_W,
  Tile,
  cellIndex,
  type DungeonMap,
  type TileId,
} from './dungeonTypes';
import type { MapPalette } from './mapPalette';
import { mulberry32 } from './rng';
import {
  structuresForBias,
  type StructureEntry,
} from './structureCatalog';
import { applyPropAlbedo } from './propMaterials';

const gltfLoader = new GLTFLoader();
const glbCache = new Map<string, THREE.Group>();

function nearSpawn(
  dungeon: DungeonMap,
  x: number,
  z: number,
  cells = 2.5
): boolean {
  const r = CELL_SIZE * cells;
  return (
    Math.hypot(x - dungeon.playerSpawn.x, z - dungeon.playerSpawn.z) < r ||
    Math.hypot(x - dungeon.opponentSpawn.x, z - dungeon.opponentSpawn.z) < r
  );
}

function nearHazard(dungeon: DungeonMap, x: number, z: number): boolean {
  const r = CELL_SIZE * 2;
  return (
    Math.hypot(x - dungeon.waterCenter.x, z - dungeon.waterCenter.z) < r ||
    Math.hypot(x - dungeon.fireCenter.x, z - dungeon.fireCenter.z) < r
  );
}

/** Low-poly procedural stand-ins when GLB missing / loading. */
function proceduralProp(
  entry: StructureEntry,
  pal: MapPalette
): THREE.Group {
  const g = new THREE.Group();
  g.name = `struct-proc-${entry.id}`;
  const wood = new THREE.MeshStandardMaterial({
    color: pal.flora.trunk,
    roughness: 0.9,
  });
  const stone = new THREE.MeshStandardMaterial({
    color: pal.tiles.wall,
    roughness: 0.85,
  });
  const accent = new THREE.MeshStandardMaterial({
    color: pal.accents.lip,
    roughness: 0.6,
    metalness: 0.2,
  });

  if (entry.tags.includes('landmark') || entry.tags.includes('ritual')) {
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.7, 0.25, 8),
      stone
    );
    base.position.y = 0.12;
    const column = new THREE.Mesh(
      new THREE.CylinderGeometry(0.22, 0.28, 1.4, 8),
      stone
    );
    column.position.y = 0.95;
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.35, 10, 8),
      accent
    );
    cap.position.y = 1.85;
    g.add(base, column, cap);
  } else if (entry.tags.includes('ruin')) {
    const block = new THREE.Mesh(
      new THREE.BoxGeometry(0.9, 1.1, 0.55),
      stone
    );
    block.position.y = 0.55;
    block.rotation.y = 0.3;
    const lean = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.8, 0.4),
      stone
    );
    lean.position.set(0.4, 0.4, 0.1);
    lean.rotation.z = 0.35;
    g.add(block, lean);
  } else {
    // clutter crates
    const a = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.55, 0.55), wood);
    a.position.y = 0.28;
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.45, 0.45), wood);
    b.position.set(0.35, 0.23, 0.1);
    g.add(a, b);
  }
  g.scale.setScalar(entry.scale);
  return g;
}

function tryLoadGlb(entry: StructureEntry): Promise<THREE.Group | null> {
  if (!entry.glb) return Promise.resolve(null);
  // Node/tests: no DOM fetch for public/ paths — keep procedural stand-in
  if (typeof document === 'undefined') return Promise.resolve(null);
  const hit = glbCache.get(entry.glb);
  if (hit) return Promise.resolve(hit.clone(true));
  return new Promise((resolve) => {
    gltfLoader.load(
      entry.glb!,
      (gltf) => {
        const root = gltf.scene;
        root.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.isMesh) {
            // Fighters only cast — prop casters thrash the shadow map
            m.castShadow = false;
            m.receiveShadow = false;
          }
        });
        glbCache.set(entry.glb!, root);
        resolve(root.clone(true));
      },
      undefined,
      () => resolve(null)
    );
  });
}

interface Placement {
  entry: StructureEntry;
  x: number;
  y: number;
  z: number;
  rotY: number;
}

function collectPlacements(
  dungeon: DungeonMap,
  pal: MapPalette
): Placement[] {
  const rng = mulberry32((dungeon.seed ^ 0x51ed) >>> 0);
  const out: Placement[] = [];
  const used = new Set<string>();
  const catalog = structuresForBias(pal.surfaceBias);

  const landmarks = catalog.filter(
    (e) => e.tags.includes('landmark') || e.tags.includes('ritual')
  );
  let clutter = catalog.filter((e) => e.tags.includes('clutter'));
  const ruins = catalog.filter((e) => e.tags.includes('ruin'));
  // Crates rare on lush/coast
  if (pal.surfaceBias === 'lush' || pal.surfaceBias === 'coast') {
    clutter = clutter.filter((e) => e.id !== 'crate_stack' || rng() < 0.25);
  }

  // Landmarks near ritual sites
  for (const site of dungeon.ritualSites.slice(0, 3)) {
    const entry = landmarks[Math.floor(rng() * landmarks.length)];
    if (!entry) continue;
    const ang = rng() * Math.PI * 2;
    const dist = CELL_SIZE * (1.4 + rng() * 0.6);
    const x = site.x + Math.cos(ang) * dist;
    const z = site.z + Math.sin(ang) * dist;
    if (nearSpawn(dungeon, x, z) || nearHazard(dungeon, x, z)) continue;
    const key = `${x.toFixed(1)},${z.toFixed(1)}`;
    if (used.has(key)) continue;
    used.add(key);
    out.push({
      entry,
      x,
      y: site.y + entry.yOffset,
      z,
      rotY: rng() * Math.PI * 2,
    });
  }

  // Edge clutter / ruins
  const candidates: { x: number; y: number; z: number; edge: boolean }[] = [];
  for (let gz = 1; gz < GRID_H - 1; gz++) {
    for (let gx = 1; gx < GRID_W - 1; gx++) {
      const i = cellIndex(gx, gz);
      const t = dungeon.tiles[i] as TileId;
      if (t !== Tile.Room && t !== Tile.Hall) continue;
      const x = -HALF_W + (gx + 0.5) * CELL_SIZE;
      const z = -HALF_D + (gz + 0.5) * CELL_SIZE;
      if (nearSpawn(dungeon, x, z) || nearHazard(dungeon, x, z)) continue;
      let wallN = 0;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nt = dungeon.tiles[cellIndex(gx + dx, gz + dz)] as TileId;
        if (nt === Tile.Wall || nt === Tile.Pillar) wallN++;
      }
      if (wallN === 0 && t === Tile.Hall) continue;
      candidates.push({
        x,
        y: dungeon.floorHeights[i] ?? 0,
        z,
        edge: wallN > 0,
      });
    }
  }

  // mapGen: denser ruins/clutter for peek volume (still not a slurry)
  const isMapGen = dungeon.rooms?.some(
    (r) => r.kind === 'hallway' || r.kind === 'clearing' || r.kind === 'cave'
  );
  const maxPick = isMapGen ? 22 : 28;
  const maxOut = isMapGen ? 28 : 36;

  for (let n = 0; n < maxPick && candidates.length; n++) {
    const idx = Math.floor(rng() * candidates.length);
    const c = candidates.splice(idx, 1)[0]!;
    const pool = c.edge && rng() < 0.45 ? ruins : clutter;
    const entry = pool[Math.floor(rng() * pool.length)];
    if (!entry) continue;
    const key = `${c.x.toFixed(1)},${c.z.toFixed(1)}`;
    if (used.has(key)) continue;
    used.add(key);
    out.push({
      entry,
      x: c.x,
      y: c.y + entry.yOffset,
      z: c.z,
      rotY: rng() * Math.PI * 2,
    });
  }

  return out.slice(0, maxOut);
}

/**
 * Sync: place procedural props immediately; upgrade to GLB if load succeeds.
 */
export function placeStructures(
  root: THREE.Group,
  dungeon: DungeonMap,
  pal: MapPalette
): void {
  const group = new THREE.Group();
  group.name = 'arena-structures';
  root.add(group);

  const placements = collectPlacements(dungeon, pal);
  for (const p of placements) {
    const holder = new THREE.Group();
    holder.position.set(p.x, p.y, p.z);
    holder.rotation.y = p.rotY;
    const proc = proceduralProp(p.entry, pal);
    holder.add(proc);
    group.add(holder);

    // Async GLB upgrade + optional FAL biome albedo
    void tryLoadGlb(p.entry).then((glb) => {
      if (!glb || !holder.parent) return;
      holder.clear();
      const s = p.entry.scale;
      glb.scale.setScalar(s);
      const box = new THREE.Box3().setFromObject(glb);
      const size = new THREE.Vector3();
      box.getSize(size);
      if (size.y > 0.01) {
        glb.position.y = -box.min.y;
      }
      applyPropAlbedo(glb, pal.id, p.entry.id);
      holder.add(glb);
    });
  }
}
