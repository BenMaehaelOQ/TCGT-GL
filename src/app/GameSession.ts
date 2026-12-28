import { lockHudLabel } from '../actor/BodyLock';
import type { PlayerController } from '../actor/PlayerController';
import {
  frameBudgetEnabled,
  markSimPhase,
} from './frameBudget';
import { FighterLoader } from '../boot/FighterLoader';
import { CameraOcclusionSystem } from '../camera/CameraOcclusionSystem';
import { MODEL_LOS_HEIGHT } from '../camera/cameraOcclusionQuery';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { applyOverheadFade } from '../world/overheadFade';
import { DamageService } from '../combat/DamageService';
import { MeleeSystem } from '../combat/MeleeSystem';
import { PlayerCastController } from '../combat/PlayerCastController';
import {
  BINDINGS,
  LOOK_PITCH_SPEED,
  LOOK_YAW_SPEED,
  loadBindingsFromCookie,
} from '../input/bindings';
import type { InputMap } from '../input/InputMap';
import {
  createEnemyCombatant,
  createPlayerCombatant,
  type Combatant,
} from '../match/Combatant';
import { CombatLoop } from '../match/CombatLoop';
import { MatchEpoch } from '../match/MatchEpoch';
import { MatchState } from '../match/MatchState';
import type { FighterSlug } from '../model/fighterRegistry';
import type { CharacterRig } from '../model/CharacterRig';
import { DungeonSession } from '../world/DungeonSession';
import { seedFromUrl } from '../world/rng';
import type { AppScene } from './scene';
import {
  bindSystemsToDungeon,
  createMatchSystems,
  type MatchSystems,
} from './createMatchSystems';
import { MatchLifecycle } from './MatchLifecycle';
import { softResetMatch, type SoftResetDeps } from './MatchReset';
import { MatchRival } from './MatchRival';
import { MatchUiBundle } from './MatchUiBundle';
import {
  onCharSelectChange,
  onCharSelectConfirm,
  type MatchEnterHost,
} from './matchEnter';
import { attachSessionChrome } from './sessionChrome';

export interface GameSessionOpts {
  app: AppScene;
  canvas: HTMLCanvasElement;
  input: InputMap;
  chase: ThirdPersonCamera;
  overlayEl: HTMLElement | null;
  statusEl: HTMLElement;
  hudHost: HTMLElement;
  appRoot: HTMLElement;
}

/**
 * Thin session shell: wire + frame (ARCH-008).
 * Reset → MatchReset; rival/loadout → MatchRival; chrome → sessionChrome.
 */
export class GameSession {
  readonly app: AppScene;
  readonly canvas: HTMLCanvasElement;
  readonly input: InputMap;
  readonly chase: ThirdPersonCamera;
  readonly dungeon: DungeonSession;

  private readonly sys: MatchSystems;
  private readonly ui: MatchUiBundle;
  private readonly life: MatchLifecycle;
  private readonly matchEpoch = new MatchEpoch();
  private readonly melee = new MeleeSystem();
  private readonly fighters: FighterLoader;
  private readonly match: MatchState;
  private readonly playerPool: Combatant;
  private readonly enemyPool: Combatant;
  private readonly damage: DamageService;
  private readonly casts: PlayerCastController;
  private readonly combat: CombatLoop;
  private readonly rival: MatchRival;
  private readonly cameraOcclusion = new CameraOcclusionSystem();
  private readonly tableBootReady: () => boolean;

  constructor(opts: GameSessionOpts) {
    this.app = opts.app;
    this.canvas = opts.canvas;
    this.input = opts.input;
    this.chase = opts.chase;
    loadBindingsFromCookie();

    this.dungeon = new DungeonSession(
      opts.app.scene,
      seedFromUrl(),
      opts.app
    );
    this.sys = createMatchSystems(opts.app.scene, this.dungeon.map);
    this.ui = new MatchUiBundle({
      statusEl: opts.statusEl,
      hudHost: opts.hudHost,
      appRoot: opts.appRoot,
      overlayEl: opts.overlayEl,
      initialMapSeed: String(this.dungeon.seed),
      combatLog: this.sys.combatLog,
    });
    this.ui.setDungeon(this.dungeon.map);

    this.playerPool = createPlayerCombatant();
    this.enemyPool = createEnemyCombatant();
    this.match = new MatchState({
      onRoundStart: () => this.softReset(),
      onMatchEnd: () => this.input.clearStuck(),
    });
    this.damage = new DamageService({
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      statuses: this.sys.statuses,
      isInvulnerable: (t) =>
        t === 'player' ? (this.player?.iFrames ?? false) : false,
      onDefeated: (t) => {
        if (t === 'player') this.match.onPlayerHpZero();
        else this.match.onEnemyHpZero();
      },
      onHpApplied: (target, result) => {
        // Outcomes → head popouts only (never action terminal)
        if (result.applied > 0.05) {
          this.ui.combatPopouts.spawn({
            side: target,
            kind: 'damage',
            amount: result.applied,
          });
        } else if (result.mitigated > 0.05) {
          this.ui.combatPopouts.spawn({
            side: target,
            kind: 'ward',
            amount: result.mitigated,
            iconId: 'ward',
          });
        }
      },
      // Discrete player tags shatter in-progress ward (burn soft-chips live bank only).
      onPlayerTagged: () => {
        if (!this.sys.wardChannel.isChanneling) return false;
        return this.sys.wardChannel.cancel(this.playerPool, false);
      },
    });

    this.fighters = new FighterLoader({
      scene: opts.app.scene,
      input: opts.input,
      camera: opts.chase,
      getDungeon: () => this.dungeon.map,
      getEntered: () => this.life.entered,
      onStatus: (msg) => this.ui.feedback.setStatus(msg),
      onToast: (msg) => this.ui.feedback.toast(msg),
    });

    this.rival = new MatchRival({
      scene: opts.app.scene,
      sys: this.sys,
      charSelect: this.ui.charSelect,
      feedback: this.ui.feedback,
      chase: this.chase,
      damage: this.damage,
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      getPlayer: () => this.player,
      getRig: () => this.rig,
      getDungeonMap: () => this.dungeon.map,
    });

    this.cameraOcclusion.bindArena(this.dungeon.arenaRoot);
    this.dungeon.onChange((d) => {
      this.cameraOcclusion.bindArena(this.dungeon.arenaRoot);
      bindSystemsToDungeon(this.sys, d, {
        miniMap: this.ui.miniMap,
        enemy: this.rival.getEnemy(),
        player: this.player,
      });
    });

    // tableBoot assigned after life; casts need isTableReady closure
    let tableBootIsReady = () => false;
    this.tableBootReady = () => tableBootIsReady();

    this.casts = new PlayerCastController({
      getPlayer: () => this.player,
      getEnemy: () => this.rival.getEnemy(),
      getPaused: () => this.life.paused,
      getMenuOpen: () => this.ui.pauseMenu.isOpen,
      isTableReady: () => this.tableBootReady(),
      match: this.match,
      matchEpoch: this.matchEpoch,
      hand: this.sys.hand,
      rituals: this.sys.rituals,
      enemyRituals: this.sys.enemyRituals,
      abilities: this.sys.abilities,
      summons: this.sys.summons,
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      gear: this.sys.gear,
      statuses: this.sys.statuses,
      damage: this.damage,
      chase: this.chase,
      feedback: this.ui.feedback,
      onFoeBodyLock: (req) => {
        this.rival.ensureEnemy().applyBodyLock(req);
      },
      onPingEnemyMap: (sec) => this.life.pingEnemyMap(sec),
      isWardChanneling: () => this.sys.wardChannel.isChanneling,
      combatLog: this.sys.combatLog,
      onManaSpent: (side, amount) => {
        if (amount > 0.05) {
          this.ui.combatPopouts.spawn({
            side,
            kind: 'mana',
            amount,
          });
        }
      },
    });

    this.life = new MatchLifecycle({
      input: this.input,
      match: this.match,
      feedback: this.ui.feedback,
      matchChrome: this.ui.matchChrome,
      charSelect: this.ui.charSelect,
      pauseMenu: this.ui.pauseMenu,
      abilities: this.sys.abilities,
      casts: this.casts,
      canvas: this.canvas,
      overlayEl: opts.overlayEl,
      isTableReady: () => this.tableBootReady(),
      softReset: () => this.softReset(),
      gearName: () => {
        const m = this.sys.gear.equipMap;
        const names = Object.values(m)
          .map((id) => (id ? this.sys.gear.findById(id)?.name : null))
          .filter(Boolean);
        return names.length ? names.join(' · ') : 'no gear';
      },
      rivalGearName: () => {
        const m = this.sys.rivalGear.equipMap;
        const names = Object.values(m)
          .map((id) => (id ? this.sys.rivalGear.findById(id)?.name : null))
          .filter(Boolean);
        return names.length ? names.join(' · ') : 'no gear';
      },
    });

    this.combat = new CombatLoop({
      getPlayer: () => this.player,
      getRig: () => this.rig,
      getEnemy: () => this.rival.getEnemy(),
      ensureEnemy: () => {
        this.rival.ensureEnemy();
      },
      getEntered: () => this.life.entered,
      getPaused: () => this.life.paused,
      match: this.match,
      hand: this.sys.hand,
      rituals: this.sys.rituals,
      enemyRituals: this.sys.enemyRituals,
      abilities: this.sys.abilities,
      rivalAbilities: this.sys.rivalAbilities,
      fieldWorld: this.sys.fieldWorld,
      casts: this.casts,
      summons: this.sys.summons,
      statuses: this.sys.statuses,
      damage: this.damage,
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      wardChannel: this.sys.wardChannel,
      enemyWardChannel: this.sys.enemyWardChannel,
      wardShield: this.sys.wardShield,
      melee: this.melee,
      chase: this.chase,
      feedback: this.ui.feedback,
      pingEnemyMap: (s) => this.life.pingEnemyMap(s),
      minionRuntime: this.sys.minionRuntime,
      combatLog: this.sys.combatLog,
    });

    const chrome = attachSessionChrome({
      ui: this.ui,
      sys: this.sys,
      life: this.life,
      rival: this.rival,
      dungeon: this.dungeon,
      match: this.match,
      casts: this.casts,
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      damage: this.damage,
      softReset: () => this.softReset(),
      rebuildDungeon: (seed) => this.rebuildDungeon(seed),
      loadFighter: (slug, o) => this.loadFighter(slug, o),
      tryMelee: () => this.tryMelee(),
    });
    tableBootIsReady = () => chrome.tableBoot.isReady();

    this.wireCharSelect();
  }

  get feedback() {
    return this.ui.feedback;
  }

  get player(): PlayerController | null {
    return this.fighters.getPlayer();
  }

  get rig(): CharacterRig | null {
    return this.fighters.getRig();
  }

  get currentSlug(): FighterSlug {
    return this.fighters.getSlug();
  }

  get matchState(): MatchState {
    return this.match;
  }

  get pools(): { player: Combatant; enemy: Combatant } {
    return { player: this.playerPool, enemy: this.enemyPool };
  }

  get enemy() {
    return this.rival.getEnemy();
  }

  frame(dt: number): void {
    const budget = frameBudgetEnabled();
    let tMark = 0;
    const mark = (name: string) => {
      if (!budget) return;
      const now = performance.now();
      markSimPhase(name, now - tMark);
      tMark = now;
    };

    this.ui.feedback.update(dt);

    if (this.life.entered && !this.life.paused) {
      let yawRate = 0;
      let pitchRate = 0;
      if (this.input.isDown(BINDINGS.lookLeft)) yawRate -= LOOK_YAW_SPEED;
      if (this.input.isDown(BINDINGS.lookRight)) yawRate += LOOK_YAW_SPEED;
      if (this.input.isDown(BINDINGS.lookUp)) pitchRate -= LOOK_PITCH_SPEED;
      if (this.input.isDown(BINDINGS.lookDown)) pitchRate += LOOK_PITCH_SPEED;
      this.chase.applyTurnInput(yawRate, pitchRate, dt);
    }

    // CombatLoop records pre/bodies/field/combat/pools/present when ?perf=1
    const { hasPlayer } = this.combat.update(dt);
    if (budget) tMark = performance.now();

    this.ui.combatPopouts.setAnchors(
      this.app.camera,
      this.player?.position ?? null,
      this.rival.getEnemy()?.position ?? null
    );
    this.ui.combatPopouts.update(dt);
    mark('popouts');

    if (hasPlayer && this.player) {
      this.cameraOcclusion.tick(
        this.app.camera.position,
        this.player.position,
        this.dungeon.map,
        dt
      );
      const headY = this.player.position.y + MODEL_LOS_HEIGHT;
      applyOverheadFade(this.dungeon.arenaRoot, headY);
    }
    mark('occl');

    const enemy = this.rival.getEnemy();
    if (this.life.entered && hasPlayer && this.player) {
      this.ui.hudPresenter.present({
        player: this.player,
        enemy,
        playerPool: this.playerPool,
        enemyPool: this.enemyPool,
        match: this.match,
        hand: this.sys.hand,
        rituals: this.sys.rituals,
        abilities: this.sys.abilities,
        summons: this.sys.summons,
        statuses: this.sys.statuses,
        gear: this.sys.gear,
        rivalGear: this.sys.rivalGear,
        charSelect: this.ui.charSelect,
        dungeon: this.dungeon.map,
        currentSlug: this.currentSlug,
        paused: this.life.paused,
        enemyLockLabel: enemy
          ? lockHudLabel(enemy.fighterBody.bodyLock)
          : null,
        enemyMapRevealT: this.life.enemyMapRevealT,
        wasAbilityChanneling: this.life.wasAbilityChanneling,
        feedback: this.ui.feedback,
        dt,
        setEnemyMapRevealT: (t) => {
          this.life.enemyMapRevealT = t;
        },
        setWasAbilityChanneling: (v) => {
          this.life.wasAbilityChanneling = v;
        },
        pingEnemyMap: (s) => this.life.pingEnemyMap(s),
        wardChanneling: this.sys.wardChannel.isChanneling,
        combatLog: this.sys.combatLog,
      });
    }
    mark('hud');
  }

  softReset(): void {
    softResetMatch(this.softResetDeps());
  }

  rebuildDungeon(nextSeed?: number): void {
    this.dungeon.rebuild(nextSeed);
    this.match.forceNewMatch();
    this.ui.feedback.setStatus(
      `seed ${this.dungeon.seed} · match reset`
    );
  }

  tryMelee(): void {
    this.melee.trySwing({
      player: this.player,
      enemy: this.rival.getEnemy(),
      rituals: this.sys.rituals,
      enemyRituals: this.sys.enemyRituals,
      summons: this.sys.summons,
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      match: this.match,
      chase: this.chase,
      feedback: this.ui.feedback,
      damage: this.damage,
      wardChannel: this.sys.wardChannel,
      combatLog: this.sys.combatLog,
    });
  }

  private softResetDeps(): SoftResetDeps {
    return {
      matchEpoch: this.matchEpoch,
      sys: this.sys,
      melee: this.melee,
      life: this.life,
      playerPool: this.playerPool,
      enemyPool: this.enemyPool,
      casts: this.casts,
      getEnemy: () => this.rival.getEnemy(),
      getPlayer: () => this.player,
      syncGearVisuals: () => this.rival.syncGearVisuals(),
      resetWardBreakEdge: () => this.combat.resetWardBreakEdge(),
      placeFighters: () => {
        this.rival.ensureEnemy();
        this.fighters.softResetPositions((d) => {
          this.rival.getEnemy()!.place(d);
        });
      },
    };
  }

  private enterHost(): MatchEnterHost {
    return {
      getEntered: () => this.life.entered,
      isTableReady: () => this.tableBootReady(),
      isEnteringMatch: () => this.life.enteringMatch,
      setEnteringMatch: (v) => {
        this.life.enteringMatch = v;
      },
      applyPreMatchLoadout: (s) => this.rival.applyPreMatchLoadout(s),
      getDungeonSeed: () => this.dungeon.seed,
      rebuildDungeon: (seed) => this.rebuildDungeon(seed),
      ensureEnemy: () => {
        this.rival.ensureEnemy();
      },
      applyRivalFromSelect: () => this.rival.applyRivalFromSelect(),
      loadFighter: (slug, o) => this.loadFighter(slug, o),
      playerReady: () => !!this.player && !!this.rig?.isLoaded,
      setBootNote: (n) => this.ui.charSelect.setBootNote(n),
      toast: (msg) => this.ui.feedback.toast(msg),
      dismissOverlay: () => this.life.dismissOverlay(),
      getCurrentFighterSlug: () => this.fighters.getSlug(),
      prefetchOnChange: (slug) => {
        void this.loadFighter(slug, { idleOnly: true });
      },
    };
  }

  private wireCharSelect(): void {
    this.ui.charSelect.setOnChange((s) => {
      onCharSelectChange(this.enterHost(), s);
    });
    this.ui.charSelect.setOnConfirm((s) => {
      onCharSelectConfirm(this.enterHost(), s);
    });
  }

  private async loadFighter(
    slug: FighterSlug,
    opts: { idleOnly?: boolean } = {}
  ): Promise<boolean> {
    const ok = await this.fighters.ensure(
      slug,
      opts.idleOnly ? 'idle' : 'full'
    );
    if (ok) this.rival.syncGearVisuals();
    return ok;
  }
}
