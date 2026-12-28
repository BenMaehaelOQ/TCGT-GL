/**
 * Patch MeshStandardMaterial so per-instance `instanceOpacity` multiplies alpha.
 * Only for the **ghost** InstancedMesh layer (LOS soft window).
 * Bulk arena walls must stay opaque — never enable this on the main mesh.
 */
import * as THREE from 'three';

export const INSTANCE_OPACITY_ATTR = 'instanceOpacity';

/**
 * Enable transparency path + inject instance opacity into the shader.
 * Safe to call once per material; marks userData so we don't double-patch.
 */
export function enableInstanceOpacity(mat: THREE.MeshStandardMaterial): void {
  if (mat.userData.instanceOpacityPatched) return;
  mat.userData.instanceOpacityPatched = true;
  mat.transparent = true;
  // Ghosted instances must not occlude the player in the depth buffer.
  mat.depthWrite = false;
  mat.opacity = 1;

  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute float instanceOpacity;
varying float vInstanceOpacity;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vInstanceOpacity = instanceOpacity;`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vInstanceOpacity;`
      )
      .replace(
        '#include <dithering_fragment>',
        `gl_FragColor.a *= vInstanceOpacity;
#include <dithering_fragment>`
      );
  };
  mat.customProgramCacheKey = () => 'instanceOpacityV1';
  mat.needsUpdate = true;
}

/** Create Float32 instance opacity buffer filled with 1. */
export function createInstanceOpacityAttribute(count: number): THREE.InstancedBufferAttribute {
  const arr = new Float32Array(count);
  arr.fill(1);
  return new THREE.InstancedBufferAttribute(arr, 1);
}
