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
  quality: ResolvedGraphicsTier;
  fourColorDeck: boolean;
}

interface CachedBackEntry {
  texture: THREE.CanvasTexture;
  quality: ResolvedGraphicsTier;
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
  // Subtle luxury letterpress gradient so pips have crisp tactile ink depth
  const pipGrad = ctx.createLinearGradient(0, -r, 0, r);
  pipGrad.addColorStop(0, color);
  pipGrad.addColorStop(0.55, color);
  pipGrad.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
  ctx.fillStyle = color;

  const drawPath = () => {
    if (suit === 'H') {
      ctx.beginPath();
      ctx.moveTo(0, -0.34 * r);
      ctx.bezierCurveTo(-0.08 * r, -0.96 * r, -0.98 * r, -0.94 * r, -0.94 * r, -0.18 * r);
      ctx.bezierCurveTo(-0.9 * r, 0.34 * r, -0.34 * r, 0.64 * r, 0, 0.96 * r);
      ctx.bezierCurveTo(0.34 * r, 0.64 * r, 0.9 * r, 0.34 * r, 0.94 * r, -0.18 * r);
      ctx.bezierCurveTo(0.98 * r, -0.94 * r, 0.08 * r, -0.96 * r, 0, -0.34 * r);
      ctx.closePath();
    } else if (suit === 'D') {
      ctx.beginPath();
      ctx.moveTo(0, -0.96 * r);
      ctx.quadraticCurveTo(0.3 * r, -0.32 * r, 0.78 * r, 0);
      ctx.quadraticCurveTo(0.3 * r, 0.32 * r, 0, 0.96 * r);
      ctx.quadraticCurveTo(-0.3 * r, 0.32 * r, -0.78 * r, 0);
      ctx.quadraticCurveTo(-0.3 * r, -0.32 * r, 0, -0.96 * r);
      ctx.closePath();
    } else if (suit === 'S') {
      ctx.beginPath();
      ctx.moveTo(0, -0.96 * r);
      ctx.bezierCurveTo(-0.36 * r, -0.58 * r, -0.96 * r, -0.22 * r, -0.92 * r, 0.22 * r);
      ctx.bezierCurveTo(-0.88 * r, 0.6 * r, -0.34 * r, 0.68 * r, -0.05 * r, 0.32 * r);
      ctx.lineTo(0, 0.24 * r);
      ctx.lineTo(0.05 * r, 0.32 * r);
      ctx.bezierCurveTo(0.34 * r, 0.68 * r, 0.88 * r, 0.6 * r, 0.92 * r, 0.22 * r);
      ctx.bezierCurveTo(0.96 * r, -0.22 * r, 0.36 * r, -0.58 * r, 0, -0.96 * r);
      ctx.closePath();
    } else {
      ctx.beginPath();
      ctx.arc(0, -0.46 * r, 0.4 * r, 0, Math.PI * 2);
      ctx.arc(-0.46 * r, 0.12 * r, 0.39 * r, 0, Math.PI * 2);
      ctx.arc(0.46 * r, 0.12 * r, 0.39 * r, 0, Math.PI * 2);
      ctx.arc(0, 0.02 * r, 0.24 * r, 0, Math.PI * 2);
    }
  };

  drawPath();
  ctx.fill();

  // Crisp subtle lower-edge shading & upper sheen for letterpress richness
  if (size >= 52) {
    ctx.save();
    drawPath();
    ctx.clip();
    const sheen = ctx.createLinearGradient(-r * 0.4, -r, r * 0.5, r);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.22)');
    sheen.addColorStop(0.38, 'rgba(255, 255, 255, 0)');
    sheen.addColorStop(1, 'rgba(0, 0, 0, 0.24)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-r, -r, r * 2, r * 2);
    ctx.restore();
  }

  // Flared stem for Spades & Clubs
  if (suit === 'S' || suit === 'C') {
    ctx.fillStyle = color;
    ctx.beginPath();
    const stemTop = suit === 'S' ? 0.2 * r : 0.16 * r;
    const stemW = suit === 'S' ? 0.08 * r : 0.09 * r;
    ctx.moveTo(-stemW, stemTop);
    ctx.quadraticCurveTo(-0.1 * r, 0.68 * r, -0.38 * r, 0.94 * r);
    ctx.lineTo(0.38 * r, 0.94 * r);
    ctx.quadraticCurveTo(0.1 * r, 0.68 * r, stemW, stemTop);
    ctx.closePath();
    ctx.fill();
  }

  void pipGrad;
  ctx.restore();
}

function drawVectorCrown(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  scale: number,
  rank: number,
  color: string,
  accentColor = '#8f1616',
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  // Rich metallic gold gradient across the crown
  const goldGrad = ctx.createLinearGradient(-32, -24, 32, 18);
  goldGrad.addColorStop(0, '#f3d88b');
  goldGrad.addColorStop(0.45, color);
  goldGrad.addColorStop(1, '#7d5416');

  // Velvet cap peeking behind the gold peaks (King & Queen)
  if (rank >= 12) {
    ctx.fillStyle = accentColor;
    ctx.beginPath();
    ctx.ellipse(0, 1, 22, 12, 0, Math.PI, 0);
    ctx.fill();
  }

  ctx.fillStyle = goldGrad;
  ctx.strokeStyle = '#5c3c0e';
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';

  if (rank === 13) {
    // King: 5-peak imperial crown with central orb & cross finial
    ctx.beginPath();
    ctx.moveTo(-28, 9);
    ctx.lineTo(-33, -11);
    ctx.lineTo(-16, -1);
    ctx.lineTo(0, -20);
    ctx.lineTo(16, -1);
    ctx.lineTo(33, -11);
    ctx.lineTo(28, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Imperial cross finial
    ctx.fillRect(-2.5, -31, 5, 13);
    ctx.fillRect(-7.5, -26.5, 15, 4);
  } else if (rank === 12) {
    // Queen: graceful jeweled coronet with pearl tips
    ctx.beginPath();
    ctx.moveTo(-27, 9);
    ctx.lineTo(-31, -10);
    ctx.lineTo(-14, 0);
    ctx.lineTo(0, -18);
    ctx.lineTo(14, 0);
    ctx.lineTo(31, -10);
    ctx.lineTo(27, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    for (const [px, py] of [
      [-31, -13],
      [0, -22],
      [31, -13],
    ] as const) {
      ctx.beginPath();
      ctx.arc(px, py, 3.8, 0, Math.PI * 2);
      ctx.fillStyle = '#fbf4e2';
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // Jack: heraldic 3-point royal knight coronet
    ctx.beginPath();
    ctx.moveTo(-26, 9);
    ctx.lineTo(-24, -9);
    ctx.lineTo(-9, 1);
    ctx.lineTo(0, -16);
    ctx.lineTo(9, 1);
    ctx.lineTo(24, -9);
    ctx.lineTo(26, 9);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Embossed base band with inlaid jewels
  ctx.fillStyle = goldGrad;
  ctx.beginPath();
  ctx.roundRect(-29, 8, 58, 10, 3);
  ctx.fill();
  ctx.stroke();

  const jewels: Array<[number, string]> = [
    [-16, '#146b45'],
    [0, '#b91c1c'],
    [16, '#1d4ed8'],
  ];
  for (const [jx, jc] of jewels) {
    ctx.beginPath();
    ctx.arc(jx, 13, 2.7, 0, Math.PI * 2);
    ctx.fillStyle = jc;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(jx - 0.8, 12.2, 0.9, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.fill();
  }

  ctx.restore();
}

/** Draws bespoke Baroque corner filigree clasp inside luxury court & Ace frames. */
function drawCornerFiligree(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  sx: number,
  sy: number,
  gold: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(sx, sy);
  ctx.strokeStyle = gold;
  ctx.fillStyle = gold;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.quadraticCurveTo(0, 0, 26, 0);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(10, 10);
  ctx.lineTo(18, 10);
  ctx.lineTo(10, 18);
  ctx.closePath();
  ctx.fill();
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

function getCardCanvasDimensions(quality: ResolvedGraphicsTier): [number, number] {
  if (quality === 'high') return [768, 1080];
  if (quality === 'balanced') return [512, 720];
  return [320, 450];
}

function drawPokerCardFaceCanvas(
  card: PokerCard,
  quality: ResolvedGraphicsTier,
  fourColorDeck: boolean,
): HTMLCanvasElement {
  const [w, h] = getCardCanvasDimensions(quality);
  const isLoRes = quality === 'potato';
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Work in canonical 512x720 design coordinates cleanly across tiers
  ctx.save();
  ctx.scale(w / 512, h / 720);

  // Full-bleed bone-linen base fill — ZERO transparent/black corners on 3D mesh!
  ctx.fillStyle = '#e7dec9';
  ctx.fillRect(0, 0, 512, 720);

  // Luxury warm ivory-pearl cardstock gradient with soft bevel glow
  const grad = ctx.createLinearGradient(0, 0, 512, 720);
  grad.addColorStop(0, '#f7f2e7');
  grad.addColorStop(0.5, '#f0e9da');
  grad.addColorStop(1, '#e4dac4');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 700, 32);
  ctx.fill();

  // Subtle warm edge vignette for tactile cardstock thickness
  const cardVig = ctx.createRadialGradient(256, 360, 160, 256, 360, 440);
  cardVig.addColorStop(0, 'rgba(255, 252, 244, 0)');
  cardVig.addColorStop(1, 'rgba(116, 92, 56, 0.085)');
  ctx.fillStyle = cardVig;
  ctx.beginPath();
  ctx.roundRect(10, 10, 492, 700, 32);
  ctx.fill();

  // Fine air-cushion cross-hatch linen weave (High / Balanced)
  if (!isLoRes) {
    ctx.strokeStyle = 'rgba(120, 96, 60, 0.032)';
    ctx.lineWidth = 0.9;
    for (let y = 18; y < 704; y += 10) {
      ctx.beginPath();
      ctx.moveTo(16, y);
      ctx.lineTo(496, y);
      ctx.stroke();
    }
    for (let x = 18; x < 496; x += 14) {
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, 704);
      ctx.stroke();
    }
  }

  // Crisp embossed outer hairline & subtle inner gold-cream catch-line
  ctx.strokeStyle = 'rgba(98, 74, 42, 0.34)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(12, 12, 488, 696, 30);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 252, 244, 0.65)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(15, 15, 482, 690, 27);
  ctx.stroke();

  const ink = getSuitInkColor(card.suit, fourColorDeck);
  const rankStr = formatRankShort(card.rank);
  const goldAccent = '#b88b36';
  const redAccent = isRedAccentSuit(card.suit, fourColorDeck);

  // Top-left & inverted bottom-right jumbo corner indices
  drawCornerIndex(ctx, rankStr, card.suit, ink, 66, 34, false);
  drawCornerIndex(ctx, rankStr, card.suit, ink, 512 - 66, 720 - 34, true);

  // Centerpiece artwork
  if (card.rank === 14) {
    // Bespoke Theory11-style Luxury Ace Medallion + Baroque Frame + Crisp Vector Pip
    ctx.save();
    const aceFrameGrad = ctx.createLinearGradient(120, 96, 392, 624);
    aceFrameGrad.addColorStop(0, redAccent ? 'rgba(124, 20, 18, 0.05)' : 'rgba(18, 28, 42, 0.05)');
    aceFrameGrad.addColorStop(0.5, 'rgba(196, 150, 62, 0.07)');
    aceFrameGrad.addColorStop(1, redAccent ? 'rgba(124, 20, 18, 0.06)' : 'rgba(196, 150, 62, 0.09)');
    ctx.fillStyle = aceFrameGrad;
    ctx.beginPath();
    ctx.roundRect(120, 96, 272, 528, 18);
    ctx.fill();

    ctx.strokeStyle = redAccent ? 'rgba(156, 36, 30, 0.42)' : 'rgba(184, 139, 54, 0.64)';
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(184, 139, 54, 0.4)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(129, 105, 254, 510, 12);
    ctx.stroke();

    // 4 Baroque gold corner filigree clasps
    drawCornerFiligree(ctx, 134, 110, 1, 1, goldAccent);
    drawCornerFiligree(ctx, 378, 110, -1, 1, goldAccent);
    drawCornerFiligree(ctx, 134, 610, 1, -1, goldAccent);
    drawCornerFiligree(ctx, 378, 610, -1, -1, goldAccent);

    // Sunburst gilded rays behind the central Ace medallion
    ctx.save();
    ctx.translate(256, 360);
    const rayCount = card.suit === 'S' ? 24 : 16;
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.22)';
    ctx.lineWidth = 1.5;
    for (let r = 0; r < rayCount; r += 1) {
      const ang = (r * Math.PI * 2) / rayCount;
      const innerR = 96;
      const outerR = r % 2 === 0 ? 152 : 136;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * innerR, Math.sin(ang) * innerR);
      ctx.lineTo(Math.cos(ang) * outerR, Math.sin(ang) * outerR);
      ctx.stroke();
    }
    ctx.restore();

    // Double engraved gold medallion
    ctx.beginPath();
    ctx.arc(256, 360, 122, 0, Math.PI * 2);
    ctx.fillStyle = '#f5efe2';
    ctx.fill();
    ctx.strokeStyle = '#c4963e';
    ctx.lineWidth = 4.2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(256, 360, 112, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.52)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Royal compass filigree ring on Ace of Spades
    if (card.suit === 'S') {
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.arc(256, 360, 134, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(184, 139, 54, 0.65)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(156, 116, 42, 0.85)';
      ctx.font = '800 15px "IBM Plex Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('KOWLOON · PARLOR', 256, 536);
      ctx.fillText('NO-LIMIT EDITION', 256, 184);
    }
    ctx.restore();

    // Crisp embossed center Ace pip
    ctx.save();
    ctx.shadowColor = 'rgba(20, 12, 4, 0.18)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    drawVectorSuitPip(ctx, card.suit, 256, 360, 194, ink, false);
    ctx.restore();
  } else if (card.rank >= 11) {
    // Royal Court Card (J / Q / K) — bespoke heirloom casino damask + Baroque filigree + jeweled crowns + heraldic medallion
    ctx.save();
    const courtGrad = ctx.createLinearGradient(122, 96, 390, 624);
    courtGrad.addColorStop(0, redAccent ? 'rgba(138, 22, 20, 0.13)' : 'rgba(18, 30, 48, 0.13)');
    courtGrad.addColorStop(0.5, 'rgba(196, 150, 62, 0.10)');
    courtGrad.addColorStop(1, redAccent ? 'rgba(138, 22, 20, 0.15)' : 'rgba(18, 30, 48, 0.15)');
    ctx.fillStyle = courtGrad;
    ctx.beginPath();
    ctx.roundRect(122, 96, 268, 528, 16);
    ctx.fill();

    // Clip interior royal damask diamond-lattice pattern inside court frame
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(132, 106, 248, 508, 10);
    ctx.clip();
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.16)';
    ctx.lineWidth = 1.3;
    for (let dy = 112; dy <= 616; dy += 28) {
      for (let dx = 136; dx <= 380; dx += 28) {
        ctx.beginPath();
        ctx.moveTo(dx, dy - 11);
        ctx.lineTo(dx + 11, dy);
        ctx.lineTo(dx, dy + 11);
        ctx.lineTo(dx - 11, dy);
        ctx.closePath();
        ctx.stroke();
      }
    }
    // Diagonal gilded royal sash band
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.32)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.moveTo(118, 498);
    ctx.lineTo(394, 222);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(246, 224, 166, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(118, 491);
    ctx.lineTo(394, 215);
    ctx.moveTo(118, 505);
    ctx.lineTo(394, 229);
    ctx.stroke();
    ctx.restore();

    // Double antique-gold Baroque court border + 4 corner clasps
    ctx.strokeStyle = goldAccent;
    ctx.lineWidth = 4.5;
    ctx.beginPath();
    ctx.roundRect(122, 96, 268, 528, 16);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(184, 139, 54, 0.56)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(132, 106, 248, 508, 10);
    ctx.stroke();

    drawCornerFiligree(ctx, 136, 110, 1, 1, goldAccent);
    drawCornerFiligree(ctx, 376, 110, -1, 1, goldAccent);
    drawCornerFiligree(ctx, 136, 610, 1, -1, goldAccent);
    drawCornerFiligree(ctx, 376, 610, -1, -1, goldAccent);

    // Top upright & bottom inverted jeweled procedural gold crowns
    drawVectorCrown(ctx, 256, 174, 1.42, card.rank, '#b8852c');
    ctx.save();
    ctx.translate(256, 546);
    ctx.rotate(Math.PI);
    drawVectorCrown(ctx, 0, 0, 1.42, card.rank, '#b8852c');
    ctx.restore();

    // Opposite corner court suit pips inside frame
    drawVectorSuitPip(ctx, card.suit, 344, 152, 46, ink, false);
    drawVectorSuitPip(ctx, card.suit, 168, 568, 46, ink, true);

    // Heraldic crest wings behind center medallion
    ctx.strokeStyle = 'rgba(184, 139, 54, 0.65)';
    ctx.lineWidth = 2.4;
    for (const dir of [-1, 1] as const) {
      ctx.beginPath();
      ctx.moveTo(256 + dir * 74, 360);
      ctx.lineTo(256 + dir * 108, 340);
      ctx.lineTo(256 + dir * 116, 360);
      ctx.lineTo(256 + dir * 108, 380);
      ctx.closePath();
      ctx.fillStyle = redAccent ? 'rgba(148, 28, 24, 0.16)' : 'rgba(184, 139, 54, 0.18)';
      ctx.fill();
      ctx.stroke();
    }

    // Recessed double-ring royal medallion framing the bold serif rank
    ctx.beginPath();
    ctx.arc(256, 360, 88, 0, Math.PI * 2);
    ctx.fillStyle = '#f6f0e2';
    ctx.fill();
    ctx.strokeStyle = '#c4963e';
    ctx.lineWidth = 4.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(256, 360, 79, 0, Math.PI * 2);
    ctx.strokeStyle = redAccent ? 'rgba(148, 28, 24, 0.38)' : 'rgba(20, 32, 48, 0.32)';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // Bold gold-shadowed royal serif center rank
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 132px "Cormorant Garamond", Georgia, serif';
    ctx.fillStyle = 'rgba(184, 139, 54, 0.36)';
    ctx.fillText(rankStr, 259, 367);
    ctx.fillStyle = ink;
    ctx.fillText(rankStr, 256, 364);

    // Subtle crown-band pips flanking center
    drawVectorSuitPip(ctx, card.suit, 168, 252, 46, ink, false);
    drawVectorSuitPip(ctx, card.suit, 344, 468, 46, ink, true);
    ctx.restore();
  } else {
    // Classic full-opacity luxury casino pip layouts (2 through 10)
    ctx.save();
    ctx.strokeStyle = 'rgba(176, 140, 76, 0.30)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.roundRect(126, 92, 260, 536, 14);
    ctx.stroke();

    // Fine gold corner accent ticks
    ctx.fillStyle = 'rgba(184, 139, 54, 0.45)';
    for (const [tx, ty] of [
      [136, 102],
      [376, 102],
      [136, 618],
      [376, 618],
    ] as const) {
      ctx.beginPath();
      ctx.arc(tx, ty, 3, 0, Math.PI * 2);
      ctx.fill();
    }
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

function drawPokerCardBackCanvas(quality: ResolvedGraphicsTier): HTMLCanvasElement {
  const [w, h] = getCardCanvasDimensions(quality);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.scale(w / 512, h / 720);

  // Full-bleed warm bone border (#eee5d2) — ZERO transparent/black corners!
  ctx.fillStyle = '#eee5d2';
  ctx.fillRect(0, 0, 512, 720);

  // Rich Imperial Kowloon crimson-burgundy damask field with radial velvet sheen
  const grad = ctx.createRadialGradient(256, 360, 40, 256, 360, 420);
  grad.addColorStop(0, '#7d1916');
  grad.addColorStop(0.55, '#540e0c');
  grad.addColorStop(1, '#370706');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(24, 24, 464, 672, 22);
  ctx.fill();

  // Triple antique-gold (#dfba68) Kowloon filigree border
  ctx.strokeStyle = '#dfba68';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.roundRect(38, 38, 436, 644, 15);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(223, 186, 104, 0.56)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(50, 50, 412, 620, 10);
  ctx.stroke();

  // Fine guilloché diamond-rosette lattice with gold intersection pearls
  ctx.strokeStyle = 'rgba(223, 186, 104, 0.28)';
  ctx.lineWidth = 1.8;
  ctx.fillStyle = 'rgba(235, 202, 126, 0.45)';
  for (let y = 78; y <= 642; y += 36) {
    for (let x = 76; x <= 436; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, y - 14);
      ctx.lineTo(x + 14, y);
      ctx.lineTo(x, y + 14);
      ctx.lineTo(x - 14, y);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(x, y, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Four Baroque antique-gold corner clasps
  drawCornerFiligree(ctx, 56, 56, 1.25, 1.25, '#e2be6e');
  drawCornerFiligree(ctx, 456, 56, -1.25, 1.25, '#e2be6e');
  drawCornerFiligree(ctx, 56, 664, 1.25, -1.25, '#e2be6e');
  drawCornerFiligree(ctx, 456, 664, -1.25, -1.25, '#e2be6e');

  // Sunburst halo around central Kowloon crest medallion
  ctx.save();
  ctx.translate(256, 360);
  ctx.strokeStyle = 'rgba(226, 190, 110, 0.36)';
  ctx.lineWidth = 1.8;
  for (let i = 0; i < 24; i += 1) {
    const a = (i * Math.PI * 2) / 24;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 94, Math.sin(a) * 94);
    ctx.lineTo(Math.cos(a) * (i % 2 === 0 ? 116 : 106), Math.sin(a) * (i % 2 === 0 ? 116 : 106));
    ctx.stroke();
  }
  ctx.restore();

  // Central Kowloon crest medallion
  ctx.beginPath();
  ctx.arc(256, 360, 94, 0, Math.PI * 2);
  ctx.fillStyle = '#340706';
  ctx.fill();
  ctx.strokeStyle = '#e2be6e';
  ctx.lineWidth = 5.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(256, 360, 82, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(226, 190, 110, 0.52)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#f2d58a';
  ctx.font = '900 66px "Noto Serif TC", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('九龍', 256, 348);
  ctx.font = '800 20px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(242, 213, 138, 0.90)';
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
          entry.quality,
          entry.fourColorDeck,
        );
        entry.texture.needsUpdate = true;
      }
      if (fIdx < faceQueue.length) {
        window.requestAnimationFrame(step);
      } else if (backQueue.length > 0) {
        for (const b of backQueue) {
          b.texture.image = drawPokerCardBackCanvas(b.quality);
          b.texture.needsUpdate = true;
        }
      }
    };
    if (faceQueue.length > 0 || backQueue.length > 0) {
      window.requestAnimationFrame(step);
    }
  });
}

/** High-contrast luxury casino playing card face CanvasTexture (768×1080 High, 512×720 Balanced, 320×450 Potato). */
export function getPokerCardFaceTexture(
  card: PokerCard,
  options?: PokerCardTextureOptions,
): THREE.CanvasTexture {
  const quality: ResolvedGraphicsTier = options?.quality ?? 'high';
  const fourColorDeck = Boolean(options?.fourColorDeck);
  const key = `${card.id}:${quality}:${fourColorDeck ? '4c' : '2c'}`;
  const existing = cardFaceTexCache.get(key);
  if (existing) return existing.texture;

  schedulePokerFontRefresh();
  const canvas = drawPokerCardFaceCanvas(card, quality, fourColorDeck);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = quality === 'high' ? 16 : quality === 'balanced' ? 8 : 4;
  tex.needsUpdate = true;
  cardFaceTexCache.set(key, { texture: tex, card, quality, fourColorDeck });
  return tex;
}

/** Ornate Kowloon Crimson & Antique Gold Filigree Playing Card Back Texture (cached per tier). */
export function getPokerCardBackTexture(quality: ResolvedGraphicsTier = 'high'): THREE.CanvasTexture {
  const key = quality;
  const existing = cardBackTexCache.get(key);
  if (existing) return existing.texture;

  schedulePokerFontRefresh();
  const canvas = drawPokerCardBackCanvas(quality);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = quality === 'high' ? 16 : quality === 'balanced' ? 8 : 4;
  tex.needsUpdate = true;
  cardBackTexCache.set(key, { texture: tex, quality });
  return tex;
}
