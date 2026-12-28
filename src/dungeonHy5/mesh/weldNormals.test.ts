import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from './three';
import type { BufferGeo, THREE_NS } from './three';

function boxSeg(_ns: THREE_NS, x0: number, x1: number): BufferGeo {
  const geo = new THREE.BufferGeometry();
  const y = 1;
  const positions = new Float32Array([
    x0, 0, 0, x1, 0, 0, x1, y, 0, x0, y, 0,
  ]);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  return geo as unknown as BufferGeo;
}

describe('mergeGeometries presentation weld', () => {
  it('weld collapses only coincident edge verts (no reshape)', () => {
    const ns = THREE as unknown as THREE_NS;
    const raw = mergeGeometries(
      ns,
      [boxSeg(ns, 0, 1), boxSeg(ns, 1, 2)],
      { weld: false }
    )!;
    expect(raw.getAttribute('position')!.count).toBe(8);

    const welded = mergeGeometries(
      ns,
      [boxSeg(ns, 0, 1), boxSeg(ns, 1, 2)],
      { weld: true, weldEps: 1e-3 }
    )!;
    // Shared edge (x=1) collapses → 6 verts; triangle count unchanged
    expect(welded.getAttribute('position')!.count).toBe(6);
    expect(welded.index!.count).toBe(raw.index!.count);
  });
});
