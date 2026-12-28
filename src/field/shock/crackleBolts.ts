/**
 * One-shot crackle bolts — polylines, arcs, hex cloud strikes.
 */
import * as THREE from 'three';
import { spawnGroundCrackleCharge } from './crackleCharge';
import {
  type BoltPoint,
  CRACKLE_R,
  FLASH_R,
  FORK_R,
  SHARED_GEO,
  makeSegMat,
  placeStrokeSeg,
} from './strokeCore';

export function spawnCracklePolyline(
  root: THREE.Object3D,
  pts: readonly BoltPoint[],
  opts: { ttlMs?: number; flashEvery?: number } = {}
): THREE.Group | null {
  if (pts.length < 2) return null;
  const ttlMs = opts.ttlMs ?? 220;
  const flashEvery = opts.flashEvery ?? 3;
  const g = new THREE.Group();
  g.name = 'lightning-crackle';
  root.add(g);

  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const flash = i % flashEvery === 0;
    const mat = makeSegMat(flash ? 0xffffaa : 0xcc99ff, flash ? 1 : 0.88);
    const mesh = new THREE.Mesh(SHARED_GEO, mat);
    mesh.frustumCulled = false;
    mesh.name = 'lightning-seg';
    if (
      placeStrokeSeg(
        mesh,
        a.x,
        a.y,
        a.z,
        b.x,
        b.y,
        b.z,
        flash ? FLASH_R : CRACKLE_R
      )
    ) {
      g.add(mesh);
    } else {
      mat.dispose();
    }
  }

  // Tip forks at end (and sometimes mid)
  const tip = pts[pts.length - 1]!;
  const prev = pts[pts.length - 2]!;
  const fdx = tip.x - prev.x;
  const fdy = tip.y - prev.y;
  const fdz = tip.z - prev.z;
  const fl = Math.hypot(fdx, fdy, fdz) || 1;
  const nx = fdx / fl;
  const ny = fdy / fl;
  const nz = fdz / fl;
  // Perp in XZ
  let px = -nz;
  let pz = nx;
  const pl = Math.hypot(px, pz) || 1;
  px /= pl;
  pz /= pl;
  const forks = 1 + Math.floor(Math.random() * 3);
  for (let f = 0; f < forks; f++) {
    const side = f % 2 === 0 ? 1 : -1;
    const len = 0.18 + Math.random() * 0.28;
    const lift = 0.08 + Math.random() * 0.2;
    const bx = tip.x + nx * len * 0.35 + px * side * len;
    const by = tip.y + ny * len * 0.35 + lift;
    const bz = tip.z + nz * len * 0.35 + pz * side * len;
    const mat = makeSegMat(0xffffcc, 0.95);
    const mesh = new THREE.Mesh(SHARED_GEO, mat);
    mesh.frustumCulled = false;
    mesh.name = 'lightning-fork';
    if (placeStrokeSeg(mesh, tip.x, tip.y, tip.z, bx, by, bz, FORK_R)) {
      g.add(mesh);
    } else {
      mat.dispose();
    }
  }

  setTimeout(() => {
    root.remove(g);
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.material) {
        (m.material as THREE.Material).dispose();
      }
    });
  }, ttlMs);

  return g;
}

/**
 * Smooth semi-circle centerline A→B (no big lateral jag — that made cartoon S bolts).
 * Peak height scales with horizontal span.
 */

export function buildArcPoints(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  opts: { segs?: number; peakMult?: number; jag?: number } = {}
): BoltPoint[] {
  const segs = opts.segs ?? 16;
  const peakMult = opts.peakMult ?? 0.42;
  // Tiny residual noise only — floor crackle jag is on short hops, not the guide
  const jag = opts.jag ?? 0.035;
  const horiz = Math.hypot(bx - ax, bz - az);
  const peak = Math.max(1.15, horiz * peakMult);
  const pts: BoltPoint[] = [];
  const dx = bx - ax;
  const dz = bz - az;
  const dlen = Math.hypot(dx, dz) || 1;
  const px = -dz / dlen;
  const pz = dx / dlen;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const x = ax + dx * t;
    const z = az + dz * t;
    const yBase = ay + (by - ay) * t;
    const y = yBase + Math.sin(t * Math.PI) * peak;
    const edge = t > 0.04 && t < 0.96 ? 1 : 0;
    const j = (Math.random() - 0.5) * 2 * jag * edge;
    pts.push({
      x: x + px * j,
      y: y + (Math.random() - 0.5) * jag * 0.5 * edge,
      z: z + pz * j,
    });
  }
  return pts;
}

/**
 * Center + hex ring landing points under a storm cloud.
 * `radius` is the FOE disc (water×electric spill or strike radius).
 */
export function hexStrikeLandings(
  cx: number,
  cz: number,
  radius: number
): { x: number; z: number }[] {
  const R = Math.max(0.5, radius);
  const ring = R * 0.72;
  const pts: { x: number; z: number }[] = [{ x: cx, z: cz }];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    pts.push({
      x: cx + Math.cos(a) * ring,
      z: cz + Math.sin(a) * ring,
    });
  }
  return pts;
}

/**
 * Seven crackle streams cloud → ground (center + hex), then ground charge
 * crawls/splits toward targets (risen surface language on the disc).
 */
export function spawnHexCloudStrikes(
  root: THREE.Object3D,
  cx: number,
  cyGround: number,
  cz: number,
  foeRadius: number,
  opts: {
    cloudY?: number;
    ttlMs?: number;
    targets?: readonly { x: number; z: number; y?: number }[];
    groundDurationMs?: number;
  } = {}
): void {
  // Default hover matches fieldCloud STORM_CLOUD_HOVER (keep local to avoid cycle)
  const cloudY = opts.cloudY ?? cyGround + 4.6;
  const ttlMs = opts.ttlMs ?? 220;
  const landings = hexStrikeLandings(cx, cz, foeRadius);
  for (let i = 0; i < landings.length; i++) {
    const p = landings[i]!;
    const jx = (Math.random() - 0.5) * 0.2;
    const jz = (Math.random() - 0.5) * 0.2;
    spawnArcCrackleBolt(
      root,
      p.x + jx * 0.35,
      cloudY - 0.15,
      p.z + jz * 0.35,
      p.x + (Math.random() - 0.5) * 0.1,
      cyGround + 0.05,
      p.z + (Math.random() - 0.5) * 0.1,
      {
        ttlMs: ttlMs + i * 12,
        segs: 14,
        peakMult: 0.04,
        midForks: true,
      }
    );
  }
  const groundMs = opts.groundDurationMs ?? 560;
  if (groundMs > 0) {
    spawnGroundCrackleCharge(root, cx, cz, foeRadius, {
      durationMs: groundMs,
      y: cyGround + 0.04,
      targets: opts.targets ?? landings,
    });
  }

  // Air arcs ground → target body so stun/kill read is obvious
  if (opts.targets?.length) {
    spawnGroundToTargetArcs(root, landings, opts.targets, cyGround, {
      ttlMs: ttlMs + 40,
    });
  }
}

/**
 * From nearest hex landing (ground) arc up through the air into each target.
 * Crackle language — clear payoff when a player/summon is hit.
 */
export function spawnGroundToTargetArcs(
  root: THREE.Object3D,
  landings: readonly { x: number; z: number }[],
  targets: readonly { x: number; z: number; y?: number }[],
  cyGround: number,
  opts: { ttlMs?: number; peakMult?: number } = {}
): void {
  if (!targets.length) return;
  const seeds =
    landings.length > 0 ? landings : [{ x: targets[0]!.x, z: targets[0]!.z }];
  const ttlMs = opts.ttlMs ?? 260;
  const peakMult = opts.peakMult ?? 0.5;

  for (let ti = 0; ti < targets.length; ti++) {
    const t = targets[ti]!;
    // Nearest landing seed on the charged disc
    let best = seeds[0]!;
    let bestD = Infinity;
    for (const s of seeds) {
      const d = (s.x - t.x) * (s.x - t.x) + (s.z - t.z) * (s.z - t.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    const hitY = t.y != null && t.y > 0.2 ? t.y + 0.15 : cyGround + 1.05;
    spawnArcCrackleBolt(
      root,
      best.x,
      cyGround + 0.08,
      best.z,
      t.x,
      hitY,
      t.z,
      {
        ttlMs: ttlMs + ti * 35,
        segs: 16,
        peakMult,
        midForks: true,
      }
    );
  }
}

/**
 * Dense short-hop crackle along an arc — same stroke scale as ground charge.
 * Forks are separate dead-end polylines (never spliced into the trunk — that made S shapes).
 */
export function spawnArcCrackleBolt(
  root: THREE.Object3D,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  opts: { ttlMs?: number; segs?: number; peakMult?: number; midForks?: boolean } = {}
): void {
  const guide = buildArcPoints(ax, ay, az, bx, by, bz, {
    segs: opts.segs ?? 18,
    peakMult: opts.peakMult ?? 0.45,
    jag: 0.03,
  });
  // Resample guide into short hops (~risen surface step length)
  const pts: BoltPoint[] = [];
  const step = 0.08;
  for (let i = 0; i < guide.length - 1; i++) {
    const a = guide[i]!;
    const b = guide[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      // Micro zigzag like surfaceWalk heading noise
      const j = (Math.random() - 0.5) * 0.028;
      pts.push({
        x: a.x + dx * t + j,
        y: a.y + dy * t + (Math.random() - 0.5) * 0.02,
        z: a.z + dz * t + j,
      });
    }
  }
  pts.push(guide[guide.length - 1]!);

  const ttlMs = opts.ttlMs ?? 240;
  spawnCracklePolyline(root, pts, { ttlMs, flashEvery: 3 });

  // Tip forks off the trunk only (dead-end branches — not path splices)
  if (opts.midForks !== false && pts.length >= 6) {
    const samples = [
      Math.floor(pts.length * 0.35),
      Math.floor(pts.length * 0.55),
      Math.floor(pts.length * 0.75),
    ];
    for (const si of samples) {
      if (Math.random() > 0.7) continue;
      const p = pts[si]!;
      const q = pts[Math.min(si + 1, pts.length - 1)]!;
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dy, dz) || 1;
      let sx = -dz / len;
      let sz = dx / len;
      const sl = Math.hypot(sx, sz) || 1;
      sx /= sl;
      sz /= sl;
      const side = Math.random() < 0.5 ? 1 : -1;
      const fl = 0.1 + Math.random() * 0.16;
      const fork: BoltPoint[] = [
        p,
        {
          x: p.x + sx * side * fl * 0.5 + dx * 0.15,
          y: p.y + dy * 0.15 + fl * 0.35,
          z: p.z + sz * side * fl * 0.5 + dz * 0.15,
        },
        {
          x: p.x + sx * side * fl + (Math.random() - 0.5) * 0.04,
          y: p.y + fl * 0.55,
          z: p.z + sz * side * fl + (Math.random() - 0.5) * 0.04,
        },
      ];
      spawnCracklePolyline(root, fork, { ttlMs: ttlMs - 30, flashEvery: 1 });
    }
  }
}

/**
 * Ground surface walk — same zigzag language as risen body walks,
 * constrained to a disc (pool) on Y = skin.
 */
