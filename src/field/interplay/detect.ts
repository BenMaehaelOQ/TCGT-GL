import { INTERPLAY } from './balance';
import type {
  FieldSnap,
  Reaction,
  StrikeEvent,
  ZoneSnap,
} from './types';
import { airNearVoid, deathNearVoid, fireNearVoid } from './voidProximity';

function dist2(ax: number, az: number, bx: number, bz: number): number {
  const dx = ax - bx;
  const dz = az - bz;
  return dx * dx + dz * dz;
}

function overlaps(
  a: ZoneSnap,
  b: ZoneSnap,
  slack = INTERPLAY.zoneOverlapSlack
): boolean {
  const r = a.radius + b.radius + slack;
  return dist2(a.x, a.z, b.x, b.z) <= r * r;
}

function inRadius(x: number, z: number, zone: ZoneSnap, slack = 0): boolean {
  const r = zone.radius + slack;
  return dist2(x, z, zone.x, zone.z) <= r * r;
}

/** Zone∩zone one-shots / tags. */
export function detectZonePairs(snap: FieldSnap): Reaction[] {
  const out: Reaction[] = [];
  const { zones } = snap;
  const waters = zones.filter((z) => z.kind === 'water');
  const fires = zones.filter((z) => z.kind === 'fire');
  const airs = zones.filter((z) => z.kind === 'air');
  const deaths = zones.filter((z) => z.kind === 'death');

  for (const w of waters) {
    for (const f of fires) {
      if (overlaps(w, f)) {
        out.push({ kind: 'boil_pool', waterId: w.id, fireId: f.id });
      }
    }
    for (const a of airs) {
      if (overlaps(w, a)) {
        out.push({ kind: 'waterspout', waterId: w.id, airId: a.id });
      }
    }
    for (const d of deaths) {
      if (overlaps(w, d)) {
        out.push({ kind: 'bog', waterId: w.id, deathId: d.id });
      }
    }
  }

  for (const f of fires) {
    for (const a of airs) {
      if (overlaps(f, a)) {
        out.push({ kind: 'smoke_dome', fireId: f.id, airId: a.id });
      }
    }
    // Fire + Death → smolder grave (immediate; phoenix on risen death)
    for (const d of deaths) {
      if (overlaps(f, d)) {
        out.push({ kind: 'smolder_grave', fireId: f.id, deathId: d.id });
      }
    }
  }

  for (const a of airs) {
    for (const d of deaths) {
      if (overlaps(a, d)) {
        out.push({ kind: 'crow_storm', airId: a.id, deathId: d.id });
      }
    }
  }

  const voids =
    snap.voidShafts ??
    (snap.voidShaft?.active ? [snap.voidShaft] : []);
  for (const vs of voids) {
    if (!vs.active) continue;
    const vGeom = { cx: vs.cx, cz: vs.cz, radius: vs.radius };
    // Air+Void → classic suction gate (catch mult, soft pull)
    for (const a of airs) {
      if (airNearVoid(a, vGeom)) {
        out.push({ kind: 'suction_gate', airId: a.id, voidActive: true });
      }
    }
    // Death+Void → black hole (miasma near shaft)
    for (const d of deaths) {
      if (deathNearVoid(d, vGeom)) {
        out.push({ kind: 'black_hole', deathId: d.id, voidActive: true });
      }
    }
    // Fire + Void → blackbody charge (setup VFX; drain while locked)
    for (const f of fires) {
      if (fireNearVoid(f, vGeom)) {
        out.push({ kind: 'blackbody_charge', fireId: f.id });
      }
    }
  }

  return out;
}

/** Lightning impact at skill-shot aim. */
export function detectStrike(
  snap: FieldSnap,
  strike: StrikeEvent
): Reaction[] {
  const out: Reaction[] = [];
  const waters = snap.zones.filter((z) => z.kind === 'water');
  const fires = snap.zones.filter((z) => z.kind === 'fire');
  const airs = snap.zones.filter((z) => z.kind === 'air');

  for (const w of waters) {
    if (inRadius(strike.x, strike.z, w, strike.radius * 0.25)) {
      out.push({
        kind: 'chain_splash',
        waterId: w.id,
        ox: w.x,
        oz: w.z,
        radius: w.radius * INTERPLAY.chainSplashRadiusMult,
        strikeX: strike.x,
        strikeY: strike.y,
        strikeZ: strike.z,
      });
    }
  }

  for (const f of fires) {
    const lim = f.radius + strike.radius * 0.5 + INTERPLAY.detonateSlack;
    if (dist2(strike.x, strike.z, f.x, f.z) <= lim * lim) {
      out.push({
        kind: 'detonate_patch',
        fireId: f.id,
        strikeX: strike.x,
        strikeZ: strike.z,
      });
    }
  }

  for (const a of airs) {
    if (inRadius(strike.x, strike.z, a, strike.radius * 0.35)) {
      const carry =
        dist2(snap.foeX, snap.foeZ, a.x, a.z) <= a.radius * a.radius;
      out.push({ kind: 'storm_derail', airId: a.id, carry });
    }
  }

  // Electric+Death: one volume pulse if bolt hits risen OR death miasma
  {
    const lim = strike.radius + 2.4;
    let hit = false;
    for (const r of snap.risen) {
      if (dist2(strike.x, strike.z, r.x, r.z) <= lim * lim) {
        hit = true;
        break;
      }
    }
    if (!hit) {
      for (const z of snap.zones) {
        if (z.kind !== 'death') continue;
        const r = z.radius + strike.radius * 0.5;
        if (dist2(strike.x, strike.z, z.x, z.z) <= r * r) {
          hit = true;
          break;
        }
      }
    }
    if (hit) {
      out.push({
        kind: 'shocked_dead',
        stun: strike.stun * 0.5,
        x: strike.x,
        z: strike.z,
        radius: lim,
      });
    }
  }

  return out;
}

export function detectPhoenix(
  x: number,
  z: number,
  phoenixUsed: boolean,
  wasBurning: boolean,
  zones: ZoneSnap[]
): Reaction | null {
  if (phoenixUsed) return null;
  const onFire = zones.some((zn) => {
    if (zn.kind !== 'fire' && zn.kind !== 'ash') return false;
    const lim = zn.radius + 1.0;
    return dist2(x, z, zn.x, zn.z) <= lim * lim;
  });
  if (!onFire && !wasBurning) return null;
  return { kind: 'phoenix_fail', risenId: -1, x, z };
}

export function detectVoidCatch(snap: FieldSnap): Reaction[] {
  const v = snap.voidShaft;
  if (!v?.active || !v.locked) return [];
  // Death+Void: curse warrant + ≤15% HP
  if (snap.foeCursed && snap.foeHpFrac <= INTERPLAY.executeHpFrac) {
    return [{ kind: 'cursed_execute' }];
  }
  return [];
}

export function detectVoidEnd(
  electricNear: boolean,
  cx: number,
  cz: number,
  wasLocked: boolean
): Reaction[] {
  if (!wasLocked || !electricNear) return [];
  return [{ kind: 'discharge_exit', x: cx, z: cz }];
}

export function findHostWater(
  zones: ZoneSnap[],
  cx: number,
  cz: number
): ZoneSnap | null {
  let best: ZoneSnap | null = null;
  for (const z of zones) {
    if (z.kind !== 'water') continue;
    if (dist2(cx, cz, z.x, z.z) <= z.radius * z.radius) {
      if (!best || z.radius > best.radius) best = z;
    }
  }
  return best;
}
