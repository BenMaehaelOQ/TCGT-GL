/**
 * Soft X-ray tube on continuous arena shells (hy5 unified mesh).
 *
 * Fragments near the camera→player segment soft-see-through via **opaque
 * dither discard** (screen-door). Material stays opaque — never enters the
 * transparent queue (full-mesh transparent + depthWrite murdered far walls).
 */
import * as THREE from 'three';

/** Residual keep-rate at full tube weight (~80% discarded). */
export const LOS_GHOST_OPACITY = 0.2;
/** Soft tube radius around cam→player LOS (meters). */
export const LOS_GHOST_RADIUS_M = 2.9;
/**
 * Wall shells use a slightly wider tube so close-cam grazes still ghost
 * (cam clipped into parapet / freeRim). Floors stay on the base radius.
 */
export const LOS_GHOST_WALL_RADIUS_M = 3.6;

export type LosShellRole = 'wall' | 'floor';

export type LosShellGhostHandle = {
  mat: THREE.Material;
  uCam: THREE.IUniform<THREE.Vector3>;
  uPlayer: THREE.IUniform<THREE.Vector3>;
  uEnabled: THREE.IUniform<number>;
  uGhostOpacity: THREE.IUniform<number>;
  uRadius: THREE.IUniform<number>;
  /**
   * wall: tube always on — hy5 continuous walls are not grid Tile.Wall, so
   * gating on AABB hits left same-story walls fully opaque (cam close = no see-through).
   * floor: gated on multi-story deck hits only (always-on would hole the pad under feet).
   */
  role: LosShellRole;
  restore: () => void;
};

function isPatchableMat(
  m: THREE.Material
): m is THREE.MeshStandardMaterial | THREE.MeshLambertMaterial {
  return (
    (m as THREE.MeshStandardMaterial).isMeshStandardMaterial === true ||
    (m as THREE.MeshLambertMaterial).isMeshLambertMaterial === true
  );
}

/** Inject LOS tube dither into a shell material. Idempotent. Always opaque. */
export function enableLosShellGhost(
  mat: THREE.Material,
  opts?: {
    ghostOpacity?: number;
    radius?: number;
    role?: LosShellRole;
  }
): LosShellGhostHandle | null {
  if (!isPatchableMat(mat)) return null;
  if (mat.userData.losShellGhostPatched) {
    return mat.userData.losShellGhostHandle as LosShellGhostHandle;
  }

  const role: LosShellRole = opts?.role ?? 'wall';
  const uCam = { value: new THREE.Vector3() };
  const uPlayer = { value: new THREE.Vector3() };
  // Wall shells start enabled (always-on); floors wait for deck hit.
  const uEnabled = { value: role === 'wall' ? 1 : 0 };
  const uGhostOpacity = { value: opts?.ghostOpacity ?? LOS_GHOST_OPACITY };
  const defaultR =
    role === 'wall' ? LOS_GHOST_WALL_RADIUS_M : LOS_GHOST_RADIUS_M;
  const uRadius = { value: opts?.radius ?? defaultR };

  // Opaque pipeline only — never flip transparent for LOS
  mat.transparent = false;
  mat.depthWrite = true;
  mat.opacity = 1;

  const prevCompile = mat.onBeforeCompile;
  mat.onBeforeCompile = (shader, renderer) => {
    prevCompile?.(shader, renderer);
    shader.uniforms.uLosCam = uCam;
    shader.uniforms.uLosPlayer = uPlayer;
    shader.uniforms.uLosEnabled = uEnabled;
    shader.uniforms.uLosGhostOpacity = uGhostOpacity;
    shader.uniforms.uLosRadius = uRadius;

    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      `#include <common>
varying vec3 vLosWorldPos;`
    );
    if (shader.vertexShader.includes('#include <project_vertex>')) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `vLosWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
#include <project_vertex>`
      );
    } else {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vLosWorldPos = (modelMatrix * vec4(position, 1.0)).xyz;`
      );
    }

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform vec3 uLosCam;
uniform vec3 uLosPlayer;
uniform float uLosEnabled;
uniform float uLosGhostOpacity;
uniform float uLosRadius;
varying vec3 vLosWorldPos;

// Interleaved gradient noise — stable screen-door without const arrays
float losIgn(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`
      )
      .replace(
        '#include <dithering_fragment>',
        `{
  float en = clamp(uLosEnabled, 0.0, 1.0);
  if (en > 1e-4 && uLosRadius > 1e-4) {
    vec3 ab = uLosPlayer - uLosCam;
    float ab2 = max(dot(ab, ab), 1e-6);
    float t = clamp(dot(vLosWorldPos - uLosCam, ab) / ab2, 0.0, 1.0);
    vec3 closest = uLosCam + ab * t;
    float d = length(vLosWorldPos - closest);
    float tube = 1.0 - smoothstep(uLosRadius * 0.5, uLosRadius, d);
    // Keep-rate: 1 outside tube, uLosGhostOpacity at full tube weight
    float keep = mix(1.0, uLosGhostOpacity, tube * en);
    if (keep < 0.999 && losIgn(gl_FragCoord.xy) > keep) discard;
  }
  // Stay fully opaque in the blend path — discard did the ghosting
  gl_FragColor.a = 1.0;
}
#include <dithering_fragment>`
      );
  };

  const prevKey = mat.customProgramCacheKey?.bind(mat);
  mat.customProgramCacheKey = () =>
    `${prevKey ? prevKey() : mat.type}|losShellGhostV3dither`;
  mat.needsUpdate = true;
  mat.userData.losShellGhostPatched = true;

  const handle: LosShellGhostHandle = {
    mat,
    uCam,
    uPlayer,
    uEnabled,
    uGhostOpacity,
    uRadius,
    role,
    restore: () => {
      uEnabled.value = 0;
      mat.transparent = false;
      mat.depthWrite = true;
      mat.opacity = 1;
    },
  };
  mat.userData.losShellGhostHandle = handle;
  return handle;
}

/** Update cam/player uniforms and enable flag. Never touches transparent. */
export function updateLosShellGhost(
  handle: LosShellGhostHandle,
  cameraPos: THREE.Vector3,
  playerModelPoint: THREE.Vector3,
  /**
   * Gate for floor shells (multi-story deck hit). Wall shells ignore this
   * and stay on — continuous hy5 walls aren't grid tiles.
   */
  floorGateEnabled: boolean
): void {
  handle.uCam.value.copy(cameraPos);
  handle.uPlayer.value.copy(playerModelPoint);
  if (handle.role === 'wall') {
    handle.uEnabled.value = 1;
  } else {
    handle.uEnabled.value = floorGateEnabled ? 1 : 0;
  }
}

/** Floor vs wall role from mesh name / userData. */
export function losShellRoleForMesh(obj: THREE.Object3D): LosShellRole {
  const m = obj as THREE.Mesh;
  const name = m.name || '';
  if (
    name === 'hy5-arena-floor' ||
    name === 'hy5-floor' ||
    name.includes('floor') ||
    m.userData?.hy5Floor === true ||
    m.userData?.losShellRole === 'floor'
  ) {
    return 'floor';
  }
  return 'wall';
}

export function isLosShellMesh(obj: THREE.Object3D): boolean {
  if (!(obj as THREE.Mesh).isMesh) return false;
  const m = obj as THREE.Mesh;
  if ((m as THREE.InstancedMesh).isInstancedMesh) return false;
  const name = m.name || '';
  if (
    name === 'hy5-arena' ||
    name === 'hy5-arena-floor' ||
    name === 'hy5-unified' ||
    name === 'hy5-floor'
  )
    return true;
  if (m.userData?.hy5Unified === true || m.userData?.losShell === true)
    return true;
  return false;
}
