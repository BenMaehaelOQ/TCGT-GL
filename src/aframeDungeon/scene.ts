/**
 * Mount multi-level dungeon:
 * - Beveled ExtrudeGeometry floor pads
 * - Beveled wall panels (shortened at convex turns)
 * - Parabolic surface joins on every meeting pair:
 *     floor↔wall, open floor lip, wall↔wall vertical corners
 * - Outer-corner wall posts + stacked facade / jump-up / void-climb
 */
import { moduleCenter, STORY_RISE, worldX, worldZ } from './generate';
import { FACE_DX, FACE_DZ } from './modules';
import {
  appendCornerJoint,
  appendExtrudedWall,
  appendFloorTile,
  appendJoinPocket,
  appendSoftBox,
  appendSurfaceJoin,
  appendVerticalCornerJoin,
  CORNER_BEVEL,
  FLOOR_H,
  FLOOR_WALL_JOIN,
  JOIN_PARABOLA_SEGMENTS,
  WALL_FLOOR_OVERLAP,
  WALL_T,
} from './extrude';
import { buildSolidMap, cellKey, exteriorWallEdges } from './shapes';
import {
  collectWallCorners,
  collectWallEdges,
  CORNER_DEFS,
  cornerCoversEdge,
  floorColorForModule,
  wallColorForModule,
  wallEndCorners,
  wallHeightForStory,
  type WallCorner,
  type WallEdge,
} from './walls';
import type { Dungeon, Facing, Module, StoryBand } from './types';
import { moduleStory, storyFloorY } from './types';

/**
 * rotationY so local +X (join into-room) points into the room.
 * Local +Z is the extrude/along axis after that yaw.
 */
function joinRotY(facing: Facing): number {
  switch (facing) {
    case 0:
      return 90; // into −Z, along +X
    case 1:
      return 180; // into −X, along −Z
    case 2:
      return -90; // into +Z, along −X
    case 3:
    default:
      return 0; // into +X, along +Z
  }
}

/** Origin at the end opposite extrude direction so the run covers the cell. */
function joinOrigin(
  facing: Facing,
  cx: number,
  cz: number,
  edgeX: number,
  edgeZ: number,
  len: number
): { x: number; z: number } {
  const h = len * 0.5;
  switch (facing) {
    case 0:
      return { x: cx - h, z: edgeZ }; // along +X
    case 1:
      return { x: edgeX, z: cz + h }; // along −Z
    case 2:
      return { x: cx + h, z: edgeZ }; // along −X
    case 3:
    default:
      return { x: edgeX, z: cz - h }; // along +Z
  }
}

/**
 * Vertical corner join yaw so profile (+X, −Z) maps into the room
 * from the interior corner of an outer convex wall post.
 */
function verticalJoinRotY(corner: 0 | 1 | 2 | 3): number {
  switch (corner) {
    case 0:
      return 90; // NE → into −X/−Z
    case 1:
      return 180; // SE → into −X/+Z
    case 2:
      return 270; // SW → into +X/+Z
    case 3:
    default:
      return 0; // NW → into +X/−Z
  }
}

function emitModuleFloor(
  root: HTMLElement,
  d: Dungeon,
  m: Module
): void {
  const cs = d.cellSize;
  const cx = (m.x0 + m.x1) * 0.5;
  const cz = (m.z0 + m.z1) * 0.5;
  const w = (m.x1 - m.x0 + 1) * cs;
  const depth = (m.z1 - m.z0 + 1) * cs;
  appendFloorTile(root, {
    x: worldX(d, cx),
    y: FLOOR_H * 0.5,
    z: worldZ(d, cz),
    width: w * 0.995,
    depth: depth * 0.995,
    height: FLOOR_H,
    color: floorColorForModule(m),
  });
}

function emitWallEdge(
  root: HTMLElement,
  d: Dungeon,
  edge: WallEdge,
  corners: WallCorner[],
  wallColor: string
): void {
  const cs = d.cellSize;
  const fdx = FACE_DX[edge.facing]!;
  const fdz = FACE_DZ[edge.facing]!;
  const { neg, pos } = wallEndCorners(edge.facing);

  let trimNeg = 0;
  let trimPos = 0;
  for (const c of corners) {
    if (cornerCoversEdge(c, edge, neg)) trimNeg = WALL_T;
    if (cornerCoversEdge(c, edge, pos)) trimPos = WALL_T;
  }

  const length = Math.max(0.08, cs - trimNeg - trimPos);
  const shift = (trimNeg - trimPos) * 0.5;

  let x = worldX(d, edge.gx) + fdx * (cs * 0.5 - WALL_T * 0.5);
  let z = worldZ(d, edge.gz) + fdz * (cs * 0.5 - WALL_T * 0.5);
  const alongX = Math.abs(fdx) < 0.5;
  if (alongX) x += shift;
  else z += shift;
  const rotationY = alongX ? 0 : 90;

  const overlap = WALL_FLOOR_OVERLAP;
  appendExtrudedWall(root, {
    x,
    y: edge.yMid - overlap * 0.5,
    z,
    length,
    height: edge.height + overlap,
    thickness: WALL_T,
    rotationY,
    color: wallColor,
  });
}

function emitCornerJoint(
  root: HTMLElement,
  d: Dungeon,
  corner: WallCorner,
  color: string
): void {
  const cs = d.cellSize;
  const def = CORNER_DEFS.find((c) => c.corner === corner.corner)!;
  const cx = worldX(d, corner.gx);
  const cz = worldZ(d, corner.gz);
  const x = cx + def.ox * (cs * 0.5 - WALL_T * 0.5);
  const z = cz + def.oz * (cs * 0.5 - WALL_T * 0.5);

  const overlap = WALL_FLOOR_OVERLAP;
  appendCornerJoint(root, {
    x,
    y: corner.yMid - overlap * 0.5,
    z,
    height: corner.height + overlap,
    thickness: WALL_T,
    rotationY: def.rotY,
    color,
    bevel: CORNER_BEVEL,
  });
}

function wallCoversFaceAtY(
  edges: WallEdge[],
  gx: number,
  gz: number,
  facing: Facing,
  y: number
): boolean {
  for (const e of edges) {
    if (e.gx !== gx || e.gz !== gz || e.facing !== facing) continue;
    const yBot = e.yMid - e.height * 0.5;
    const yTop = e.yMid + e.height * 0.5;
    if (y >= yBot - 0.05 && y <= yTop + 0.05) return true;
  }
  return false;
}

/**
 * True if both faces of a CORNER_DEFS entry are exterior on this solid.
 */
function isConvexExteriorCorner(
  solid: ReturnType<typeof buildSolidMap>,
  gx: number,
  gz: number,
  corner: 0 | 1 | 2 | 3
): boolean {
  const def = CORNER_DEFS.find((c) => c.corner === corner)!;
  for (const f of [def.fa, def.fb]) {
    const nx = gx + FACE_DX[f]!;
    const nz = gz + FACE_DZ[f]!;
    if (solid.has(cellKey(nx, nz))) return false;
  }
  return solid.has(cellKey(gx, gz));
}

/**
 * Every meeting pair across the map gets the same parabolic join, plus
 * 3-way pockets that continue the same 5u curves:
 *
 * 1. Floor top ↔ wall inner  — exterior floor edges a wall covers
 * 2. Floor top ↔ floor side  — open rims / jump-up (flipY)
 * 3. Wall ↔ wall             — vertical 5u parabola at convex outer corners
 * 4. 3-way pockets           — √x+√y+√z form so each face is the same 5u
 *                              parabola as the horizontal/vertical runs that
 *                              lead into the corner (no short-trim gap)
 * (No free parapet top joins.)
 */
function emitAllSurfaceJoins(
  root: HTMLElement,
  d: Dungeon,
  edges: WallEdge[],
  corners: WallCorner[]
): void {
  const cs = d.cellSize;
  const s = FLOOR_WALL_JOIN;
  const stories: StoryBand[] = d.stories?.length ? d.stories : [0];

  type FloorCorner = {
    gx: number;
    gz: number;
    corner: 0 | 1 | 2 | 3;
    wallA: boolean;
    wallB: boolean;
    color: string;
    yFloorTop: number;
  };
  const floorCorners: FloorCorner[] = [];

  for (const story of stories) {
    const solid = buildSolidMap(d, story);
    const yFloorTop = storyFloorY(d, story) + FLOOR_H;
    for (const [k, modId] of solid) {
      const [gx, gz] = k.split(',').map(Number) as [number, number];
      const m = d.modules.find((x) => x.id === modId);
      const color = m ? floorColorForModule(m) : '#9aa0b8';
      for (const def of CORNER_DEFS) {
        if (!isConvexExteriorCorner(solid, gx, gz, def.corner)) continue;
        const wallA = wallCoversFaceAtY(edges, gx, gz, def.fa, yFloorTop);
        const wallB = wallCoversFaceAtY(edges, gx, gz, def.fb, yFloorTop);
        floorCorners.push({
          gx,
          gz,
          corner: def.corner,
          wallA,
          wallB,
          color,
          yFloorTop,
        });
      }
    }
  }

  // —— Horizontal joins: full cell run so the 5u free curve reaches the pocket ——
  // Prismatic join cross-section is constant; on the corner planes it is exactly
  // the pocket face (√p+√q=1). Do NOT trim short — that left a gap before the pocket.
  for (const story of stories) {
    const solid = buildSolidMap(d, story);
    const yFloorTop = storyFloorY(d, story) + FLOOR_H;

    for (const [k, modId] of solid) {
      const [gx, gz] = k.split(',').map(Number) as [number, number];
      const m = d.modules.find((x) => x.id === modId);
      const color = m ? floorColorForModule(m) : '#9aa0b8';
      const cx = worldX(d, gx);
      const cz = worldZ(d, gz);

      for (const facing of [0, 1, 2, 3] as Facing[]) {
        const fdx = FACE_DX[facing]!;
        const fdz = FACE_DZ[facing]!;
        const nx = gx + fdx;
        const nz = gz + fdz;
        if (solid.has(cellKey(nx, nz))) continue;

        const hasWall = wallCoversFaceAtY(edges, gx, gz, facing, yFloorTop);
        const edgeX = hasWall
          ? cx + fdx * (cs * 0.5 - WALL_T)
          : cx + fdx * (cs * 0.5);
        const edgeZ = hasWall
          ? cz + fdz * (cs * 0.5 - WALL_T)
          : cz + fdz * (cs * 0.5);

        const origin = joinOrigin(facing, cx, cz, edgeX, edgeZ, cs);

        appendSurfaceJoin(root, {
          x: origin.x,
          y: yFloorTop,
          z: origin.z,
          length: cs,
          size: s,
          rotationY: joinRotY(facing),
          color,
          flipY: !hasWall,
          segments: JOIN_PARABOLA_SEGMENTS,
        });
      }
    }
  }

  // —— Vertical wall↔wall joins: start at floor so 5u horizontal profile
  //     sits on the same plane as the pocket's floor face ——
  for (const c of corners) {
    const def = CORNER_DEFS.find((x) => x.corner === c.corner)!;
    const cx = worldX(d, c.gx);
    const cz = worldZ(d, c.gz);
    const x = cx + def.ox * (cs * 0.5 - WALL_T);
    const z = cz + def.oz * (cs * 0.5 - WALL_T);
    const yBot = c.yMid - c.height * 0.5;
    const m = d.modules.find((x) => x.id === c.moduleId);

    appendVerticalCornerJoin(root, {
      x,
      y: yBot,
      z,
      height: c.height + WALL_FLOOR_OVERLAP,
      size: s,
      rotationY: verticalJoinRotY(c.corner),
      color: wallColorForModule(m),
      segments: JOIN_PARABOLA_SEGMENTS,
    });
  }

  // —— 3-way pockets: same 5u parabolas on each face as the runs that lead in ——
  for (const fc of floorCorners) {
    const def = CORNER_DEFS.find((c) => c.corner === fc.corner)!;
    const cx = worldX(d, fc.gx);
    const cz = worldZ(d, fc.gz);
    const walls = (fc.wallA ? 1 : 0) + (fc.wallB ? 1 : 0);

    // Must match wall-inner / open-lip line of the linear joins
    const inset = walls === 2 ? WALL_T : walls === 0 ? 0 : WALL_T * 0.5;
    const x = cx + def.ox * (cs * 0.5 - inset);
    const z = cz + def.oz * (cs * 0.5 - inset);

    const kind: '2' | '3' = walls === 1 ? '2' : '3';
    const flipY = walls === 0;

    appendJoinPocket(root, {
      x,
      y: fc.yFloorTop,
      z,
      radius: s,
      // Same yaw family as vertical corner joins so into/up axes align
      rotationY: verticalJoinRotY(fc.corner),
      color: fc.color,
      kind,
      flipY,
      segments: JOIN_PARABOLA_SEGMENTS,
    });
  }
}

function mountStoryLevel(
  root: HTMLElement,
  d: Dungeon,
  story: StoryBand
): void {
  const yBase = storyFloorY(d, story);
  const storyRoot = document.createElement('a-entity');
  storyRoot.setAttribute('data-dungeon', `story-${story}`);
  storyRoot.setAttribute('position', `0 ${yBase} 0`);
  root.appendChild(storyRoot);

  const mods = d.modules.filter((m) => moduleStory(m) === story);
  const solid = buildSolidMap(d, story);

  for (const m of mods) {
    const edges = exteriorWallEdges(m, d, solid);
    const ownsAny = [...solid.entries()].some(([, id]) => id === m.id);
    if (!ownsAny && edges.length === 0) continue;
    emitModuleFloor(storyRoot, d, m);

    const c = moduleCenter(d, m);
    const col =
      m.kind === 'start'
        ? '#ffcc55'
        : m.kind === 'end'
          ? '#ff5555'
          : m.kind === 'special'
            ? '#ffaa33'
            : story < 0
              ? '#5599cc'
              : story > 0
                ? '#ddaa66'
                : '#66dd99';
    appendSoftBox(storyRoot, {
      x: c.x,
      y: FLOOR_H + 0.6,
      z: c.z,
      width: 0.4,
      height: 0.9,
      depth: 0.4,
      color: col,
      roughness: 0.35,
    });
  }
}

function emitAllWalls(root: HTMLElement, d: Dungeon): void {
  const edges = collectWallEdges(d);
  const corners = collectWallCorners(edges);

  for (const e of edges) {
    const m = d.modules.find((x) => x.id === e.moduleId);
    emitWallEdge(root, d, e, corners, wallColorForModule(m));
  }
  for (const c of corners) {
    const m = d.modules.find((x) => x.id === c.moduleId);
    emitCornerJoint(root, d, c, wallColorForModule(m));
  }

  emitAllSurfaceJoins(root, d, edges, corners);
}

export function mountDungeonScene(
  sceneEl: HTMLElement,
  dungeon: Dungeon
): void {
  sceneEl.querySelectorAll('[data-dungeon]').forEach((n) => n.remove());

  const root = document.createElement('a-entity');
  root.setAttribute('data-dungeon', 'root');
  root.setAttribute('id', 'dungeon-root');

  const amb = document.createElement('a-entity');
  amb.setAttribute('data-dungeon', '1');
  amb.setAttribute(
    'light',
    'type: ambient; color: #a0a8b8; intensity: 0.75'
  );
  sceneEl.appendChild(amb);

  const key = document.createElement('a-entity');
  key.setAttribute('data-dungeon', '1');
  key.setAttribute(
    'light',
    'type: directional; color: #fff0d8; intensity: 1.05; castShadow: true'
  );
  key.setAttribute('position', '18 28 14');
  sceneEl.appendChild(key);

  const d = dungeon;
  const stories: StoryBand[] = d.stories?.length ? d.stories : [0];

  const ground = document.createElement('a-plane');
  ground.setAttribute('data-dungeon', '1');
  ground.setAttribute('rotation', '-90 0 0');
  const basY = storyFloorY(d, -1);
  ground.setAttribute('position', `0 ${Math.min(0, basY) - 0.05} 0`);
  const groundSize = Math.max(d.width, d.height) * d.cellSize * 1.2;
  ground.setAttribute('width', String(groundSize));
  ground.setAttribute('height', String(groundSize));
  ground.setAttribute(
    'material',
    'color: #2a3040; roughness: 1; metalness: 0'
  );
  ground.setAttribute('shadow', 'receive: true');
  root.appendChild(ground);

  for (const story of stories) {
    mountStoryLevel(root, d, story);
  }

  emitAllWalls(root, d);

  sceneEl.appendChild(root);
}

export function dungeonStatusLine(d: Dungeon): string {
  const stories = d.stories ?? [0];
  const heights = stories
    .map((s) => `S${s}=${wallHeightForStory(d, s).toFixed(1)}m`)
    .join(' ');
  return `seed ${d.seed} · rise ${STORY_RISE}m · walls ${heights} · ${d.meta}`;
}

export function dungeonFocus(
  d: Dungeon
): { x: number; y: number; z: number } {
  const start =
    d.modules.find((m) => m.kind === 'start' && moduleStory(m) === 0) ??
    d.modules.find((m) => m.kind === 'start') ??
    d.modules[0];
  if (!start) return { x: 0, y: 0, z: 0 };
  return moduleCenter(d, start);
}
