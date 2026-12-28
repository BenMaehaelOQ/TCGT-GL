import { afterEach, describe, expect, it } from 'vitest';
import {
  BINDINGS,
  DEFAULT_BINDINGS,
  applyBindings,
  codeLabel,
  parseBindingsCookie,
  resetBindingsToDefault,
  serializeBindingsCookie,
  snapshotBindings,
} from './bindings';

describe('bindings', () => {
  afterEach(() => {
    resetBindingsToDefault();
  });

  it('codeLabel strips Key/Digit prefixes', () => {
    expect(codeLabel('KeyW')).toBe('W');
    expect(codeLabel('Digit1')).toBe('1');
    expect(codeLabel('Space')).toBe('Space');
  });

  it('applyBindings mutates live map and reset restores defaults', () => {
    applyBindings({ jump: 'KeyJ' });
    expect(BINDINGS.jump).toBe('KeyJ');
    resetBindingsToDefault();
    expect(BINDINGS.jump).toBe(DEFAULT_BINDINGS.jump);
  });

  it('cookie payload round-trip rejects Escape', () => {
    applyBindings({ crouch: 'KeyC', melee: 'KeyV' });
    const encoded = serializeBindingsCookie(snapshotBindings());
    resetBindingsToDefault();
    const parsed = parseBindingsCookie(encoded);
    expect(parsed).not.toBeNull();
    applyBindings(parsed!);
    expect(BINDINGS.crouch).toBe('KeyC');
    expect(BINDINGS.melee).toBe('KeyV');
    // Escape must never land in bind map (reserved)
    const dirty = parseBindingsCookie(
      encodeURIComponent(JSON.stringify({ jump: 'Escape', crouch: 'KeyZ' }))
    );
    expect(dirty?.jump).toBeUndefined();
    expect(dirty?.crouch).toBe('KeyZ');
  });
});
