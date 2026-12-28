/**
 * Module catalog + socket math.
 * Ideas only from Unity socket-growth generators — no code lift.
 */

import type { Facing, ModuleKind } from './types';

export type LocalSocket = {
  lx: number;
  lz: number;
  facing: Facing;
};

export type ModuleTemplate = {
  name: string;
  kind: ModuleKind;
  w: number;
  d: number;
  sockets: LocalSocket[];
  spawnChance?: number;
  maxPerScene?: number;
  minDistanceFromStart?: number;
};

export const FACE_DX: readonly number[] = [0, 1, 0, -1];
export const FACE_DZ: readonly number[] = [1, 0, -1, 0];

export function opposite(f: Facing): Facing {
  return ((f + 2) % 4) as Facing;
}

export function rotateFacing(f: Facing, rot: Facing): Facing {
  return ((f + rot) % 4) as Facing;
}

export function rotateLocal(
  lx: number,
  lz: number,
  w: number,
  d: number,
  rot: Facing
): { lx: number; lz: number; w: number; d: number } {
  let x = lx;
  let z = lz;
  let rw = w;
  let rd = d;
  for (let i = 0; i < rot; i++) {
    const nx = z;
    const nz = rw - 1 - x;
    x = nx;
    z = nz;
    const tw = rw;
    rw = rd;
    rd = tw;
  }
  return { lx: x, lz: z, w: rw, d: rd };
}

export function rotatedTemplate(
  t: ModuleTemplate,
  rot: Facing
): { w: number; d: number; sockets: LocalSocket[] } {
  let w = t.w;
  let d = t.d;
  const sockets: LocalSocket[] = [];
  for (const s of t.sockets) {
    const r = rotateLocal(s.lx, s.lz, t.w, t.d, rot);
    w = r.w;
    d = r.d;
    sockets.push({
      lx: r.lx,
      lz: r.lz,
      facing: rotateFacing(s.facing, rot),
    });
  }
  if (t.sockets.length === 0) {
    const r = rotateLocal(0, 0, t.w, t.d, rot);
    w = r.w;
    d = r.d;
  }
  return { w, d, sockets };
}

function edgeAt(w: number, d: number, facing: Facing, t: number): LocalSocket {
  const u = Math.max(0, Math.min(1, t));
  if (facing === 0) return { lx: Math.round(u * (w - 1)), lz: d - 1, facing: 0 };
  if (facing === 1) return { lx: w - 1, lz: Math.round(u * (d - 1)), facing: 1 };
  if (facing === 2) return { lx: Math.round(u * (w - 1)), lz: 0, facing: 2 };
  return { lx: 0, lz: Math.round(u * (d - 1)), facing: 3 };
}

function oneDoorPerFace(w: number, d: number, t = 0.5): LocalSocket[] {
  return ([0, 1, 2, 3] as Facing[]).map((f) => edgeAt(w, d, f, t));
}

function twoEnds(
  w: number,
  d: number,
  axis: 'x' | 'z',
  tA = 0.5,
  tB = 0.5
): LocalSocket[] {
  if (axis === 'x') return [edgeAt(w, d, 3, tA), edgeAt(w, d, 1, tB)];
  return [edgeAt(w, d, 2, tA), edgeAt(w, d, 0, tB)];
}

export function defaultCatalog(): ModuleTemplate[] {
  return [
    {
      name: 'start_hall',
      kind: 'start',
      w: 6,
      d: 6,
      sockets: oneDoorPerFace(6, 6, 0.5),
    },
    {
      name: 'end_shrine',
      kind: 'end',
      w: 5,
      d: 5,
      sockets: oneDoorPerFace(5, 5, 0.4),
    },
    {
      name: 'chamber_a',
      kind: 'room',
      w: 6,
      d: 6,
      sockets: oneDoorPerFace(6, 6, 0.5),
    },
    {
      name: 'chamber_b',
      kind: 'room',
      w: 7,
      d: 5,
      sockets: oneDoorPerFace(7, 5, 0.35),
    },
    {
      name: 'chamber_c',
      kind: 'room',
      w: 5,
      d: 7,
      sockets: oneDoorPerFace(5, 7, 0.65),
    },
    {
      name: 'annex',
      kind: 'room',
      w: 5,
      d: 5,
      sockets: oneDoorPerFace(5, 5, 0.45),
    },
    {
      name: 'special_vault',
      kind: 'special',
      w: 6,
      d: 6,
      sockets: oneDoorPerFace(6, 6, 0.55),
      spawnChance: 35,
      maxPerScene: 1,
      minDistanceFromStart: 2,
    },
    ...corridorCatalog(),
  ];
}

function corridorCatalog(): ModuleTemplate[] {
  const out: ModuleTemplate[] = [];
  const runs = [3, 4, 5, 6, 8, 10];
  const widths = [1, 2];
  const endFracs = [0.5, 0.25, 0.75];

  for (const run of runs) {
    for (const width of widths) {
      const fracs = width === 1 ? [0.5] : endFracs;
      for (const t of fracs) {
        out.push({
          name: `hall_ns_w${width}_l${run}`,
          kind: 'corridor',
          w: width,
          d: run,
          sockets: twoEnds(width, run, 'z', t, 1 - t),
        });
        out.push({
          name: `hall_ew_w${width}_l${run}`,
          kind: 'corridor',
          w: run,
          d: width,
          sockets: twoEnds(run, width, 'x', t, 1 - t),
        });
      }
    }
  }
  return out;
}

export function templatesOf(
  catalog: ModuleTemplate[],
  kind: ModuleKind
): ModuleTemplate[] {
  return catalog.filter((t) => t.kind === kind);
}

export function placementOrigin(
  target: { gx: number; gz: number; facing: Facing },
  tmpl: ModuleTemplate,
  rot: Facing,
  socketIndex: number
): { x0: number; z0: number; w: number; d: number } | null {
  const rt = rotatedTemplate(tmpl, rot);
  const sock = rt.sockets[socketIndex];
  if (!sock) return null;
  if (sock.facing !== opposite(target.facing)) return null;
  const attachGx = target.gx + FACE_DX[target.facing]!;
  const attachGz = target.gz + FACE_DZ[target.facing]!;
  return {
    x0: attachGx - sock.lx,
    z0: attachGz - sock.lz,
    w: rt.w,
    d: rt.d,
  };
}
