/**
 * Parallel transport (Bishop) frames for 3D path extrusions.
 *
 * Review #8: classic Frenet–Serret N is undefined on straight runs and can
 * flip with torsion. Bishop frames transport N by the minimal rotation that
 * takes Tᵢ₋₁ → Tᵢ, then re-orthonormalize — no twist on low-curvature slopes.
 *
 * Gravity-aware variant seeds N from world +Y projected onto ⊥T so sheer walls
 * stay roughly upright while following the path.
 */

export type Vec3 = { x: number; y: number; z: number };

/** Orthonormal frame at a path sample: T tangent, N normal, B = T × N. */
export type PathFrame = {
  T: Vec3;
  N: Vec3;
  B: Vec3;
};

const EPS = 1e-10;

export function v3(x: number, y: number, z: number): Vec3 {
  return { x, y, z };
}

export function v3len(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function v3norm(a: Vec3): Vec3 {
  const L = v3len(a) || 1;
  return { x: a.x / L, y: a.y / L, z: a.z / L };
}

export function v3dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function v3cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function v3sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function v3scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function v3add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

/**
 * Minimal rotation taking unit vector a → unit vector b, applied to v.
 * Rodrigues formula for axis a×b when a ≉ −b; special-case 180° flip.
 */
export function rotateAlign(a: Vec3, b: Vec3, v: Vec3): Vec3 {
  const A = v3norm(a);
  const B = v3norm(b);
  const c = v3dot(A, B);
  if (c > 1 - 1e-8) return { ...v };
  if (c < -1 + 1e-8) {
    // 180°: pick any axis ⊥ A
    let axis =
      Math.abs(A.x) < 0.9
        ? v3norm(v3cross(A, v3(1, 0, 0)))
        : v3norm(v3cross(A, v3(0, 1, 0)));
    // v' = 2(axis·v)axis - v  (Householder-style 180 about axis)
    const d = 2 * v3dot(axis, v);
    return {
      x: d * axis.x - v.x,
      y: d * axis.y - v.y,
      z: d * axis.z - v.z,
    };
  }
  const axis = v3norm(v3cross(A, B));
  const s = Math.sqrt(Math.max(0, 1 - c * c));
  // Rodrigues: v cos θ + (k×v) sin θ + k(k·v)(1−cos θ)
  const kxv = v3cross(axis, v);
  const kdv = v3dot(axis, v);
  return {
    x: v.x * c + kxv.x * s + axis.x * kdv * (1 - c),
    y: v.y * c + kxv.y * s + axis.y * kdv * (1 - c),
    z: v.z * c + kxv.z * s + axis.z * kdv * (1 - c),
  };
}

/** Project vector onto plane ⊥ T and normalize (0 if degenerate). */
export function projectPerpToTangent(v: Vec3, T: Vec3): Vec3 | null {
  const t = v3norm(T);
  const p = v3sub(v, v3scale(t, v3dot(v, t)));
  if (v3len(p) < EPS) return null;
  return v3norm(p);
}

/**
 * Bishop / parallel-transport frames along a 3D polyline.
 * @param pts path samples (need ≥2)
 * @param N0 optional seed normal (else arbitrary ⊥ T0)
 */
export function parallelTransportFrames(
  pts: readonly Vec3[],
  N0?: Vec3
): PathFrame[] {
  if (pts.length < 2) return [];
  const tangents: Vec3[] = [];
  for (let i = 0; i < pts.length; i++) {
    if (i === 0) {
      tangents.push(v3norm(v3sub(pts[1]!, pts[0]!)));
    } else if (i === pts.length - 1) {
      tangents.push(v3norm(v3sub(pts[i]!, pts[i - 1]!)));
    } else {
      // Average incoming/outgoing for smoother T
      const a = v3norm(v3sub(pts[i]!, pts[i - 1]!));
      const b = v3norm(v3sub(pts[i + 1]!, pts[i]!));
      const s = v3add(a, b);
      tangents.push(v3len(s) > EPS ? v3norm(s) : a);
    }
  }

  const frames: PathFrame[] = [];
  let T = tangents[0]!;
  let N: Vec3;
  if (N0) {
    const p = projectPerpToTangent(N0, T);
    N = p ?? pickAnyNormal(T);
  } else {
    N = pickAnyNormal(T);
  }
  let B = v3norm(v3cross(T, N));
  // Re-ortho N = B × T so right-handed
  N = v3norm(v3cross(B, T));
  frames.push({ T: { ...T }, N: { ...N }, B: { ...B } });

  for (let i = 1; i < pts.length; i++) {
    const T1 = tangents[i]!;
    N = rotateAlign(T, T1, N);
    const p = projectPerpToTangent(N, T1);
    N = p ?? pickAnyNormal(T1);
    B = v3norm(v3cross(T1, N));
    N = v3norm(v3cross(B, T1));
    T = T1;
    frames.push({ T: { ...T }, N: { ...N }, B: { ...B } });
  }
  return frames;
}

function pickAnyNormal(T: Vec3): Vec3 {
  const up = v3(0, 1, 0);
  const p = projectPerpToTangent(up, T);
  if (p) return p;
  const p2 = projectPerpToTangent(v3(1, 0, 0), T);
  return p2 ?? v3(0, 0, 1);
}

/**
 * Gravity-aware frames: seed N from world +Y on ⊥T, parallel-transport,
 * re-project up when N tips past `reprojectCos` (dot with up).
 *
 * Sheer walls: into-walk side is B (or −B) projected to XZ.
 */
export function gravityAwareFrames(
  pts: readonly Vec3[],
  opts: { reprojectCos?: number } = {}
): PathFrame[] {
  if (pts.length < 2) return [];
  const reprojectCos = opts.reprojectCos ?? 0.25; // re-seed if |N·up| too small
  const up = v3(0, 1, 0);

  // Seed from first tangent
  const T0 = v3norm(v3sub(pts[1]!, pts[0]!));
  const N0 = projectPerpToTangent(up, T0) ?? pickAnyNormal(T0);
  const frames = parallelTransportFrames(pts, N0);

  // Occasional up re-projection with blend to avoid snaps
  for (let i = 0; i < frames.length; i++) {
    const f = frames[i]!;
    const nu = Math.abs(v3dot(f.N, up));
    if (nu < reprojectCos) {
      const nUp = projectPerpToTangent(up, f.T);
      if (nUp) {
        // Blend then re-ortho
        let N = v3norm(v3add(v3scale(f.N, 0.35), v3scale(nUp, 0.65)));
        N = projectPerpToTangent(N, f.T) ?? nUp;
        const B = v3norm(v3cross(f.T, N));
        N = v3norm(v3cross(B, f.T));
        frames[i] = { T: f.T, N, B };
      }
    }
  }
  return frames;
}

/**
 * Horizontal into-walk (XZ) from a frame: side B projected to plan,
 * flipped to match preferred into-walk.
 */
export function intoWalkXZFromFrame(
  frame: PathFrame,
  preferNx: number,
  preferNz: number
): { nx: number; nz: number } {
  let nx = frame.B.x;
  let nz = frame.B.z;
  let L = Math.hypot(nx, nz);
  if (L < 1e-8) {
    // Degenerate: pure vertical T — use plan left of horizontal T
    nx = -frame.T.z;
    nz = frame.T.x;
    L = Math.hypot(nx, nz) || 1;
  }
  nx /= L;
  nz /= L;
  if (nx * preferNx + nz * preferNz < 0) {
    nx = -nx;
    nz = -nz;
  }
  return { nx, nz };
}

/** Min N·up over frames — product bar for upright walls (near 1 = standing). */
export function minFrameUprightness(frames: readonly PathFrame[]): number {
  let m = 1;
  const up = v3(0, 1, 0);
  for (const f of frames) {
    m = Math.min(m, Math.abs(v3dot(f.N, up)));
  }
  return m;
}
