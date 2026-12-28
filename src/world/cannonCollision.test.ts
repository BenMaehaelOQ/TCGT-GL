import { beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  buildCannonMeshWorld,
  cannonSampleFloorY,
  cannonResolveLateral,
  cannonCanOccupy,
  cannonSlideMove,
  initMeshCollision,
  meshSampleFloorYDisk,
  meshSupportWithinStep,
  resolveFeetAndHead,
  MESH_HEAD_HEIGHT,
} from './cannonCollision';
import { generateDungeon } from './DungeonGenerator';
import { buildArenaMesh, disposeArenaMesh } from './shellBuild';
import { getActiveSurfaceCollision } from './surfaceCollision';
import { sampleFloorHeight } from './walkable';
import { isHy5ShipMap } from '../dungeonHy5/ship';

describe('mesh (Rapier) full-mesh collision', () => {
  beforeAll(async () => {
    await initMeshCollision();
  });

  it('builds Trimesh from box and plants on top', () => {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.4, 4),
      new THREE.MeshBasicMaterial()
    );
    mesh.position.y = -0.2; // top at 0
    mesh.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(mesh);
    expect(cw).not.toBeNull();
    expect(cw!.triCount).toBeGreaterThan(0);
    const y = cannonSampleFloorY(cw!, 0, 0, 5, 20);
    expect(y).not.toBeNull();
    expect(y!).toBeCloseTo(0, 1);
  });

  it('grounded slide edge-stops; airborne can leave mesh', () => {
    // Flat 4×4 deck top at y=0; center at origin
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.4, 4),
      new THREE.MeshBasicMaterial()
    );
    mesh.position.y = -0.2;
    mesh.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(mesh)!;

    // Near rim: grounded plant-gate blocks large step into void
    const grounded = cannonSlideMove(cw, 1.6, 0, 1.0, 0, 0.2, 0.4, true);
    expect(grounded.x).toBeLessThan(2.2);

    // Same move airborne: XZ applied without plant requirement
    const air = cannonSlideMove(cw, 1.6, 0, 1.0, 0, 0.2, 0.4, false);
    expect(air.x).toBeGreaterThan(grounded.x);
    expect(air.x).toBeCloseTo(2.6, 0);
    // Far point is off the deck — no support plant
    expect(cannonSampleFloorY(cw, air.x, air.z, 5, 20)).toBeNull();
  });

  it('play contract: block into mesh; never invent XZ', () => {
    // Vertical slab: solid x∈[1.5, 2.5]
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 4, 4),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(2, 2, 0);
    wall.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(wall)!;
    const r = 0.4;
    const feetY = 0.2;

    // Proximity / idle / buried: resolve is always identity (no vacuum)
    for (const x of [1.2, 2.0, 2.8]) {
      const fixed = cannonResolveLateral(cw, x, 0, feetY, r);
      expect(fixed.x).toBeCloseTo(x, 5);
      expect(fixed.z).toBeCloseTo(0, 5);
    }
    expect(cannonSlideMove(cw, 1.2, 0, 0, 0, feetY, r, false)).toEqual({
      x: 1.2,
      z: 0,
    });

    // Free side near wall is free; into keep-out is blocked
    expect(cannonCanOccupy(cw, 1.0, 0, feetY, r)).toBe(true);
    expect(cannonCanOccupy(cw, 1.2, 0, feetY, r)).toBe(false);

    // Slide from walk side must not cross into solid
    let x = 1.0;
    for (let i = 0; i < 20; i++) {
      const s = cannonSlideMove(cw, x, 0, 0.15, 0, feetY, r, false);
      x = s.x;
    }
    expect(x).toBeLessThanOrEqual(1.5 - r + 0.12);

    // Same from void side
    x = 3.0;
    for (let i = 0; i < 20; i++) {
      const s = cannonSlideMove(cw, x, 0, -0.15, 0, feetY, r, false);
      x = s.x;
    }
    expect(x).toBeGreaterThanOrEqual(2.5 + r - 0.12);

    // Parallel move along wall — no normal-direction yank
    const along = cannonSlideMove(cw, 1.0, 0, 0, 0.2, feetY, r, false);
    expect(along.x).toBeCloseTo(1.0, 5);
    expect(along.z).toBeCloseTo(0.2, 5);
  });

  it('play contract: airborne cannot walk through wall into void', () => {
    // Parapet ~3m tall; jump apex ~ mid-wall then walk +X through solid
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 3, 4),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(2, 1.5, 0); // solid x∈[1.5,2.5], y∈[0,3]
    wall.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(wall)!;
    const r = 0.4;

    // Jump height still overlapping wall faces — must not cross into solid
    let x = 1.0;
    const jumpY = 1.8; // capsule spans ~1.95–3.5 → overlaps crown band
    for (let i = 0; i < 25; i++) {
      const s = cannonSlideMove(cw, x, 0, 0.12, 0, jumpY, r, false);
      x = s.x;
    }
    expect(x).toBeLessThanOrEqual(1.5 - r + 0.15);

    // Above parapet entirely — can clear over wall (jump-over OK)
    expect(cannonCanOccupy(cw, 2.0, 0, 3.5, r, true)).toBe(true);
    expect(cannonCanOccupy(cw, 2.0, 0, 3.5, r, false)).toBe(true);
    // Still blocked if feet mid-wall inside footprint
    expect(cannonCanOccupy(cw, 2.0, 0, 1.2, r, true)).toBe(false);
    expect(cannonCanOccupy(cw, 2.0, 0, 1.2, r, false)).toBe(false);
  });

  it('FPS occupy: grounded 2-slice matches face keep-out; air keeps crown band', () => {
    // Tall wall: grounded walk must still stop; mid-jump must still block
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1, 4, 4),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(2, 2, 0); // solid x∈[1.5,2.5], y∈[0,4]
    wall.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(wall)!;
    const r = 0.4;
    const feetY = 0.2;

    // Grounded free / blocked (2-slice path)
    expect(cannonCanOccupy(cw, 1.0, 0, feetY, r, true)).toBe(true);
    expect(cannonCanOccupy(cw, 1.2, 0, feetY, r, true)).toBe(false);
    // Same answers on full capsule
    expect(cannonCanOccupy(cw, 1.0, 0, feetY, r, false)).toBe(true);
    expect(cannonCanOccupy(cw, 1.2, 0, feetY, r, false)).toBe(false);

    // Jump Y: air capsule must still block walking into wall mass
    const jumpY = 1.8;
    expect(cannonCanOccupy(cw, 1.2, 0, jumpY, r, false)).toBe(false);
    // Grounded 2-slice also blocks (torso offset still in wall band)
    expect(cannonCanOccupy(cw, 1.2, 0, jumpY, r, true)).toBe(false);
  });

  it('FPS plant: skip wall cast when standing on floor', () => {
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.2, 4),
      new THREE.MeshBasicMaterial()
    );
    floor.position.y = -0.1; // top at 0
    floor.updateMatrixWorld(true);
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 3, 4),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(1.5, 1.5, 0); // top at 3
    wall.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(floor, wall)!;

    // Standing mid-pad: floor, no wall group needed
    const y = cannonSampleFloorY(cw, 0, 0, 3, 14, {
      bodyY: 0.1,
      grounded: true,
    });
    expect(y).toBeCloseTo(0, 1);

    // Slide plant-gate floorOnly still finds pad
    const gate = cannonSampleFloorY(cw, 0, 0, 3, 14, {
      bodyY: 0.1,
      grounded: true,
      floorOnly: true,
    });
    expect(gate).toBeCloseTo(0, 1);

    // Near crown land window: still gets wall top
    const yTop = cannonSampleFloorY(cw, 1.5, 0, 5, 20, {
      bodyY: 3.2,
      grounded: false,
    });
    expect(yTop).toBeCloseTo(3, 1);
  });

  it('FPS occupy: diagonal keep-out blocks outside corner', () => {
    // Axis box in +XZ quadrant; body SW of SW corner so only diagonal
    // (or thin corner hit) owns keep-out — not a clean face-normal approach.
    const box = new THREE.Mesh(
      new THREE.BoxGeometry(2, 3, 2),
      new THREE.MeshBasicMaterial()
    );
    box.position.set(1, 1.5, 1); // solid x∈[0,2], z∈[0,2]
    box.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(box)!;
    const r = 0.4;
    const feetY = 0.2;
    // Outside corner: dist to (0,0) ≈ 0.38 < keep≈0.42
    expect(cannonCanOccupy(cw, -0.27, -0.27, feetY, r, true)).toBe(false);
    // Farther out: free
    expect(cannonCanOccupy(cw, -0.6, -0.6, feetY, r, true)).toBe(true);
  });

  it('play contract: corridor standstill never snaps (no sandwich)', () => {
    // Two walls 2.5m apart (under old LATERAL_SHELL_SPAN 3.2) — hallway
    const left = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 4, 6),
      new THREE.MeshBasicMaterial()
    );
    left.position.set(-1.25, 2, 0);
    left.updateMatrixWorld(true);
    const right = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 4, 6),
      new THREE.MeshBasicMaterial()
    );
    right.position.set(1.25, 2, 0);
    right.updateMatrixWorld(true);
    // Dual bodies (floor+wall mesh slots); lateral casts FLOOR|WALL
    const cw = buildCannonMeshWorld(left, right)!;
    const r = 0.4;
    const feetY = 0.2;
    const midX = 0;
    const midZ = 0;

    // Mid-hall is free and must not move on idle
    expect(cannonCanOccupy(cw, midX, midZ, feetY, r)).toBe(true);
    const idle = cannonSlideMove(cw, midX, midZ, 0, 0, feetY, r, false);
    expect(idle.x).toBeCloseTo(midX, 5);
    expect(idle.z).toBeCloseTo(midZ, 5);
    const res = cannonResolveLateral(cw, midX, midZ, feetY, r);
    expect(res.x).toBeCloseTo(midX, 5);
    expect(res.z).toBeCloseTo(midZ, 5);

    // Walk along corridor (Z) — no X drift over many steps
    let x = midX;
    let z = midZ;
    for (let i = 0; i < 30; i++) {
      const s = cannonSlideMove(cw, x, z, 0, 0.15, feetY, r, false);
      x = s.x;
      z = s.z;
    }
    expect(x).toBeCloseTo(midX, 4);
    expect(z).toBeGreaterThan(midZ + 2);

    // Walk into wall — stop short of keep-out; no teleports past
    x = midX;
    z = 0;
    for (let i = 0; i < 25; i++) {
      const s = cannonSlideMove(cw, x, z, 0.12, 0, feetY, r, false);
      x = s.x;
      z = s.z;
    }
    // Right wall solid starts ~1.05 (center 1.25, half 0.2)
    expect(x).toBeLessThanOrEqual(1.05 - r + 0.15);
    expect(x).toBeGreaterThan(0); // didn't snap to far side
  });

  it('plant prefers floor; wall tops only when body is on the ledge', () => {
    // Floor pad at y=0: x,z ∈ [-2,2]
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(4, 0.2, 4),
      new THREE.MeshBasicMaterial()
    );
    floor.position.y = -0.1; // top at 0
    floor.updateMatrixWorld(true);
    // Wall slab standing at x=1.5, top at y=3
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 3, 4),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(1.5, 1.5, 0);
    wall.updateMatrixWorld(true);

    const cw = buildCannonMeshWorld(floor, wall)!;
    // Hallway center — floor wins even from jump height
    const y = cannonSampleFloorY(cw, 0, 0, 5, 20, { bodyY: 4 });
    expect(y).not.toBeNull();
    expect(y!).toBeCloseTo(0, 1);
    // Over wall+floor with body on floor: stay on floor (no crown snap)
    const y2 = cannonSampleFloorY(cw, 1.5, 0, 5, 20, { bodyY: 0.1 });
    expect(y2).not.toBeNull();
    expect(y2!).toBeCloseTo(0, 1);
    // Apex high over wall: still floor (not teleport to y=3)
    const yApex = cannonSampleFloorY(cw, 1.5, 0, 8, 20, { bodyY: 5 });
    expect(yApex).toBeCloseTo(0, 1);
    // Body near wall top while over wall: land on crown
    const yTop = cannonSampleFloorY(cw, 1.5, 0, 5, 20, { bodyY: 3.2 });
    expect(yTop).toBeCloseTo(3, 1);
    // Off pad, over void — no plant
    expect(cannonSampleFloorY(cw, 5, 0, 5, 20, { bodyY: 1 })).toBeNull();
  });

  it('underside: rising resolve clamps head under floor (no jump-through)', () => {
    // Thick deck: top y=4, bottom y=3.6 (thickness 0.4)
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(6, 0.4, 6),
      new THREE.MeshBasicMaterial()
    );
    deck.position.y = 3.8;
    deck.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(deck)!;

    // Jumping from below — head would cross underside without clamp
    const feetBelow = 3.6 - MESH_HEAD_HEIGHT + 0.05; // head just under underside
    const rising = resolveFeetAndHead({
      cw,
      x: 0,
      z: 0,
      y: feetBelow + 0.2, // head past underside
      vy: 12,
      wasGrounded: false,
    });
    expect(rising.vy).toBeLessThanOrEqual(0);
    expect(rising.y + MESH_HEAD_HEIGHT).toBeLessThanOrEqual(3.6 + 0.05);
  });

  it('dive land: high-speed overshoot still seats on wall crown', () => {
    // Free-standing wall top at y=3 (no floor under — pure crown land)
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(2, 3, 2),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(0, 1.5, 0); // top y=3
    wall.updateMatrixWorld(true);
    const floorFar = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.2, 0.5),
      new THREE.MeshBasicMaterial()
    );
    floorFar.position.set(20, -0.1, 20);
    floorFar.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(floorFar, wall)!;

    // Soft land near crown still works
    const soft = resolveFeetAndHead({
      cw,
      x: 0,
      z: 0,
      y: 3.08,
      vy: -2,
      wasGrounded: false,
      dt: 1 / 60,
    });
    expect(soft.grounded).toBe(true);
    expect(soft.y).toBeCloseTo(3, 1);

    // Dive: one 30fps frame at vy=-22 tunnels past 0.12 band by ~0.7m
    // Old stick-only catch (−0.35) misses; velocity catch must seat.
    const dive = resolveFeetAndHead({
      cw,
      x: 0,
      z: 0,
      y: 3.0 - 0.55, // already through crown after integrate
      vy: -22,
      wasGrounded: false,
      dt: 1 / 30,
    });
    expect(dive.supportY).not.toBeNull();
    expect(dive.supportY!).toBeCloseTo(3, 1);
    expect(dive.grounded).toBe(true);
    expect(dive.y).toBeCloseTo(3, 1);
    expect(dive.vy).toBe(0);

    // Apex high above crown: must NOT snap up to wall top
    const apex = resolveFeetAndHead({
      cw,
      x: 0,
      z: 0,
      y: 5.5,
      vy: -1,
      wasGrounded: false,
      dt: 1 / 60,
    });
    expect(apex.grounded).toBe(false);
  });

  it('crown corner: disk plant finds wall top where needle misses', () => {
    // Thin wall slab; plant at exact outer corner of top face
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1.0, 2.0, 1.0),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(0, 1, 0); // top y=2, plan x,z ∈ [-0.5,0.5]
    wall.updateMatrixWorld(true);
    // Distant floor so wall group is separate
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.2, 0.5),
      new THREE.MeshBasicMaterial()
    );
    floor.position.set(20, -0.1, 20);
    floor.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(floor, wall)!;

    // Exact corner of crown — single ray often misses; disk should hit
    const cx = 0.5;
    const cz = 0.5;
    const needle = cannonSampleFloorY(cw, cx, cz, 5, 12, { bodyY: 2.05 });
    const disk = meshSampleFloorYDisk(cw, cx, cz, 5, 12, {
      bodyY: 2.05,
    });
    // Disk must land on crown
    expect(disk).not.toBeNull();
    expect(disk!).toBeCloseTo(2, 1);
    // Document that needle may miss (if it hits, still ok)
    if (needle == null) {
      expect(disk!).toBeGreaterThan(1.5);
    }
  });

  it('slide plant-gate: rejects step-off to story-below pad', () => {
    // Low floor pad at y=0
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(8, 0.2, 8),
      new THREE.MeshBasicMaterial()
    );
    floor.position.y = -0.1;
    floor.updateMatrixWorld(true);
    // Wall crown at y=3 — standing on top then step toward void/lower pad
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 3, 1.2),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(0, 1.5, 0); // top 3, plan ±0.6
    wall.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(floor, wall)!;

    // On crown: support within step
    expect(meshSupportWithinStep(cw, 0, 0, 3.0)).toBe(true);
    // Off crown over lower floor only (story below) — must reject
    expect(meshSupportWithinStep(cw, 1.4, 0, 3.0)).toBe(false);
    // Grounded slide from crown toward void must not walk onto lower pad
    const slid = cannonSlideMove(cw, 0.4, 0, 0.5, 0, 3.0, 0.35, true);
    expect(slid.x).toBeLessThan(1.0);
  });

  it('wall-only plant works for free-standing crowns (no floor under)', () => {
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 2, 2),
      new THREE.MeshBasicMaterial()
    );
    wall.position.set(0, 1, 0); // top at 2
    wall.updateMatrixWorld(true);
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(1, 0.2, 1),
      new THREE.MeshBasicMaterial()
    );
    floor.position.set(10, -0.1, 10);
    floor.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(floor, wall)!;
    expect(
      cannonSampleFloorY(cw, 0, 0, 4, 12, { bodyY: 2.1 })
    ).toBeCloseTo(2, 1);
    expect(cannonSampleFloorY(cw, 0, 0, 8, 12, { bodyY: 5.5 })).toBeNull();
  });

  it('hy5-style straddling slab blocks from inward (walk) side', () => {
    // walk face x=+0.3, void face x=−1.0
    const geo = new THREE.BoxGeometry(1.3, 3, 4);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial());
    mesh.position.set((-1.0 + 0.3) / 2, 1.5, 0);
    mesh.updateMatrixWorld(true);
    const cw = buildCannonMeshWorld(mesh)!;
    const r = 0.4;
    const feetY = 0.2;
    let x = 1.2;
    for (let i = 0; i < 25; i++) {
      const s = cannonSlideMove(cw, x, 0, -0.12, 0, feetY, r, false);
      x = s.x;
    }
    expect(x).toBeGreaterThanOrEqual(0.3 + r - 0.15);
    x = -1.8;
    for (let i = 0; i < 25; i++) {
      const s = cannonSlideMove(cw, x, 0, 0.12, 0, feetY, r, false);
      x = s.x;
    }
    expect(x).toBeLessThanOrEqual(-1.0 - r + 0.15);
  });

  it(
    'ship hy5: plant at spawn; idle lateral identity',
    () => {
      const d = generateDungeon(42);
      expect(isHy5ShipMap(d)).toBe(true);
      const root = buildArenaMesh(d);
      expect(root.userData.worldMode).toBe('hy5');
      const coll = getActiveSurfaceCollision();
      expect(coll?.meshIsAuthoritative).toBe(true);
      expect(coll?.cannon).toBeTruthy();
      expect(coll!.cannon!.triCount).toBeGreaterThan(100);

      const { x, y: spawnY, z } = d.playerSpawn;
      const y = sampleFloorHeight(d, x, z, { bodyY: spawnY + 2 });
      expect(y, `spawn plant null at ${x},${z}`).not.toBeNull();
      expect(Number.isFinite(y!)).toBe(true);
      expect(y!).toBeGreaterThanOrEqual(coll!.cannon!.lowestFloorY - 0.1);
      expect(Math.abs(y! - spawnY)).toBeLessThan(0.35);

      // Spawn must be occupiable; idle must not invent XZ
      expect(cannonCanOccupy(coll!.cannon!, x, z, y!, 0.4)).toBe(true);
      const idle = cannonSlideMove(coll!.cannon!, x, z, 0, 0, y!, 0.4, true);
      expect(idle.x).toBeCloseTo(x, 5);
      expect(idle.z).toBeCloseTo(z, 5);
      const fixed = cannonResolveLateral(coll!.cannon!, x, z, y!, 0.4);
      expect(fixed.x).toBeCloseTo(x, 5);
      expect(fixed.z).toBeCloseTo(z, 5);

      const arena = root.getObjectByName('hy5-arena') as THREE.Mesh | undefined;
      const floor = root.getObjectByName(
        'hy5-arena-floor'
      ) as THREE.Mesh | undefined;
      expect(arena).toBeTruthy();
      expect(floor).toBeTruthy();
      // Visual only — neither casts (fighters do). Floors receive.
      expect(arena!.castShadow).toBe(false);
      expect(floor!.castShadow).toBe(false);
      expect(floor!.receiveShadow).toBe(true);
      const collMesh = root.userData.hy5CollisionMesh as THREE.Mesh | undefined;
      expect(collMesh).toBeTruthy();
      expect(collMesh!.userData.collidable).toBe(true);
      expect(arena!.userData.collidable).toBe(false);
      expect(root.getObjectByName('hy5-collision')).toBeFalsy();

      disposeArenaMesh(root);
    },
    60_000
  );
});
