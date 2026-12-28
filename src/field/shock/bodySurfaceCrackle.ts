/**
 * Shared body-surface crackle graph (chains → forks → bridges → optional belt).
 * Electric risen uses this. Fire risen uses updraft sheets + heat trail instead.
 */
import * as THREE from 'three';
import {
  type MeshShell,
  bakePosedMeshShell,
  nearestShellIndex,
  shellNormal,
  shellPoint,
} from './shockMeshShell';
import { CRACKLE_R, FLASH_R, FORK_R, placeStrokeSeg } from './strokeCore';

const _mid = new THREE.Vector3();
const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _t = new THREE.Vector3();
const _b = new THREE.Vector3();

/** Feet-origin capsule oracle — proven pretty base. */
export const CAP_R = 0.28;
export const CAP_CY = 0.88;
export const CAP_HALF = 0.52;
export const SKIN = 0.018;

export type SurfaceSeg = {
  mesh: THREE.Mesh;
  active: boolean;
};

export type SurfaceGraphOpts = {
  segs: SurfaceSeg[];
  matCold: THREE.MeshBasicMaterial;
  matHot: THREE.MeshBasicMaterial;
  /** 0 = never (fire). Shock uses ~0.7. */
  beltChance: number;
};

function getShell(mesh: THREE.Object3D): MeshShell | null {
  return (
    (mesh.userData.shockMeshShell as MeshShell | null | undefined) ??
    (mesh.userData.burnMeshShell as MeshShell | null | undefined) ??
    null
  );
}

/** Bake posed shell; store on both keys so fire/electric share one cache. */
export function refreshBodyShell(mesh: THREE.Object3D): void {
  const shell = bakePosedMeshShell(mesh);
  mesh.userData.shockMeshShell = shell;
  mesh.userData.burnMeshShell = shell;
}

function projectToCapsule(
  x: number,
  y: number,
  z: number,
  out: THREE.Vector3
): void {
  const ly = y - CAP_CY;
  if (ly >= -CAP_HALF && ly <= CAP_HALF) {
    const r = Math.hypot(x, z);
    if (r < 1e-6) {
      out.set(CAP_R + SKIN, CAP_CY + ly, 0);
      return;
    }
    const s = (CAP_R + SKIN) / r;
    out.set(x * s, CAP_CY + ly, z * s);
    return;
  }
  const cy = CAP_CY + (ly > 0 ? CAP_HALF : -CAP_HALF);
  const dx = x;
  const dy = y - cy;
  const dz = z;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-6) {
    out.set(0, cy + (ly > 0 ? CAP_R + SKIN : -(CAP_R + SKIN)), 0);
    return;
  }
  const s = (CAP_R + SKIN) / len;
  out.set(dx * s, cy + dy * s, dz * s);
}

function projectToSurface(
  mesh: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  out: THREE.Vector3
): void {
  const shell = getShell(mesh);
  if (shell) {
    shellPoint(shell, nearestShellIndex(shell, x, y, z), out);
    return;
  }
  projectToCapsule(x, y, z, out);
}

function randomSurfacePoint(mesh: THREE.Object3D, out: THREE.Vector3): number {
  const shell = getShell(mesh);
  if (shell) {
    const i = (Math.random() * shell.nPts) | 0;
    shellPoint(shell, i, out);
    return i;
  }
  const u = Math.random();
  if (u < 0.72) {
    const a = Math.random() * Math.PI * 2;
    const ly = (Math.random() * 2 - 1) * CAP_HALF;
    out.set(
      Math.cos(a) * (CAP_R + SKIN),
      CAP_CY + ly,
      Math.sin(a) * (CAP_R + SKIN)
    );
  } else {
    const top = Math.random() < 0.5;
    const cy = CAP_CY + (top ? CAP_HALF : -CAP_HALF);
    for (let k = 0; k < 8; k++) {
      const dx = Math.random() * 2 - 1;
      const dy = Math.random();
      const dz = Math.random() * 2 - 1;
      const l2 = dx * dx + dy * dy + dz * dz;
      if (l2 > 0.02 && l2 <= 1) {
        const inv = (CAP_R + SKIN) / Math.sqrt(l2);
        out.set(dx * inv, cy + (top ? dy : -dy) * inv, dz * inv);
        return -1;
      }
    }
    out.set(0, cy + (top ? CAP_R + SKIN : -(CAP_R + SKIN)), 0);
  }
  return -1;
}

function surfaceNormalAt(
  mesh: THREE.Object3D,
  p: THREE.Vector3,
  out: THREE.Vector3,
  shellIdx = -1
): void {
  const shell = getShell(mesh);
  if (shell) {
    const i =
      shellIdx >= 0 ? shellIdx : nearestShellIndex(shell, p.x, p.y, p.z);
    shellNormal(shell, i, out);
    return;
  }
  const ly = p.y - CAP_CY;
  if (ly >= -CAP_HALF && ly <= CAP_HALF) {
    out.set(p.x, 0, p.z).normalize();
    if (out.lengthSq() < 1e-6) out.set(1, 0, 0);
    return;
  }
  const cy = CAP_CY + (ly > 0 ? CAP_HALF : -CAP_HALF);
  out.set(p.x, p.y - cy, p.z).normalize();
}

function surfaceWalk(
  mesh: THREE.Object3D,
  start: THREE.Vector3,
  steps: number,
  stepLen: number,
  startIdx = -1
): number[] {
  const shell = getShell(mesh);
  if (shell) {
    let idx =
      startIdx >= 0 && startIdx < shell.nPts
        ? startIdx
        : nearestShellIndex(shell, start.x, start.y, start.z);
    shellPoint(shell, idx, _p);
    const pts: number[] = [_p.x, _p.y, _p.z];
    let prev = -1;
    for (let s = 0; s < steps; s++) {
      const base = idx * shell.k;
      const opts: number[] = [];
      for (let j = 0; j < shell.k; j++) {
        const ni = shell.nbr[base + j]!;
        if (ni !== prev) opts.push(ni);
      }
      if (!opts.length) {
        for (let j = 0; j < shell.k; j++) opts.push(shell.nbr[base + j]!);
      }
      if (!opts.length) break;
      prev = idx;
      idx = opts[(Math.random() * opts.length) | 0]!;
      shellPoint(shell, idx, _p);
      pts.push(_p.x, _p.y, _p.z);
    }
    return pts;
  }

  const pts: number[] = [start.x, start.y, start.z];
  _p.copy(start);
  let heading = Math.random() * Math.PI * 2;
  for (let i = 0; i < steps; i++) {
    heading += (Math.random() - 0.5) * 1.4;
    surfaceNormalAt(mesh, _p, _n);
    _t.set(-_n.z, 0.15, _n.x);
    if (_t.lengthSq() < 1e-6) _t.set(1, 0, 0);
    _t.normalize();
    _b.crossVectors(_n, _t).normalize();
    _t.crossVectors(_b, _n).normalize();
    const dx = Math.cos(heading) * stepLen;
    const dy = Math.sin(heading) * stepLen * 0.85;
    _p.x += _t.x * dx + _b.x * dy;
    _p.y += _t.y * dx + _b.y * dy + (Math.random() - 0.5) * stepLen * 0.35;
    _p.z += _t.z * dx + _b.z * dy;
    projectToCapsule(_p.x, _p.y, _p.z, _p);
    pts.push(_p.x, _p.y, _p.z);
  }
  return pts;
}

/**
 * Rebuild full-body surface network into a preallocated seg pool.
 * Does NOT rebake shell — caller owns shell CD.
 */
export function rebuildBodySurfaceNetwork(
  mesh: THREE.Object3D,
  opts: SurfaceGraphOpts
): void {
  const { segs, matCold, matHot, beltChance } = opts;
  if (!segs.length) return;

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
    hot: boolean;
  };
  const edges: Edge[] = [];

  const pushPath = (pts: number[], r: number, hot: boolean) => {
    for (let i = 0; i + 5 < pts.length; i += 3) {
      edges.push({
        ax: pts[i]!,
        ay: pts[i + 1]!,
        az: pts[i + 2]!,
        bx: pts[i + 3]!,
        by: pts[i + 4]!,
        bz: pts[i + 5]!,
        r,
        hot,
      });
    }
  };

  const shell = getShell(mesh);

  // Chains cover the body
  const chainCount = 7 + Math.floor(Math.random() * 3);
  const tips: THREE.Vector3[] = [];
  const tipIdx: number[] = [];
  for (let c = 0; c < chainCount; c++) {
    const si = randomSurfacePoint(mesh, _p);
    const steps = 5 + Math.floor(Math.random() * 5);
    const stepLen = 0.07 + Math.random() * 0.06;
    const hot = Math.random() < 0.35;
    const pts = surfaceWalk(mesh, _p, steps, stepLen, si);
    pushPath(pts, hot ? FLASH_R : CRACKLE_R, hot);
    const last = pts.length;
    tips.push(
      new THREE.Vector3(pts[last - 3]!, pts[last - 2]!, pts[last - 1]!)
    );
    tipIdx.push(
      shell
        ? nearestShellIndex(
            shell,
            pts[last - 3]!,
            pts[last - 2]!,
            pts[last - 1]!
          )
        : -1
    );
  }

  // Tip forks
  for (let ti = 0; ti < tips.length; ti++) {
    const tip = tips[ti]!;
    const forks =
      1 + (Math.random() < 0.55 ? 1 : 0) + (Math.random() < 0.25 ? 1 : 0);
    for (let f = 0; f < forks; f++) {
      const steps = 2 + Math.floor(Math.random() * 3);
      const stepLen = 0.045 + Math.random() * 0.04;
      const pts = surfaceWalk(mesh, tip, steps, stepLen, tipIdx[ti] ?? -1);
      pushPath(pts, FORK_R, false);
    }
  }

  // Tip bridges
  for (let i = 0; i < tips.length; i++) {
    for (let j = i + 1; j < tips.length; j++) {
      const a = tips[i]!;
      const b = tips[j]!;
      const d = a.distanceTo(b);
      if (d < 0.28 && d > 0.06 && Math.random() < 0.55) {
        _mid.copy(a).add(b).multiplyScalar(0.5);
        _mid.x += (Math.random() - 0.5) * 0.08;
        _mid.y += (Math.random() - 0.5) * 0.08;
        _mid.z += (Math.random() - 0.5) * 0.08;
        projectToSurface(mesh, _mid.x, _mid.y, _mid.z, _mid);
        edges.push({
          ax: a.x,
          ay: a.y,
          az: a.z,
          bx: _mid.x,
          by: _mid.y,
          bz: _mid.z,
          r: CRACKLE_R * 0.9,
          hot: false,
        });
        edges.push({
          ax: _mid.x,
          ay: _mid.y,
          az: _mid.z,
          bx: b.x,
          by: b.y,
          bz: b.z,
          r: CRACKLE_R * 0.9,
          hot: false,
        });
      }
    }
  }

  // Optional torso belt (electric only; fire passes beltChance 0)
  if (beltChance > 0 && Math.random() < beltChance) {
    if (shell) {
      const y0 =
        shell.cy + (Math.random() * 2 - 1) * (shell.maxY - shell.minY) * 0.25;
      const bandW = (shell.maxY - shell.minY) * 0.12;
      const band: { i: number; a: number }[] = [];
      for (let i = 0; i < shell.nPts; i++) {
        const y = shell.p[i * 3 + 1]!;
        if (Math.abs(y - y0) > bandW) continue;
        band.push({
          i,
          a: Math.atan2(shell.p[i * 3 + 2]!, shell.p[i * 3]!),
        });
      }
      band.sort((u, v) => u.a - v.a);
      if (band.length >= 4) {
        const start = (Math.random() * band.length) | 0;
        const n = Math.min(band.length, 6 + Math.floor(Math.random() * 4));
        for (let k = 0; k < n; k++) {
          const a = band[(start + k) % band.length]!;
          const b = band[(start + k + 1) % band.length]!;
          shellPoint(shell, a.i, _t);
          shellPoint(shell, b.i, _p);
          edges.push({
            ax: _t.x,
            ay: _t.y,
            az: _t.z,
            bx: _p.x,
            by: _p.y,
            bz: _p.z,
            r: FLASH_R * 0.85,
            hot: true,
          });
        }
      }
    } else {
      const y = (Math.random() * 2 - 1) * CAP_HALF * 0.85;
      const a0 = Math.random() * Math.PI * 2;
      const span = 0.9 + Math.random() * 1.4;
      const n = 6 + Math.floor(Math.random() * 4);
      let prevX = 0;
      let prevY = 0;
      let prevZ = 0;
      for (let i = 0; i <= n; i++) {
        const a = a0 + (span * i) / n;
        const jitter = (Math.random() - 0.5) * 0.04;
        projectToCapsule(
          Math.cos(a) * CAP_R,
          CAP_CY + y + jitter,
          Math.sin(a) * CAP_R,
          _p
        );
        if (i > 0) {
          edges.push({
            ax: prevX,
            ay: prevY,
            az: prevZ,
            bx: _p.x,
            by: _p.y,
            bz: _p.z,
            r: FLASH_R * 0.85,
            hot: true,
          });
        }
        prevX = _p.x;
        prevY = _p.y;
        prevZ = _p.z;
      }
    }
  }

  let si = 0;
  for (const e of edges) {
    if (si >= segs.length) break;
    const seg = segs[si]!;
    const ok = placeStrokeSeg(
      seg.mesh,
      e.ax,
      e.ay,
      e.az,
      e.bx,
      e.by,
      e.bz,
      e.r
    );
    seg.active = ok;
    if (ok) seg.mesh.material = e.hot ? matHot : matCold;
    si++;
  }
}
