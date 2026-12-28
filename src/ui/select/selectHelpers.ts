/**
 * ARCH-015: small DOM / class-def helpers for char-select.
 */
import { getClassDef, type MageClass } from '../../ability/AbilityCatalog';

export function safeDef(cls: MageClass) {
  try {
    return getClassDef(cls);
  } catch {
    return {
      id: cls,
      name: cls,
      ability: cls,
      color: 0x888888,
    };
  }
}

export function setText(root: HTMLElement, sel: string, text: string): void {
  const el = root.querySelector(sel);
  if (el && el.textContent !== text) el.textContent = text;
}

export function escapeAttr(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function keyToCode(key: string): string {
  if (!key) return '';
  if (key === ' ') return 'Space';
  if (key === 'Enter') return 'Enter';
  if (key === 'Escape') return 'Escape';
  if (key.startsWith('Arrow')) return key;
  if (key.length === 1) {
    const ch = key.toLowerCase();
    if (ch >= 'a' && ch <= 'z') return `Key${ch.toUpperCase()}`;
    if (ch >= '0' && ch <= '9') return `Digit${ch}`;
  }
  return '';
}
