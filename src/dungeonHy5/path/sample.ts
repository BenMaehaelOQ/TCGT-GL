/** Sample corridor ribbon floor Y at plan point. */
import type { CorridorPath } from './types';

export function corridorFloorYAt(
  path: CorridorPath,
  x: number,
  z: number,
  hwSlack = 1.0,
  freeRunOnly = false,
  inflateM = 0
): number | null {
  const st = path.stations;
  if (st.length < 2) return null;
  const hw = path.hw * hwSlack + inflateM;
  if (hw <= 1e-9) return null;
  const g0 = path.gradeT0;
  const g1 = path.gradeT1;
  let bestD = Infinity;
  let bestY = 0;
  for (let i = 0; i < st.length - 1; i++) {
    const a = st[i]!;
    const b = st[i + 1]!;
    if (freeRunOnly) {
      const sm = (a.s + b.s) * 0.5;
      if (sm + 1e-9 < g0 || sm - 1e-9 > g1) continue;
    }
    const dx = b.c.x - a.c.x;
    const dz = b.c.z - a.c.z;
    const L2 = dx * dx + dz * dz || 1e-12;
    let t = ((x - a.c.x) * dx + (z - a.c.z) * dz) / L2;
    t = Math.max(0, Math.min(1, t));
    const px = a.c.x + dx * t;
    const pz = a.c.z + dz * t;
    const d = Math.hypot(x - px, z - pz);
    if (d <= hw && d < bestD) {
      bestD = d;
      bestY = a.y + (b.y - a.y) * t;
    }
  }
  return bestD < Infinity ? bestY : null;
}
