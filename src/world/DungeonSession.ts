import type * as THREE from 'three';
import type { AppScene } from '../app/scene';
import { buildArenaMesh, disposeArenaMesh } from './shellBuild';
import {
  applyMapPaletteToScene,
  type MapPaletteSceneHandle,
} from './applyMapPaletteScene';
import { generateDungeon } from './DungeonGenerator';
import type { DungeonMap } from './dungeonTypes';
import { paletteForSeed, type MapPalette } from './mapPalette';
import { seedFromUrl } from './rng';

/**
 * Owns live dungeon map + arena mesh + map palette/sky.
 * Fans out rebuilds to bound systems.
 */
export class DungeonSession {
  private dungeon: DungeonMap;
  private meshRoot: THREE.Object3D;
  private palette: MapPalette;
  private paletteHandle: MapPaletteSceneHandle | null = null;
  private readonly listeners: Array<(d: DungeonMap) => void> = [];
  private readonly scene: THREE.Scene;
  private readonly app: AppScene | null;

  /**
   * @param app When provided, applies fog/lights/skybox from palette.
   *            Pass full AppScene from GameSession for visual packs.
   */
  constructor(scene: THREE.Scene, seed: number, app?: AppScene | null) {
    this.scene = scene;
    this.app = app ?? null;
    this.dungeon = generateDungeon(seed);
    this.palette = paletteForSeed(this.dungeon.seed);
    this.meshRoot = buildArenaMesh(this.dungeon, this.palette);
    this.scene.add(this.meshRoot);
    this.applyPalette();
  }

  get map(): DungeonMap {
    return this.dungeon;
  }

  get seed(): number {
    return this.dungeon.seed;
  }

  get mapPalette(): MapPalette {
    return this.palette;
  }

  /** Live arena mesh root (`buildArenaMesh`) for presentation systems. */
  get arenaRoot(): THREE.Object3D {
    return this.meshRoot;
  }

  /** Register a consumer of dungeon changes (rituals, player, minimap, …). */
  onChange(fn: (d: DungeonMap) => void): void {
    this.listeners.push(fn);
  }

  rebuild(nextSeed?: number): void {
    const s = nextSeed ?? seedFromUrl();
    this.scene.remove(this.meshRoot);
    disposeArenaMesh(this.meshRoot);
    this.paletteHandle?.dispose();
    this.paletteHandle = null;
    this.dungeon = generateDungeon(s);
    this.palette = paletteForSeed(this.dungeon.seed);
    this.meshRoot = buildArenaMesh(this.dungeon, this.palette);
    this.scene.add(this.meshRoot);
    this.applyPalette();
    for (const fn of this.listeners) fn(this.dungeon);
  }

  private applyPalette(): void {
    if (!this.app) return;
    this.paletteHandle = applyMapPaletteToScene(this.app, this.palette);
  }
}
