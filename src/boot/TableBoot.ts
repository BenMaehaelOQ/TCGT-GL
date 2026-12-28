import type { GearItem } from '../combat/GearLoadout';
import { loadDemoDeck, type SummonDef } from '../data/deck';
import { loadClassAbilities } from '../ability/ClassAbilitySystem';
import { loadFighterCatalog } from '../model/fighterRegistry';
import {
  loadSummonModelsManifest,
  missingDemoModels,
} from '../summon/summonManifest';
import type { MageClass } from '../ability/ClassAbilitySystem';

export interface TableBootHost {
  setStatus: (msg: string) => void;
  setBootNote: (note: string) => void;
  setReady: (ready: boolean) => void;
  getLoadout: () => {
    qClass: MageClass;
    eClass: MageClass;
    model: string;
  };
  applyLoadout: (q: MageClass, e: MageClass) => void;
  ensureEnemy: () => void;
  loadGear: () => Promise<readonly GearItem[]>;
  applyGearCatalog: (items: readonly GearItem[]) => void;
  clearGearCatalog: () => void;
  setHandPool: (deck: SummonDef[]) => void;
  /** Prefetch playable after table unlock (idle suite). */
  prefetchFighter: (modelSlug: string) => void;
  /** Soft timeout for hung fetches (ms). Default 6000. */
  fetchTimeoutMs?: number;
  /** Absolute max before force-unlock (ms). Default 8000. */
  watchdogMs?: number;
}

/**
 * Data boot for the char-select table: manifests, classes, gear, deck.
 * Fail-open seal unlock — never leave "Gathering…" forever.
 * Once unlocked (watchdog or normal), further host mutations are skipped
 * so gear/hand cannot race in after the player has entered.
 */
export class TableBoot {
  private ready = false;
  private readonly fetchTimeoutMs: number;
  private readonly watchdogMs: number;
  private readonly host: TableBootHost;

  constructor(host: TableBootHost) {
    this.host = host;
    this.fetchTimeoutMs = host.fetchTimeoutMs ?? 6000;
    this.watchdogMs = host.watchdogMs ?? 8000;
  }

  isReady(): boolean {
    return this.ready;
  }

  async run(): Promise<{ deck: SummonDef[] }> {
    let deck: SummonDef[] = [];
    const steps = [
      'Loading models…',
      'Loading class abilities…',
      'Loading gear…',
      'Loading demo deck…',
      'Spawning rival…',
    ];
    const setBoot = (i: number, note?: string) => {
      if (this.ready) return;
      const label = note ?? steps[i] ?? 'Loading…';
      this.host.setStatus(label);
      this.host.setBootNote(
        `${label} · ${Math.min(100, Math.round(((i + 1) / steps.length) * 100))}%`
      );
    };

    const watchdog = window.setTimeout(() => {
      if (!this.ready) {
        console.error('[boot] watchdog — forcing table unlock');
        this.unlock('Watchdog unlock · Space to enter');
      }
    }, this.watchdogMs);

    try {
      setBoot(0);
      try {
        await withTimeout(
          Promise.all([loadSummonModelsManifest(), loadFighterCatalog()]),
          this.fetchTimeoutMs,
          'modelCatalogs'
        );
      } catch (e) {
        console.warn('model catalogs failed (summons/fighters may be bare)', e);
        if (!this.ready) this.host.setBootNote('Model data missing · continuing');
      }
      if (this.ready) return { deck };

      setBoot(1);
      try {
        await withTimeout(
          loadClassAbilities(),
          this.fetchTimeoutMs,
          'classAbilities'
        );
      } catch (e) {
        console.error('class abilities failed', e);
        if (!this.ready) {
          this.host.setBootNote('Class data missing · chips use fallbacks');
        }
      }
      // Never re-lock after unlock (watchdog may have fired during class fetch)
      if (this.ready) return { deck };

      setBoot(2);
      try {
        const items = await withTimeout(
          this.host.loadGear(),
          this.fetchTimeoutMs,
          'gear'
        );
        if (!this.ready) this.host.applyGearCatalog(items);
      } catch (gearErr) {
        console.warn('gear load failed — continuing bare', gearErr);
        if (!this.ready) this.host.clearGearCatalog();
      }
      if (this.ready) return { deck };

      setBoot(3);
      try {
        deck = await withTimeout(
          loadDemoDeck(),
          this.fetchTimeoutMs,
          'demoDeck'
        );
      } catch (deckErr) {
        console.warn('deck load failed — empty hand pool', deckErr);
        deck = [];
      }
      // Always apply deck once loaded — even after watchdog unlock so hand /
      // rival AI are not left empty when setHandPool was skipped earlier.
      this.host.setHandPool(deck);
      if (this.ready) return { deck };

      const gap = missingDemoModels();
      if (gap.length) {
        console.warn('[boot] demo summon meshes missing:', gap.join(', '));
        this.host.setBootNote(
          `Summon mesh gap · ${gap.join(', ')} · rituals may refund`
        );
      }

      setBoot(4);
      this.unlock(
        `Ready · Space to enter · ${deck.length} summons · table set`
      );

      const pick = this.host.getLoadout().model;
      this.host.prefetchFighter(pick);
    } catch (err) {
      console.error(err);
      if (!this.ready) this.unlock(`Degraded ready · ${String(err)}`);
    } finally {
      window.clearTimeout(watchdog);
      if (!this.ready) this.unlock('Ready · Space to enter');
    }

    return { deck };
  }

  private unlock(note: string): void {
    if (this.ready) return; // idempotent — never re-lock or double-paint
    try {
      const lo = this.host.getLoadout();
      this.host.applyLoadout(lo.qClass, lo.eClass);
    } catch (e) {
      console.warn('loadout apply failed', e);
    }
    try {
      this.host.ensureEnemy();
    } catch (e) {
      console.warn('enemy spawn failed', e);
    }
    this.ready = true;
    try {
      this.host.setReady(true);
      this.host.setBootNote(note);
    } catch (e) {
      console.error('char select unlock paint failed', e);
      this.host.setBootNote(note);
    }
    this.host.setStatus(note);
  }
}

/** Reject if a boot fetch never settles. */
export function withTimeout<T>(
  p: Promise<T>,
  ms: number,
  label: string
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    p.then(
      (v) => {
        window.clearTimeout(t);
        resolve(v);
      },
      (e) => {
        window.clearTimeout(t);
        reject(e);
      }
    );
  });
}
