import type { DungeonMap } from '../world/dungeonTypes';
import { sampleFloorHeight } from '../world/walkable';
import {
  chartStatusLine,
  countConnectors,
  labelForStory,
  storyFromHeight,
} from './mapStory';
import { paintDungeonMap, type MapMarker } from './MapPreview';

export interface MiniMapFrame {
  player: { x: number; z: number; y?: number };
  /** When null/undefined, rival stays fogged. */
  enemy?: { x: number; z: number; y?: number } | null;
  summons?: readonly {
    x: number;
    z: number;
    y?: number;
    owner: 'player' | 'enemy';
  }[];
  /** True when rival is currently revealed (for chrome / hint). */
  enemyRevealed?: boolean;
  /** Override player story; else derived from y / dungeon heights. */
  playerStory?: number;
}

/**
 * In-match chart — same paint path as char-select, live pips.
 * Enemy mage only when frame.enemy is provided (fog of war).
 * Multi-story: F1…Fn tabs, follow-you default, pin on click / Alt+1…n.
 */
export class MiniMap {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly statusEl: HTMLElement;
  private readonly floorsEl: HTMLElement;
  private dungeon: DungeonMap | null = null;
  private maxPx = 168;
  /** null focus + follow = track player story. */
  private focusStory: number | null = null;
  private followPlayer = true;
  private lastPlayerStory = 0;
  /** ARCH-014: only handle floor keys when input phase allows (playing). */
  private inputAllowed: () => boolean = () =>
    !this.root.classList.contains('is-hidden');

  setInputAllowed(fn: () => boolean): void {
    this.inputAllowed = fn;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.inputAllowed()) return;
    if (!this.dungeon || (this.dungeon.storyCount ?? 1) <= 1) return;
    if (!e.altKey || e.repeat) return;
    const n = e.code.match(/^Digit([1-9])$/);
    if (!n) return;
    const story = Number(n[1]) - 1;
    if (story < 0 || story >= this.dungeon.storyCount) return;
    e.preventDefault();
    this.pinStory(story);
  };

  constructor(host: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'mini-map is-hidden';
    this.root.setAttribute('aria-label', 'Arena chart');
    this.root.innerHTML = `
      <div class="mini-map-head">
        <span class="mini-map-mark">Chart</span>
        <span class="mini-map-status" data-mm-status>Fogged</span>
      </div>
      <div class="mini-map-floors is-hidden" data-mm-floors role="tablist" aria-label="Floor focus"></div>
      <div class="mini-map-frame">
        <canvas class="mini-map-canvas" data-mm-canvas width="160" height="128"></canvas>
      </div>
      <div class="mini-map-legend" aria-hidden="true">
        <span class="mm-leg mm-leg-you">You</span>
        <span class="mm-leg mm-leg-rival">Rival</span>
        <span class="mm-leg mm-leg-sum">Summon</span>
      </div>
    `;
    host.appendChild(this.root);
    this.canvas = this.root.querySelector('[data-mm-canvas]')!;
    this.statusEl = this.root.querySelector('[data-mm-status]')!;
    this.floorsEl = this.root.querySelector('[data-mm-floors]')!;
    window.addEventListener('keydown', this.onKeyDown);
  }

  setDungeon(d: DungeonMap | null): void {
    this.dungeon = d;
    this.followPlayer = true;
    this.focusStory = null;
    this.rebuildFloorTabs();
    if (d) this.paintTerrainOnly();
  }

  setVisible(v: boolean): void {
    this.root.classList.toggle('is-hidden', !v);
    if (v && this.dungeon) this.paintTerrainOnly();
  }

  /** Resize cap (logical CSS px for longest side of grid). */
  setMaxPx(px: number): void {
    this.maxPx = Math.max(80, px);
  }

  pinStory(story: number): void {
    if (!this.dungeon) return;
    if (story < 0 || story >= this.dungeon.storyCount) return;
    this.followPlayer = false;
    this.focusStory = story;
    this.syncFloorTabChrome();
  }

  /** Reset to follow-you mode. */
  followYou(): void {
    this.followPlayer = true;
    this.focusStory = this.lastPlayerStory;
    this.syncFloorTabChrome();
  }

  update(frame: MiniMapFrame): void {
    if (!this.dungeon) return;

    const storyCount = this.dungeon.storyCount ?? 1;
    const storyRise = this.dungeon.storyRise ?? 1;
    const multi = storyCount > 1;

    const playerStory =
      frame.playerStory ??
      storyFromHeight(
        frame.player.y ??
          sampleY(this.dungeon, frame.player.x, frame.player.z),
        storyRise,
        storyCount
      );
    this.lastPlayerStory = playerStory;

    if (this.followPlayer) {
      this.focusStory = multi ? playerStory : null;
    }

    const markers: MapMarker[] = [];

    for (const s of frame.summons ?? []) {
      const sy = s.y ?? sampleY(this.dungeon, s.x, s.z);
      markers.push({
        x: s.x,
        z: s.z,
        color: s.owner === 'player' ? '#3a9a92' : '#a05048',
        radiusScale: 0.32,
        story: storyFromHeight(sy, storyRise, storyCount),
      });
    }

    markers.push({
      x: frame.player.x,
      z: frame.player.z,
      color: '#5ec8c0',
      radiusScale: 0.58,
      glow: true,
      story: playerStory,
    });

    if (frame.enemy) {
      const ey =
        frame.enemy.y ?? sampleY(this.dungeon, frame.enemy.x, frame.enemy.z);
      markers.push({
        x: frame.enemy.x,
        z: frame.enemy.z,
        color: '#d46a5c',
        radiusScale: 0.58,
        glow: true,
        story: storyFromHeight(ey, storyRise, storyCount),
      });
    }

    paintDungeonMap(this.canvas, this.dungeon, {
      maxPx: this.maxPx,
      markers,
      focusStory: multi ? this.focusStory : null,
      showStoryTint: multi,
      showConnectors: multi,
    });

    const revealed = !!frame.enemy || frame.enemyRevealed;
    const { stairs, drops } = countConnectors(this.dungeon.connectors ?? []);
    this.statusEl.textContent = multi
      ? chartStatusLine({
          storyCount,
          stairCount: stairs,
          dropCount: drops,
          focusStory: this.focusStory,
          playerStory,
          followPlayer: this.followPlayer,
          enemyRevealed: revealed,
        })
      : revealed
        ? 'Contact'
        : 'Fogged';
    this.statusEl.classList.toggle('is-contact', !!revealed);
    this.root.classList.toggle('enemy-revealed', !!revealed);
    this.syncFloorTabChrome(playerStory, frame.enemy, revealed);
  }

  private rebuildFloorTabs(): void {
    const d = this.dungeon;
    this.floorsEl.innerHTML = '';
    if (!d || (d.storyCount ?? 1) <= 1) {
      this.floorsEl.classList.add('is-hidden');
      return;
    }
    this.floorsEl.classList.remove('is-hidden');

    const youBtn = document.createElement('button');
    youBtn.type = 'button';
    youBtn.className = 'mm-floor mm-floor-you';
    youBtn.textContent = 'You';
    youBtn.title = 'Follow your floor';
    youBtn.addEventListener('click', (e) => {
      e.preventDefault();
      this.followYou();
    });
    this.floorsEl.appendChild(youBtn);

    for (let s = 0; s < d.storyCount; s++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mm-floor';
      btn.dataset.story = String(s);
      btn.setAttribute('role', 'tab');
      btn.textContent = labelForStory(s);
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        this.pinStory(s);
      });
      this.floorsEl.appendChild(btn);
    }
    this.syncFloorTabChrome();
  }

  private syncFloorTabChrome(
    playerStory = this.lastPlayerStory,
    enemy?: MiniMapFrame['enemy'],
    enemyRevealed = false
  ): void {
    if (!this.dungeon) return;
    const multi = (this.dungeon.storyCount ?? 1) > 1;
    if (!multi) return;

    const rise = this.dungeon.storyRise ?? 1;
    const sc = this.dungeon.storyCount;
    let enemyStory: number | null = null;
    if (enemyRevealed && enemy) {
      enemyStory = storyFromHeight(
        enemy.y ?? sampleY(this.dungeon, enemy.x, enemy.z),
        rise,
        sc
      );
    }

    this.floorsEl.querySelectorAll('.mm-floor').forEach((el) => {
      const btn = el as HTMLElement;
      if (btn.classList.contains('mm-floor-you')) {
        btn.classList.toggle('is-active', this.followPlayer);
        btn.setAttribute('aria-pressed', this.followPlayer ? 'true' : 'false');
        return;
      }
      const s = Number(btn.dataset.story);
      const active = !this.followPlayer && this.focusStory === s;
      btn.classList.toggle('is-active', active);
      btn.classList.toggle('has-you', s === playerStory);
      btn.classList.toggle('has-rival', enemyStory != null && s === enemyStory);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  private paintTerrainOnly(): void {
    if (!this.dungeon) return;
    const multi = (this.dungeon.storyCount ?? 1) > 1;
    paintDungeonMap(this.canvas, this.dungeon, {
      maxPx: this.maxPx,
      markers: [],
      focusStory: multi ? this.focusStory : null,
      showStoryTint: multi,
      showConnectors: multi,
    });
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    this.root.remove();
  }
}

function sampleY(d: DungeonMap, x: number, z: number): number {
  // Story band only — never mesh plant (HUD must stay free)
  return sampleFloorHeight(d, x, z, { source: 'heightfield' }) ?? 0;
}
