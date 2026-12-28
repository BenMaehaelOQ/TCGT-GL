/**
 * Tiny Web Audio stings for ward (no asset files).
 * Fail-soft if AudioContext unavailable.
 */

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (typeof AudioContext === 'undefined' && typeof (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext === 'undefined') {
    return null;
  }
  if (!ctx) {
    const C =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    try {
      ctx = new C();
    } catch {
      return null;
    }
  }
  return ctx;
}

function beep(
  freq: number,
  dur: number,
  type: OscillatorType,
  gain = 0.06,
  freqEnd?: number
): void {
  const c = ac();
  if (!c) return;
  void c.resume?.();
  const t0 = c.currentTime;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (freqEnd != null) {
    o.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + dur);
  }
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(c.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

/** Soft loop-ish blip while charging (call sparingly, e.g. on integer ring). */
export function wardChargeTick(): void {
  beep(420, 0.06, 'sine', 0.035, 520);
}

/** Dome arms / release. */
export function wardCommit(): void {
  beep(180, 0.12, 'triangle', 0.07, 320);
  beep(540, 0.08, 'sine', 0.04, 280);
}

/** Soft cancel (F / body lock). */
export function wardCancelSoft(): void {
  beep(300, 0.09, 'sine', 0.04, 120);
}

/** Hit while channeling. */
export function wardShatterChannel(): void {
  beep(160, 0.14, 'sawtooth', 0.05, 60);
}

/** Full bank break. */
export function wardBreakFull(): void {
  beep(90, 0.22, 'sawtooth', 0.08, 40);
  beep(700, 0.1, 'square', 0.03, 200);
}

/** Absorb chip (partial). */
export function wardChip(): void {
  beep(520, 0.05, 'triangle', 0.04, 200);
}
