/** ARCH-016: ability façade lives under src/ability/. ARCH-018: FieldWorld bind. */
import * as THREE from 'three';
import type { SummonSystem } from '../summon/SummonSystem';
import type { DungeonMap } from '../world/dungeonTypes';
import {
  getClassDef,
  isCatalogLoaded,
  type MageClass,
} from './AbilityCatalog';
import { AbilityLoadout } from './AbilityLoadout';
import { AbilityRuntime } from './AbilityRuntime';
import type {
  AbilityCallbacks,
  AbilityGearMods,
  AbilitySlot,
} from './abilityTypes';
import type { FieldOwner } from '../field/fieldOwner';
import type { FieldWorld } from '../field/FieldWorld';
import { FieldZoneSystem } from '../field/FieldZoneSystem';
import { FireballSystem } from '../field/FireballSystem';
import { GraveSystem } from '../field/GraveSystem';
import {
  applyReaction as applyReactionCore,
  applyReactions as applyReactionsCore,
} from '../field/interplay/apply';
import { INTERPLAY } from '../field/interplay/balance';
import { detectStrike, detectZonePairs } from '../field/interplay/detect';
import {
  risenToSnap,
  voidToSnap,
  zoneToSnap,
} from '../field/interplay/fieldSnap';
import type { InterplayVfx } from '../field/interplay/interplayVfx';
import {
  makeApplyHost,
  type CasterSlice,
} from '../field/interplay/applyHost';
import type {
  FieldSnap,
  Reaction,
  StrikeEvent,
  ZoneSnap,
} from '../field/interplay/types';
import {
  blackHoleWantsFromZones,
  suctionWantsFromZones,
} from '../field/interplay/voidProximity';
import { RaincloudSystem } from '../field/RaincloudSystem';
import { VoidPortalSystem } from '../field/VoidPortalSystem';
import {
  channelManaCost,
  channelSeconds,
  resolveSpellPropUrl,
  type SpellDef,
  type SpellSystemId,
} from './spellTypes';
import { derailCarryZone } from '../field/fieldZoneQueries';
import {
  clearPunchyBus,
  ensureVfxBus,
  tickPunchyBus,
} from '../field/vfx/PunchyVfx';

// Re-export catalog + public types (stable import path)
export type {
  MageClass,
  ClassDef,
  ClassAbilitiesFile,
} from './AbilityCatalog';
export {
  loadClassAbilities,
  hasClassData,
  getClassDef,
  allClasses,
  isCatalogLoaded,
} from './AbilityCatalog';
export type {
  AbilityCallbacks,
  AbilityGearMods,
  AbilitySlot,
} from './abilityTypes';
export type { SpellDef, SpellCastMode, SpellSystemId } from './spellTypes';

/**
 * Loadout/channel + mana gate + data-driven cast dispatch.
 * Cross-owner detect/apply: FieldWorld (ARCH-018). Solo: local tickInterplay.
 */
export class ClassAbilitySystem {
  private readonly rt = new AbilityRuntime();
  private readonly slots = new AbilityLoadout();
  private readonly zones: FieldZoneSystem;
  private readonly fireballs: FireballSystem;
  private readonly cloud: RaincloudSystem;
  private readonly grave: GraveSystem;
  private readonly voidPortal: VoidPortalSystem;
  /** ARCH-018: world orchestrator (null = solo local interplay). */
  private world: FieldWorld | null = null;
  private _fieldOwner: FieldOwner = 'player';
  get fieldOwner(): FieldOwner { return this._fieldOwner; }
  private interplayVfx: InterplayVfx | null = null;
  private contVfxT = 0;

  constructor() {
    this.zones = new FieldZoneSystem(this.rt);
    this.fireballs = new FireballSystem(this.rt, this.zones);
    this.cloud = new RaincloudSystem(this.rt);
    this.grave = new GraveSystem(this.rt, this.zones);
    this.voidPortal = new VoidPortalSystem(this.rt);
    // Solo defaults — rewired in bindFieldWorld
    this.voidPortal.wire(this.zones);
    this.cloud.wire(this.zones, this.grave, (strike) => {
      this.handleStrike(strike);
    });
  }

  /**
   * ARCH-018: register with FieldWorld. Kills partner/skipLocal/foreign wires.
   */
  bindFieldWorld(world: FieldWorld, owner: FieldOwner): void {
    this.world = world;
    this._fieldOwner = owner;
    this.zones.setOwner(owner);
    this.interplayVfx = world.vfxBus;
    this.voidPortal.wire(
      this.zones,
      () => world.peerZoneSnaps(this),
      (id) => world.sealWaterRim(id),
      (x, z, r) => world.consumeGravesNear(x, z, r)
    );
    this.grave.wireWorldZones(() => world.peerZoneSnaps(this));
    this.fireballs.wireWorldWalls(() => world.peerPoolWalls(this));
  }

  get voidSystem(): VoidPortalSystem {
    return this.voidPortal;
  }

  get graveSystem(): GraveSystem {
    return this.grave;
  }

  get callbacks(): AbilityCallbacks | null {
    return this.rt.cbs;
  }

  get zoneList() {
    return this.zones.list;
  }

  getZoneById(id: number) {
    return this.zones.getZone(id);
  }

  getRisenById(id: number) {
    return this.grave.risenList.find((r) => r.id === id) ?? null;
  }

  exportZoneSnaps() {
    return this.zones.list.map(zoneToSnap);
  }

  sealWaterRim(id: number): boolean {
    return this.zones.sealWaterRim(id);
  }

  consumeGravesNear(x: number, z: number, radius: number): void {
    this.grave.consumeStonesNear(x, z, radius);
  }

  /** FieldWorld composite apply host slice. */
  worldSlice(): CasterSlice {
    return {
      zones: this.zones,
      grave: this.grave,
      voidPortal: this.voidPortal,
      rt: this.rt,
      cbs: () => this.rt.cbs,
    };
  }

  noteStrikeNearVoid(sx: number, sz: number): void {
    const v = this.voidPortal.snapshot;
    if (!v) return;
    const d = Math.hypot(sx - v.cx, sz - v.cz);
    if (d <= v.portalRadius * INTERPLAY.dischargeNearMult) {
      this.voidPortal.markElectricNear();
    }
  }

  buildFieldSnap(): FieldSnap | null {
    if (!this.rt.cbs) return null;
    const ep = this.rt.cbs.foePos();
    const v = this.voidPortal.snapshot;
    return {
      zones: this.exportZoneSnaps(),
      risen: this.grave.risenList.map(risenToSnap),
      voidShaft: v ? voidToSnap(v) : null,
      foeX: ep.x,
      foeZ: ep.z,
      foeY: ep.y,
      foeHpFrac: this.rt.cbs.foeHpFraction?.() ?? 1,
      foeCursed: this.rt.cbs.foeHasCurse?.() ?? false,
      foeBurnDps: this.rt.cbs.foeBurnDps?.() ?? 0,
      foeFirePatchDps: this.zones.firePatchDpsAt(ep.x, ep.z),
    };
  }

  private handleStrike(strike: StrikeEvent): void {
    if (!this.rt.cbs) return;
    // FieldWorld is the sole strike owner when bound (match always binds).
    if (this.world) {
      this.world.handleStrike(this, strike);
      return;
    }
    // Unbound unit tests only — same detect/apply core, single caster snap
    const snap = this.buildFieldSnap();
    if (!snap) return;
    this.noteStrikeNearVoid(strike.x, strike.z);
    this.applyReactions(detectStrike(snap, strike));
  }

  /** Warm ability props (water basin etc.) so first cast isn't a hitch. */
  preloadProps(): void {
    // electric raincloud is procedural storm cloud — no GLB prop
    for (const id of ['water', 'death', 'air'] as const) {
      const url = resolveSpellPropUrl(getClassDef(id).spell);
      if (url) void this.rt.loadPropNormalized(url);
    }
  }

  get root(): THREE.Group {
    return this.rt.root;
  }

  get loadout(): readonly [MageClass, MageClass] {
    return this.slots.loadout;
  }

  get activeClass(): MageClass {
    return this.slots.activeClass;
  }

  cooldown(slot: AbilitySlot = 0): number {
    return this.slots.cooldown(slot);
  }

  get isChanneling(): boolean {
    return this.slots.isChanneling;
  }

  get channelingSlot(): AbilitySlot | null {
    return this.slots.channelingSlot;
  }

  get channelFraction(): number {
    return this.slots.channelFraction;
  }

  setDungeon(d: DungeonMap | null): void {
    this.rt.setDungeon(d);
  }

  setCallbacks(cbs: AbilityCallbacks): void {
    this.rt.setCallbacks(cbs);
  }

  setSummons(s: SummonSystem): void {
    this.rt.setSummons(s);
  }

  setGearMods(mods: AbilityGearMods): void {
    this.rt.setGearMods(mods);
  }

  setLoadout(slot: AbilitySlot, cls: MageClass): void {
    this.slots.setLoadout(slot, cls);
  }

  select(cls: MageClass): void {
    this.slots.select(cls);
  }

  clear(): void {
    this.slots.clear();
    this.zones.clear();
    this.fireballs.clear();
    this.cloud.clear();
    this.grave.clear();
    this.voidPortal.clear();
    clearPunchyBus();
  }

  cancelChannel(): void {
    this.slots.clearChannel();
  }

  private trySpendMana(cost: number): boolean {
    if (!this.rt.cbs) return false;
    if (!this.rt.cbs.trySpendCasterMana(cost)) {
      this.rt.cbs.toast('Not enough mana');
      return false;
    }
    return true;
  }

  private systemBusy(system: SpellSystemId): string | null {
    const reasons: Partial<Record<SpellSystemId, () => string | null>> = {
      grave: () => (this.grave.busy ? 'Grave already active' : null),
      raincloud: () =>
        this.cloud.hasCloud ? 'Raincloud already active' : null,
      void_portal: () => this.voidPortal.busyReason,
    };
    return reasons[system]?.() ?? null;
  }

  private spawnSystem(
    spell: SpellDef,
    def: ReturnType<typeof getClassDef>,
    target: THREE.Vector3,
    frac: number
  ): boolean {
    switch (spell.system) {
      case 'water_pool':
        return this.zones.spawnWaterPool(def, target, frac);
      case 'tornado':
        return this.zones.spawnTornado(def, target, frac);
      case 'fireball':
        return this.fireballs.spawn(def, target, frac);
      case 'raincloud':
        return this.cloud.spawn(def, target, frac);
      case 'grave':
        return this.grave.spawn(def, target, frac);
      case 'void_portal':
        return this.voidPortal.spawn(def, target);
      default: {
        const _x: never = spell;
        void _x;
        return false;
      }
    }
  }

  begin(
    slot: AbilitySlot,
    cbs: AbilityCallbacks,
    aim?: THREE.Vector3
  ): boolean {
    if (!this.slots.canBegin(slot)) return false;
    if (!isCatalogLoaded()) {
      cbs.toast('Class data not loaded');
      return false;
    }
    this.rt.setCallbacks(cbs);
    const cls = this.slots.classAt(slot);
    const def = getClassDef(cls);
    const spell = def.spell;
    const minCost = channelManaCost(
      def.cost,
      spell.cast === 'instant' ? 1 : 0,
      spell.cast
    );
    if (cbs.casterMana() + 1e-6 < minCost) {
      cbs.toast('Not enough mana');
      return false;
    }
    const busy = this.systemBusy(spell.system);
    if (busy) {
      if (spell.cast === 'instant') cbs.toast(busy);
      return false;
    }

    if (spell.cast === 'instant') {
      const cost = channelManaCost(def.cost, 1, 'instant');
      if (!this.trySpendMana(cost)) return false;
      // Prefer explicit aim → cast reticle → never silent enemy snap for plant skills
      const target = (
        aim ??
        cbs.castAim?.() ??
        cbs.foePos()
      ).clone();
      const ok = this.spawnSystem(spell, def, target, 1);
      if (ok) {
        this.slots.setCooldown(slot, def.cooldown);
      } else {
        this.rt.cbs?.onGrantCasterMana(cost);
      }
      return ok;
    }

    const max = channelSeconds(spell) || 2;
    this.slots.startChannel(slot, cls, max, {
      autoRelease: false,
      holdAtMax: spell.cast === 'hold_charge',
    });
    return true;
  }

  release(target: THREE.Vector3): boolean {
    const ch = this.slots.channel;
    if (!ch || !this.rt.cbs) return false;
    const { slot, cls, t, max } = ch;
    const frac = Math.min(1, t / max);
    const def = getClassDef(cls);
    const spell = def.spell;

    if (spell.cast === 'instant') {
      this.slots.clearChannel();
      return false;
    }

    const busy = this.systemBusy(spell.system);
    if (busy) {
      this.slots.clearChannel();
      this.slots.setCooldown(slot, Math.min(def.cooldown, 1.5));
      this.rt.cbs.toast(busy);
      return false;
    }

    const cost = channelManaCost(def.cost, frac, spell.cast);
    if (!this.trySpendMana(cost)) return false;

    this.slots.clearChannel();

    const ok = this.spawnSystem(spell, def, target, frac);
    if (!ok) {
      this.rt.cbs.onGrantCasterMana(cost);
      return false;
    }

    this.slots.setCooldown(slot, def.cooldown);
    return true;
  }

  releaseSlot(slot: AbilitySlot, target: THREE.Vector3): boolean {
    if (this.slots.channelingSlot !== slot) return false;
    return this.release(target);
  }

  update(dt: number): void {
    this.slots.tickCooldowns(dt);
    if (this.slots.tickChannel(dt) === 'auto_ready') {
      if (!this.rt.cbs) {
        this.slots.clearChannel();
      } else {
        const aim =
          this.rt.cbs.castAim?.() ?? this.rt.cbs.foePos();
        this.release(aim);
      }
    }
    ensureVfxBus(this.rt.root);

    // Crow fuse: world death snaps (all owners) or solo local-only
    const deathSnaps = this.world
      ? this.world.allDeathSnaps()
      : this.exportZoneSnaps().filter((z) => z.kind === 'death');
    this.zones.setWorldDeathSnaps(deathSnaps);

    this.zones.tick(dt);
    this.fireballs.tick(dt);
    this.cloud.tick(dt);
    this.grave.tick(dt);
    this.voidPortal.tick(dt);
    this.zones.tickCrowStorm(dt);
    tickPunchyBus(dt);
    // Match: FieldWorld.tick owns detect/apply + continuous void for all casters.
    // Unbound tests only: single-caster detect + continuous void.
    if (!this.world) {
      this.tickInterplayUnbound();
    }
    this.tickDerailCarry();
    this.tickContinuousVfx(dt);
  }

  /**
   * ARCH-004: sole continuous suction / BH arm from zone geometry.
   * Cross passes merged zones; solo passes local snap zones.
   */
  refreshContinuousVoidFromZones(zones: readonly ZoneSnap[]): void {
    const v = this.voidPortal.snapshot;
    if (!v) {
      this.voidPortal.refreshSuction(false);
      this.zones.syncSuctionFeedAir(null);
      return;
    }
    const geom = { cx: v.cx, cz: v.cz, radius: v.portalRadius };
    this.voidPortal.refreshSuction(suctionWantsFromZones(zones, geom));
    // Feeder tag only while pullMode is suction
    const armed = this.voidPortal.snapshot?.pullMode === 'suction';
    this.zones.syncSuctionFeedAir(armed ? geom : null);
    // Once armed, death is gone — only try to arm while not already BH
    if (!v.blackHole) {
      this.voidPortal.refreshBlackHole(blackHoleWantsFromZones(zones, geom));
    }
  }

  private tickContinuousVfx(dt: number): void {
    if (!this.interplayVfx || !this.rt.cbs) return;
    this.contVfxT -= dt;
    if (this.contVfxT > 0) return;
    this.contVfxT = 0.4;
    const v = this.voidPortal.snapshot;
    if (!v) return;
    if (v.locked && v.waterfall) {
      this.interplayVfx.pulse(
        'waterfall_loop',
        { x: v.cx, y: 0, z: v.cz, radius: v.portalRadius },
        0.55
      );
    }
    if (this.voidPortal.isBlackbodyCharged) {
      this.interplayVfx.pulse(
        'blackbody',
        { x: v.cx, y: 0, z: v.cz, radius: v.portalRadius * 0.95 },
        0.55
      );
    }
  }

  /** Unit tests without FieldWorld — not used in match. */
  private tickInterplayUnbound(): void {
    const snap = this.buildFieldSnap();
    if (!snap) return;
    this.applyReactions(detectZonePairs(snap));
    this.refreshContinuousVoidFromZones(snap.zones);
  }

  private hostOrNull() {
    if (!this.rt.cbs) return null;
    return makeApplyHost({
      zones: this.zones,
      grave: this.grave,
      voidPortal: this.voidPortal,
      rt: this.rt,
      cbs: this.rt.cbs,
    });
  }

  applyReaction(r: Reaction): boolean {
    const host = this.hostOrNull();
    if (!host) return false;
    return applyReactionCore(host, r);
  }

  applyReactions(reactions: Reaction[]): void {
    const host = this.hostOrNull();
    if (!host) return;
    applyReactionsCore(host, reactions, (r) => {
      this.interplayVfx?.pulseReaction(r, (id) => {
        const z = this.zones.getZone(id);
        if (z)
          return {
            x: z.pos.x,
            y: z.pos.y,
            z: z.pos.z,
            radius: z.radius,
          };
        const risen = this.grave.risenList.find((x) => x.id === id);
        if (risen)
          return {
            x: risen.pos.x,
            y: risen.pos.y,
            z: risen.pos.z,
            radius: 0.8,
          };
        return null;
      });
    });
  }

  private tickDerailCarry(): void {
    if (!this.rt.cbs) return;
    const ep = this.rt.cbs.foePos();
    const z = derailCarryZone(this.zones.list, ep);
    if (!z) return;
    const dx = z.pos.x - ep.x;
    const dz = z.pos.z - ep.z;
    const d = Math.hypot(dx, dz);
    if (d > 0.15) {
      this.rt.cbs.onKnockFoe?.(dx / d, dz / d, 9);
    }
  }

  getZoneSnapshot() {
    return this.zones.getZoneSnapshot();
  }

  getPoolWalls() {
    return this.zones.getPoolWalls();
  }

  playerSlowMult(pos: THREE.Vector3): number {
    return this.zones.playerSlowMult(pos);
  }

  airLift(pos: THREE.Vector3, bodySide: FieldOwner = 'player'): number | null {
    return this.zones.airLift(pos, bodySide);
  }

  airPull(
    pos: THREE.Vector3,
    bodySide: FieldOwner = 'player'
  ): { x: number; z: number } | null {
    return this.zones.airPull(pos, bodySide);
  }

  tryAirFling(
    pos: THREE.Vector3,
    bodySide: FieldOwner = 'player'
  ): { strength: number } | null {
    return this.zones.tryAirFling(pos, bodySide);
  }

  smokeVisibility(viewer: THREE.Vector3, subject: THREE.Vector3): number {
    return this.zones.smokeVisibility(viewer, subject);
  }

  isInsideSmoke(pos: THREE.Vector3): boolean {
    return this.zones.isInsideSmoke(pos);
  }
}
