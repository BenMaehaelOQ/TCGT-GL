/**
 * Lightning daisy-chain order + water×electric / raincloud strike VFX.
 * Cloud → 7 hex landings → ground crackle crawl toward conductors.
 */
import type * as THREE from 'three';
import {
  hexStrikeLandings,
  spawnArcCrackleBolt,
  spawnCracklePolyline,
  spawnGroundCrackleCharge,
  spawnGroundToTargetArcs,
  spawnHexCloudStrikes,
  type BoltPoint,
} from '../shock/lightningStroke';

export interface ChainPoint {
  x: number;
  y: number;
  z: number;
  /** Damage role; 'anchor' is visual-only (pool surface). */
  role: 'anchor' | 'foe' | 'summon' | 'risen';
  label?: string;
}

/** Greedy nearest-neighbor hop order starting from (sx,sz). */
export function orderDaisyChain(
  startX: number,
  startZ: number,
  nodes: ChainPoint[]
): ChainPoint[] {
  if (!nodes.length) return [];
  const remaining = nodes.slice();
  const ordered: ChainPoint[] = [];
  let cx = startX;
  let cz = startZ;
  while (remaining.length) {
    let bestI = 0;
    let bestD = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const n = remaining[i]!;
      const d = (n.x - cx) * (n.x - cx) + (n.z - cz) * (n.z - cz);
      if (d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    const [pick] = remaining.splice(bestI, 1);
    if (!pick) break;
    ordered.push(pick);
    cx = pick.x;
    cz = pick.z;
  }
  return ordered;
}

/** Free-space crackle stroke. */
export function spawnChainBolt(
  root: THREE.Object3D,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  ttlMs = 220
): void {
  spawnArcCrackleBolt(root, ax, ay, az, bx, by, bz, {
    ttlMs,
    segs: 8,
    peakMult: 0.12,
  });
}

/**
 * Water×electric after raincloud already dropped hex streams:
 * ground crackle only — crawl/split toward conductors on the FOE disc.
 * Pass `withStreams: true` for standalone (no raincloud) full effect.
 */
export function drawWaterElectricStrike(
  root: THREE.Object3D,
  chain: ChainPoint[],
  opts: {
    poolX: number;
    poolZ: number;
    poolY?: number;
    poolRadius: number;
    cloudY?: number;
    /** Default false — raincloud owns the 7 streams. */
    withStreams?: boolean;
  }
): void {
  const poolY = opts.poolY ?? 0.045;
  const targets = chain
    .filter((n) => n.role !== 'anchor')
    .map((n) => ({
      x: n.x,
      z: n.z,
      // Torso height for air arc payoff
      y: n.role === 'foe' ? Math.max(n.y, 0) + 1.05 : Math.max(n.y, 0) + 0.85,
    }));

  if (opts.withStreams) {
    spawnHexCloudStrikes(
      root,
      opts.poolX,
      poolY,
      opts.poolZ,
      opts.poolRadius,
      {
        cloudY: opts.cloudY,
        targets: targets.length ? targets : undefined,
        groundDurationMs: 580,
      }
    );
    return;
  }

  // Raincloud already dropped hex streams — ground crawl + air arcs to bodies
  const landings = hexStrikeLandings(opts.poolX, opts.poolZ, opts.poolRadius);
  spawnGroundCrackleCharge(root, opts.poolX, opts.poolZ, opts.poolRadius, {
    durationMs: 580,
    y: poolY,
    targets: targets.length ? targets : undefined,
  });
  if (targets.length) {
    spawnGroundToTargetArcs(root, landings, targets, poolY, {
      ttlMs: 280,
      peakMult: 0.52,
    });
  }
}

/** @deprecated alias */
export function drawDaisyChainBolts(
  root: THREE.Object3D,
  strikeX: number,
  strikeY: number,
  strikeZ: number,
  chain: ChainPoint[],
  opts?: {
    poolX?: number;
    poolZ?: number;
    poolY?: number;
    poolRadius?: number;
    cloudY?: number;
  }
): void {
  drawWaterElectricStrike(root, chain, {
    poolX: opts?.poolX ?? strikeX,
    poolZ: opts?.poolZ ?? strikeZ,
    poolY: opts?.poolY,
    poolRadius: opts?.poolRadius ?? 2.5,
    cloudY: opts?.cloudY ?? strikeY + 4.6,
  });
}

export function drawChainSplashPoolIndicator(
  root: THREE.Object3D,
  ox: number,
  oz: number,
  radius: number,
  targets: readonly { x: number; z: number }[] = []
): void {
  spawnGroundCrackleCharge(root, ox, oz, radius, {
    durationMs: 560,
    y: 0.045,
    targets,
  });
}

export function drawCrackleLine(
  root: THREE.Object3D,
  pts: BoltPoint[],
  ttlMs = 220
): void {
  spawnCracklePolyline(root, pts, { ttlMs });
}
