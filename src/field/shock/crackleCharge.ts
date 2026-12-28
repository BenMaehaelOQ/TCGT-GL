/**
 * Live crackle charge pools — ground disc + volumetric shell.
 * Same rebuild-pool model; different projection surface.
 */
import * as THREE from 'three';
import {
  type BoltPoint,
  CRACKLE_R,
  FLASH_R,
  FORK_R,
  SHARED_GEO,
  makeSegMat,
  placeStrokeSeg,
} from './strokeCore';

function groundWalk(
  sx: number,
  sz: number,
  steps: number,
  stepLen: number,
  ox: number,
  oz: number,
  radius: number,
  y: number
): BoltPoint[] {
  const pts: BoltPoint[] = [{ x: sx, y, z: sz }];
  let x = sx;
  let z = sz;
  let heading = Math.random() * Math.PI * 2;
  for (let i = 0; i < steps; i++) {
    heading += (Math.random() - 0.5) * 1.55;
    x += Math.cos(heading) * stepLen;
    z += Math.sin(heading) * stepLen;
    // Soft clamp to disc
    const dx = x - ox;
    const dz = z - oz;
    const d = Math.hypot(dx, dz);
    if (d > radius * 0.98) {
      const s = (radius * 0.92) / d;
      x = ox + dx * s;
      z = oz + dz * s;
      heading += Math.PI * 0.6 + (Math.random() - 0.5) * 0.8;
    }
    pts.push({
      x,
      y: y + (Math.random() - 0.5) * 0.012,
      z,
    });
  }
  return pts;
}

type GroundEdge = {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  r: number;
  flash: boolean;
};

/**
 * One rebuild of a risen-style crackle map on the ground disc.
 * Chains crawl → tip forks → tip bridges → optional rim belt.
 */
export function buildGroundCrackleEdges(
  ox: number,
  oz: number,
  radius: number,
  y: number,
  targets: readonly { x: number; z: number }[] = []
): GroundEdge[] {
  const R = Math.max(0.55, radius);
  const edges: GroundEdge[] = [];
  const tips: BoltPoint[] = [];

  const pushPath = (pts: BoltPoint[], r: number, flash: boolean) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      edges.push({
        ax: a.x,
        ay: a.y,
        az: a.z,
        bx: b.x,
        by: b.y,
        bz: b.z,
        r,
        flash,
      });
    }
  };

  // Primary crackle chains across the charged water/ground disc
  const chainCount = 8 + Math.floor(Math.random() * 4);
  for (let c = 0; c < chainCount; c++) {
    const a = Math.random() * Math.PI * 2;
    const rad = Math.sqrt(Math.random()) * R * 0.92;
    const sx = ox + Math.cos(a) * rad;
    const sz = oz + Math.sin(a) * rad;
    const steps = 5 + Math.floor(Math.random() * 6);
    const stepLen = 0.09 + Math.random() * 0.08;
    const flash = Math.random() < 0.35;
    const pts = groundWalk(sx, sz, steps, stepLen, ox, oz, R, y);
    pushPath(pts, flash ? FLASH_R : CRACKLE_R, flash);
    const last = pts[pts.length - 1]!;
    tips.push(last);
  }

  // Reach toward conductors (foe/summon feet) — crawl ground, not air arcs
  for (const t of targets) {
    const steps = 6 + Math.floor(Math.random() * 4);
    const dist = Math.hypot(t.x - ox, t.z - oz);
    const stepLen = Math.min(0.22, Math.max(0.1, dist / (steps + 1)));
    // Start near pool edge toward target
    const ang = Math.atan2(t.z - oz, t.x - ox);
    const sx = ox + Math.cos(ang) * R * 0.35;
    const sz = oz + Math.sin(ang) * R * 0.35;
    const pts = groundWalk(sx, sz, steps, stepLen, ox, oz, R * 1.35, y);
    // Bias last points toward target
    if (pts.length >= 2) {
      const end = pts[pts.length - 1]!;
      end.x = t.x + (Math.random() - 0.5) * 0.15;
      end.z = t.z + (Math.random() - 0.5) * 0.15;
      const mid = pts[pts.length - 2]!;
      mid.x = (mid.x + end.x) * 0.5;
      mid.z = (mid.z + end.z) * 0.5;
    }
    pushPath(pts, FLASH_R, true);
    tips.push(pts[pts.length - 1]!);
  }

  // Tip forks — same as risen: chains must splinter
  for (const tip of tips) {
    const forks =
      1 + (Math.random() < 0.55 ? 1 : 0) + (Math.random() < 0.25 ? 1 : 0);
    for (let f = 0; f < forks; f++) {
      const pts = groundWalk(
        tip.x,
        tip.z,
        2 + Math.floor(Math.random() * 3),
        0.05 + Math.random() * 0.045,
        ox,
        oz,
        R * 1.05,
        y
      );
      pushPath(pts, FORK_R, false);
    }
  }

  // Bridge nearby tips so arcs interconnect on the surface
  for (let i = 0; i < tips.length; i++) {
    for (let j = i + 1; j < tips.length; j++) {
      const a = tips[i]!;
      const b = tips[j]!;
      const d = Math.hypot(a.x - b.x, a.z - b.z);
      if (d < 0.45 && d > 0.08 && Math.random() < 0.5) {
        const mx = (a.x + b.x) * 0.5 + (Math.random() - 0.5) * 0.1;
        const mz = (a.z + b.z) * 0.5 + (Math.random() - 0.5) * 0.1;
        edges.push({
          ax: a.x,
          ay: a.y,
          az: a.z,
          bx: mx,
          by: y,
          bz: mz,
          r: CRACKLE_R * 0.9,
          flash: false,
        });
        edges.push({
          ax: mx,
          ay: y,
          az: mz,
          bx: b.x,
          by: b.y,
          bz: b.z,
          r: CRACKLE_R * 0.9,
          flash: false,
        });
      }
    }
  }

  // Rim belt — partial arc along pool circumference (torso-belt analogue)
  if (Math.random() < 0.85) {
    const a0 = Math.random() * Math.PI * 2;
    const span = 1.2 + Math.random() * 2.2;
    const n = 7 + Math.floor(Math.random() * 4);
    let prev: BoltPoint | null = null;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (span * i) / n;
      const jitter = 1 + (Math.random() - 0.5) * 0.04;
      const p: BoltPoint = {
        x: ox + Math.cos(a) * R * jitter,
        y: y + (Math.random() - 0.5) * 0.01,
        z: oz + Math.sin(a) * R * jitter,
      };
      if (prev) {
        edges.push({
          ax: prev.x,
          ay: prev.y,
          az: prev.z,
          bx: p.x,
          by: p.y,
          bz: p.z,
          r: FLASH_R * 0.85,
          flash: true,
        });
      }
      prev = p;
    }
  }

  return edges;
}

type GroundSeg = { mesh: THREE.Mesh; active: boolean };

/**
 * Charge the ground disc with the same forked crackle as shocked risen.
 * Rebuilds ~12–15×/sec while live so paths re-crawl (not static lattice).
 */
export function spawnGroundCrackleCharge(
  root: THREE.Object3D,
  ox: number,
  oz: number,
  radius: number,
  opts: {
    durationMs?: number;
    y?: number;
    /** Conductor feet — ground crawls reach these. */
    targets?: readonly { x: number; z: number }[];
  } = {}
): THREE.Group {
  const durationMs = opts.durationMs ?? 520;
  const y = opts.y ?? 0.045;
  const targets = opts.targets ?? [];
  const R = Math.max(0.55, radius);

  const g = new THREE.Group();
  g.name = 'ground-crackle-charge';
  g.position.set(0, 0, 0);
  root.add(g);

  const SEG_POOL = 120;
  const segs: GroundSeg[] = [];
  for (let i = 0; i < SEG_POOL; i++) {
    const mat = makeSegMat(i % 4 === 0 ? 0xcc99ff : 0xffffaa, 0.9);
    const m = new THREE.Mesh(SHARED_GEO, mat);
    m.visible = false;
    m.frustumCulled = false;
    m.name = 'ground-crackle-seg';
    g.add(m);
    segs.push({ mesh: m, active: false });
  }

  const rebuild = () => {
    for (const s of segs) {
      s.mesh.visible = false;
      s.active = false;
    }
    const edges = buildGroundCrackleEdges(ox, oz, R, y, targets);
    let si = 0;
    for (const e of edges) {
      if (si >= segs.length) break;
      const mat = segs[si]!.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(e.flash ? 0xffffcc : 0xcc99ff);
      if (
        placeStrokeSeg(
          segs[si]!.mesh,
          e.ax,
          e.ay,
          e.az,
          e.bx,
          e.by,
          e.bz,
          e.r
        )
      ) {
        segs[si]!.active = true;
        si++;
      }
    }
  };

  rebuild();

  // Flicker the map like risen tick (~15×/sec)
  const started = performance.now();
  let lastRebuild = started;
  let raf = 0;
  const tick = () => {
    const now = performance.now();
    if (now - started >= durationMs) {
      disposeGroundCharge(root, g, segs);
      return;
    }
    if (now - lastRebuild > 55 + Math.random() * 40) {
      rebuild();
      lastRebuild = now;
    }
    // Subtle opacity pulse on active segs
    const t = now * 0.001;
    for (let i = 0; i < segs.length; i++) {
      if (!segs[i]!.active) continue;
      const mat = segs[i]!.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.65 + Math.sin(t * 20 + i * 1.3) * 0.3;
    }
    if (typeof requestAnimationFrame === 'function') {
      raf = requestAnimationFrame(tick);
    } else {
      setTimeout(tick, 50);
    }
  };
  if (typeof requestAnimationFrame === 'function') {
    raf = requestAnimationFrame(tick);
  } else {
    // Node/tests: single rebuild + delayed dispose
    setTimeout(() => disposeGroundCharge(root, g, segs), durationMs);
  }
  g.userData.groundCrackleRaf = raf;
  return g;
}

function disposeGroundCharge(
  root: THREE.Object3D,
  g: THREE.Group,
  segs: GroundSeg[]
): void {
  root.remove(g);
  for (const s of segs) {
    (s.mesh.material as THREE.Material).dispose();
  }
}

/** @deprecated Use spawnGroundCrackleCharge — kept for call-site migrate. */
export function spawnPoolRimCrackle(
  root: THREE.Object3D,
  ox: number,
  oz: number,
  radius: number,
  opts: { ttlMs?: number; y?: number } = {}
): void {
  spawnGroundCrackleCharge(root, ox, oz, radius, {
    durationMs: opts.ttlMs ?? 480,
    y: opts.y ?? 0.045,
  });
}


type Seg = { mesh: THREE.Mesh; active: boolean };

/**
 * Hemispheric / shell crackle around a blast center (NOT a flat disc).
 * Same forked graph language as risen/ground, projected onto a sphere shell.
 */
export function spawnShellCrackleCharge(
  root: THREE.Object3D,
  cx: number,
  cy: number,
  cz: number,
  radius: number,
  opts: { durationMs?: number; hemisphere?: boolean } = {}
): THREE.Group {
  const durationMs = opts.durationMs ?? 650;
  const R = Math.max(1.2, radius);
  const hemi = opts.hemisphere !== false;

  const g = new THREE.Group();
  g.name = 'shell-crackle-charge';
  root.add(g);

  const SEG_POOL = 130;
  const segs: Seg[] = [];
  for (let i = 0; i < SEG_POOL; i++) {
    const mat = makeSegMat(i % 4 === 0 ? 0xffffaa : 0xff9944, 0.92);
    const m = new THREE.Mesh(SHARED_GEO, mat);
    m.visible = false;
    m.frustumCulled = false;
    m.name = 'shell-crackle-seg';
    g.add(m);
    segs.push({ mesh: m, active: false });
  }

  const randOnShell = (): BoltPoint => {
    // Uniform-ish on sphere; hemisphere keeps y >= 0 in local
    let lx = 0;
    let ly = 0;
    let lz = 0;
    for (let k = 0; k < 12; k++) {
      lx = Math.random() * 2 - 1;
      ly = hemi ? Math.random() : Math.random() * 2 - 1;
      lz = Math.random() * 2 - 1;
      const l2 = lx * lx + ly * ly + lz * lz;
      if (l2 > 0.08 && l2 <= 1) {
        const inv = R / Math.sqrt(l2);
        return {
          x: cx + lx * inv,
          y: cy + ly * inv,
          z: cz + lz * inv,
        };
      }
    }
    return { x: cx, y: cy + R, z: cz };
  };

  const projectToShell = (px: number, py: number, pz: number): BoltPoint => {
    let lx = px - cx;
    let ly = py - cy;
    let lz = pz - cz;
    if (hemi && ly < 0) ly = Math.abs(ly) * 0.15;
    const len = Math.hypot(lx, ly, lz);
    if (len < 1e-6) return { x: cx, y: cy + R, z: cz };
    const s = R / len;
    return { x: cx + lx * s, y: cy + ly * s, z: cz + lz * s };
  };

  const shellWalk = (start: BoltPoint, steps: number, stepLen: number): BoltPoint[] => {
    const pts: BoltPoint[] = [start];
    let p = { ...start };
    let heading = Math.random() * Math.PI * 2;
    let pitch = (Math.random() - 0.5) * 1.2;
    for (let i = 0; i < steps; i++) {
      heading += (Math.random() - 0.5) * 1.5;
      pitch += (Math.random() - 0.5) * 0.9;
      // Local tangent frame approx from radial
      const rx = p.x - cx;
      const ry = p.y - cy;
      const rz = p.z - cz;
      // Tangent directions via cross products with up / right
      let tx = -rz;
      let tz = rx;
      let tlen = Math.hypot(tx, tz);
      if (tlen < 1e-6) {
        tx = 1;
        tz = 0;
        tlen = 1;
      }
      tx /= tlen;
      tz /= tlen;
      // Second tangent
      const bx = ry * tz - rz * 0; // rough
      const by = rz * tx - rx * tz;
      const bz = rx * 0 - ry * tx;
      const bl = Math.hypot(bx, by, bz) || 1;
      p = projectToShell(
        p.x +
          (tx * Math.cos(heading) + (bx / bl) * Math.sin(heading)) * stepLen +
          (Math.random() - 0.5) * stepLen * 0.2,
        p.y + Math.sin(pitch) * stepLen * 0.85 + (Math.random() - 0.5) * stepLen * 0.25,
        p.z +
          (tz * Math.cos(heading) + (bz / bl) * Math.sin(heading)) * stepLen +
          (Math.random() - 0.5) * stepLen * 0.2
      );
      pts.push(p);
    }
    return pts;
  };

  const rebuild = () => {
    for (const s of segs) {
      s.mesh.visible = false;
      s.active = false;
    }
    type Edge = {
      ax: number;
      ay: number;
      az: number;
      bx: number;
      by: number;
      bz: number;
      r: number;
      flash: boolean;
    };
    const edges: Edge[] = [];
    const tips: BoltPoint[] = [];
    const pushPath = (pts: BoltPoint[], r: number, flash: boolean) => {
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i]!;
        const b = pts[i + 1]!;
        edges.push({
          ax: a.x,
          ay: a.y,
          az: a.z,
          bx: b.x,
          by: b.y,
          bz: b.z,
          r,
          flash,
        });
      }
    };

    const chains = 9 + Math.floor(Math.random() * 4);
    for (let c = 0; c < chains; c++) {
      const start = randOnShell();
      const steps = 5 + Math.floor(Math.random() * 6);
      const stepLen = 0.12 + Math.random() * 0.1;
      const flash = Math.random() < 0.4;
      const pts = shellWalk(start, steps, stepLen);
      pushPath(pts, flash ? FLASH_R : CRACKLE_R, flash);
      tips.push(pts[pts.length - 1]!);
    }

    // Tip forks
    for (const tip of tips) {
      const forks = 1 + (Math.random() < 0.5 ? 1 : 0);
      for (let f = 0; f < forks; f++) {
        pushPath(
          shellWalk(tip, 2 + Math.floor(Math.random() * 3), 0.07 + Math.random() * 0.05),
          FORK_R,
          false
        );
      }
    }

    // Bridges between nearby tips on the shell
    for (let i = 0; i < tips.length; i++) {
      for (let j = i + 1; j < tips.length; j++) {
        const a = tips[i]!;
        const b = tips[j]!;
        const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
        if (d < R * 0.45 && d > 0.12 && Math.random() < 0.45) {
          const mid = projectToShell(
            (a.x + b.x) * 0.5,
            (a.y + b.y) * 0.5,
            (a.z + b.z) * 0.5
          );
          edges.push({
            ax: a.x,
            ay: a.y,
            az: a.z,
            bx: mid.x,
            by: mid.y,
            bz: mid.z,
            r: CRACKLE_R * 0.95,
            flash: false,
          });
          edges.push({
            ax: mid.x,
            ay: mid.y,
            az: mid.z,
            bx: b.x,
            by: b.y,
            bz: b.z,
            r: CRACKLE_R * 0.95,
            flash: false,
          });
        }
      }
    }

    let si = 0;
    for (const e of edges) {
      if (si >= segs.length) break;
      const mat = segs[si]!.mesh.material as THREE.MeshBasicMaterial;
      mat.color.setHex(e.flash ? 0xffffcc : Math.random() < 0.35 ? 0xffaa44 : 0xcc99ff);
      if (
        placeStrokeSeg(
          segs[si]!.mesh,
          e.ax,
          e.ay,
          e.az,
          e.bx,
          e.by,
          e.bz,
          e.r
        )
      ) {
        segs[si]!.active = true;
        si++;
      }
    }
  };

  rebuild();
  const started = performance.now();
  let lastRebuild = started;
  const tick = () => {
    const now = performance.now();
    if (now - started >= durationMs) {
      root.remove(g);
      for (const s of segs) (s.mesh.material as THREE.Material).dispose();
      return;
    }
    if (now - lastRebuild > 50 + Math.random() * 35) {
      rebuild();
      lastRebuild = now;
    }
    const t = now * 0.001;
    for (let i = 0; i < segs.length; i++) {
      if (!segs[i]!.active) continue;
      const mat = segs[i]!.mesh.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.7 + Math.sin(t * 22 + i) * 0.28;
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(tick);
    } else {
      setTimeout(() => {
        root.remove(g);
        for (const s of segs) (s.mesh.material as THREE.Material).dispose();
      }, durationMs);
    }
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(tick);
  else {
    setTimeout(() => {
      root.remove(g);
      for (const s of segs) (s.mesh.material as THREE.Material).dispose();
    }, durationMs);
  }
  return g;
}
