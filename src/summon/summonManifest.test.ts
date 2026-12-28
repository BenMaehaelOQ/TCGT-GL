import { describe, it, expect, beforeEach } from 'vitest';
import {
  getSummonFighterDef,
  hasSummonModel,
  missingDemoModels,
  resolveSummonSlug,
  setSummonManifestForTests,
} from './summonManifest';

const SAMPLE = {
  version: 1,
  aliases: {
    risen: 'zombie',
    undead: 'zombie',
  },
  models: {
    acolyte: {
      glb: '/models/fighters/acolyte/model.glb',
      animFiles: { idle: '/models/fighters/acolyte/anims/idle.glb' },
    },
    imp: {
      glb: '/models/fighters/imp/model.glb',
      animFiles: { idle: '/models/fighters/imp/anims/idle.glb' },
    },
    air_elemental: {
      glb: '/models/fighters/air_elemental/model.glb',
      animFiles: { idle: '/models/fighters/air_elemental/anims/idle.glb' },
    },
    zombie: {
      glb: '/models/fighters/zombie/model.glb',
      animFiles: { idle: '/models/fighters/zombie/anims/idle.glb' },
    },
  },
};

describe('summonManifest (Phase I+)', () => {
  beforeEach(() => {
    setSummonManifestForTests(SAMPLE);
  });

  it('resolves death/field aliases to zombie', () => {
    expect(resolveSummonSlug('zombie')).toBe('zombie');
    expect(resolveSummonSlug('risen')).toBe('zombie');
    expect(resolveSummonSlug('undead')).toBe('zombie');
    expect(resolveSummonSlug('acolyte')).toBe('acolyte');
  });

  it('hasSummonModel follows aliases', () => {
    expect(hasSummonModel('zombie')).toBe(true);
    expect(hasSummonModel('risen')).toBe(true);
    expect(hasSummonModel('imp')).toBe(true);
    expect(hasSummonModel('nope')).toBe(false);
  });

  it('getSummonFighterDef returns zombie model', () => {
    const def = getSummonFighterDef('risen');
    expect(def).not.toBeNull();
    expect(def!.id).toBe('zombie');
    expect(def!.modelUrl).toContain('/zombie/');
  });

  it('missingDemoModels empty when roster models present', () => {
    expect(missingDemoModels()).toEqual([]);
  });

  it('missingDemoModels lists gaps', () => {
    setSummonManifestForTests({
      version: 1,
      models: {
        acolyte: SAMPLE.models.acolyte,
        // imp + air + zombie missing
      },
    });
    expect(missingDemoModels().sort()).toEqual([
      'air_elemental',
      'imp',
      'zombie',
    ]);
  });
});
