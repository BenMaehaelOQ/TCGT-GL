/**
 * ARCH-008: pause / input / table-boot attach — keeps GameSession construction short.
 */
import type { TableBoot } from '../boot/TableBoot';
import { canBeginWard, canReleaseWard } from '../combat/CastGate';
import type { PlayerCastController } from '../combat/PlayerCastController';
import type { DamageService } from '../combat/DamageService';
import type { SummonDef } from '../data/deck';
import { FEEL } from '../data/feel';
import { GameplayInputRouter } from '../input/GameplayInputRouter';
import type { Combatant } from '../match/Combatant';
import type { MatchState } from '../match/MatchState';
import type { FighterSlug } from '../model/fighterRegistry';
import type { MatchSystems } from './createMatchSystems';
import { createTableBootHost } from './createTableBootHost';
import type { MatchLifecycle } from './MatchLifecycle';
import type { MatchRival } from './MatchRival';
import type { MatchUiBundle } from './MatchUiBundle';
import { TableBoot as TableBootCtor } from '../boot/TableBoot';
import type { DungeonSession } from '../world/DungeonSession';
import { minimapKeysAllowed } from '../input/InputPhase';

export interface SessionChromeDeps {
  ui: MatchUiBundle;
  sys: MatchSystems;
  life: MatchLifecycle;
  rival: MatchRival;
  dungeon: DungeonSession;
  match: MatchState;
  casts: PlayerCastController;
  playerPool: Combatant;
  enemyPool: Combatant;
  damage: DamageService;
  softReset: () => void;
  rebuildDungeon: (seed?: number) => void;
  loadFighter: (
    slug: FighterSlug,
    opts?: { idleOnly?: boolean }
  ) => Promise<boolean>;
  tryMelee: () => void;
}

export interface SessionChrome {
  tableBoot: TableBoot;
  inputRouter: GameplayInputRouter;
}

export function attachSessionChrome(d: SessionChromeDeps): SessionChrome {
  const tableBoot = new TableBootCtor(
    createTableBootHost({
      ui: d.ui,
      sys: d.sys,
      ensureEnemy: () => {
        d.rival.ensureEnemy();
      },
      placeEnemy: () => d.rival.getEnemy()?.place(d.dungeon.map),
      applyDemoDeck: (deck: SummonDef[]) => d.rival.applyDemoDeck(deck),
      loadFighter: (slug, o) => d.loadFighter(slug, o),
    })
  );

  d.ui.setPauseCallbacks({
    onResume: () => d.life.setPaused(false),
    onSoftReset: () => {
      d.softReset();
      d.life.setPaused(false);
      d.ui.feedback.toast('Soft reset');
    },
    onCharSelect: () => d.life.returnToCharSelect(),
  });

  // ARCH-014: MiniMap floor keys only in playing phase
  d.ui.miniMap.setInputAllowed(() =>
    minimapKeysAllowed(d.life.getInputPhase())
  );

  const inputRouter = new GameplayInputRouter({
    getEntered: () => d.life.entered,
    getPaused: () => d.life.paused,
    setPaused: (on) => d.life.setPaused(on),
    getInputPhase: () => d.life.getInputPhase(),
    pauseMenu: d.ui.pauseMenu,
    match: d.match,
    casts: d.casts,
    hand: d.sys.hand,
    feedback: d.ui.feedback,
    playerPool: d.playerPool,
    enemyPool: d.enemyPool,
    damage: d.damage,
    getEnemy: () => d.rival.getEnemy(),
    softReset: () => d.softReset(),
    forceNewMatch: () => d.match.forceNewMatch(),
    rebuildDungeonRandom: () => {
      const next = (Math.random() * 0xffffffff) >>> 0;
      const url = new URL(location.href);
      url.searchParams.set('seed', String(next));
      history.replaceState(null, '', url.toString());
      d.rebuildDungeon(next);
    },
    tryMelee: () => d.tryMelee(),
    tryBeginWard: () => {
      if (!d.match.isLive()) return;
      const gate = d.casts.castGateInput();
      const ok = canBeginWard(gate);
      if (!ok.ok) {
        if (ok.reason) d.ui.feedback.toast(ok.reason);
        return;
      }
      if (!d.sys.wardChannel.begin(d.playerPool)) {
        if (d.playerPool.wardAbsorb >= FEEL.wardMaxCharges - 1e-6) {
          d.ui.feedback.toast('Ward already full');
        }
        return;
      }
      const cur = d.playerPool.wardAbsorb;
      d.ui.feedback.toast(
        cur > 0 ? `Charging ward… (${cur.toFixed(0)})` : 'Channeling ward…'
      );
    },
    tryReleaseWard: () => {
      // Allowed while paused — keyup must never trap hold-R.
      if (!canReleaseWard(d.casts.castGateInput())) return;
      if (!d.sys.wardChannel.isChanneling) return;
      const charges = d.sys.wardChannel.release(d.playerPool);
      if (charges > 0) {
        d.ui.feedback.toast(`Ward ${charges.toFixed(0)}`);
        void import('../audio/wardSfx').then((a) => a.wardCommit());
      }
    },
  });
  inputRouter.attach(window);

  void tableBoot.run().then(({ deck }) => {
    d.rival.applyDemoDeck(deck);
  });

  return { tableBoot, inputRouter };
}
