/**
 * Shared event-horizon latch + XZ clamp (Air+Void suction + Death+Void BH).
 * Pull curves stay in the fuse steppers; only geometry clamp lives here.
 */

export interface HorizonGeom {
  cx: number;
  cz: number;
  /** World radius of the horizon sphere (XZ). */
  horizon: number;
}

export interface HorizonState {
  /** Latched once body enters horizon until fuse clears. */
  captured: boolean;
}

export interface HorizonStepResult {
  /** Possibly clamped XZ. */
  x: number;
  z: number;
  d: number;
  captured: boolean;
  /** True if place callback should run (escape attempt while latched). */
  placed: boolean;
}

/**
 * Latch on entry; if latched and outside horizon, snap to 0.98 × horizon rim.
 */
export function stepEventHorizon(
  geom: HorizonGeom,
  ep: { x: number; z: number },
  state: HorizonState
): HorizonStepResult {
  let dx = geom.cx - ep.x;
  let dz = geom.cz - ep.z;
  let d = Math.hypot(dx, dz);
  let captured = state.captured;
  let placed = false;
  let x = ep.x;
  let z = ep.z;

  if (d <= geom.horizon) captured = true;

  if (captured && d > geom.horizon && d > 1e-4) {
    const s = (geom.horizon * 0.98) / d;
    x = geom.cx - dx * s;
    z = geom.cz - dz * s;
    placed = true;
    dx = geom.cx - x;
    dz = geom.cz - z;
    d = Math.hypot(dx, dz);
  }

  return { x, z, d, captured, placed };
}
