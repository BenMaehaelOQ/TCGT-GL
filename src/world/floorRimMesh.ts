/**
 * QUARANTINE (shell-contract-v0.20): not used by live buildArenaMesh.
 * Tests only. Do not re-wire into arena without a contract revision.
 *
 * Organic terrace floors for vertical freefall lips (legacy presentation).
 */
import * as THREE from 'three';
import {
  CELL_SIZE,
  HALF_D,
  HALF_W,
  SLOPE_STEP_MAX,
  cellIndex,
  isWalkableTile,
  type DungeonMap,
  type TileId,
  Tile,
} from './dungeonTypes';
import {
  createBiomeBlendMaterial,
  resolveBlendMapsForTile,
} from './biomeBlendMaterial';
import {
  FACE_INSET,
  PLAN_PANEL_LEN,
  PLAN_TAPER_LEN,
  isClosedPlanPath,
  pathTaperWeight,
  polylineLength,
} from './freePlanPath';
import {
  buildVerticalFloorContext,
  outwardTowardLow,
  sampleVerticalFloorColumn,
  type VerticalFloorContext,
} from './shellVertical';
import { JOIN_RUN } from './shellJoin';
import type { MapPalette } from './mapPalette';
import { sampleHeightField } from './floorHeightField';

/** Max band width from free-plan lip into pad / out onto low floor. */
export const FLOOR_RIM_INSET = Math.min(JOIN_RUN * 1.35, CELL_SIZE * 0.72);

/** @deprecated use PLAN_TAPER_LEN from freePlanPath */
export const FLOOR_RIM_TAPER_LEN = PLAN_TAPER_LEN;

/** Offset rings between lip and full inset (curved floor depth) — dense fill. */
export const FLOOR_RIM_RINGS = 9;

/**
 * Max free-plan loop length (m) for filled pad caps — keeps room-scale wall
 * loops from becoming giant filled floors.
 */
export const FLOOR_PAD_CAP_MAX_LEN = CELL_SIZE * 28;

export interface FloorRimBuild {
  meshes: THREE.Mesh[];
  triCount: number;
}

type Bucket = {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors: number[];
  splats: number[];
  indices: number[];
  mat: THREE.Material;
};

type Sample = {
  ox: number;
  oz: number;
  fx: number;
  fz: number;
  yHi: number;
  yLo: number;
  s: number;
  taper: number;
};

function pushTri(
  b: Bucket,
  p0: { x: number; y: number; z: number },
  p1: { x: number; y: number; z: number },
  p2: { x: number; y: number; z: number },
  color: [number, number, number],
  splat: [number, number, number]
): void {
  const i0 = b.positions.length / 3;
  const e1x = p1.x - p0.x;
  const e1y = p1.y - p0.y;
  const e1z = p1.z - p0.z;
  const e2x = p2.x - p0.x;
  const e2y = p2.y - p0.y;
  const e2z = p2.z - p0.z;
  let nx = e1y * e2z - e1z * e2y;
  let ny = e1z * e2x - e1x * e2z;
  let nz = e1x * e2y - e1y * e2x;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const order =
    ny < 0
      ? [p0, p2, p1]
      : [p0, p1, p2];
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }
  for (const p of order) {
    b.positions.push(p.x, p.y, p.z);
    b.normals.push(nx, ny, nz);
    b.uvs.push(p.x * 0.12, p.z * 0.12);
    b.colors.push(color[0], color[1], color[2]);
    b.splats.push(splat[0], splat[1], splat[2]);
  }
  b.indices.push(i0, i0 + 1, i0 + 2);
}

function pushQuad(
  b: Bucket,
  p0: { x: number; y: number; z: number },
  p1: { x: number; y: number; z: number },
  p2: { x: number; y: number; z: number },
  p3: { x: number; y: number; z: number },
  color: [number, number, number],
  splat: [number, number, number]
): void {
  pushTri(b, p0, p1, p2, color, splat);
  pushTri(b, p0, p2, p3, color, splat);
}

function tileAt(dungeon: DungeonMap, x: number, z: number): TileId {
  const gx = Math.floor((x + HALF_W) / CELL_SIZE);
  const gz = Math.floor((z + HALF_D) / CELL_SIZE);
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return Tile.Room;
  }
  const t = dungeon.tiles[cellIndex(gx, gz, dungeon.width)] as TileId;
  return isWalkableTile(t) ? t : Tile.Room;
}

/** Walkable presentation cell under world XZ — gates floor rims to interior only. */
function isWalkableAt(dungeon: DungeonMap, x: number, z: number): boolean {
  const gx = Math.floor((x + HALF_W) / CELL_SIZE);
  const gz = Math.floor((z + HALF_D) / CELL_SIZE);
  if (gx < 0 || gz < 0 || gx >= dungeon.width || gz >= dungeon.height) {
    return false;
  }
  return isWalkableTile(dungeon.tiles[cellIndex(gx, gz, dungeon.width)] as TileId);
}

function floorYAt(
  dungeon: DungeonMap,
  x: number,
  z: number,
  fallback: number
): number {
  const h = sampleHeightField(dungeon, x, z);
  return h != null && Number.isFinite(h) ? h : fallback;
}

/** Re-export for tests. */
export { pathTaperWeight };

/**
 * Free-plan high/low floor bands + optional organic pad caps.
 */
export function buildFloorRimStrips(
  dungeon: DungeonMap,
  pal: MapPalette,
  loadAlbedo: (url: string | undefined) => THREE.Texture | null,
  ctx?: VerticalFloorContext
): FloorRimBuild {
  const context = ctx ?? buildVerticalFloorContext(dungeon);
  const { paths, raw, support } = context;
  if (!paths.length) return { meshes: [], triCount: 0 };

  const buckets = new Map<string, Bucket>();
  const getBucket = (tile: TileId): Bucket => {
    const key = String(tile);
    let b = buckets.get(key);
    if (!b) {
      const maps = resolveBlendMapsForTile(pal, tile, loadAlbedo, Tile);
      maps.tint = maps.tint ?? 0xa0a8b0;
      maps.emissiveIntensity = Math.max(maps.emissiveIntensity ?? 0.35, 0.42);
      const mat = createBiomeBlendMaterial(maps);
      mat.color.setRGB(1.28, 1.28, 1.28);
      b = {
        positions: [],
        normals: [],
        uvs: [],
        colors: [],
        splats: [],
        indices: [],
        mat,
      };
      buckets.set(key, b);
    }
    return b;
  };

  const col: [number, number, number] = [0.85, 0.82, 0.75];
  const splat: [number, number, number] = [0.25, 0.4, 0.35];
  const maxW = FLOOR_RIM_INSET;
  const rings = FLOOR_RIM_RINGS;

  for (const path of paths) {
    const { panels, hintNx, hintNz } = path;
    const closed = isClosedPlanPath(panels);
    const samples: Sample[] = [];
    let lastH: { yHi: number; yLo: number } | null = null;
    let sAcc = 0;

    for (let i = 0; i < panels.length; i++) {
      const p = panels[i]!;
      if (i > 0) {
        const prev = panels[i - 1]!;
        sAcc += Math.hypot(p.x - prev.x, p.z - prev.z);
      }
      let tx = 0;
      let tz = 1;
      if (i < panels.length - 1) {
        tx = panels[i + 1]!.x - p.x;
        tz = panels[i + 1]!.z - p.z;
      } else if (i > 0) {
        tx = p.x - panels[i - 1]!.x;
        tz = p.z - panels[i - 1]!.z;
      }
      if (Math.hypot(tx, tz) < 1e-8) {
        tx = -hintNz;
        tz = hintNx;
      }
      const { ox, oz } = outwardTowardLow(
        dungeon,
        p.x,
        p.z,
        tx,
        tz,
        hintNx,
        hintNz
      );
      const fx = p.x - ox * FACE_INSET;
      const fz = p.z - oz * FACE_INSET;
      const hs = sampleVerticalFloorColumn(
        dungeon,
        support,
        fx,
        fz,
        ox,
        oz,
        raw,
        lastH
      );
      if (!hs) continue;
      lastH = hs;
      samples.push({
        ox,
        oz,
        fx,
        fz,
        yHi: hs.yHi,
        yLo: hs.yLo,
        s: sAcc,
        taper: 1,
      });
    }

    if (samples.length < 2) continue;
    const totalLen = Math.max(
      samples[samples.length - 1]!.s,
      polylineLength(panels)
    );
    for (const sm of samples) {
      sm.taper = pathTaperWeight(sm.s, totalLen, PLAN_TAPER_LEN, closed);
    }

    const ringPt = (
      sm: Sample,
      ring: number,
      high: boolean
    ): { x: number; y: number; z: number } => {
      const t = ring / rings;
      const w = maxW * sm.taper * t;
      if (high) {
        // Into walk / high pad (opposite outward-to-low)
        const x = sm.fx - sm.ox * w;
        const z = sm.fz - sm.oz * w;
        return { x, y: floorYAt(dungeon, x, z, sm.yHi), z };
      }
      // Out onto lower walk only — never wall backside / void
      const x = sm.fx + sm.ox * w;
      const z = sm.fz + sm.oz * w;
      return { x, y: floorYAt(dungeon, x, z, sm.yLo), z };
    };

    /** True freefall onto lower walk — not wall mark with synthetic dig. */
    const isRealDrop = (sm: Sample): boolean => {
      if (sm.yHi - sm.yLo < SLOPE_STEP_MAX + 1e-3) return false;
      // Low side of band must land on walkable floor (not void behind walls)
      const lx = sm.fx + sm.ox * maxW * 0.55;
      const lz = sm.fz + sm.oz * maxW * 0.55;
      return isWalkableAt(dungeon, lx, lz);
    };

    /** High band only lands on walk interior — skip if into unwalkable. */
    const highOnWalk = (sm: Sample): boolean => {
      const hx = sm.fx - sm.ox * maxW * 0.4;
      const hz = sm.fz - sm.oz * maxW * 0.4;
      return isWalkableAt(dungeon, hx, hz);
    };

    for (let i = 0; i < samples.length - 1; i++) {
      const a = samples[i]!;
      const b = samples[i + 1]!;
      if (Math.hypot(b.fx - a.fx, b.fz - a.fz) < PLAN_PANEL_LEN * 0.15) {
        continue;
      }
      if (a.taper < 0.04 && b.taper < 0.04) continue;

      const wantHigh = highOnWalk(a) || highOnWalk(b);
      const wantLow = isRealDrop(a) && isRealDrop(b);
      if (!wantHigh && !wantLow) continue;

      // Tile tint from walk interior (into pad), never wall-back
      const tile = tileAt(
        dungeon,
        (a.fx + b.fx) * 0.5 - a.ox * maxW * 0.35,
        (a.fz + b.fz) * 0.5 - a.oz * maxW * 0.35
      );
      const bucket = getBucket(tile);

      for (let r = 0; r < rings; r++) {
        if (wantHigh) {
          const a0 = ringPt(a, r, true);
          const a1 = ringPt(a, r + 1, true);
          const b0 = ringPt(b, r, true);
          const b1 = ringPt(b, r + 1, true);
          pushQuad(bucket, a1, b1, b0, a0, col, splat);
        }
        // Low approach floor ONLY on real freefall onto lower walk —
        // never the backside of solid walls / void exterior
        if (wantLow) {
          const la0 = ringPt(a, r, false);
          const la1 = ringPt(a, r + 1, false);
          const lb0 = ringPt(b, r, false);
          const lb1 = ringPt(b, r + 1, false);
          pushQuad(bucket, la0, lb0, lb1, la1, col, splat);
        }
      }
    }

    // —— Organic pad cap: closed freefall terraces only (not room wall loops) ——
    const dropSamples = samples.filter(isRealDrop);
    const meanRise =
      dropSamples.length > 0
        ? dropSamples.reduce((acc, sm) => acc + (sm.yHi - sm.yLo), 0) /
          dropSamples.length
        : 0;
    const wantCap =
      closed &&
      dropSamples.length >= 6 &&
      totalLen > CELL_SIZE * 2 &&
      totalLen < FLOOR_PAD_CAP_MAX_LEN &&
      meanRise > SLOPE_STEP_MAX &&
      dropSamples.length >= samples.length * 0.6;

    if (wantCap) {
      // Innermost ring = full inset into pad (taper=1 on closed)
      const inner = samples.map((sm) => ringPt(sm, rings, true));
      // Drop near-duplicate last if closed loop repeated endpoint
      if (
        inner.length > 2 &&
        Math.hypot(
          inner[0]!.x - inner[inner.length - 1]!.x,
          inner[0]!.z - inner[inner.length - 1]!.z
        ) < PLAN_PANEL_LEN * 0.5
      ) {
        inner.pop();
      }
      if (inner.length >= 3) {
        let cx = 0;
        let cz = 0;
        let cy = 0;
        for (const p of inner) {
          cx += p.x;
          cz += p.z;
          cy += p.y;
        }
        const n = inner.length;
        cx /= n;
        cz /= n;
        cy /= n;
        // Soft dome: center slightly uses mean pad Y for curved terrace top
        const cY = floorYAt(dungeon, cx, cz, cy);
        const center = { x: cx, y: cY, z: cz };
        const tile = tileAt(dungeon, cx, cz);
        const bucket = getBucket(tile);
        for (let i = 0; i < n; i++) {
          const p0 = inner[i]!;
          const p1 = inner[(i + 1) % n]!;
          pushTri(bucket, center, p0, p1, col, splat);
        }
      }
    }
  }

  const meshes: THREE.Mesh[] = [];
  let triCount = 0;
  for (const b of buckets.values()) {
    if (!b.indices.length) continue;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(b.positions, 3)
    );
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uvs, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(b.colors, 3));
    geo.setAttribute('splat', new THREE.Float32BufferAttribute(b.splats, 3));
    geo.setIndex(b.indices);
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    triCount += b.indices.length / 3;
    const mesh = new THREE.Mesh(geo, b.mat);
    mesh.name = 'arena-floor-rim';
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    meshes.push(mesh);
  }
  return { meshes, triCount };
}
