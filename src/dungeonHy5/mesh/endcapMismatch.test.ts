/**
 * Tall wall next to short neighbor must get endcaps (height mismatch).
 */
import { describe, expect, it } from 'vitest';
import {
  ENDCAP_HEIGHT_MISMATCH_EPS_M,
  markExposedEndcaps,
  type LiveWall,
} from './liveWalls';
import type { DeckEdge } from '../floorDeck';

function edge(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  intoX: number,
  intoZ: number
): DeckEdge {
  return {
    ownerId: 0,
    ax,
    az,
    bx,
    bz,
    y0: 0,
    y1: 0,
    intoX,
    intoZ,
  };
}

function wall(
  e: DeckEdge,
  h: number,
  intoX: number,
  intoZ: number
): LiveWall {
  return {
    e,
    h,
    fullH: h,
    floorBelowY: null,
    down: false,
    bottomGap: 0,
    kind: 'test',
    intoAX: intoX,
    intoAZ: intoZ,
    intoBX: intoX,
    intoBZ: intoZ,
  };
}

describe('markExposedEndcaps height mismatch', () => {
  it('L-corner: tall hang caps at joint; short parapet does not', () => {
    // Edge A: along +X from origin, into +Z, tall (story hang)
    // Edge B: along +Z from origin, into +X, short (parapet)
    const tall = wall(edge(0, 0, 2, 0, 0, 1), 3.75, 0, 1);
    const short = wall(edge(0, 0, 0, 2, 1, 0), 1.25, 1, 0);
    const caps = markExposedEndcaps([tall, short]);

    // Joint at origin: tall A end taller than short → cap
    expect(caps[0]!.capA).toBe(true);
    // Tall free end at (2,0)
    expect(caps[0]!.capB).toBe(true);
    // Short joint at origin: neighbor taller → no mismatch cap
    expect(caps[1]!.capA).toBe(false);
    // Short free end at (0,2)
    expect(caps[1]!.capB).toBe(true);
  });

  it('same-height L-corner: no endcaps at joint (miter only)', () => {
    const a = wall(edge(0, 0, 2, 0, 0, 1), 1.25, 0, 1);
    const b = wall(edge(0, 0, 0, 2, 1, 0), 1.25, 1, 0);
    const caps = markExposedEndcaps([a, b]);
    expect(caps[0]!.capA).toBe(false);
    expect(caps[1]!.capA).toBe(false);
    expect(caps[0]!.capB).toBe(true);
    expect(caps[1]!.capB).toBe(true);
  });

  it('equal heights within eps still count as covered', () => {
    const h = 2.0;
    const a = wall(
      edge(0, 0, 2, 0, 0, 1),
      h,
      0,
      1
    );
    const b = wall(
      edge(0, 0, 0, 2, 1, 0),
      h + ENDCAP_HEIGHT_MISMATCH_EPS_M * 0.5,
      1,
      0
    );
    const caps = markExposedEndcaps([a, b]);
    // neither should exceed the other by full EPS
    expect(caps[0]!.capA).toBe(false);
    expect(caps[1]!.capA).toBe(false);
  });

  it('lone wall: both ends free', () => {
    const w = wall(edge(0, 0, 3, 0, 0, 1), 2, 0, 1);
    const caps = markExposedEndcaps([w]);
    expect(caps[0]).toEqual({ capA: true, capB: true });
  });
});
