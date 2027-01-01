import * as THREE from 'three';
import { formatRankShort, SUIT_SYMBOLS, type PokerCard, type PokerSuit } from '../../lib/pokerEngine';

const cardFaceTexCache = new Map<string, THREE.CanvasTexture>();
let cardBackTexCache: THREE.CanvasTexture | null = null;
let cardRoughnessCache: THREE.CanvasTexture | null = null;

function isRedSuit(suit: PokerSuit): boolean {
  return suit === 'H' || suit === 'D';
}

function drawSuitPip(
  ctx: CanvasRenderingContext2D,
  suit: PokerSuit,
  cx: number,
  cy: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.font = `700 ${Math.round(size)}px Georgia, "Times New Roman", serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(SUIT_SYMBOLS[suit], cx, cy);
  ctx.restore();
}

/** Procedural air-cushion casino linen roughness map for playing cards (cached). */
export function getPokerCardRoughnessMap(): THREE.CanvasTexture {
  if (cardRoughnessCache) return cardRoughnessCache;
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(78, 78, 78)';
  ctx.fillRect(0, 0, s, s);
  for (let y = 0; y < s; y += 4) {
    for (let x = 0; x < s; x += 4) {
      const dimple = (x + y) % 8 === 0 ? 104 : 62;
      ctx.fillStyle = `rgb(${dimple}, ${dimple}, ${dimple})`;
      ctx.fillRect(x, y, 2, 2);
    }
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

/** High-contrast luxury casino playing card face CanvasTexture (cached by card.id). */
export function getPokerCardFaceTexture(card: PokerCard): THREE.CanvasTexture {
  const existing = cardFaceTexCache.get(card.id);
  if (existing) return existing;

  const w = 256;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm ivory air-cushion card stock
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#fffdf7');
  grad.addColorStop(1, '#f0e7d5');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(4, 4, w - 8, h - 8, 18);
  ctx.fill();

  // Crisp outer edge hairline
  ctx.strokeStyle = 'rgba(72, 54, 34, 0.28)';
  ctx.lineWidth = 4;
  ctx.stroke();

  const ink = isRedSuit(card.suit) ? '#c9211a' : '#17191f';
  const rankStr = formatRankShort(card.rank);

  // Inner ornate hairline frame for court cards & Aces
  if (card.rank >= 11) {
    ctx.strokeStyle = isRedSuit(card.suit)
      ? 'rgba(201, 33, 26, 0.22)'
      : 'rgba(182, 134, 52, 0.42)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(26, 28, w - 52, h - 56);
  }

  // Jumbo top-left corner index (razor-clear in 3D perspective!)
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `900 ${rankStr.length > 1 ? 44 : 52}px "IBM Plex Mono", Georgia, serif`;
  ctx.fillText(rankStr, 42, 22);
  drawSuitPip(ctx, card.suit, 42, 92, 42, ink);

  // Inverted bottom-right corner index
  ctx.save();
  ctx.translate(w - 42, h - 22);
  ctx.rotate(Math.PI);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = `900 ${rankStr.length > 1 ? 44 : 52}px "IBM Plex Mono", Georgia, serif`;
  ctx.fillText(rankStr, 0, 0);
  drawSuitPip(ctx, card.suit, 0, 70, 42, ink);
  ctx.restore();

  // Centerpiece artwork
  if (card.rank === 14) {
    // Ornate Ace medallion
    ctx.save();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 62, 0, Math.PI * 2);
    ctx.fillStyle = isRedSuit(card.suit)
      ? 'rgba(201, 33, 26, 0.08)'
      : 'rgba(196, 148, 56, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(196, 148, 56, 0.55)';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
    drawSuitPip(ctx, card.suit, w / 2, h / 2 + 4, 114, ink);
  } else if (card.rank >= 11) {
    // Royal Court Emblem (J / Q / K)
    const courtGrad = ctx.createLinearGradient(64, 96, w - 64, h - 96);
    courtGrad.addColorStop(0, isRedSuit(card.suit) ? 'rgba(201,33,26,0.14)' : 'rgba(28,36,54,0.12)');
    courtGrad.addColorStop(1, 'rgba(204, 156, 66, 0.22)');
    ctx.fillStyle = courtGrad;
    ctx.beginPath();
    ctx.roundRect(62, 92, w - 124, h - 184, 14);
    ctx.fill();
    ctx.strokeStyle = '#c49238';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Gold crown mark
    ctx.fillStyle = '#c49238';
    ctx.font = '800 30px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(card.rank === 13 ? '♔' : card.rank === 12 ? '♕' : '♖', w / 2, 128);

    ctx.fillStyle = ink;
    ctx.font = '900 76px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(rankStr, w / 2, h / 2 + 12);
    drawSuitPip(ctx, card.suit, w / 2, h - 124, 42, ink);
  } else {
    // Clean, bold center pip + large rank emblem so low/mid cards read unmistakably at table distance
    drawSuitPip(ctx, card.suit, w / 2, h / 2 - 22, 84, ink);
    ctx.fillStyle = isRedSuit(card.suit) ? 'rgba(201, 33, 26, 0.22)' : 'rgba(23, 25, 31, 0.16)';
    ctx.font = '900 58px "IBM Plex Mono", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(rankStr, w / 2, h / 2 + 54);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cardFaceTexCache.set(card.id, tex);
  return tex;
}

/** Ornate Kowloon Crimson & Gold Filigree Playing Card Back Texture (cached). */
export function getPokerCardBackTexture(): THREE.CanvasTexture {
  if (cardBackTexCache) return cardBackTexCache;
  const w = 256;
  const h = 360;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Ivory white card border
  ctx.fillStyle = '#faf5e8';
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, 18);
  ctx.fill();

  // Deep lacquer crimson back field
  const grad = ctx.createLinearGradient(14, 14, w - 14, h - 14);
  grad.addColorStop(0, '#8f1e18');
  grad.addColorStop(0.5, '#681410');
  grad.addColorStop(1, '#8c1d17');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(14, 14, w - 28, h - 28, 12);
  ctx.fill();

  // Brushed gold double border
  ctx.strokeStyle = '#e5be6b';
  ctx.lineWidth = 3.5;
  ctx.strokeRect(24, 24, w - 48, h - 48);
  ctx.strokeStyle = 'rgba(229, 190, 107, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(32, 32, w - 64, h - 64);

  // Subtle gold diamond lattice
  ctx.strokeStyle = 'rgba(235, 198, 118, 0.22)';
  ctx.lineWidth = 1.5;
  for (let y = 44; y < h - 44; y += 26) {
    for (let x = 44; x < w - 44; x += 26) {
      ctx.beginPath();
      ctx.moveTo(x, y - 9);
      ctx.lineTo(x + 9, y);
      ctx.lineTo(x, y + 9);
      ctx.lineTo(x - 9, y);
      ctx.closePath();
      ctx.stroke();
    }
  }

  // Central Kowloon crest medallion
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 46, 0, Math.PI * 2);
  ctx.fillStyle = '#470d0a';
  ctx.fill();
  ctx.strokeStyle = '#f0cc7a';
  ctx.lineWidth = 3.5;
  ctx.stroke();

  ctx.fillStyle = '#f7d98e';
  ctx.font = '900 34px "Noto Serif TC", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('九龍', w / 2, h / 2 - 4);
  ctx.font = '700 11px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(247, 217, 142, 0.85)';
  ctx.fillText('PARLOR VR', w / 2, h / 2 + 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  cardBackTexCache = tex;
  return tex;
}
