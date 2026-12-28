import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

const draco = new DRACOLoader();
// Served from public/draco (gltf wasm + wrapper). Auto wasm/js by browser capability;
// setDecoderConfig is deprecated (removed r194).
draco.setDecoderPath('/draco/');
draco.preload();

const loader = new GLTFLoader();
loader.setDRACOLoader(draco);

const cache = new Map<string, Promise<GLTF>>();

export function loadGltf(url: string): Promise<GLTF> {
  let pending = cache.get(url);
  if (!pending) {
    pending = loader.loadAsync(url).catch((err) => {
      cache.delete(url);
      throw err;
    });
    cache.set(url, pending);
  }
  return pending;
}

export function clearGltfCache(): void {
  cache.clear();
}

export function disposeLoaders(): void {
  draco.dispose();
  cache.clear();
}

export type { GLTF };
