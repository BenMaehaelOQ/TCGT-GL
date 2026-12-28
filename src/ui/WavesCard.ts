/**
 * WavesCard — vanilla DOM port of cog-works WavesCard.
 * Inline styles only (canonical WavesTCG layout). No React.
 * Types/parsers live in data/wavesCardTypes (ARCH-016 — no deck→ui).
 */

export type { StatOrb, WavesCardData } from '../data/wavesCardTypes';
export { parseManaCost, parseStat } from '../data/wavesCardTypes';
import type { StatOrb, WavesCardData } from '../data/wavesCardTypes';

const FONTS = "'Cinzel', serif";
const MONO = "'DM Mono', monospace";
const FLAVOR = "'Crimson Text', serif";

function esc(s?: string): string {
  return (s || '').replace(/\n/g, ' ');
}

function resolveArt(card: WavesCardData, artSrc?: string): string {
  if (artSrc) return artSrc;
  if (!card.image) return '';
  if (card.image.startsWith('/images/card-images/')) {
    const fname = card.image.split('/').pop();
    return `/images/card-images/arts/${fname}`;
  }
  if (card.image.startsWith('/images/')) {
    const fname = card.image.split('/').pop();
    return `/images/card-images/arts/${fname}`;
  }
  return card.image;
}

/**
 * Render a WavesTCG card into `host` (replaces children).
 * @param width width in px (height = 4/3 aspect)
 */
export function renderWavesCard(
  host: HTMLElement,
  card: WavesCardData,
  opts: { width?: number; artSrc?: string; className?: string } = {}
): void {
  const width = opts.width ?? 160;
  const s = width / 400;
  const t = card.theme || {};
  const hp = card.hp || {
    value: '0',
    color: 'radial-gradient(circle, #dc143c, #8b0000)',
    textColor: '#fff',
  };
  const crit = card.crit || {
    value: '0',
    color: 'radial-gradient(circle, #32cd32, #228b22)',
    textColor: '#fff',
  };
  const manaArr = Array.isArray(card.manaCost)
    ? card.manaCost
    : card.manaCost
      ? [card.manaCost]
      : [];
  const imgUrl = resolveArt(card, opts.artSrc);
  const atk = card.stats?.attack ?? 0;
  const def = card.stats?.defense ?? 0;

  const orbSize = 28 * s;
  const orbGap = 4 * s;

  const root = document.createElement('div');
  if (opts.className) root.className = opts.className;
  Object.assign(root.style, {
    width: `${width}px`,
    maxWidth: '100%',
    aspectRatio: '3/4',
    border: `${5 * s}px solid #1a1a1a`,
    borderRadius: `${14 * s}px`,
    overflow: 'hidden',
    background:
      esc(t.background) || 'linear-gradient(145deg, #2a2a2a, #1a1a1a)',
    display: 'flex',
    flexDirection: 'column',
    fontFamily: FONTS,
    boxShadow: `0 ${10 * s}px ${40 * s}px rgba(0,0,0,0.15)`,
    position: 'relative',
    flexShrink: '0',
  } as CSSStyleDeclaration);

  // Header
  const header = el('div', {
    padding: `${10 * s}px ${14 * s}px`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    background: esc(t.header?.background) || 'rgba(0,0,0,0.3)',
    color: t.header?.color || '#fff',
    textShadow: t.header?.textShadow || 'none',
    boxShadow: esc(t.header?.boxShadow || 'none'),
    borderBottom: `${3 * s}px solid #1a1a2e`,
  });

  const left = el('div');
  const orbs = el('div', {
    display: 'flex',
    gap: `${orbGap}px`,
    marginBottom: `${4 * s}px`,
  });
  orbs.appendChild(makeOrb(hp, s, orbSize, 'HP'));
  for (const m of manaArr) orbs.appendChild(makeOrb(m, s, orbSize, 'MANA'));
  orbs.appendChild(
    makeOrb(
      {
        value: crit.value,
        color: 'linear-gradient(135deg, gold, orange)',
        textColor: '#000',
      },
      s,
      orbSize,
      'CRIT',
      true
    )
  );
  left.appendChild(orbs);

  const title = el('div', {
    fontSize: `${14 * s}px`,
    fontWeight: '700',
    lineHeight: '1.2',
    letterSpacing: '0.1em',
    textTransform: 'uppercase',
    display: 'flex',
    alignItems: 'baseline',
    gap: `${4 * s}px`,
  });
  title.appendChild(document.createTextNode(card.name || 'Untitled'));
  if (card.subtitle) {
    const sub = el('span', {
      fontSize: `${9 * s}px`,
      fontWeight: '500',
      opacity: '0.7',
      letterSpacing: '0.05em',
      textTransform: 'none',
    });
    sub.textContent = card.subtitle;
    title.appendChild(sub);
  }
  left.appendChild(title);
  header.appendChild(left);

  const lvl = el('div', {
    padding: `${4 * s}px ${8 * s}px`,
    borderRadius: `${12 * s}px`,
    fontSize: `${11 * s}px`,
    fontWeight: '700',
    background: t.stat?.background || 'rgba(255,255,255,0.2)',
    color: t.stat?.color || '#fff',
    border: t.stat?.border || 'none',
  });
  lvl.textContent = `LVL ${card.level || '★'}`;
  header.appendChild(lvl);
  root.appendChild(header);

  // Image
  const imgArea = el('div', {
    height: '40%',
    width: `calc(100% - ${20 * s}px)`,
    margin: `${8 * s}px ${10 * s}px`,
    borderRadius: `${8 * s}px`,
    overflow: 'hidden',
    background: esc(t.imageArea?.background) || 'rgba(0,0,0,0.2)',
    border: t.imageArea?.border || 'none',
    boxShadow: esc(t.imageArea?.boxShadow || 'none'),
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: '0',
  });
  if (imgUrl) {
    const img = document.createElement('img');
    img.src = imgUrl;
    img.alt = card.name;
    Object.assign(img.style, {
      width: '100%',
      height: '100%',
      objectFit: 'cover',
      transform: 'scale(1.1)',
    });
    imgArea.appendChild(img);
  } else {
    const ph = el('div', {
      color: 'rgba(255,255,255,0.3)',
      fontSize: `${13 * s}px`,
      textAlign: 'center',
    });
    ph.textContent = 'No Image';
    imgArea.appendChild(ph);
  }
  root.appendChild(imgArea);

  // Type + ATK/DEF
  const typeRow = el('div', {
    padding: `${10 * s}px ${14 * s}px`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    background: esc(t.typeSection?.background) || 'rgba(0,0,0,0.3)',
    color: t.typeSection?.color || '#fff',
    fontSize: `${11 * s}px`,
    fontWeight: '600',
    textShadow: t.typeSection?.textShadow || 'none',
    borderTop: `${2 * s}px solid #1a1a2e`,
    borderBottom: `${2 * s}px solid #1a1a2e`,
  });
  const typeLabel = el('div', { textTransform: 'uppercase' });
  typeLabel.textContent = card.type || 'Creature';
  typeRow.appendChild(typeLabel);
  const stats = el('div', { display: 'flex', gap: `${8 * s}px` });
  for (const [label, val] of [
    ['ATK', atk],
    ['DEF', def],
  ] as const) {
    const badge = el('div', {
      padding: `${4 * s}px ${8 * s}px`,
      borderRadius: `${4 * s}px`,
      fontSize: `${10 * s}px`,
      fontWeight: 'bold',
      background: t.stat?.background || 'rgba(255,255,255,0.2)',
      border: t.stat?.border || 'none',
      color: t.stat?.color || '#fff',
      textShadow: `${1 * s}px ${1 * s}px ${2 * s}px rgba(0,0,0,0.8)`,
    });
    badge.textContent = `${label}: ${val}`;
    stats.appendChild(badge);
  }
  typeRow.appendChild(stats);
  root.appendChild(typeRow);

  // Flavor
  const flavor = el('div', {
    padding: `${12 * s}px ${16 * s}px`,
    background: esc(t.flavorText?.background) || 'rgba(0,0,0,0.2)',
    color: t.flavorText?.color || '#ccc',
    fontSize: `${12 * s}px`,
    fontStyle: 'italic',
    lineHeight: '1.3',
    fontFamily: FLAVOR,
    textAlign: 'center',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexGrow: '1',
    position: 'relative',
    borderBottom: t.flavorText?.border || 'none',
  });
  const qL = el('div', {
    position: 'absolute',
    top: '0',
    left: `${8 * s}px`,
    fontSize: `${28 * s}px`,
    opacity: '0.4',
  });
  qL.textContent = '"';
  const body = el('div', {
    display: '-webkit-box',
    webkitLineClamp: '4',
    webkitBoxOrient: 'vertical',
    overflow: 'hidden',
    whiteSpace: 'pre-line',
  } as any);
  if (card.moveName) {
    const mv = el('div', {
      fontWeight: '700',
      fontStyle: 'normal',
      marginBottom: `${4 * s}px`,
      color: '#fff',
    });
    mv.textContent = card.moveName;
    body.appendChild(mv);
  }
  body.appendChild(
    document.createTextNode(card.flavorText || 'No flavor text yet...')
  );
  const qR = el('div', {
    position: 'absolute',
    bottom: `${-8 * s}px`,
    right: `${8 * s}px`,
    fontSize: `${28 * s}px`,
    opacity: '0.4',
  });
  qR.textContent = '"';
  flavor.append(qL, body, qR);
  root.appendChild(flavor);

  // Bottom
  const bottom = el('div', {
    padding: `${10 * s}px ${14 * s}px`,
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    background: esc(t.bottomSection?.background) || 'rgba(0,0,0,0.3)',
  });
  const artist = el('div', {
    fontSize: `${10 * s}px`,
    color: t.flavorText?.color || '#888',
    fontFamily: FONTS,
    opacity: '0.8',
  });
  artist.textContent = card.artist || '◆Waves TCG◆';
  const rarity = el('div', {
    padding: `${4 * s}px ${10 * s}px`,
    borderRadius: `${8 * s}px`,
    fontSize: `${10 * s}px`,
    fontWeight: '700',
    background:
      esc(t.rarity?.background) || 'linear-gradient(135deg, gold, orange)',
    color: t.rarity?.color || '#000',
    border: t.rarity?.border || `${2 * s}px solid #1a1a1a`,
    boxShadow: esc(t.rarity?.boxShadow || 'none'),
    fontFamily: FONTS,
    letterSpacing: '0.1em',
  });
  rarity.textContent = card.rarity || '★1/1★';
  bottom.append(artist, rarity);
  root.appendChild(bottom);

  host.replaceChildren(root);
}

function makeOrb(
  orb: StatOrb,
  s: number,
  size: number,
  label: string,
  gold = false
): HTMLElement {
  const d = el('div', {
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '50%',
    background: orb.color,
    border: `${2 * s}px solid #1a1a1a`,
    boxShadow: gold
      ? `0 ${2 * s}px ${4 * s}px rgba(0,0,0,0.4), inset 0 -${1 * s}px ${2 * s}px rgba(0,0,0,0.3), 0 0 ${10 * s}px rgba(255,215,0,0.5)`
      : `0 ${2 * s}px ${4 * s}px rgba(0,0,0,0.4), inset 0 -${1 * s}px ${2 * s}px rgba(0,0,0,0.3)`,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    color: orb.textColor || (gold ? '#000' : '#fff'),
  });
  const lb = el('span', {
    fontSize: `${6 * s}px`,
    fontWeight: '800',
    color: gold ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.7)',
    fontFamily: FONTS,
    letterSpacing: '0.05em',
    lineHeight: '1',
  });
  lb.textContent = label;
  const val = el('span', {
    fontSize: `${12 * s}px`,
    fontWeight: '900',
    fontFamily: MONO,
    lineHeight: '1',
    color: gold ? '#000' : undefined,
    textShadow: gold
      ? `0 ${1 * s}px ${2 * s}px rgba(255,215,0,0.6)`
      : `0 ${1 * s}px ${2 * s}px rgba(0,0,0,0.6)`,
  });
  val.textContent = orb.value;
  d.append(lb, val);
  return d;
}

function el(
  tag: string,
  styles?: Record<string, string | undefined>
): HTMLElement {
  const node = document.createElement(tag);
  if (styles) {
    for (const [k, v] of Object.entries(styles)) {
      if (v != null) (node.style as any)[k] = v;
    }
  }
  return node;
}
