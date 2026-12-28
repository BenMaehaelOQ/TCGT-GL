import type { EnemyController } from '../actor/EnemyController';
import type { PlayerController } from '../actor/PlayerController';
import type { CombatLog } from '../combat/CombatLog';
import type { GearLoadout } from '../combat/GearLoadout';
import type { StatusBag } from '../combat/StatusBag';
import {
  getClassDef,
  type ClassAbilitySystem,
} from '../ability/ClassAbilitySystem';
import type { HandSystem } from '../hand/HandSystem';
import type { Combatant } from '../match/Combatant';
import type { MatchState } from '../match/MatchState';
import {
  fighterLabel,
  type FighterSlug,
} from '../model/fighterRegistry';
import type { RitualSystem } from '../ritual/RitualSystem';
import type { SummonSystem } from '../summon/SummonSystem';
import type { CharSelect } from './CharSelect';
import type { CombatLogPanel } from './CombatLogPanel';
import type { GameHUD } from './GameHUD';
import type { HandPanel } from './HandPanel';
import type { MatchFeedback } from './MatchFeedback';
import type { MiniMap } from './MiniMap';
import type { DungeonMap } from '../world/dungeonTypes';
import { Tile } from '../world/dungeonTypes';
import { isOnFire, isOnRitual, isOnWater, tileAtWorld } from '../world/walkable';
import { FEEL } from '../data/feel';

export interface HudPresentInput {
  player: PlayerController;
  enemy: EnemyController | null;
  playerPool: Combatant;
  enemyPool: Combatant;
  match: MatchState;
  hand: HandSystem;
  rituals: RitualSystem;
  abilities: ClassAbilitySystem;
  summons: SummonSystem;
  statuses: StatusBag;
  gear: GearLoadout;
  rivalGear: GearLoadout;
  charSelect: CharSelect;
  dungeon: DungeonMap;
  currentSlug: FighterSlug;
  paused: boolean;
  /** Compact rival CC label (stun / void) or null. */
  enemyLockLabel: string | null;
  enemyMapRevealT: number;
  wasAbilityChanneling: boolean;
  feedback: MatchFeedback;
  dt: number;
  /** Mutate reveal timer / channel edge for fog. */
  setEnemyMapRevealT: (t: number) => void;
  setWasAbilityChanneling: (v: boolean) => void;
  pingEnemyMap: (seconds?: number) => void;
  wardChanneling?: boolean;
  /** FG input chains (last 8). */
  combatLog?: CombatLog;
}

/**
 * Paints match HUD, minimap, hand rail, and status from live systems.
 */
/** Minimap paint rate (FPS). */
const MINIMAP_HZ = 15;
const MINIMAP_PERIOD = 1 / MINIMAP_HZ;
/** Detail status line (expensive string build). */
const DETAIL_HZ = 10;
const DETAIL_PERIOD = 1 / DETAIL_HZ;

export class MatchHudPresenter {
  private readonly hud: GameHUD;
  private readonly miniMap: MiniMap;
  private readonly handPanel: HandPanel;
  private readonly combatLogPanel: CombatLogPanel | null;
  /** Accumulator for 15 Hz minimap. */
  private miniMapAcc = MINIMAP_PERIOD;
  private detailAcc = DETAIL_PERIOD;
  private lastDetail = '';

  constructor(
    hud: GameHUD,
    miniMap: MiniMap,
    handPanel: HandPanel,
    combatLogPanel: CombatLogPanel | null = null
  ) {
    this.hud = hud;
    this.miniMap = miniMap;
    this.handPanel = handPanel;
    this.combatLogPanel = combatLogPanel;
  }

  present(input: HudPresentInput): void {
    const {
      player,
      enemy,
      playerPool,
      enemyPool,
      match,
      hand,
      rituals,
      abilities,
      summons,
      statuses,
      gear,
      rivalGear,
      charSelect,
      dungeon,
      currentSlug,
      paused,
      enemyLockLabel,
      feedback,
      dt,
    } = input;

    const snap = match.getSnapshot();
    const ritual = rituals.getActive();
    const qDef = getClassDef(abilities.loadout[0]);
    const eDef = getClassDef(abilities.loadout[1]);
    const ch = abilities.channelingSlot;
    const cs = charSelect.getState();

    // Detail string is pure debug chrome — 10 Hz is enough
    this.detailAcc += dt;
    if (this.detailAcc >= DETAIL_PERIOD) {
      this.detailAcc = 0;
      const spd = Math.hypot(player.velocity.x, player.velocity.z).toFixed(1);
      const flags = [
        paused ? 'PAUSED' : null,
        match.phase !== 'playing' ? match.phase : null,
        player.grounded ? 'gnd' : 'air',
        player.sprinting ? 'sprint' : null,
        player.rolling ? 'roll' : null,
        player.crouching ? 'crouch' : null,
        playerPool.wardAbsorb > 0 || input.wardChanneling
          ? `ward${playerPool.wardAbsorb.toFixed(0)}${input.wardChanneling ? '+' : ''}`
          : null,
        player.isCasting ? 'cast' : null,
        ritual ? `ritual${Math.floor(ritual.progress * 100)}%` : null,
        ch != null
          ? `${ch === 0 ? 'Q' : 'E'}:${getClassDef(abilities.loadout[ch]).ability}${(abilities.channelFraction * 100).toFixed(0)}%`
          : `Q:${qDef.id} E:${eDef.id}`,
        abilities.cooldown(0) > 0
          ? `Qcd${abilities.cooldown(0).toFixed(1)}`
          : null,
        abilities.cooldown(1) > 0
          ? `Ecd${abilities.cooldown(1).toFixed(1)}`
          : null,
        enemyLockLabel,
        gear.active ? `gear:${gear.active.id}` : null,
        ...statuses.labels('player').map((s) => `p:${s}`),
        ...statuses.labels('enemy').map((s) => `e:${s}`),
        tileLabel(dungeon, player) || null,
      ]
        .filter(Boolean)
        .join('·');
      const toastBit =
        feedback.toastActive && feedback.toastText
          ? ` · ${feedback.toastText}`
          : '';
      const gearBit = gear.active ? ` · ${gear.active.name}` : '';
      this.lastDetail = `${fighterLabel(currentSlug)} · ${player.activeAnim} · ${spd}u/s · ${flags} · seed ${dungeon.seed}${gearBit}${toastBit}`;
    }

    this.hud.render({
      player: playerPool,
      enemy: enemyPool,
      match: snap,
      playerLabel: `You · ${fighterLabel(cs.model)}`,
      enemyLabel: `Rival · ${fighterLabel(cs.rivalModel)} · Q ${cs.rivalQClass}/E ${cs.rivalEClass}${rivalGear.active ? ` · ${rivalGear.active.name}` : ''}`,
      wardAbsorb: playerPool.wardAbsorb,
      wardMax: FEEL.wardMaxCharges,
      wardChanneling: input.wardChanneling === true,
      summonCount: {
        player: summons.count('player'),
        enemy: summons.count('enemy'),
      },
      loadout: [
        {
          key: 'Q',
          name: qDef.name,
          ability: qDef.ability,
          cooldown: abilities.cooldown(0),
          channeling: ch === 0,
          color: qDef.color,
        },
        {
          key: 'E',
          name: eDef.name,
          ability: eDef.ability,
          cooldown: abilities.cooldown(1),
          channeling: ch === 1,
          color: eDef.color,
        },
      ],
      detail: this.lastDetail,
    });

    // Chart fog
    let enemyMapRevealT = input.enemyMapRevealT;
    let wasAbilityChanneling = input.wasAbilityChanneling;
    if (!paused && match.isLive()) {
      enemyMapRevealT = Math.max(0, enemyMapRevealT - dt);
      if (abilities.isChanneling) {
        enemyMapRevealT = Math.max(enemyMapRevealT, 0.2);
      } else if (wasAbilityChanneling) {
        input.pingEnemyMap();
        enemyMapRevealT = Math.max(enemyMapRevealT, 2.25);
      }
      wasAbilityChanneling = abilities.isChanneling;
    }
    input.setEnemyMapRevealT(enemyMapRevealT);
    input.setWasAbilityChanneling(wasAbilityChanneling);

    // Minimap @ 15 Hz — full HUD still every frame
    this.miniMapAcc += dt;
    if (this.miniMapAcc >= MINIMAP_PERIOD) {
      this.miniMapAcc = 0;
      const summonList = summons.getAll().filter((s) => !s.fizzling);
      const summonReveal = summonList.length > 0;
      const enemyRevealed = enemyMapRevealT > 0 || summonReveal;
      this.miniMap.update({
        player: {
          x: player.position.x,
          z: player.position.z,
          y: player.position.y,
        },
        enemy:
          enemy && enemyRevealed
            ? {
                x: enemy.position.x,
                z: enemy.position.z,
                y: enemy.position.y,
              }
            : null,
        summons: summonList.map((s) => ({
          x: s.position.x,
          z: s.position.z,
          y: s.position.y,
          owner: s.owner,
        })),
        enemyRevealed,
      });
    }

    const pendingSlot = hand.pendingSlot;
    const ritualProg =
      ritual == null
        ? undefined
        : ritual.phase === 'handoff'
          ? 1
          : ritual.progress;
    this.handPanel.render(
      hand.slots.map((s, i) => ({
        card: s.card,
        dimmed: s.card != null && playerPool.mana < s.card.cost,
        channeling: pendingSlot === i && ritual != null,
        ritualProgress: pendingSlot === i ? ritualProg : undefined,
      }))
    );

    feedback.setStatus(
      paused
        ? 'Paused · P resume'
        : snap.phase === 'match_end'
          ? `${snap.winner === 'player' ? 'Victory' : 'Defeat'} · M new match · Shift+R reset`
          : feedback.toastActive && feedback.toastText
            ? feedback.toastText
            : `Q/E cast · F cancel · P pause/menu · ${snap.playerScore}–${snap.enemyScore}`
    );

    if (this.combatLogPanel && input.combatLog) {
      this.combatLogPanel.render(input.combatLog);
    }
  }
}

function tileLabel(dungeon: DungeonMap, player: PlayerController): string {
  if (isOnWater(dungeon, player.position.x, player.position.z)) return 'water';
  if (isOnFire(dungeon, player.position.x, player.position.z)) return 'fire';
  if (isOnRitual(dungeon, player.position.x, player.position.z)) return 'ritual';
  const t = tileAtWorld(dungeon, player.position.x, player.position.z);
  if (t === Tile.Hall) return 'hall';
  if (t === Tile.Room) return 'room';
  if (t === Tile.Stair) return 'stair';
  if (t === Tile.Slope) return 'slope';
  return '';
}
