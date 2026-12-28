/**
 * Interplay apply host — sole module for host construction.
 * - buildApplyHost(slices) — FieldWorld / multi-caster
 * - makeApplyHost(deps) — solo / unit tests
 * - bindStrikeCasterCbs — strike-origin foe override
 */
import * as THREE from 'three';
import type { AbilityCallbacks } from '../../ability/abilityTypes';
import type { AbilityRuntime } from '../../ability/AbilityRuntime';
import type { ActiveZone } from '../../ability/abilityTypes';
import type { FieldZoneSystem } from '../FieldZoneSystem';
import type { GraveSystem } from '../GraveSystem';
import type { VoidPortalSystem } from '../VoidPortalSystem';
import type { InterplayApplyHost, WaterConductor } from './apply';
import { INTERPLAY } from './balance';
import { refreshZoneTtl } from './crossRefresh';

/** One caster's plant systems + live callbacks. */
export interface CasterSlice {
  zones: FieldZoneSystem;
  grave: GraveSystem;
  voidPortal: VoidPortalSystem;
  rt: AbilityRuntime;
  /** Live callbacks (null if caster not ready). */
  cbs: () => AbilityCallbacks | null;
}

/** Solo path deps — stable cbs, not a getter. */
export interface ApplyHostDeps {
  zones: FieldZoneSystem;
  grave: GraveSystem;
  voidPortal: VoidPortalSystem;
  rt: AbilityRuntime;
  cbs: AbilityCallbacks;
}

function findZone(
  slices: CasterSlice[],
  id: number
): { z: ActiveZone; slice: CasterSlice } | null {
  for (const slice of slices) {
    const z = slice.zones.getZone(id);
    if (z) return { z, slice };
  }
  return null;
}

function firstCbs(slices: CasterSlice[]): AbilityCallbacks | null {
  for (const s of slices) {
    const c = s.cbs();
    if (c) return c;
  }
  return null;
}

/**
 * Build apply host over 1..N caster slices.
 * Zone ops route to the owning store; combat ops use first ready cbs
 * (override via bindStrikeCasterCbs for strike-origin foe).
 */
export function buildApplyHost(
  slices: CasterSlice[]
): InterplayApplyHost | null {
  if (!slices.length || !firstCbs(slices)) return null;

  const root =
    slices.find((s) => s.rt.root)?.rt.root ?? new THREE.Group();

  return {
    getZone: (id) => findZone(slices, id)?.z,
    removeZone: (id) => {
      for (const s of slices) {
        const z = s.zones.removeZone(id);
        if (z) return z;
      }
      return null;
    },
    markBoiling: (w, f) => {
      findZone(slices, w)?.slice.zones.markBoiling(w, f);
    },
    markWaterspout: (w, a) => {
      const slice = findZone(slices, w)?.slice ?? findZone(slices, a)?.slice;
      return slice?.zones.markWaterspout(w, a) ?? false;
    },
    spawnBogFrom: (w, death) => {
      const slice =
        findZone(slices, w)?.slice ?? findZone(slices, death)?.slice;
      return slice?.zones.spawnBogFrom(w, death) ?? false;
    },
    spawnSmokeDome: (f, a) => {
      const slice =
        findZone(slices, a)?.slice ?? findZone(slices, f)?.slice;
      slice?.zones.spawnSmokeDome(f, a);
    },
    hasSmokeNearAir: (id) =>
      findZone(slices, id)?.slice.zones.hasSmokeNearAir(id) ?? false,
    refreshSmokeNearAir: (id) => {
      findZone(slices, id)?.slice.zones.refreshSmokeNearAir(id);
    },
    markSmolderGrave: (f, death) => {
      const slice =
        findZone(slices, death)?.slice ?? findZone(slices, f)?.slice;
      if (!slice) return false;
      const ok = slice.zones.markSmolderGrave(f, death);
      if (ok) {
        // Death may live on this or a peer store
        for (const s of slices) {
          if (s.zones.getZone(death)) {
            s.grave.igniteRisenInDeath(death, INTERPLAY.smolderIgniteBurst);
            break;
          }
        }
      }
      return ok;
    },
    beginStormDerail: (id) => {
      findZone(slices, id)?.slice.zones.beginStormDerail(id);
    },
    hasRisen: (id) =>
      slices.some((s) => s.grave.risenList.some((r) => r.id === id)),
    tagShockVolume: (x, z, radius, stun) => {
      let hit = false;
      for (const s of slices) {
        if (s.grave.tagShockVolume(x, z, radius, stun)) hit = true;
      }
      return hit;
    },
    tagShock: (id, stun) => {
      for (const s of slices) s.grave.tagShock(id, stun);
    },
    damageRisenNear: (ox, oz, radius, dmg) => {
      for (const s of slices) {
        for (const risen of s.grave.risenList) {
          const dist = Math.hypot(risen.pos.x - ox, risen.pos.z - oz);
          if (dist <= radius) risen.hp -= dmg;
        }
      }
    },
    damageSummonsNear: (ox, oz, radius, dmg) => {
      for (const s of slices) {
        const res = s.rt.summons?.damageNear(
          new THREE.Vector3(ox, 0, oz),
          radius,
          dmg
        );
        if (res) return res;
      }
      return null;
    },
    listWaterConductors: (ox, oz, radius) => {
      const out: WaterConductor[] = [];
      const seen = new Set<string>();
      for (const s of slices) {
        const cbs = s.cbs();
        if (!cbs) continue;
        const ep = cbs.foePos();
        if (Math.hypot(ep.x - ox, ep.z - oz) <= radius) {
          const key = `foe:${ep.x.toFixed(2)},${ep.z.toFixed(2)}`;
          if (!seen.has(key)) {
            seen.add(key);
            out.push({
              x: ep.x,
              y: ep.y,
              z: ep.z,
              kind: 'foe',
              label: 'foe',
            });
          }
        }
        for (const unit of s.rt.summons?.getAll() ?? []) {
          if (unit.fizzling) continue;
          if (Math.hypot(unit.position.x - ox, unit.position.z - oz) > radius)
            continue;
          const label = unit.card?.name ?? unit.role;
          const key = `sum:${unit.id}:${unit.position.x.toFixed(1)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          out.push({
            x: unit.position.x,
            y: unit.position.y,
            z: unit.position.z,
            kind: unit.source === 'grave' ? 'risen' : 'summon',
            label,
            risenId:
              unit.source === 'grave'
                ? Number(unit.id.replace(/^risen_/, '')) || undefined
                : undefined,
          });
        }
      }
      return out;
    },
    damageSummonAt: (x, z, dmg) => {
      for (const s of slices) {
        if (!s.rt.summons) continue;
        let best: { x: number; z: number; name: string } | null = null;
        let bestD = 0.9;
        for (const unit of s.rt.summons.getAll()) {
          if (unit.fizzling) continue;
          const dist = Math.hypot(unit.position.x - x, unit.position.z - z);
          if (dist < bestD) {
            bestD = dist;
            best = {
              x: unit.position.x,
              z: unit.position.z,
              name: unit.card?.name ?? unit.role,
            };
          }
        }
        if (!best) continue;
        const res = s.rt.summons.damageNear(
          new THREE.Vector3(best.x, 0, best.z),
          0.45,
          dmg
        );
        return res.killed[0] ?? null;
      }
      return null;
    },
    damageRisenId: (id, dmg) => {
      for (const s of slices) {
        const risen = s.grave.risenList.find((x) => x.id === id);
        if (risen) {
          risen.hp -= dmg;
          return;
        }
      }
    },
    onStunFoe: (sec) => {
      firstCbs(slices)?.onFoeBodyLock({ kind: 'stun', duration: sec });
    },
    hasVoid: () => slices.some((s) => s.voidPortal.snapshot != null),
    refreshZoneTtl: (id, minSec) => {
      const found = findZone(slices, id);
      if (found) refreshZoneTtl(found.z, minSec ?? INTERPLAY.crossRefreshSec);
    },
    setSuction: (active) => {
      let edge = false;
      for (const s of slices) {
        if (s.voidPortal.snapshot && s.voidPortal.setSuction(active)) edge = true;
      }
      return edge;
    },
    setBlackHole: (active) => {
      let edge = false;
      for (const s of slices) {
        if (s.voidPortal.snapshot && s.voidPortal.setBlackHole(active))
          edge = true;
      }
      return edge;
    },
    chargeBlackbody: (f) => {
      let edge = false;
      for (const s of slices) {
        if (s.voidPortal.snapshot && s.voidPortal.chargeBlackbody(f)) edge = true;
      }
      return edge;
    },
    foePos: () => firstCbs(slices)!.foePos(),
    onDamageFoeHp: (n) => {
      firstCbs(slices)?.onDamageFoeHp(n);
    },
    onKnockFoe: (dx, dz, sp) => {
      firstCbs(slices)?.onKnockFoe?.(dx, dz, sp);
    },
    onFlingFoe: (dx, dz, s) => {
      firstCbs(slices)?.onFlingFoe?.(dx, dz, s);
    },
    toast: (m) => {
      firstCbs(slices)?.toast(m);
    },
    root,
  };
}

/** Damage/stun for strike-origin caster (chain splash uses that foe). */
export function bindStrikeCasterCbs(
  host: InterplayApplyHost,
  cbs: AbilityCallbacks
): InterplayApplyHost {
  return {
    ...host,
    foePos: () => cbs.foePos(),
    onDamageFoeHp: (n) => cbs.onDamageFoeHp(n),
    onKnockFoe: cbs.onKnockFoe
      ? (dx, dz, sp) => cbs.onKnockFoe!(dx, dz, sp)
      : undefined,
    onFlingFoe: cbs.onFlingFoe
      ? (dx, dz, s) => cbs.onFlingFoe!(dx, dz, s)
      : undefined,
    onStunFoe: (s) => cbs.onFoeBodyLock({ kind: 'stun', duration: s }),
    toast: (m) => cbs.toast(m),
    listWaterConductors: (ox, oz, radius) => {
      const base = host.listWaterConductors(ox, oz, radius);
      const ep = cbs.foePos();
      const withoutFoe = base.filter((c) => c.kind !== 'foe');
      if (Math.hypot(ep.x - ox, ep.z - oz) <= radius) {
        return [
          {
            x: ep.x,
            y: ep.y,
            z: ep.z,
            kind: 'foe' as const,
            label: 'foe',
          },
          ...withoutFoe,
        ];
      }
      return withoutFoe;
    },
  };
}

/** Solo / single-caster convenience — wraps one slice. */
export function makeApplyHost(d: ApplyHostDeps): InterplayApplyHost {
  const host = buildApplyHost([
    {
      zones: d.zones,
      grave: d.grave,
      voidPortal: d.voidPortal,
      rt: d.rt,
      cbs: () => d.cbs,
    },
  ]);
  if (!host) throw new Error('makeApplyHost: missing callbacks');
  return host;
}
