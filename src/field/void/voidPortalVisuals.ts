import * as THREE from 'three';

export function makePortalVisual(
  radius: number,
  rimColor: number,
  coreColor: number
): THREE.Group {
  const g = new THREE.Group();
  const core = new THREE.Mesh(
    new THREE.CircleGeometry(radius, 48),
    new THREE.MeshBasicMaterial({
      color: coreColor,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  core.rotation.x = -Math.PI / 2;
  const rim = new THREE.Mesh(
    new THREE.RingGeometry(radius * 0.82, radius, 40),
    new THREE.MeshBasicMaterial({
      color: rimColor,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.01;
  g.add(core, rim);
  return g;
}
