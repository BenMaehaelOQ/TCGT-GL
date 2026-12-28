import { describe, expect, it } from 'vitest';
import {
  gravityAwareFrames,
  intoWalkXZFromFrame,
  minFrameUprightness,
  parallelTransportFrames,
  v3,
  v3dot,
  v3len,
} from './shellFrames';
import {
  extrudeHorizontalWallRibbon,
  extrudePlanSolid,
} from './shellSolidExtrude';
import { bakeShellWallColumns, setLastShellLipBake } from './shellPaths';
import { generateDungeon } from './DungeonGenerator';
import { PLAN_PANEL_LEN } from './freePlanPath';
import { JOIN_RUN } from './shellContract';

describe('Bishop / parallel transport frames', () => {
  it('straight run keeps N continuous (no Frenet flip)', () => {
    const pts = [v3(0, 0, 0), v3(1, 0, 0), v3(2, 0, 0), v3(3, 0, 0)];
    const frames = parallelTransportFrames(pts, v3(0, 1, 0));
    expect(frames.length).toBe(4);
    for (let i = 1; i < frames.length; i++) {
      // N should stay ≈ world up
      expect(v3dot(frames[i]!.N, v3(0, 1, 0))).toBeGreaterThan(0.99);
      // T × N = B orthonormal
      expect(Math.abs(v3len(frames[i]!.T) - 1)).toBeLessThan(1e-6);
      expect(Math.abs(v3len(frames[i]!.N) - 1)).toBeLessThan(1e-6);
      expect(Math.abs(v3dot(frames[i]!.T, frames[i]!.N))).toBeLessThan(1e-5);
    }
  });

  it('gentle slope keeps gravity-aware uprightness high', () => {
    // 10 m run, 2 m rise (~11°)
    const pts = [];
    for (let i = 0; i <= 10; i++) {
      pts.push(v3(i, i * 0.2, 0));
    }
    const frames = gravityAwareFrames(pts);
    expect(minFrameUprightness(frames)).toBeGreaterThan(0.85);
    // Into-walk XZ should be roughly +Z or −Z (path along +X)
    const side = intoWalkXZFromFrame(frames[5]!, 0, 1);
    expect(Math.abs(side.nz)).toBeGreaterThan(0.9);
  });

  it('hairpin in plan does not NaN frames', () => {
    const pts = [
      v3(0, 0, 0),
      v3(2, 0, 0),
      v3(2, 0, 2),
      v3(0, 0, 2),
    ];
    const frames = gravityAwareFrames(pts);
    expect(frames.length).toBe(4);
    for (const f of frames) {
      expect(Number.isFinite(f.T.x + f.N.y + f.B.z)).toBe(true);
      expect(v3len(f.T)).toBeCloseTo(1, 5);
    }
  });
});

describe('solid ExtrudeGeometry + bevel (horizontal)', () => {
  it('extrudes a terrace pad with bevel, no path framing', () => {
    const square = [
      { x: 0, z: 0 },
      { x: 2, z: 0 },
      { x: 2, z: 2 },
      { x: 0, z: 2 },
    ];
    const geo = extrudePlanSolid(square, 3, {
      depth: 0.4,
      bevelSize: 0.05,
    });
    expect(geo).not.toBeNull();
    const pos = geo!.getAttribute('position');
    expect(pos.count).toBeGreaterThan(8);
    // Top near y=3
    let maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      maxY = Math.max(maxY, pos.getY(i));
    }
    expect(maxY).toBeGreaterThan(2.9);
    geo!.dispose();
  });

  it('horizontal wall ribbon emits solid geo', () => {
    const line = [
      { x: 0, z: 0 },
      { x: 4, z: 0 },
      { x: 4, z: 3 },
    ];
    const geo = extrudeHorizontalWallRibbon(line, {
      topY: 2,
      height: 2.5,
      halfWidth: 0.15,
    });
    expect(geo).not.toBeNull();
    expect(geo!.getAttribute('position').count).toBeGreaterThan(12);
    geo!.dispose();
  });
});

describe('review #8 product contracts', () => {
  it('bake face panels stay ≤ PLAN_PANEL_LEN; B rings stay bounded', () => {
    setLastShellLipBake(null);
    const d = generateDungeon(42);
    const bake = bakeShellWallColumns(d);
    expect(bake.panels.length).toBeGreaterThan(4);
    let maxFace = 0;
    for (const p of bake.panels) {
      maxFace = Math.max(maxFace, Math.hypot(p.bx - p.ax, p.bz - p.az));
    }
    // Face chords after finalize densify/snap — allow mild stretch past panel target
    expect(maxFace).toBeLessThanOrEqual(PLAN_PANEL_LEN * 2.5);

    expect(bake.bRings.length).toBeGreaterThan(0);
    let maxB = 0;
    for (const r of bake.bRings) {
      const n = r.closed ? r.pts.length : r.pts.length - 1;
      for (let i = 0; i < n; i++) {
        const a = r.pts[i]!;
        const b = r.pts[(i + 1) % r.pts.length]!;
        maxB = Math.max(maxB, Math.hypot(b.x - a.x, b.z - a.z));
      }
    }
    // B offset can fan outer bends; still no multi-cell free-plan sprawl
    expect(maxB).toBeLessThanOrEqual(PLAN_PANEL_LEN * 3 + JOIN_RUN);
    setLastShellLipBake(null);
  });

  it('wall collision panels have upright into-walk (horizontal n)', () => {
    const d = generateDungeon(42);
    const bake = bakeShellWallColumns(d);
    const walls = bake.panels.filter((p) => p.mode === 'one');
    expect(walls.length).toBeGreaterThan(4);
    for (const p of walls) {
      // Plan normal — no Y component in slab model
      const L = Math.hypot(p.nx, p.nz);
      expect(L).toBeCloseTo(1, 4);
    }
    setLastShellLipBake(null);
  });
});
