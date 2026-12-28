/**
 * Rebindable gameplay keys.
 * Dodge: Shift (or rebind) single-tap, plus optional double-tap WASD.
 * Run is default move speed — no walk key.
 */

export type BindKey =
  | 'moveForward'
  | 'moveBack'
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'sprint'
  | 'crouch'
  | 'melee'
  | 'lookLeft'
  | 'lookRight'
  | 'lookUp'
  | 'lookDown';

export type Bindings = Record<BindKey, string>;

export const BIND_LABELS: Record<BindKey, string> = {
  moveForward: 'Move Forward',
  moveBack: 'Move Back',
  moveLeft: 'Strafe Left',
  moveRight: 'Strafe Right',
  jump: 'Jump',
  /** Bound key: dodge / roll / air-dodge (was sprint). */
  sprint: 'Dodge / Roll',
  crouch: 'Crouch / Fast-Fall',
  melee: 'Melee',
  lookLeft: 'Look Left',
  lookRight: 'Look Right',
  lookUp: 'Look Up',
  lookDown: 'Look Down',
};

export const MOVE_BIND_ORDER: BindKey[] = [
  'moveForward',
  'moveBack',
  'moveLeft',
  'moveRight',
];

export const DEFAULT_BINDINGS: Bindings = {
  moveForward: 'KeyW',
  moveBack: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  crouch: 'KeyX',
  melee: 'KeyF',
  lookLeft: 'ArrowLeft',
  lookRight: 'ArrowRight',
  lookUp: 'ArrowUp',
  lookDown: 'ArrowDown',
};

/** rad/s for held arrow look. */
/** Arrow / held look (rad/s). +15% vs prior 2.1 / 1.4. */
export const LOOK_YAW_SPEED = 2.415;
export const LOOK_PITCH_SPEED = 1.61;

/** Mutable live map (settings can overwrite later). */
export const BINDINGS: Bindings = { ...DEFAULT_BINDINGS };

const COOKIE_NAME = 'cs_bindings_v1';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 400; // ~13 months

export function allBindKeys(): BindKey[] {
  return Object.keys(DEFAULT_BINDINGS) as BindKey[];
}

/** Human-ish label for a KeyboardEvent.code. */
export function codeLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'Space';
  if (code === 'ShiftLeft') return 'L-Shift';
  if (code === 'ShiftRight') return 'R-Shift';
  if (code.startsWith('Arrow')) return code.slice(5);
  return code;
}

export function applyBindings(partial: Partial<Bindings>): void {
  for (const k of allBindKeys()) {
    const v = partial[k];
    if (typeof v === 'string' && v.length > 0) BINDINGS[k] = v;
  }
}

export function snapshotBindings(): Bindings {
  return { ...BINDINGS };
}

export function resetBindingsToDefault(): void {
  applyBindings(DEFAULT_BINDINGS);
}

/** Encode bindings for cookie storage (pure). */
export function serializeBindingsCookie(b: Bindings = BINDINGS): string {
  return encodeURIComponent(JSON.stringify(b));
}

/** Decode cookie payload → partial binds (pure). Escape never appears. */
export function parseBindingsCookie(
  encoded: string
): Partial<Bindings> | null {
  try {
    const data = JSON.parse(decodeURIComponent(encoded)) as Partial<Bindings>;
    if (!data || typeof data !== 'object') return null;
    // Strip reserved / non-string
    const out: Partial<Bindings> = {};
    for (const k of allBindKeys()) {
      const v = data[k];
      if (typeof v === 'string' && v.length > 0 && v !== 'Escape') {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return null;
  }
}

/** Load cookie into BINDINGS (call once at boot). */
export function loadBindingsFromCookie(): void {
  if (typeof document === 'undefined') return;
  try {
    const m = document.cookie.match(
      new RegExp(`(?:^|; )${COOKIE_NAME}=([^;]*)`)
    );
    if (!m?.[1]) return;
    const data = parseBindingsCookie(m[1]);
    if (data) applyBindings(data);
  } catch {
    /* ignore corrupt cookie */
  }
}

/** Persist current BINDINGS. */
export function saveBindingsToCookie(): void {
  if (typeof document === 'undefined') return;
  const payload = serializeBindingsCookie(BINDINGS);
  document.cookie = `${COOKIE_NAME}=${payload};path=/;max-age=${COOKIE_MAX_AGE};SameSite=Lax`;
}

export function isMoveCode(code: string): boolean {
  return MOVE_BIND_ORDER.some((k) => BINDINGS[k] === code);
}

export function moveAxisFromCodes(down: ReadonlySet<string>): {
  x: number;
  z: number;
} {
  let x = 0;
  let z = 0;
  if (down.has(BINDINGS.moveForward)) z -= 1;
  if (down.has(BINDINGS.moveBack)) z += 1;
  if (down.has(BINDINGS.moveLeft)) x -= 1;
  if (down.has(BINDINGS.moveRight)) x += 1;
  return { x, z };
}
