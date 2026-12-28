/**
 * Apply MapPalette lighting + skybox/background to the live THREE scene.
 * Readability clamps ensure dark sky packs never crush floor visibility.
 */
import * as THREE from 'three';
import type { AppScene } from '../app/scene';
import type { MapPalette } from './mapPalette';

export interface MapPaletteSceneHandle {
  dispose: () => void;
}

/** Minimums so abyss/obsidian skyboxes don't black out the arena. */
export const LIGHT_READABILITY = {
  hemiIntensity: 1.15,
  keyIntensity: 1.75,
  fillIntensity: 0.85,
  rimIntensity: 0.4,
  /** Lift dark fog toward mid-grey without washing coral. */
  fogFloor: 0x4a5568,
  fogMix: 0.45,
} as const;

let skyTex: THREE.Texture | null = null;
const skyLoader = new THREE.TextureLoader();

function liftFogColor(hex: number): THREE.Color {
  const fog = new THREE.Color(hex);
  const floor = new THREE.Color(LIGHT_READABILITY.fogFloor);
  fog.lerp(floor, LIGHT_READABILITY.fogMix);
  return fog;
}

/**
 * Apply palette lights with readability floors. Returns pure clamped values
 * for tests.
 */
export function applyReadabilityClamps(
  hemi: THREE.HemisphereLight,
  key: THREE.DirectionalLight,
  fill: THREE.DirectionalLight,
  rim: THREE.DirectionalLight,
  scene: THREE.Scene,
  palette: MapPalette
): { hemiI: number; keyI: number; fillI: number } {
  const s = palette.scene;
  const fogCol = liftFogColor(s.fog);
  if (!(scene.fog instanceof THREE.Fog)) {
    scene.fog = new THREE.Fog(fogCol.getHex(), 52, 140);
  } else {
    scene.fog.color.copy(fogCol);
    scene.fog.near = 52;
    scene.fog.far = 140;
  }

  hemi.color.setHex(s.hemiSky);
  // Don't let ground hemi go pure black
  const ground = new THREE.Color(s.hemiGround);
  ground.lerp(new THREE.Color(0x4a4850), 0.35);
  hemi.groundColor.copy(ground);
  hemi.intensity = Math.max(hemi.intensity, LIGHT_READABILITY.hemiIntensity);

  key.color.setHex(s.key);
  key.intensity = Math.max(key.intensity, LIGHT_READABILITY.keyIntensity);
  fill.color.setHex(s.fill);
  fill.intensity = Math.max(fill.intensity, LIGHT_READABILITY.fillIntensity);
  rim.color.setHex(s.rim);
  rim.intensity = Math.max(rim.intensity, LIGHT_READABILITY.rimIntensity);

  // Ash packs (obsidian void purple): stronger lift — dark skybox + purple
  // fog used to crush floor/wall albedos. Lush gets a milder bump.
  if (palette.surfaceBias === 'ash') {
    hemi.intensity = Math.max(hemi.intensity, 1.45);
    key.intensity = Math.max(key.intensity, 2.05);
    fill.intensity = Math.max(fill.intensity, 1.05);
    rim.intensity = Math.max(rim.intensity, 0.55);
    // Softer fog so mid-range shell reads
    if (scene.fog instanceof THREE.Fog) {
      scene.fog.near = Math.min(scene.fog.near, 48);
      scene.fog.far = Math.max(scene.fog.far, 155);
    }
  } else if (palette.surfaceBias === 'lush') {
    hemi.intensity = Math.max(hemi.intensity, 1.25);
    key.intensity = Math.max(key.intensity, 1.85);
  }

  return {
    hemiI: hemi.intensity,
    keyI: key.intensity,
    fillI: fill.intensity,
  };
}

/**
 * Tint fog/lights and set equirect sky (or solid bg fallback).
 */
export function applyMapPaletteToScene(
  app: AppScene,
  palette: MapPalette
): MapPaletteSceneHandle {
  const { scene, hemi, keyLight, fillLight, rimLight } = app;
  const s = palette.scene;

  applyReadabilityClamps(hemi, keyLight, fillLight, rimLight, scene, palette);

  disposeSky(scene);

  const solid = () => {
    // Solid bg also lifted slightly so abrupt sky load isn't a black flash
    const bg = new THREE.Color(s.background);
    bg.lerp(new THREE.Color(0x2a3040), 0.25);
    scene.background = bg;
  };

  const url = palette.skybox;
  if (!url) {
    solid();
    return { dispose: () => disposeSky(scene) };
  }

  solid();
  skyLoader.load(
    url,
    (tex) => {
      tex.mapping = THREE.EquirectangularReflectionMapping;
      tex.colorSpace = THREE.SRGBColorSpace;
      disposeSkyTextureOnly();
      skyTex = tex;
      scene.background = tex;
    },
    undefined,
    () => {
      solid();
    }
  );

  return { dispose: () => disposeSky(scene) };
}

function disposeSkyTextureOnly(): void {
  if (skyTex) {
    skyTex.dispose();
    skyTex = null;
  }
}

function disposeSky(scene: THREE.Scene): void {
  disposeSkyTextureOnly();
  if (scene.background && (scene.background as THREE.Texture).isTexture) {
    scene.background = null;
  }
}
