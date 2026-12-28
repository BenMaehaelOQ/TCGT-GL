/**
 * Arc-length densify at RIM_SAMPLE_STEP so floors/walls share rim verts.
 * Preserves optional spine parameter `t` on corridor rims (level L/R Y).
 */
import { RIM_SAMPLE_STEP } from './config';
import type { Pt } from './types';

function lerpT(a: Pt, b: Pt, u: number): number | undefined {
  if (a.t == null || b.t == null) return undefined;
  return a.t + (b.t - a.t) * u;
}

function pt(x: number, z: number, t?: number): Pt {
  return t == null ? { x, z } : { x, z, t };
}

export function resampleByArcLength(
  pts: readonly Pt[],
  step: number = RIM_SAMPLE_STEP,
  closed = false
): Pt[] {
  const s = Math.max(1e-4, step);
  if (pts.length < 2) {
    return pts.map((p) => pt(p.x, p.z, p.t));
  }

  let ring = pts.map((p) => pt(p.x, p.z, p.t));
  if (closed && ring.length > 2) {
    const a = ring[0]!;
    const b = ring[ring.length - 1]!;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-6) ring = ring.slice(0, -1);
  }
  if (ring.length < 2) return ring;

  const n = ring.length;
  const segCount = closed ? n : n - 1;
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < segCount; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % n]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    segLens.push(len);
    total += len;
  }
  if (total < s * 0.5) {
    return closed && ring.length >= 3 ? ring : ring;
  }

  const steps = Math.max(closed ? 3 : 1, Math.round(total / s));
  const exactStep = total / steps;
  const out: Pt[] = [pt(ring[0]!.x, ring[0]!.z, ring[0]!.t)];

  let target = exactStep;
  let si = 0;
  let acc = 0;
  for (let k = 1; k < steps; k++) {
    while (si < segCount && acc + segLens[si]! < target - 1e-12) {
      acc += segLens[si]!;
      si++;
    }
    if (si >= segCount) break;
    const a = ring[si]!;
    const b = ring[(si + 1) % n]!;
    const local = target - acc;
    const len = segLens[si]! || 1;
    const u = Math.max(0, Math.min(1, local / len));
    out.push(
      pt(
        a.x + (b.x - a.x) * u,
        a.z + (b.z - a.z) * u,
        lerpT(a, b, u)
      )
    );
    target += exactStep;
  }

  if (!closed) {
    const last = ring[ring.length - 1]!;
    const prev = out[out.length - 1]!;
    if (Math.hypot(last.x - prev.x, last.z - prev.z) > 1e-5) {
      out.push(pt(last.x, last.z, last.t));
    }
  }

  if (closed && out.length < 3) {
    return resampleByArcLength(pts, s * 0.5, closed);
  }
  return out;
}

export function ensureWallRateRim(pts: readonly Pt[], closed = true): Pt[] {
  if (pts.length < (closed ? 3 : 2)) {
    return pts.map((p) => pt(p.x, p.z, p.t));
  }
  return resampleByArcLength(pts, RIM_SAMPLE_STEP, closed);
}

export function maxRimEdgeLength(pts: readonly Pt[], closed = true): number {
  if (pts.length < 2) return 0;
  let max = 0;
  const n = pts.length;
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    max = Math.max(max, Math.hypot(b.x - a.x, b.z - a.z));
  }
  return max;
}

export function signedArea(outline: readonly Pt[]): number {
  let a = 0;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    a += p.x * q.z - q.x * p.z;
  }
  return a * 0.5;
}

export function ensureCcw(outline: readonly Pt[]): Pt[] {
  const ring = outline.map((p) => pt(p.x, p.z, p.t));
  if (ring.length < 3) return ring;
  if (signedArea(ring) < 0) ring.reverse();
  return ring;
}

export function outlineHasArea(outline: readonly Pt[]): boolean {
  return Math.abs(signedArea(outline)) > 1e-6;
}

export function dedupeRing(pts: readonly Pt[]): Pt[] {
  const out: Pt[] = [];
  for (const p of pts) {
    const prev = out[out.length - 1];
    if (prev && Math.hypot(p.x - prev.x, p.z - prev.z) < 1e-5) continue;
    out.push(pt(p.x, p.z, p.t));
  }
  if (out.length >= 3) {
    const a = out[0]!;
    const b = out[out.length - 1]!;
    if (Math.hypot(a.x - b.x, a.z - b.z) < 1e-5) out.pop();
  }
  return out;
}

export function pointInPoly(x: number, z: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    const hit =
      pi.z > z !== pj.z > z &&
      x < ((pj.x - pi.x) * (z - pi.z)) / (pj.z - pi.z + 1e-12) + pi.x;
    if (hit) inside = !inside;
  }
  return inside;
}
