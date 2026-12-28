/** Deterministic [0,1) PRNG from a 32-bit seed. */
export function mulberry32(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/** Parse free-text seed (number or string hash) → u32. Empty → random. */
export function parseSeedInput(raw: string | null | undefined): number {
  if (raw == null || raw.trim() === '') {
    return (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
  }
  const trimmed = raw.trim();
  const asNum = Number(trimmed);
  if (Number.isFinite(asNum) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
    return asNum >>> 0 || 1;
  }
  // FNV-1a style hash for string seeds
  let h = 2166136261;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0 || 1;
}

/** Parse `?seed=` from URL — numeric or string hashed to u32. */
export function seedFromUrl(search?: string): number {
  const q =
    search ??
    (typeof location !== 'undefined' ? location.search : '');
  const raw = new URLSearchParams(q).get('seed');
  if (raw == null || raw === '') {
    return (Date.now() ^ (Math.random() * 0x7fffffff)) >>> 0;
  }
  return parseSeedInput(raw);
}
