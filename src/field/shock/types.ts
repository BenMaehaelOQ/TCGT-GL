import type * as THREE from 'three';

export type ShockPulseCbs = {
  foePos: () => THREE.Vector3;
  casterPos?: () => THREE.Vector3;
  onStunFoe: (sec: number) => void;
  onStunPlayer?: (sec: number) => void;
};
