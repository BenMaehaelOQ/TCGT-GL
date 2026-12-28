import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  LIGHT_READABILITY,
  applyReadabilityClamps,
} from './applyMapPaletteScene';
import { getMapPalette } from './mapPalette';

describe('applyReadabilityClamps', () => {
  it('enforces minimum light intensities on dark packs', () => {
    for (const id of [
      'abyss_tide',
      'obsidian_rift',
      'brass_foundry',
      'coral_shoal',
    ] as const) {
      const pal = getMapPalette(id);
      const scene = new THREE.Scene();
      const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0.2);
      const key = new THREE.DirectionalLight(0xffffff, 0.2);
      const fill = new THREE.DirectionalLight(0xffffff, 0.1);
      const rim = new THREE.DirectionalLight(0xffffff, 0.05);
      const r = applyReadabilityClamps(hemi, key, fill, rim, scene, pal);
      expect(r.hemiI).toBeGreaterThanOrEqual(LIGHT_READABILITY.hemiIntensity);
      expect(r.keyI).toBeGreaterThanOrEqual(LIGHT_READABILITY.keyIntensity);
      expect(r.fillI).toBeGreaterThanOrEqual(LIGHT_READABILITY.fillIntensity);
    }
  });

  it('obsidian (ash) gets extra hemi/key so void purple stays readable', () => {
    const pal = getMapPalette('obsidian_rift');
    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 0.2);
    const key = new THREE.DirectionalLight(0xffffff, 0.2);
    const fill = new THREE.DirectionalLight(0xffffff, 0.1);
    const rim = new THREE.DirectionalLight(0xffffff, 0.05);
    const r = applyReadabilityClamps(hemi, key, fill, rim, scene, pal);
    expect(r.hemiI).toBeGreaterThanOrEqual(1.45);
    expect(r.keyI).toBeGreaterThanOrEqual(2.05);
    expect(r.fillI).toBeGreaterThanOrEqual(1.05);
  });
});
