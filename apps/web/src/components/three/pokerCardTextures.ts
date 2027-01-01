import * as THREE from 'three';
import { formatRankShort, type PokerCard, type PokerSuit } from '../../lib/pokerEngine';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';

export interface PokerCardTextureOptions {
  quality?: ResolvedGraphicsTier;
  fourColorDeck?: boolean;
}

interface CachedFaceEntry {
  texture: THREE.CanvasTexture;
  card: PokerCard;
  isLoRes: boolean;
  fourColorDeck: boolean;
}

interface CachedBackEntry {
  texture: THREE.CanvasTexture;
  isLoRes: boolean;
}

const cardFaceTexCache = new Map<string, CachedFaceEntry>();
const cardBackTexCache = new Map<string, CachedBackEntry>();
let cardRoughnessCache: THREE.CanvasTexture | null = null;
let pokerFontsRefreshScheduled = false;

export function getSuitInkColor(suit: PokerSuit, fourColorDeck = false): string {
  if (fourColorDeck) {
    if (suit === 'H') return '#7c1412'; // Deep casino crimson
    if (suit === 'D') return '#124899'; // Crisp cobalt blue
    if (suit === 'C') return '#0b5e34'; // Deep emerald green
    return '#111318'; // Obsidian spade
  }
  return suit === 'H' || suit === 'D' ? '#7c1412' : '#111318';
}

function isRedAccentSuit(suit: PokerSuit, fourColorDeck = false): boolean {
  if (fourColorDeck) return suit === 'H';
  return suit === 'H' || suit === 'D';
}

/**
 * Procedural vector Bézier suit pips — razor-sharp and identical across every OS/browser
 * without relying on inconsistent Unicode emoji or serif font fallback glyphs.
 */
export function drawVectorSuitPip(
  ctx: CanvasRenderingContext2D,
  suit: PokerSuit,
  cx: number,
  cy: number,
  size: number,
  color: string,
  inverted = false,
): void {
  const r = size * 0.5;
  ctx.save();
  ctx.translate(cx, cy);
  if (inverted) ctx.rotate(Math.PI);
  ctx.fillStyle = color;

  if (suit === 'H') {
    ctx.beginPath();
    ctx.moveTo(0, -0.34 * r);
    ctx.bezierCurveTo(-0.08 * r, -0.96 * r, -0.98 * r, -0.94 * r, -0.94 * r, -0.18 * r);
    ctx.bezierCurveTo(-0.9 * r, 0.34 * r, -0.34 * r, 0.64 * r, 0, 0.96 * r);
    ctx.bezierCurveTo(0.34 * r, 0.64 * r, 0.9 * r, 0.34 * r, 0.94 * r, -0.18 * r);
    ctx.bezierCurveTo(0.98 * r, -0.94 * r, 0.08 * r, -0.96 * r, 0, -0.34 * r);
    ctx.closePath();
    ctx.fill();
  } else if (suit === 'D') {
    ctx.beginPath();
    ctx.moveTo(0, -0.96 * r);
    ctx.quadraticCurveTo(0.3 * r, -0.32 * r, 0.78 * r, 0);
    ctx.quadraticCurveTo(0.3 * r, 0.32 * r, 0, 0.96 * r);
    ctx.quadraticCurveTo(-0.3 * r, 0.32 * r, -0.78 * r, 0);
    ctx.quadraticCurveTo(-0.3 * r, -0.32 * r, 0, -0.96 * r);
    ctx.closePath();
    ctx.fill();
  } else if (suit === 'S') {
    // Upper spade blade
    ctx.beginPath();
    ctx.moveTo(0, -0.96 * r);
    ctx.bezierCurveTo(-0.36 * r, -0.58 * r, -0.96 * r, -0.22 * r, -0.92 * r, 0.22 * r);
    ctx.bezierCurveTo(-0.88 * r, 0.6 * r, -0.34 * r, 0.68 * r, -0.05 * r, 0.32 * r);
    ctx.lineTo(0, 0.24 * r);
    ctx.lineTo(0.05 * r, 0.32 * r);
    ctx.bezierCurveTo(0.34 * r, 0.68 * r, 0.88 * r, 0.6 * r, 0.92 * r, 0.22 * r);
    ctx.bezierCurveTo(0.96 * r, -0.22 * r, 0.36 * r, -0.58 * r, 0, -0.96 * r);
    ctx.closePath();
    ctx.fill();

    // Flared classic casino stem
    ctx.beginPath();
    ctx.moveTo(-0.08 * r, 0.2 * r);
    ctx.quadraticCurveTo(-0.1 * r, 0.68 * r, -0.38 * r, 0.94 * r);
    ctx.lineTo(0.38 * r, 0.94 * r);
    ctx.quadraticCurveTo(0.1 * r, 0.68 * r, 0.08 * r, 0.2 * r);
    ctx.closePath();
    ctx.fill();
  } else {
    // Classic three-lobe trefoil club
    ctx.beginPath();
    ctx.arc(0, -0.46 * r, 0.4 * r, 0, Math.PI * 2);
    ctx.arc(-0.46 * r, 0.12 * r, 0.39 * r, 0, Math.PI * 2);
    ctx.arc(0.46 * r, 0.12 * r, 0.39 * r, 0, Math.PI * 2);
    ctx.arc(0, 0.02 * r, 0.24 * r, 0, Math.PI * 2);
    ctx.fill();

    // Flared stem
    ctx.beginPath();
    ctx.moveTo(-0.09 * r, 0.16 * r);
    ctx.quadraticCurveTo(-0.1 * r, 0.68 * r, -0.38 * r, 0.94 * r);
    ctx.lineTo(0.38 * r, 0.94 * r);
    ctx.quadraticCurveTo(0.1 * r, 0.68 * r, 0.09 * r, 0.16 * r);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

function drawVectorCrown(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  rank: number,
  color: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.4;
  ctx.lineJoin = 'round';

  // Crown base band
  ctx.beginPath();
  ctx.roundRect(-28, 8, 56, 9, 3);
  ctx.fill();

  if (rank === 13) {
    // King: bold 5-peak imperial crown with central finial cross
    ctx.beginPath();
    ctx.moveTo(-26, 8);
    ctx.lineTo(-30, -10);
    ctx.lineTo(-14, 0);
    ctx.lineTo(0, -18);
    ctx.lineTo(14, 0);
    ctx.lineTo(30, -10);
    ctx.lineTo(26, 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-2.5, -28, 5, 11);
    ctx.fillRect(-7, -24, 14, 4);
  } else if (rank === 12) {
    // Queen: graceful coronet with pearl tips
    ctx.beginPath();
    ctx.moveTo(-25, 8);
    ctx.lineTo(-28, -9);
    ctx.lineTo(-13, 1);
    ctx.lineTo(0, -16);
    ctx.lineTo(13, 1);
    ctx.lineTo(28, -9);
    ctx.lineTo(25, 8);
    ctx.closePath();
    ctx.fill();
    for (const [px, py] of [
      [-28, -12],
      [0, -20],
      [28, -12],
    ] as const) {
      ctx.beginPath();
      ctx.arc(px, py, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // Jack: heraldic 3-point coronet
    ctx.beginPath();
    ctx.moveTo(-24, 8);
    ctx.lineTo(-22, -8);
    ctx.lineTo(-8, 1);
    ctx.lineTo(0, -14);
    ctx.lineTo(8, 1);
    ctx.lineTo(22, -8);
    ctx.lineTo(24, 8);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Matte-satin air-cushion casino linen roughness map (cached).
 * Calibrated base rgb(142) (~0.56 roughness) with woven linen dimples 112/176 (0.44..0.69)
 * so specular highlights stay silky matte-satin with ZERO white glare washing out pips!
 */
export function getPokerCardRoughnessMap(): THREE.CanvasTexture {
  if (cardRoughnessCache) return cardRoughnessCache;
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgb(142, 142, 142)';
  ctx.fillRect(0, 0, s, s);

  for (let y = 0; y < s; y += 4) {
    for (let x = 0; x < s; x += 4) {
      const dimple = (x + y) % 8 === 0 ? 176 : 112;
      ctx.fillStyle = `rgb(${dimple}, ${dimple}, ${dimple})`;
      ctx.fillRect(x, y, 2, 2);
    }
  }
  // Subtle orthogonal linen cross-threads
  ctx.fillStyle = 'rgba(156, 156, 156, 0.35)';
  for (let i = 0; i < s; i += 8) {
    ctx.fillRect(0, i, s, 1);
    ctx.fillRect(i, 0, 1, s);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 4);
  tex.needsUpdate = true;
  cardRoughnessCache = tex;
  return tex;
}

const PIP_LAYOUTS: Record<number, { size: number; pts: ReadonlyArray<readonly [number, number, boolean]> }> = {
  2: {
    size: 112,
    pts: [
      [256, 166, false],
      [256, 554, true],
    ],
  },
  3: {
    size: 106,
    pts: [
      [256, 158, false],
      [256, 360, false],
      [256, 562, true],
    ],
  },
  4: {
    size: 104,
    pts: [
      [186, 164, false],
      [326, 164, false],
      [186, 556, true],
      [326, 556, true],
    ],
  },
  5: {
    size: 100,
    pts: [
      [186, 160, false],
      [326, 160, false],
      [256, 360, false],
      [186, 560, true],
      [326, 560, true],
    ],
  },
  6: {
    size: 98,
    pts: [
      [186, 156, false],
      [326, 156, false],
      [186, 360, false],
      [326, 360, false],
      [186, 564, true],
      [326, 564, true],
    ],
  },
  7: {
    size: 94,
    pts: [
      [186, 154, false],
      [326, 154, false],
      [256, 256, false],
      [186, 360, false],
      [326, 360, false],
      [186, 566, true],
      [326, 566, true],
    ],
  },
  8: {
    size: 90,
    pts: [
      [186, 152, false],
      [326, 152, false],
      [256, 256, false],
      [186, 360, false],
      [326, 360, false],
      [256, 464, true],
      [186, 568, true],
      [326, 568, true],
    ],
  },
  9: {
    size: 84,
    pts: [
      [184, 148, false],
      [328, 148, false],
      [184, 288, false],
      [328, 288, false],
      [256, 360, false],
      [184, 432, true],
      [328, 432, true],
      [184, 572, true],
      [328, 572, true],
    ],
  },
  10: {
    size: 80,
    pts: [
      [184, 146, false],
      [328, 146, false],
      [256, 218, false],
      [184, 290, false],
      [328, 290, false],
      [184, 430, true],
      [328, 430, true],
      [256, 502, true],
      [184, 574, true],
      [328, 574, true],
    ],
  },
};

function drawCornerIndex(
  ctx: CanvasRenderingContext2D,
  rankStr: string,
  suit: PokerSuit,
  ink: string,
  x: number,
  y: number,
  inverted: boolean,
): void {
  ctx.save();
  ctx.translate(x, y);
  if (inverted) ctx.rotate(Math.PI);

  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';

  if (rankStr === '10') {
    // Condensed horizontal scale (0.82) so "10" never crowds borders or center pips!
    ctx.save();
    ctx.scale(0.82, 1.0);
    ctx.font = '900 84px "IBM Plex Mono", Georgia, serif';
    ctx.fillText(rankStr, 0, 0);
    ctx.restore();
  } else {
    ctx.font = '900 86px "IBM Plex Mono", Georgia, serif';
    ctx.fillText(rankStr, 0, 0);
  }

  drawVectorSuitPip(ctx, suit, 0, 118, 60, ink, false);
  ctx.restore();
}

function drawPokerCardFaceCanvas(
  card: PokerCard,
  isLoRes: boolean,
  fourColorDeck: boolean,
): HTMLCanvasElement {
  const w = isLoRes ? 256 : 512;
  const h = isLoRes ? 360 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Work in canonical 512x720 design coordinates cleanly across tiers
  ctx.save();
  ctx.scale(w / 512, h / 720);

  // Full-bleed bone-linen base fill — ZERO transparent/black corners on 3D mesh!
  ctx.fillStyle = '#e6dcc6';
  ctx.fillRect(0, 0, 512, 720);

  // Warm bone-linen cardstock gradient (#f0eadc -> #ebe4d6 -> #e1d7c2)
  const grad = ctx.createLinearGradient(0, 0, 512, 720);
  grad.addColorStop(0, '#f0eadc');
  grad.addColorStop(0.52, '#ebe4d6');
  grad.addColorStop(1, '#e1d7c2');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 700, 32);
  ctx.fill();

  // Subtle air-cushion linen fiber texture
  if (!isLoRes) {
    ctx.strokeStyle = 'rgba(118, 94, 62, 0.04)';
    ctx.lineWidth = 1;
    for (let y = 18; y < 704; y += 12) {
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(496, y);
      ctx.stroke();
    }
  }

  // Subtle hairline outer card border
  ctx.strokeStyle = 'rgba(92, 70, 44, 0.28)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, 696, 30);
  ctx.stroke();

  const ink = getSuitInkColor(card.suit, fourColorDeck);
  const rankStr = formatRankShort(card.rank);
  const goldAccent = '#b88b36';

  // Top-left & inverted bottom-right jumbo corner indices
  drawCornerIndex(ctx, rankStr, card.suit, ink, 66, 34, false);
  drawCornerIndex(ctx, rankStr, card.suit, ink, 512 - 66, 720 - 34, true);

  // Centerpiece artwork
  if (card.rank === 14) {
    // Ornate casino Ace medallion + huge crisp vector pip
    ctx.save();
    ctx.strokeStyle = isRedAccentSuit(card.suit, fourColorDeck)
      ? 'rgba(124, 20, 18, 0.24)'
      : 'rgba(184, 139, 54, 0.44)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.roundRect(120, 96, 272, 528, 18);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(256, 360, 118, 0, Math.PI * 2);
    ctx.fillStyle = isRedAccentSuit(card.suit, fourColorDeck)
      ? 'rgba(124, 20, 18, 0.06)'
      : 'rgba(184, 139, 54, 0.1)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.62)';
    ctx.lineWidth = 4;
    ctx.stroke();

    // Inner compass filigree ring on Ace of Spades
    if (card.suit === 'S') {
      ctx.setLineDash([7, 7]);
      ctx.beginPath();
      ctx.arc(256, 360, 132, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(184, 139, 54, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();

    drawVectorSuitPip(ctx, card.suit, 256, 360, 198, ink, false);
  } else if (card.rank >= 11) {
    // Royal Court Card (J / Q / K) — crisp heirloom casino frame + mirrored crowns + bold serif
    const courtGrad = ctx.createLinearGradient(124, 96, 388, 624);
    courtGrad.addColorStop(
      0,
      isRedAccentSuit(card.suit, fourColorDeck)
        ? 'rgba(124, 20, 18, 0.10)'
        : 'rgba(20, 32, 48, 0.09)',
    );
    courtGrad.addColorStop(0.5, 'rgba(184, 139, 54, 0.08)');
    courtGrad.addColorStop(1, 'rgba(184, 139, 54, 0.18)');

    ctx.fillStyle = courtGrad;
    ctx.beginPath();
    ctx.roundRect(122, 96, 268, 528, 16);
    ctx.fill();

    // Double antique-gold court border
    ctx.strokeStyle = goldAccent;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(132, 106, 248, 508, 10);
    ctx.stroke();

    // Diagonal satin sash divider
    ctx.save();
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.34)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(136, 480);
    ctx.lineTo(376, 240);
    ctx.stroke();
    ctx.restore();

    // Top upright & bottom inverted procedural gold crowns
    drawVectorCrown(ctx, 256, 174, 1.35, card.rank, '#b2812b');
    ctx.save();
    ctx.translate(256, 546);
    ctx.rotate(Math.PI);
    drawVectorCrown(ctx, 0, 0, 1.35, card.rank, '#b2812b');
    ctx.restore();

    // Opposite corner court suit pips inside frame
    drawVectorSuitPip(ctx, card.suit, 344, 152, 44, ink, false);
    drawVectorSuitPip(ctx, card.suit, 168, 568, 44, ink, true);

    // Bold royal serif center rank
    ctx.fillStyle = ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 176px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(rankStr, 256, 366);

    // Subtle crown-band pips flanking center
    drawVectorSuitPip(ctx, card.suit, 168, 256, 48, ink, false);
    drawVectorSuitPip(ctx, card.suit, 344, 464, 48, ink, true);
  } else {
    // Classic full-opacity casino pip layouts (2 through 10) — zero faint watermarks!
    ctx.save();
    ctx.strokeStyle = 'rgba(162, 132, 82, 0.22)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(126, 92, 260, 536, 14);
    ctx.stroke();
    ctx.restore();

    const layout = PIP_LAYOUTS[card.rank];
    if (layout) {
      for (const [px, py, inv] of layout.pts) {
        drawVectorSuitPip(ctx, card.suit, px, py, layout.size, ink, inv);
      }
    }
  }

  ctx.restore();
  return canvas;
}

function drawPokerCardBackCanvas(isLoRes: boolean): HTMLCanvasElement {
  const w = isLoRes ? 256 : 512;
  const h = isLoRes ? 360 : 720;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.scale(w / 512, h / 720);

  // Full-bleed warm bone border (#e8dfc9) — ZERO transparent/black corners!
  ctx.fillStyle = '#e8dfc9';
  ctx.fillRect(0, 0, 512, 720);

  // Rich Kowloon crimson damask field (#6e1512 -> #4a0c0a -> #6b1411)
  const grad = ctx.createLinearGradient(26, 26, 486, 694);
  grad.addColorStop(0, '#6e1512');
  grad.addColorStop(0.5, '#4a0c0a');
  grad.addColorStop(1, '#6b1411');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(26, 26, 460, 668, 22);
  ctx.fill();

  // Antique gold (#d4a852) double Kowloon filigree border
  ctx.strokeStyle = '#d4a852';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(42, 42, 428, 636, 14);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(212, 168, 82, 0.52)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(56, 56, 400, 608, 10);
  ctx.stroke();

  // Subtle gold diamond lattice filigree
  ctx.strokeStyle = 'rgba(212, 168, 82, 0.24)';
  ctx.lineWidth = 2;
  for (let y = 84; y <= 636; y += 44) {
    for (let x = 84; x <= 428; x += 44) {
      ctx.beginPath();
      ctx.moveTo(x, y - 16);
      ctx.lineTo(x + 16, y);
      ctx.lineTo(x, y + 16);
      ctx.lineTo(x - 16, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Four antique gold corner flourishes
  for (const [cx, cy] of [
    [82, 82],
    [430, 82],
    [82, 638],
    [430, 638],
  ] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, 10, 0, Math.PI * 2);
    ctx.fillStyle = '#4a0c0a';
    ctx.fill();
    ctx.strokeStyle = '#d4a852';
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  // Central Kowloon crest medallion
  ctx.beginPath();
  ctx.arc(256, 360, 92, 0, Math.PI * 2);
  ctx.fillStyle = '#3b0908';
  ctx.fill();
  ctx.strokeStyle = '#d4a852';
  ctx.lineWidth = 5.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(256, 360, 80, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(212, 168, 82, 0.48)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#e7c676';
  ctx.font = '900 66px "Noto Serif TC", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('九龍', 256, 348);
  ctx.font = '800 20px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(231, 198, 118, 0.88)';
  ctx.fillText('PARLOR VR', 256, 404);

  ctx.restore();
  return canvas;
}

function schedulePokerFontRefresh(): void {
  if (pokerFontsRefreshScheduled || typeof document === 'undefined' || !('fonts' in document)) return;
  pokerFontsRefreshScheduled = true;
  void document.fonts.ready.then(() => {
    const faceQueue = Array.from(cardFaceTexCache.values());
    const backQueue = Array.from(cardBackTexCache.values());
    let fIdx = 0;
    const step = () => {
      const end = Math.min(faceQueue.length, fIdx + 4);
      for (; fIdx < end; fIdx += 1) {
        const entry = faceQueue[fIdx]!;
        entry.texture.image = drawPokerCardFaceCanvas(
          entry.card,
          entry.isLoRes,
          entry.fourColorDeck,
        );
        entry.texture.needsUpdate = true;
      }
      if (fIdx < faceQueue.length) {
        window.requestAnimationFrame(step);
      } else if (backQueue.length > 0) {
        for (const b of backQueue) {
          b.texture.image = drawPokerCardBackCanvas(b.isLoRes);
          b.texture.needsUpdate = true;
        }
      }
    };
    if (faceQueue.length > 0 || backQueue.length > 0) {
      window.requestAnimationFrame(step);
    }
  });
}

/** High-contrast luxury casino playing card face CanvasTexture (512×720 on High/Balanced, 256×360 on Potato). */
export function getPokerCardFaceTexture(
  card: PokerCard,
  options?: PokerCardTextureOptions,
): THREE.CanvasTexture {
  const isLoRes = options?.quality === 'potato';
  const fourColorDeck = Boolean(options?.fourColorDeck);
  const key = `${card.id}:${isLoRes ? 'lo' : 'hi'}:${fourColorDeck ? '4c' : '2c'}`;
  const existing = cardFaceTexCache.get(key);
  if (existing) return existing.texture;

  schedulePokerFontRefresh();
  const canvas = drawPokerCardFaceCanvas(card, isLoRes, fourColorDeck);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = isLoRes ? 2 : 8;
  tex.needsUpdate = true;
  cardFaceTexCache.set(key, { texture: tex, card, isLoRes, fourColorDeck });
  return tex;
}

/** Ornate Kowloon Crimson & Antique Gold Filigree Playing Card Back Texture (cached per tier). */
export function getPokerCardBackTexture(quality?: ResolvedGraphicsTier): THREE.CanvasTexture {
  const isLoRes = quality === 'potato';
  const key = isLoRes ? 'lo' : 'hi';
  const existing = cardBackTexCache.get(key);
  if (existing) return existing.texture;

  schedulePokerFontRefresh();
  const canvas = drawPokerCardBackCanvas(isLoRes);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = isLoRes ? 2 : 8;
  tex.needsUpdate = true;
  cardBackTexCache.set(key, { texture: tex, isLoRes });
  return tex;
}
