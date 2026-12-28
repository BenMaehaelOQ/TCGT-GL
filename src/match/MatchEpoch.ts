/**
 * Single generation counter for soft-reset / round clear.
 * Async handoffs and loads capture a token and abort when it goes stale.
 */
export class MatchEpoch {
  private v = 0;

  get value(): number {
    return this.v;
  }

  /** Snapshot for an in-flight async job. */
  capture(): number {
    return this.v;
  }

  isCurrent(token: number): boolean {
    return token === this.v;
  }

  /** Soft-reset / round start — invalidates all captured tokens. */
  bump(): number {
    this.v += 1;
    return this.v;
  }
}
