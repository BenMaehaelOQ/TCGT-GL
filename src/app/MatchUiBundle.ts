import { CombatLog } from '../combat/CombatLog';
import type { DungeonMap } from '../world/dungeonTypes';
import { CharSelect } from '../ui/CharSelect';
import { CombatLogPanel } from '../ui/CombatLogPanel';
import { CombatPopouts } from '../ui/CombatPopouts';
import { GameHUD } from '../ui/GameHUD';
import { HandPanel } from '../ui/HandPanel';
import { MatchChrome } from '../ui/MatchChrome';
import { MatchFeedback } from '../ui/MatchFeedback';
import { MatchHudPresenter } from '../ui/MatchHudPresenter';
import { MiniMap } from '../ui/MiniMap';
import { PauseMenu } from '../ui/PauseMenu';
import type { PauseMenuCallbacks } from '../ui/PauseMenu';

export interface MatchUiBundleOpts {
  statusEl: HTMLElement;
  hudHost: HTMLElement;
  appRoot: HTMLElement;
  overlayEl: HTMLElement | null;
  initialMapSeed: string;
  /** Shared FG input chain; created if omitted. */
  combatLog?: CombatLog;
}

/**
 * Char-select + in-match chrome (HUD, minimap, hand, pause).
 */
export class MatchUiBundle {
  readonly feedback: MatchFeedback;
  readonly charSelect: CharSelect;
  readonly hud: GameHUD;
  readonly miniMap: MiniMap;
  readonly handPanel: HandPanel;
  readonly combatLog: CombatLog;
  readonly combatLogPanel: CombatLogPanel;
  readonly combatPopouts: CombatPopouts;
  readonly pauseMenu: PauseMenu;
  readonly matchChrome: MatchChrome;
  readonly hudPresenter: MatchHudPresenter;
  readonly overlayEl: HTMLElement | null;

  constructor(opts: MatchUiBundleOpts) {
    this.overlayEl = opts.overlayEl;
    this.feedback = new MatchFeedback(opts.statusEl);
    this.hud = new GameHUD(opts.hudHost);
    this.miniMap = new MiniMap(opts.appRoot);
    this.handPanel = new HandPanel(opts.appRoot, 148);
    this.combatLog = opts.combatLog ?? new CombatLog(8);
    this.combatLogPanel = new CombatLogPanel(opts.appRoot);
    this.combatPopouts = new CombatPopouts(opts.appRoot);
    this.pauseMenu = new PauseMenu(opts.appRoot);
    this.hudPresenter = new MatchHudPresenter(
      this.hud,
      this.miniMap,
      this.handPanel,
      this.combatLogPanel
    );

    this.charSelect = new CharSelect(
      opts.overlayEl ?? document.createElement('div')
    );
    this.charSelect.setMapSeed(opts.initialMapSeed, { silent: true });

    this.matchChrome = new MatchChrome({
      setMatchHudVisible: (v) => this.hud.setVisible(v),
      setMiniMapVisible: (v) => this.miniMap.setVisible(v),
      setHandVisible: (v) => {
        this.handPanel.setVisible(v);
        this.combatLogPanel.setVisible(v);
      },
      onEnterPlay: () => this.miniMap.setDungeon(this.currentDungeon),
    });

    this.overlayEl?.addEventListener('click', (e) => {
      e.preventDefault();
    });
  }

  private currentDungeon: DungeonMap | null = null;

  setDungeon(d: DungeonMap): void {
    this.currentDungeon = d;
    this.miniMap.setDungeon(d);
  }

  setPauseCallbacks(cbs: PauseMenuCallbacks): void {
    this.pauseMenu.setCallbacks(cbs);
  }
}
