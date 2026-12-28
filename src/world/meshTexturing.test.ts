import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  geometryHasLocalShellUvs,
  geometryHasUsableShellUvs,
  geometryUvStats,
  geometryVerticalUvCollapse,
  makeTestAlbedo,
  materialLooksTextured,
} from './meshTexturing';
import {
  VISIBLE_FLOOR_GREY,
  bindMapOrGrey,
  createCliffMaterial,
  createFloorShellMaterial,
  ensureVisibleMaterial,
  notifyTextureReady,
  textureImageReady,
} from './biomeBlendMaterial';
import { buildCliffVerticalFloors } from './shellVertical';
import { buildWallLoopMesh } from './shellPaths';
import { getMapPalette } from './mapPalette';
import {
  CELL_SIZE,
  GRID_H,
  GRID_W,
  STORY_RISE,
  Tile,
  WALL_HEIGHT,
  cellIndex,
  type DungeonMap,
} from './dungeonTypes';


function toyMap(walk: Array<[number, number, number]>): DungeonMap {
  const n = GRID_W * GRID_H;
  const tiles = new Uint8Array(n).fill(Tile.Wall);
  const floorHeights = new Float32Array(n);
  for (const [gx, gz, h] of walk) {
    tiles[cellIndex(gx, gz)] = Tile.Room;
    floorHeights[cellIndex(gx, gz)] = h;
  }
  return {
    seed: 1,
    width: GRID_W,
    height: GRID_H,
    tiles,
    floorHeights,
    rooms: [],
    waterCenter: { x: 0, y: 0, z: 0 },
    fireCenter: { x: 0, y: 0, z: 0 },
    playerSpawn: { x: 0, y: 0, z: 0 },
    opponentSpawn: { x: 0, y: 0, z: 0 },
    playerFacing: 0,
    opponentFacing: 0,
    ritualSites: [],
    walkableCount: walk.length,
    storyCount: 1,
    storyRise: 3,
    connectors: [],
  };
}

describe('mesh texturing invariants', () => {
  it('rejects collapsed UVs (classic untextured vertical face)', () => {
    const geo = new THREE.BufferGeometry();
    // All verts same U — world-XZ collapse on vertical face
    geo.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        [0.5, 0, 0.5, 0.5, 0.5, 1, 0.5, 0.25, 0.5, 0.75, 0.5, 0.1],
        2
      )
    );
    expect(geometryHasUsableShellUvs(geo)).toBe(false);
  });

  it('accepts plan-arc U + height V spread', () => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'uv',
      new THREE.Float32BufferAttribute(
        [0, 0, 1.2, 0, 1.2, 0.8, 0, 0.8, 0.4, 0.3, 0.9, 0.6],
        2
      )
    );
    const s = geometryUvStats(geo)!;
    expect(s.uRange).toBeGreaterThan(0.5);
    expect(s.vRange).toBeGreaterThan(0.5);
    expect(geometryHasUsableShellUvs(geo)).toBe(true);
  });

  it('createCliffMaterial binds map when loader returns albedo', () => {
    const tex = makeTestAlbedo();
    const pal = getMapPalette('abyss_tide');
    const urls: string[] = [];
    const mat = createCliffMaterial((url) => {
      if (url) urls.push(url);
      return url ? tex : null;
    }, pal);
    expect(urls.some((u) => u.includes('cliff') || u.includes('wall'))).toBe(
      true
    );
    expect(materialLooksTextured(mat)).toBe(true);
    expect(mat.vertexColors).toBe(false);
    expect(mat.map).toBe(tex);
  });

  it('createFloorShellMaterial uses floor/ground maps (not cliff/wall rock)', () => {
    const tex = makeTestAlbedo();
    const pal = getMapPalette('abyss_tide');
    const urls: string[] = [];
    const mat = createFloorShellMaterial(
      (url) => {
        if (url) urls.push(url);
        return url ? tex : null;
      },
      pal,
      Tile
    );
    // Floor shell must not be cliff-only rock binding
    const cliffOnly =
      urls.length > 0 &&
      urls.every((u) => u.includes('cliff') || u.includes('wall'));
    expect(cliffOnly).toBe(false);
    expect(mat.vertexColors).toBe(false);
    expect(materialLooksTextured(mat) || mat.map != null || urls.length > 0).toBe(
      true
    );
  });

  it('createCliffMaterial without map is flagged untextured', () => {
    const pal = getMapPalette('abyss_tide');
    const mat = createCliffMaterial(() => null, pal);
    expect(materialLooksTextured(mat)).toBe(false);
  });

  it('createCliffMaterial without map still paints readable grey', () => {
    const pal = getMapPalette('abyss_tide');
    const mat = createCliffMaterial(() => null, pal);
    expect(mat.color.r + mat.color.g + mat.color.b).toBeGreaterThan(0.45);
    expect(mat.side).toBe(THREE.DoubleSide);
  });

  it('ensureVisibleMaterial forces grey when color is crushed black', () => {
    const mat = new THREE.MeshLambertMaterial({ color: 0x000000 });
    ensureVisibleMaterial(mat);
    expect(mat.color.getHex()).toBe(VISIBLE_FLOOR_GREY);
    expect(mat.side).toBe(THREE.DoubleSide);
  });

  it('bindMapOrGrey keeps grey until texture pixels exist', () => {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    // Pending stub: no image
    const stub = new THREE.Texture();
    expect(textureImageReady(stub)).toBe(false);
    bindMapOrGrey(mat, stub);
    expect(mat.map).toBeNull();
    expect(mat.color.getHex()).toBe(VISIBLE_FLOOR_GREY);
    // Ready 1×1 data texture
    const ready = makeTestAlbedo();
    expect(textureImageReady(ready)).toBe(true);
    bindMapOrGrey(mat, ready, { readyColor: 0xffffff });
    expect(mat.map).toBe(ready);
  });

  it('bindMapOrGrey swaps grey → map when notifyTextureReady fires', () => {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const stub = new THREE.Texture();
    bindMapOrGrey(mat, stub);
    expect(mat.map).toBeNull();
    stub.image = makeTestAlbedo().image;
    notifyTextureReady(stub);
    expect(mat.map).toBe(stub);
  });

  it('local vertical UV collapse catches world-XZ face (global still ok)', () => {
    // Pure vertical panel: same XZ on left/right columns, tall in Y.
    // World-XZ U = f(x,z) → identical U on every vert of a pure vertical face.
    const geo = new THREE.BufferGeometry();
    const x0 = 5;
    const z0 = 3;
    // left column (base, mid, top) + right (base, mid, top) — plan span only in z
    const positions = new Float32Array([
      x0, 0, z0,
      x0, WALL_HEIGHT * 0.5, z0,
      x0, WALL_HEIGHT, z0,
      x0, 0, z0 + 0.6,
      x0, WALL_HEIGHT * 0.5, z0 + 0.6,
      x0, WALL_HEIGHT, z0 + 0.6,
    ]);
    // World-XZ style U (collapses on vertical) + height V
    const uScale = 0.12;
    const uvs = new Float32Array([
      x0 * uScale + z0 * 0.07, 0,
      x0 * uScale + z0 * 0.07, 0.5,
      x0 * uScale + z0 * 0.07, 1,
      x0 * uScale + (z0 + 0.6) * 0.07, 0,
      x0 * uScale + (z0 + 0.6) * 0.07, 0.5,
      x0 * uScale + (z0 + 0.6) * 0.07, 1,
    ]);
    // Global U might still range if Z differs — but du on a pure-X face...
    // Here right column has different z so U differs slightly. Make pure vertical
    // same XZ columns (zero plan span would not count). Use plan along z with
    // identical U by forcing U from X only (ignore Z in UV):
    for (let i = 0; i < 6; i++) {
      uvs[i * 2] = x0 * uScale; // all same U
    }
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex([0, 3, 4, 0, 4, 1, 1, 4, 5, 1, 5, 2]);

    // Global may still pass if V spans — we care about local
    const collapse = geometryVerticalUvCollapse(geo, {
      minDy: 1.0,
      maxPlan: 1.0,
      maxDu: 0.025,
    });
    expect(collapse.verticalTris).toBeGreaterThan(0);
    expect(collapse.collapsedU).toBe(collapse.verticalTris);
    expect(geometryHasLocalShellUvs(geo, { minVerticalTris: 1 })).toBe(false);
  });

  it('cliff mesh has usable UVs and textured material with mock albedo', () => {
    const d = toyMap([
      [10, 10, 0],
      [11, 10, 0],
      [12, 10, 0],
      [10, 11, STORY_RISE],
      [11, 11, STORY_RISE],
      [12, 11, STORY_RISE],
      [10, 12, STORY_RISE],
      [11, 12, STORY_RISE],
      [12, 12, STORY_RISE],
    ]);
    const pal = getMapPalette('abyss_tide');
    const tex = makeTestAlbedo(0xb0a090);
    const { mesh } = buildCliffVerticalFloors(d, pal, (url) =>
      url ? tex : null
    );
    expect(mesh).toBeTruthy();
    const geo = mesh!.geometry;
    expect(geometryHasUsableShellUvs(geo, { minURange: 0.04, minVRange: 0.1 })).toBe(
      true
    );
    // Face bands step ~CLIFF_FACE_BAND_STEP; freeform densify makes short plan segs
    const faceUv = { minDy: 0.08, maxPlan: CELL_SIZE, maxDu: 0.04 };
    const collapse = geometryVerticalUvCollapse(geo, faceUv);
    expect(collapse.verticalTris).toBeGreaterThan(4);
    // Dense free-plan inserts share nearly-equal U on tiny segs — allow a few
    expect(collapse.collapsedU / collapse.verticalTris).toBeLessThan(0.25);
    expect(
      geometryHasLocalShellUvs(geo, {
        ...faceUv,
        minVerticalTris: 4,
        maxCollapsedFraction: 0.25,
      })
    ).toBe(true);
    const mat = mesh!.material as THREE.MeshLambertMaterial;
    expect(materialLooksTextured(mat)).toBe(true);
    // Sanity: face has real height span
    const pos = geo.getAttribute('position');
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(maxY - minY).toBeGreaterThan(STORY_RISE * 0.4);
  });

  it('shell mesh has local plan-arc UVs (not world-XZ collapse)', () => {
    // Elevated pad so freefall lips emit dual-easement free-plan shell
    const n = GRID_W * GRID_H;
    const tiles = new Uint8Array(n).fill(Tile.Void);
    const floorHeights = new Float32Array(n);
    for (let gz = 8; gz <= 14; gz++) {
      for (let gx = 8; gx <= 14; gx++) {
        tiles[cellIndex(gx, gz)] = Tile.Room;
        floorHeights[cellIndex(gx, gz)] =
          gx >= 10 && gx <= 12 && gz >= 10 && gz <= 12 ? STORY_RISE : 0;
      }
    }
    const d: DungeonMap = {
      seed: 1,
      width: GRID_W,
      height: GRID_H,
      tiles,
      floorHeights,
      rooms: [],
      waterCenter: { x: 0, y: 0, z: 0 },
      fireCenter: { x: 0, y: 0, z: 0 },
      playerSpawn: { x: 0, y: 0, z: 0 },
      opponentSpawn: { x: 0, y: 0, z: 0 },
      playerFacing: 0,
      opponentFacing: 0,
      ritualSites: [],
      walkableCount: 49,
      storyCount: 1,
      storyRise: STORY_RISE,
      connectors: [],
    };
    const { geometry } = buildWallLoopMesh(d, new THREE.MeshLambertMaterial());
    expect(geometry).not.toBeNull();
    expect(
      geometryHasUsableShellUvs(geometry!, { minURange: 0.1, minVRange: 0.5 })
    ).toBe(true);
    const faceUv = { minDy: 0.08, maxPlan: 1.4, maxDu: 0.04 };
    const collapse = geometryVerticalUvCollapse(geometry!, faceUv);
    expect(collapse.verticalTris).toBeGreaterThan(10);
    // Freeform densify + wall↔cliff blend: tiny plan segs may share U
    expect(collapse.collapsedU / collapse.verticalTris).toBeLessThan(0.3);
    expect(
      geometryHasLocalShellUvs(geometry!, {
        ...faceUv,
        minVerticalTris: 4,
        maxCollapsedFraction: 0.3,
      })
    ).toBe(true);
  });
});
