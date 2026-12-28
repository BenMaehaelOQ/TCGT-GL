/**
 * Solid floor maps + exterior wall edges per story.
 */
import type { Connector, Dungeon, Facing, Module, StoryBand } from './types';
import { moduleStory } from './types';
import { FACE_DX, FACE_DZ } from './modules';

export type CellKey = string;

export function cellKey(gx: number, gz: number): CellKey {
  return `${gx},${gz}`;
}

export function parseCellKey(k: CellKey): { gx: number; gz: number } {
  const [gx, gz] = k.split(',').map(Number) as [number, number];
  return { gx, gz };
}

export type SolidMap = Map<CellKey, number>; // cell → moduleId

export function solidCellsForModule(
  m: Module,
  _connectors?: Connector[]
): Set<CellKey> {
  const s = new Set<CellKey>();
  for (let gz = m.z0; gz <= m.z1; gz++) {
    for (let gx = m.x0; gx <= m.x1; gx++) {
      s.add(cellKey(gx, gz));
    }
  }
  return s;
}

/**
 * Build solid map for one story. Rooms overwrite corridors at overlaps.
 */
export function buildSolidMap(d: Dungeon, story?: StoryBand): SolidMap {
  const map: SolidMap = new Map();
  const order = [...d.modules]
    .filter((m) => story == null || moduleStory(m) === story)
    .sort((a, b) => {
      const rank = (k: string) =>
        k === 'corridor'
          ? 0
          : k === 'start' || k === 'end' || k === 'special' || k === 'room'
            ? 2
            : 1;
      return rank(a.kind) - rank(b.kind);
    });
  for (const m of order) {
    for (const k of solidCellsForModule(m)) {
      const prev = map.get(k);
      if (prev != null) {
        const prevM = d.modules.find((x) => x.id === prev);
        if (prevM && prevM.kind !== 'corridor' && m.kind === 'corridor') continue;
      }
      map.set(k, m.id);
    }
  }
  return map;
}

/**
 * Exterior wall edges: solid cell face whose neighbor is void (no floor panel).
 * Linked door gaps open when neighbor is solid (room↔corridor join).
 */
export function exteriorWallEdges(
  m: Module,
  d: Dungeon,
  solid: SolidMap
): { gx: number; gz: number; facing: Facing }[] {
  const edges: { gx: number; gz: number; facing: Facing }[] = [];
  const mine = solidCellsForModule(m, d.connectors);

  for (const k of mine) {
    if (solid.get(k) !== m.id) continue;
    const { gx, gz } = parseCellKey(k);
    for (const f of [0, 1, 2, 3] as Facing[]) {
      const nx = gx + FACE_DX[f]!;
      const nz = gz + FACE_DZ[f]!;
      if (solid.has(cellKey(nx, nz))) continue;
      edges.push({ gx, gz, facing: f });
    }
  }
  return edges;
}

export function edgeKey(
  story: StoryBand | number,
  gx: number,
  gz: number,
  facing: Facing
): string {
  return `${story}:${gx},${gz},${facing}`;
}
