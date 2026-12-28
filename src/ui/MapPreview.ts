import {
  Tile,
  isWalkableTile,
  worldToGrid,
  type DungeonMap,
  type TileId,
} from '../world/dungeonTypes';
import { storyFromHeight, shouldDimCell } from './mapStory';

/** Canvas palette — matches arena floor tones (brass chart aesthetic). */
const FILL: Record<number, string> = {
  [Tile.Void]: '#05080e',
  [Tile.Wall]: '#12161f',
  [Tile.Hall]: '#2a3348',
  [Tile.Room]: '#3a4560',
  [Tile.Pillar]: '#5a5568',
  [Tile.Water]: '#1a6a9e',
  [Tile.Fire]: '#b04028',
  [Tile.Ritual]: '#5a3a8a',
  [Tile.Stair]: '#4a5a78',
  [Tile.Slope]: '#455670',
};

/** Discrete story band overlays (subtle on base tile). */
const STORY_TINT: string[] = [
  'rgba(90, 140, 180, 0.22)', // F1 cool slate
  'rgba(196, 163, 90, 0.20)', // F2 brass
  'rgba(220, 200, 140, 0.18)', // F3 parchment gold
];

export interface MapMarker {
  x: number;
  z: number;
  color: string;
  /** Relative to cell size; default 0.55. */
  radiusScale?: number;
  /** Ring only (e.g. last-known ghost / off-focus spawn). */
  hollow?: boolean;
  /** Soft outer glow. */
  glow?: boolean;
  /** Story index for hollow-when-off-focus. */
  story?: number;
}

export interface PaintDungeonMapOpts {
  maxPx?: number;
  /**
   * Live entity pips. When omitted, draws char-select spawn markers
   * (you + rival). Pass `[]` for terrain-only.
   */
  markers?: MapMarker[];
  /** Focus story for F1/F2/Fn. null/undefined = composite “all floors”. */
  focusStory?: number | null;
  /** When true (default for multi-story), tint by story. */
  showStoryTint?: boolean;
  /** Draw stair/slope/drop glyphs from dungeon.connectors. */
  showConnectors?: boolean;
}

/**
 * Paint a top-down dungeon chart onto a canvas (2D).
 * Default (no markers): cyan = you spawn, coral = rival spawn.
 */
export function paintDungeonMap(
  canvas: HTMLCanvasElement,
  dungeon: DungeonMap,
  opts: PaintDungeonMapOpts = {}
): void {
  const maxPx = opts.maxPx ?? 280;
  const cols = dungeon.width;
  const rows = dungeon.height;
  const cell = Math.max(1, Math.floor(Math.min(maxPx / cols, maxPx / rows)));
  const w = cols * cell;
  const h = rows * cell;
  const dpr = Math.min(
    typeof devicePixelRatio !== 'undefined' ? devicePixelRatio : 1,
    2
  );

  canvas.width = Math.floor(w * dpr);
  canvas.height = Math.floor(h * dpr);
  canvas.style.width = `${w}px`;
  canvas.style.height = `${h}px`;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = false;

  ctx.fillStyle = FILL[Tile.Void]!;
  ctx.fillRect(0, 0, w, h);

  const storyCount = dungeon.storyCount ?? 1;
  const storyRise = dungeon.storyRise ?? 1;
  const multi = storyCount > 1;
  const showTint = opts.showStoryTint ?? multi;
  const showConn = opts.showConnectors ?? multi;
  const focus = opts.focusStory;

  for (let z = 0; z < rows; z++) {
    for (let x = 0; x < cols; x++) {
      const i = z * cols + x;
      const t = (dungeon.tiles[i] ?? Tile.Void) as TileId;
      if (t === Tile.Void) continue;

      const base = FILL[t] ?? FILL[Tile.Room]!;
      const fy = dungeon.floorHeights?.[i] ?? 0;
      const cellStory = multi
        ? storyFromHeight(fy, storyRise, storyCount)
        : 0;
      const dim = multi && shouldDimCell(cellStory, focus);

      ctx.globalAlpha = dim ? 0.28 : 1;
      ctx.fillStyle = base;
      ctx.fillRect(x * cell, z * cell, cell, cell);

      if (showTint && multi && isWalkableTile(t)) {
        ctx.fillStyle = STORY_TINT[cellStory] ?? STORY_TINT[0]!;
        ctx.fillRect(x * cell, z * cell, cell, cell);
      }

      // Contour: darken lip when neighbor is lower (drop readability)
      if (multi && isWalkableTile(t) && !dim && cell > 2) {
        const nLower = (nx: number, nz: number) => {
          if (nx < 0 || nz < 0 || nx >= cols || nz >= rows) return false;
          const ni = nz * cols + nx;
          const nt = dungeon.tiles[ni] as TileId;
          if (!isWalkableTile(nt)) return false;
          return (dungeon.floorHeights[ni] ?? 0) < fy - 0.4;
        };
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        if (nLower(x, z + 1)) ctx.fillRect(x * cell, (z + 1) * cell - 1, cell, 1);
        if (nLower(x + 1, z)) ctx.fillRect((x + 1) * cell - 1, z * cell, 1, cell);
      }

      ctx.globalAlpha = 1;
    }
  }

  if (showConn && dungeon.connectors?.length) {
    drawConnectors(ctx, dungeon, cell, cols, rows, focus, storyCount, storyRise);
  }

  // Brass frame
  ctx.strokeStyle = 'rgba(196, 163, 90, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(0.75, 0.75, w - 1.5, h - 1.5);

  const drawPip = (m: MapMarker) => {
    const { gx, gz } = worldToGrid(m.x, m.z);
    if (gx < 0 || gz < 0 || gx >= cols || gz >= rows) return;
    const cx = gx * cell + cell * 0.5;
    const cy = gz * cell + cell * 0.5;
    const r = Math.max(2, cell * (m.radiusScale ?? 0.55));

    let hollow = !!m.hollow;
    if (
      m.story != null &&
      focus != null &&
      m.story !== focus &&
      multi
    ) {
      hollow = true;
    }

    if (m.glow) {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.85, 0, Math.PI * 2);
      ctx.fillStyle = m.color;
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    if (hollow) {
      ctx.strokeStyle = m.color;
      ctx.lineWidth = Math.max(1.25, r * 0.35);
      ctx.stroke();
    } else {
      ctx.fillStyle = m.color;
      ctx.fill();
      ctx.strokeStyle = 'rgba(232, 224, 208, 0.7)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  };

  if (opts.markers !== undefined) {
    for (const m of opts.markers) drawPip(m);
  } else {
    const pStory = multi
      ? storyFromHeight(dungeon.playerSpawn.y, storyRise, storyCount)
      : 0;
    const oStory = multi
      ? storyFromHeight(dungeon.opponentSpawn.y, storyRise, storyCount)
      : 0;
    drawPip({
      x: dungeon.playerSpawn.x,
      z: dungeon.playerSpawn.z,
      color: '#5ec8c0',
      story: pStory,
    });
    drawPip({
      x: dungeon.opponentSpawn.x,
      z: dungeon.opponentSpawn.z,
      color: '#d46a5c',
      story: oStory,
    });
  }
}

function drawConnectors(
  ctx: CanvasRenderingContext2D,
  dungeon: DungeonMap,
  cell: number,
  cols: number,
  rows: number,
  focus: number | null | undefined,
  storyCount: number,
  storyRise: number
): void {
  for (const c of dungeon.connectors) {
    if (c.kind === 'stair' || c.kind === 'slope') {
      const path = c.path;
      if (!path?.length) continue;
      for (let i = 0; i < path.length; i++) {
        const p = path[i]!;
        if (p.gx < 0 || p.gz < 0 || p.gx >= cols || p.gz >= rows) continue;
        const idx = p.gz * cols + p.gx;
        const st = storyFromHeight(
          dungeon.floorHeights[idx] ?? 0,
          storyRise,
          storyCount
        );
        if (shouldDimCell(st, focus) && focus != null) {
          // still draw faint chevrons on focus-adjacent stairs
        }
        const cx = p.gx * cell + cell * 0.5;
        const cy = p.gz * cell + cell * 0.5;
        const s = Math.max(1, cell * 0.18);
        ctx.strokeStyle =
          c.kind === 'slope'
            ? 'rgba(196, 163, 90, 0.75)'
            : 'rgba(180, 200, 220, 0.85)';
        ctx.lineWidth = Math.max(1, cell * 0.12);
        ctx.beginPath();
        if (c.kind === 'slope') {
          ctx.moveTo(cx - s, cy + s);
          ctx.lineTo(cx + s, cy - s);
        } else {
          // step bars
          ctx.moveTo(cx - s, cy + s * 0.3);
          ctx.lineTo(cx + s, cy + s * 0.3);
          ctx.moveTo(cx - s * 0.7, cy - s * 0.4);
          ctx.lineTo(cx + s * 0.7, cy - s * 0.4);
        }
        ctx.stroke();
      }
    } else if (c.kind === 'drop' && c.dropEdge) {
      const { fromGx, fromGz, toGx, toGz } = c.dropEdge;
      if (fromGx < 0 || fromGz < 0 || fromGx >= cols || fromGz >= rows) continue;
      const st = c.from.story;
      if (shouldDimCell(st, focus)) continue;
      const cx = fromGx * cell + cell * 0.5;
      const cy = fromGz * cell + cell * 0.5;
      const dx = Math.sign(toGx - fromGx);
      const dz = Math.sign(toGz - fromGz);
      const edge = cell * 0.42;
      ctx.strokeStyle = 'rgba(212, 106, 92, 0.9)';
      ctx.lineWidth = Math.max(1, cell * 0.15);
      ctx.beginPath();
      if (dx !== 0) {
        const x = cx + dx * edge;
        ctx.moveTo(x, cy - cell * 0.22);
        ctx.lineTo(x, cy + cell * 0.22);
      } else {
        const y = cy + dz * edge;
        ctx.moveTo(cx - cell * 0.22, y);
        ctx.lineTo(cx + cell * 0.22, y);
      }
      ctx.stroke();
    }
  }
}
