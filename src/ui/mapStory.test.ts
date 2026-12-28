import { describe, expect, it } from 'vitest';
import {
  chartStatusLine,
  countConnectors,
  labelForStory,
  shouldDimCell,
  storyFromHeight,
} from './mapStory';

describe('mapStory', () => {
  it('storyFromHeight clamps and rounds', () => {
    expect(storyFromHeight(0, 3, 2)).toBe(0);
    expect(storyFromHeight(3, 3, 2)).toBe(1);
    expect(storyFromHeight(1.6, 3, 2)).toBe(1);
    expect(storyFromHeight(9, 3, 2)).toBe(1);
    expect(storyFromHeight(1, 3, 1)).toBe(0);
  });

  it('labelForStory is 1-based', () => {
    expect(labelForStory(0)).toBe('F1');
    expect(labelForStory(2)).toBe('F3');
  });

  it('shouldDimCell only when focus set', () => {
    expect(shouldDimCell(0, null)).toBe(false);
    expect(shouldDimCell(0, undefined)).toBe(false);
    expect(shouldDimCell(0, 0)).toBe(false);
    expect(shouldDimCell(1, 0)).toBe(true);
  });

  it('countConnectors', () => {
    expect(
      countConnectors([
        { kind: 'stair' },
        { kind: 'drop' },
        { kind: 'drop' },
        { kind: 'slope' },
      ])
    ).toEqual({ stairs: 2, drops: 2 });
  });

  it('chartStatusLine multi vs follow', () => {
    expect(
      chartStatusLine({
        storyCount: 2,
        stairCount: 1,
        dropCount: 3,
        followPlayer: true,
        playerStory: 0,
      })
    ).toContain('F1');
    expect(
      chartStatusLine({
        storyCount: 2,
        stairCount: 1,
        dropCount: 0,
        focusStory: 1,
        playerStory: 0,
        followPlayer: false,
      })
    ).toMatch(/View F2/);
  });
});
