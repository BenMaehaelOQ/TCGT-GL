import type * as THREE from 'three';
import { PlayerController } from '../actor/PlayerController';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import type { InputMap } from '../input/InputMap';
import { CharacterRig } from '../model/CharacterRig';
import { getFighterDef, type FighterSlug } from '../model/fighterRegistry';
import type { DungeonMap } from '../world/dungeonTypes';

export type FighterSuite = 'idle' | 'full';

export interface FighterLoaderHost {
  scene: THREE.Scene;
  input: InputMap;
  camera: ThirdPersonCamera;
  getDungeon: () => DungeonMap;
  getEntered: () => boolean;
  onStatus: (msg: string) => void;
  onToast?: (msg: string) => void;
}

/**
 * Owns playable rig load / suite upgrade / player binding.
 * One job at a time under gen; failed swaps keep the old rig.
 */
export class FighterLoader {
  private rig: CharacterRig | null = null;
  private pending: CharacterRig | null = null;
  private player: PlayerController | null = null;
  private slug: FighterSlug = 'pepe';
  private gen = 0;
  private inFlightSlug: FighterSlug | null = null;
  private inFlightSuite: FighterSuite | null = null;
  private inFlightPromise: Promise<boolean> | null = null;
  private readonly host: FighterLoaderHost;

  constructor(host: FighterLoaderHost) {
    this.host = host;
  }

  getRig(): CharacterRig | null {
    return this.rig;
  }

  getPlayer(): PlayerController | null {
    return this.player;
  }

  getSlug(): FighterSlug {
    return this.slug;
  }

  /**
   * Ensure the active playable is `slug` at the requested suite level.
   * idle → full upgrades in place (no mesh tear).
   */
  async ensure(
    slug: FighterSlug,
    suite: FighterSuite = 'full'
  ): Promise<boolean> {
    if (this.isSatisfied(slug, suite)) return true;

    // Join identical in-flight job
    if (
      this.inFlightPromise &&
      this.inFlightSlug === slug &&
      this.inFlightSuite === suite
    ) {
      return this.inFlightPromise;
    }

    // Full can wait on in-flight idle for same slug, then re-ensure
    if (
      suite === 'full' &&
      this.inFlightPromise &&
      this.inFlightSlug === slug &&
      this.inFlightSuite === 'idle'
    ) {
      const idleOk = await this.inFlightPromise;
      if (!idleOk) return false;
      return this.ensure(slug, 'full');
    }

    if (!getFighterDef(slug)) {
      this.host.onStatus(`Unknown fighter: ${slug}`);
      return false;
    }

    // In-place idle → full
    if (
      suite === 'full' &&
      this.rig?.isLoaded &&
      this.slug === slug &&
      this.player &&
      this.rig.suiteLevel === 'idle'
    ) {
      const def = getFighterDef(slug)!;
      return this.startJob(slug, 'full', (gen) => this.upgradeInPlace(gen, def));
    }

    return this.startJob(slug, suite, (gen) =>
      this.loadFresh(gen, slug, suite === 'idle')
    );
  }

  private isSatisfied(slug: FighterSlug, suite: FighterSuite): boolean {
    if (!this.rig?.isLoaded || this.slug !== slug || !this.player) return false;
    if (suite === 'idle') return true;
    return this.rig.suiteLevel === 'full';
  }

  private startJob(
    slug: FighterSlug,
    suite: FighterSuite,
    workFn: (gen: number) => Promise<boolean>
  ): Promise<boolean> {
    const gen = ++this.gen;
    const work = workFn(gen);
    this.inFlightSlug = slug;
    this.inFlightSuite = suite;
    this.inFlightPromise = work;
    return work.finally(() => {
      if (this.inFlightPromise === work) {
        this.inFlightPromise = null;
        this.inFlightSlug = null;
        this.inFlightSuite = null;
      }
    });
  }

  private async upgradeInPlace(
    gen: number,
    def: NonNullable<ReturnType<typeof getFighterDef>>
  ): Promise<boolean> {
    const rig = this.rig;
    if (!rig) return false;
    this.host.onStatus(`Loading ${def.label} (full)…`);
    try {
      await rig.loadRemainingAnims(def);
      if (gen !== this.gen) return false;
      this.host.onStatus(
        `${def.label} · full loco · seed ${this.host.getDungeon().seed}`
      );
      return true;
    } catch (err) {
      console.error('loco suite upgrade failed', err);
      if (gen !== this.gen) return false;
      return this.loadFresh(gen, this.slug, false);
    }
  }

  /**
   * Hard load into a new CharacterRig. Never disposes the live rig until the
   * new one succeeds.
   */
  private async loadFresh(
    gen: number,
    slug: FighterSlug,
    idleOnly: boolean
  ): Promise<boolean> {
    const def = getFighterDef(slug);
    if (!def) {
      this.host.onStatus(`Unknown fighter: ${slug}`);
      return false;
    }
    this.host.onStatus(
      idleOnly ? `Loading ${def.label}…` : `Loading ${def.label} (full)…`
    );

    if (this.pending) {
      this.disposeRig(this.pending);
      this.pending = null;
    }

    const next = new CharacterRig(def);
    this.pending = next;
    this.host.scene.add(next.root);

    try {
      await next.load(def, { idleOnly });
    } catch (err) {
      console.error(err);
      if (this.pending === next) this.pending = null;
      this.disposeRig(next);
      if (gen === this.gen) {
        this.host.onStatus(`Failed to load ${def.label}: ${String(err)}`);
      }
      return false;
    }

    if (gen !== this.gen) {
      if (this.pending === next) this.pending = null;
      this.disposeRig(next);
      return false;
    }

    this.pending = null;
    if (this.rig && this.rig !== next) this.disposeRig(this.rig);
    this.rig = next;
    this.slug = slug;

    if (!this.player) {
      this.player = new PlayerController(
        next,
        this.host.input,
        this.host.camera,
        { dungeon: this.host.getDungeon() }
      );
      this.softResetPositions();
    } else {
      const keepPos = this.player.position.clone();
      const keepFacing = this.player.facing;
      this.player.setRig(next);
      this.player.setDungeon(this.host.getDungeon());
      if (this.host.getEntered()) {
        this.player.position.copy(keepPos);
        this.player.facing = keepFacing;
        next.root.position.copy(keepPos);
        next.root.rotation.y = keepFacing;
      } else {
        this.softResetPositions();
      }
    }

    next.play('Idle');
    if (!idleOnly) this.host.onToast?.(`Model: ${def.label}`);
    this.host.onStatus(`${def.label} · seed ${this.host.getDungeon().seed}`);
    return true;
  }

  softResetPositions(enemyPlace?: (d: DungeonMap) => void): void {
    const dungeon = this.host.getDungeon();
    if (!this.player) return;
    this.player.respawnAt(dungeon.playerSpawn, dungeon.playerFacing);
    this.host.camera.yaw = dungeon.playerFacing + Math.PI;
    enemyPlace?.(dungeon);
  }

  private disposeRig(r: CharacterRig): void {
    this.host.scene.remove(r.root);
    r.dispose();
  }
}
