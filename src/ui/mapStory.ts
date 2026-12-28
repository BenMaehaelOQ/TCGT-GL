/** Pure story helpers for chart paint (testable, no DOM). */

export function storyFromHeight(
  y: number,
  storyRise: number,
  storyCount: number
): number {
  if (storyCount <= 1 || storyRise <= 0) return 0;
  const s = Math.round(y / storyRise);
  return Math.max(0, Math.min(storyCount - 1, s));
}

/** Human labels F1, F2, … (1-based). */
export function labelForStory(storyIndex: number): string {
  return `F${storyIndex + 1}`;
}

/** Dim non-focus stories when focus is pinned; composite (null) never dims. */
export function shouldDimCell(
  cellStory: number,
  focus: number | null | undefined
): boolean {
  if (focus == null) return false;
  return cellStory !== focus;
}

export function chartStatusLine(opts: {
  storyCount: number;
  stairCount: number;
  dropCount: number;
  focusStory?: number | null;
  playerStory?: number | null;
  followPlayer?: boolean;
  enemyRevealed?: boolean;
}): string {
  const {
    storyCount,
    stairCount,
    dropCount,
    focusStory,
    playerStory,
    followPlayer,
    enemyRevealed,
  } = opts;

  if (storyCount <= 1) {
    return enemyRevealed ? 'Contact' : 'Flat · Fogged';
  }

  const bits: string[] = [];
  if (followPlayer && playerStory != null) {
    bits.push(`${labelForStory(playerStory)} · Follow`);
  } else if (focusStory != null) {
    bits.push(`View ${labelForStory(focusStory)}`);
    if (playerStory != null && playerStory !== focusStory) {
      bits.push(`You ${labelForStory(playerStory)}`);
    }
  } else {
    bits.push(`${storyCount} floors`);
  }

  if (stairCount > 0) bits.push('stairs');
  if (dropCount > 0) bits.push('overlooks');
  if (enemyRevealed) bits.push('Contact');

  return bits.join(' · ');
}

export function countConnectors(
  connectors: readonly { kind: string }[]
): { stairs: number; drops: number } {
  let stairs = 0;
  let drops = 0;
  for (const c of connectors) {
    if (c.kind === 'stair' || c.kind === 'slope') stairs++;
    else if (c.kind === 'drop') drops++;
  }
  return { stairs, drops };
}
