import * as THREE from 'three';
import {
  ORAMA_FLOWER_LABELS,
  SEAT_WINDS,
  WIND_LABELS,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isWindTile,
} from '@mahjongnow/engine/tiles';
import type {
  AnimalKind,
  DiceMaterialId,
  OramaFlowerKind,
  SeatIndex,
  TileKind,
  WindCode,
} from '@mahjongnow/engine';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';

const CHINESE_NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

const INK = '#110f0d';
const RED = '#a81816';
const GREEN = '#0a663d';
const BLUE = '#0f428a';
const GOLD = '#8f5512';
const IVORY = '#efe6d5';

const faceTextureCache = new Map<string, THREE.CanvasTexture>();
const bumpTextureCache = new Map<string, THREE.CanvasTexture>();
const faceMaterialCache = new Map<string, THREE.Material>();
const bonusTextureCache = new Map<string, THREE.CanvasTexture>();
const bonusMaterialCache = new Map<string, THREE.Material>();
const feltTextureCache = new Map<string, THREE.CanvasTexture>();
const feltRoughnessCache = new Map<string, THREE.CanvasTexture>();
const feltAoCache = new Map<string, THREE.CanvasTexture>();
const woodTextureCache = new Map<string, THREE.CanvasTexture>();
const woodRoughnessCache = new Map<string, THREE.CanvasTexture>();
const woodBumpCache = new Map<string, THREE.CanvasTexture>();
const dieFaceTextureCache = new Map<string, THREE.CanvasTexture>();
const tileBackTextureCache = new Map<string, THREE.CanvasTexture>();
let brushedBrassRoughnessCache: THREE.CanvasTexture | null = null;
let ivoryRoughnessCache: THREE.CanvasTexture | null = null;

/** Silky-smooth glossy carved lacquer & fine bamboo/jade grain texture for 3D Mahjong tile backs */
export function getCachedTileBackTexture(topHex: string, bottomHex: string): THREE.CanvasTexture {
  const key = `${topHex}:${bottomHex}`;
  const existing = tileBackTextureCache.get(key);
  if (existing) return existing;

  // High-res 512x640 with smooth gradients + anisotropic mipmaps -> zero rough/pixelated edges!
  const w = 512;
  const h = 640;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  const grad = ctx.createLinearGradient(0, 0, w * 0.35, h);
  grad.addColorStop(0, topHex);
  grad.addColorStop(0.5, bottomHex);
  grad.addColorStop(1, topHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Ultra-fine silky lacquer micro-grain (soft low-alpha curves, zero blocky stripes)
  for (let i = 0; i < 64; i += 1) {
    const x = (i / 64) * w;
    const gLine = ctx.createLinearGradient(x, 0, x + 8, 0);
    gLine.addColorStop(0, 'rgba(255, 248, 232, 0)');
    gLine.addColorStop(0.5, i % 2 === 0 ? 'rgba(255, 248, 232, 0.028)' : 'rgba(12, 8, 4, 0.032)');
    gLine.addColorStop(1, 'rgba(255, 248, 232, 0)');
    ctx.fillStyle = gLine;
    ctx.fillRect(x, 0, 8, h);
  }

  // Smooth porcelain specular top-left sheen
  const sheen = ctx.createRadialGradient(w * 0.24, h * 0.2, 16, w * 0.3, h * 0.28, w * 0.92);
  sheen.addColorStop(0, 'rgba(255, 253, 244, 0.28)');
  sheen.addColorStop(0.45, 'rgba(255, 252, 238, 0.06)');
  sheen.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Soft rounded bevel highlight + recessed outer rim
  ctx.strokeStyle = 'rgba(255, 250, 236, 0.26)';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.roundRect(14, 14, w - 28, h - 28, 26);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(14, 10, 6, 0.24)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(5, 5, w - 10, h - 10, 32);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  tileBackTextureCache.set(key, tex);
  return tex;
}
let contactShadowTextureCache: THREE.CanvasTexture | null = null;
let feltWeavePatternCanvas: HTMLCanvasElement | null = null;
let fontsRefreshScheduled = false;

function tileUsesCjkFont(kind: TileKind): boolean {
  const suit = getTileSuit(kind);
  if (suit === 'm') return true;
  if (isWindTile(kind)) return true;
  return kind === 'C' || kind === 'F';
}

function scheduleFontTextureRefresh(): void {
  if (fontsRefreshScheduled || typeof document === 'undefined' || !('fonts' in document)) return;
  fontsRefreshScheduled = true;
  void document.fonts.ready.then(() => {
    // Only redraw CJK-bearing tiles (Characters, Winds, Red/Green Dragons) and chunk 3 per frame
    // so font arrival NEVER blocks the main thread mid-hand!
    const queue: Array<[string, THREE.CanvasTexture]> = [];
    for (const [key, tex] of faceTextureCache.entries()) {
      const kind = key.split(':')[0] as TileKind | undefined;
      if (kind && tileUsesCjkFont(kind)) {
        queue.push([key, tex]);
      }
    }
    const bonusQueue: Array<[string, THREE.CanvasTexture]> = [];
    for (const [key, tex] of bonusTextureCache.entries()) {
      bonusQueue.push([key, tex]);
    }
    let idx = 0;
    const step = () => {
      const end = Math.min(queue.length, idx + 3);
      for (; idx < end; idx += 1) {
        const [key, tex] = queue[idx]!;
        const [kind, idxFlag, tierRaw] = key.split(':');
        if (!kind) continue;
        const tier = (tierRaw === 'high' || tierRaw === 'potato' ? tierRaw : 'balanced') as ResolvedGraphicsTier;
        tex.image = drawTileFaceCanvas(kind as TileKind, idxFlag === '1', tier);
        tex.needsUpdate = true;
      }
      if (idx < queue.length) {
        window.requestAnimationFrame(step);
      } else if (bonusQueue.length > 0) {
        const nextBonus = bonusQueue.splice(0, 3);
        for (const [key, tex] of nextBonus) {
          const [bKind, tierRaw, matchRaw] = key.split(':');
          if (!bKind) continue;
          const tier = (tierRaw === 'high' || tierRaw === 'potato' ? tierRaw : 'balanced') as ResolvedGraphicsTier;
          tex.image = drawBonusTileFaceCanvas(
            bKind as AnimalKind | OramaFlowerKind,
            tier,
            matchRaw === '1',
          );
          tex.needsUpdate = true;
        }
        if (bonusQueue.length > 0) window.requestAnimationFrame(step);
      }
    };
    if (queue.length > 0 || bonusQueue.length > 0) {
      window.requestAnimationFrame(step);
    }
  });
}

function applyEngraveGrooveShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'rgba(18, 10, 4, 0.38)';
  ctx.shadowBlur = 2.0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = -2.0;
}

function clearEngraveGrooveShadow(ctx: CanvasRenderingContext2D): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function drawCarvedIvoryBase(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  clearEngraveGrooveShadow(ctx);

  // Heirloom carved porcelain-ivory gradient — crisp highlight with warm bone depth
  const grad = ctx.createLinearGradient(0, 0, w * 0.25, h);
  grad.addColorStop(0, '#f4ecdc');
  grad.addColorStop(0.48, '#eae0cc');
  grad.addColorStop(1, '#d8cab0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle specular porcelain sheen across upper-left face
  const sheen = ctx.createRadialGradient(w * 0.28, h * 0.2, 8, w * 0.32, h * 0.28, w * 0.85);
  sheen.addColorStop(0, 'rgba(255, 252, 244, 0.28)');
  sheen.addColorStop(0.6, 'rgba(255, 252, 244, 0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, w, h);

  // Subtle bone-edge vignette
  const vigRadius = Math.hypot(w / 2, h / 2);
  const vig = ctx.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, vigRadius);
  vig.addColorStop(0, 'rgba(74, 52, 26, 0)');
  vig.addColorStop(0.5, 'rgba(74, 52, 26, 0)');
  vig.addColorStop(1, 'rgba(66, 44, 20, 0.14)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Carved bevel border: outer dark groove + soft inner chamfer
  ctx.strokeStyle = 'rgba(64, 42, 18, 0.58)';
  ctx.lineWidth = 8;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  ctx.strokeStyle = 'rgba(98, 72, 42, 0.18)';
  ctx.lineWidth = 1.6;
  ctx.strokeRect(14, 14, w - 28, h - 28);

  // Crisp warm lower-right catch lip inset inside the dark groove
  ctx.strokeStyle = 'rgba(255, 250, 236, 0.48)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(12, h - 12);
  ctx.lineTo(w - 12, h - 12);
  ctx.lineTo(w - 12, 12);
  ctx.stroke();
}

function drawDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  applyEngraveGrooveShadow(ctx);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  // Subtle carved rim highlight for deeper porcelain relief
  clearEngraveGrooveShadow(ctx);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.92, -Math.PI * 0.85, -Math.PI * 0.15);
  ctx.strokeStyle = 'rgba(255, 250, 236, 0.24)';
  ctx.lineWidth = Math.max(1.2, r * 0.08);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(16, 10, 6, 0.34)';
  ctx.lineWidth = Math.max(1.5, r * 0.08);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
  ctx.strokeStyle = '#e8dfc9';
  ctx.lineWidth = r * 0.16;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.18, 0, Math.PI * 2);
  ctx.fillStyle = '#e8dfc9';
  ctx.fill();
  ctx.restore();
}

function drawStalk(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  color: string,
  rotateDeg = 0,
): void {
  const w = 30;
  ctx.save();
  ctx.translate(x, y + h / 2);
  if (rotateDeg !== 0) {
    ctx.rotate((rotateDeg * Math.PI) / 180);
  }
  applyEngraveGrooveShadow(ctx);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 12);
  ctx.fill();

  clearEngraveGrooveShadow(ctx);
  ctx.strokeStyle = 'rgba(14, 10, 6, 0.28)';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  // Narrow center bamboo node highlight
  ctx.fillStyle = '#e8dfc9';
  ctx.fillRect(-w / 2 - 3, -3, w + 6, 6);
  ctx.restore();
}

function drawTileFaceCanvas(
  kind: TileKind,
  showIndex: boolean,
  quality: ResolvedGraphicsTier = 'balanced',
): HTMLCanvasElement {
  // Ultra-crisp silky porcelain resolution: 512x672 on High & Balanced, 320x420 on Potato
  const scale = quality === 'potato' ? 1.25 : 2.0;
  const w = 256;
  const h = 336;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(scale, scale);

  drawCarvedIvoryBase(ctx, w, h);

  const suit = getTileSuit(kind);
  const rank = getTileRank(kind);

  // Bold corner index badge — super readable at a glance even on small phone screens!
  if (showIndex) {
    clearEngraveGrooveShadow(ctx);
    let cornerText: string = kind;
    let cornerColor = INK;
    if (isDragonTile(kind)) {
      cornerText = kind === 'C' ? 'R' : kind === 'F' ? 'G' : 'Wh';
      cornerColor = kind === 'C' ? RED : kind === 'F' ? GREEN : BLUE;
    } else if (suit && rank !== null) {
      cornerText = `${rank}${suit === 'm' ? 'W' : suit === 'p' ? 'D' : 'B'}`;
      cornerColor = suit === 'm' ? RED : suit === 'p' ? BLUE : GREEN;
    }
    ctx.font = '800 38px "IBM Plex Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(238, 228, 206, 0.92)';
    ctx.strokeText(cornerText, 14, 13);
    ctx.fillStyle = cornerColor;
    ctx.fillText(cornerText, 14, 13);
  }

  // Characters (萬)
  if (suit === 'm' && rank !== null) {
    applyEngraveGrooveShadow(ctx);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = '900 100px "Noto Serif TC", Georgia, serif';
    ctx.fillText(CHINESE_NUMERALS[rank]!, w / 2, 122);

    ctx.fillStyle = RED;
    ctx.font = '900 106px "Noto Serif TC", Georgia, serif';
    ctx.fillText('萬', w / 2, 236);
    clearEngraveGrooveShadow(ctx);
  }

  // Dots (筒)
  if (suit === 'p' && rank !== null) {
    if (rank === 1) {
      // Ornate carved 8-petal flower rosette for 1-Dot (一筒)
      ctx.beginPath();
      ctx.arc(w / 2, 178, 76, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(120, 19, 18, 0.08)';
      ctx.fill();

      for (let p = 0; p < 8; p += 1) {
        const ang = (p * Math.PI) / 4;
        const px = w / 2 + Math.cos(ang) * 58;
        const py = 178 + Math.sin(ang) * 58;
        applyEngraveGrooveShadow(ctx);
        ctx.beginPath();
        ctx.arc(px, py, 14, 0, Math.PI * 2);
        ctx.fillStyle = p % 2 === 0 ? GREEN : BLUE;
        ctx.fill();
        clearEngraveGrooveShadow(ctx);
        ctx.beginPath();
        ctx.arc(px, py, 5.5, 0, Math.PI * 2);
        ctx.fillStyle = '#e8dfc9';
        ctx.fill();
      }

      applyEngraveGrooveShadow(ctx);
      ctx.beginPath();
      ctx.arc(w / 2, 178, 52, 0, Math.PI * 2);
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 5;
      ctx.stroke();
      clearEngraveGrooveShadow(ctx);

      drawDot(ctx, w / 2, 178, 44, RED);
    } else {
      const layouts: Record<number, [number, number, number, string][]> = {
        2: [
          [128, 120, 33, BLUE],
          [128, 232, 33, GREEN],
        ],
        3: [
          [80, 104, 29, BLUE],
          [128, 176, 29, RED],
          [176, 248, 29, GREEN],
        ],
        4: [
          [84, 120, 30, BLUE],
          [172, 120, 30, GREEN],
          [84, 232, 30, GREEN],
          [172, 232, 30, BLUE],
        ],
        5: [
          [76, 106, 27, BLUE],
          [180, 106, 27, GREEN],
          [128, 176, 28, RED],
          [76, 246, 27, GREEN],
          [180, 246, 27, BLUE],
        ],
        6: [
          [84, 98, 26, GREEN],
          [172, 98, 26, GREEN],
          [84, 184, 26, RED],
          [172, 184, 26, RED],
          [84, 254, 26, RED],
          [172, 254, 26, RED],
        ],
        7: [
          [72, 88, 23, GREEN],
          [128, 104, 23, GREEN],
          [184, 120, 23, GREEN],
          [84, 192, 25, RED],
          [172, 192, 25, RED],
          [84, 256, 25, RED],
          [172, 256, 25, RED],
        ],
        8: [
          [84, 90, 23, BLUE],
          [172, 90, 23, BLUE],
          [84, 148, 23, BLUE],
          [172, 148, 23, BLUE],
          [84, 206, 23, BLUE],
          [172, 206, 23, BLUE],
          [84, 264, 23, BLUE],
          [172, 264, 23, BLUE],
        ],
        9: [
          [68, 98, 23, GREEN],
          [128, 98, 23, GREEN],
          [188, 98, 23, GREEN],
          [68, 176, 23, RED],
          [128, 176, 23, RED],
          [188, 176, 23, RED],
          [68, 254, 23, BLUE],
          [128, 254, 23, BLUE],
          [188, 254, 23, BLUE],
        ],
      };
      for (const [x, y, r, color] of layouts[rank] ?? []) {
        drawDot(ctx, x, y, r, color);
      }
    }
  }

  // Bamboos (索)
  if (suit === 's' && rank !== null) {
    if (rank === 1) {
      // Sculpted Cantonese 1-Bamboo Peacock / Sparrow with feathered crest & tail plumes
      ctx.beginPath();
      ctx.arc(w / 2, 182, 72, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(9, 74, 47, 0.08)';
      ctx.fill();

      applyEngraveGrooveShadow(ctx);

      // Tail plumes (3 carved emerald/indigo fan feathers)
      const tailAngles = [-0.45, -0.18, 0.12];
      tailAngles.forEach((a, i) => {
        ctx.save();
        ctx.translate(92, 232);
        ctx.rotate(a);
        ctx.fillStyle = i === 1 ? BLUE : GREEN;
        ctx.beginPath();
        ctx.ellipse(-22, 6, 30, 10, -0.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.arc(-36, 4, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });

      // Graceful arched body
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.moveTo(82, 232);
      ctx.bezierCurveTo(86, 172, 118, 134, 162, 126);
      ctx.bezierCurveTo(182, 122, 194, 134, 184, 152);
      ctx.bezierCurveTo(174, 170, 158, 182, 158, 204);
      ctx.bezierCurveTo(158, 232, 132, 250, 94, 248);
      ctx.closePath();
      ctx.fill();

      // Cinnabar breast wing plumage
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.moveTo(108, 214);
      ctx.bezierCurveTo(126, 190, 150, 176, 176, 178);
      ctx.bezierCurveTo(164, 210, 138, 232, 102, 234);
      ctx.closePath();
      ctx.fill();

      // Crest + Beak + Eye
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.moveTo(180, 134);
      ctx.lineTo(204, 126);
      ctx.lineTo(185, 146);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(154, 124);
      ctx.quadraticCurveTo(142, 104, 126, 108);
      ctx.stroke();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(124, 108, 5, 0, Math.PI * 2);
      ctx.fill();

      clearEngraveGrooveShadow(ctx);
      ctx.beginPath();
      ctx.arc(154, 146, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#e8dfc9';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(155, 146, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
    } else {
      const layouts: Record<number, [number, number, number, string, number?][]> = {
        2: [
          [128, 82, 86, BLUE],
          [128, 192, 86, GREEN],
        ],
        3: [
          [128, 76, 84, BLUE],
          [84, 188, 86, GREEN],
          [172, 188, 86, GREEN],
        ],
        4: [
          [84, 82, 84, BLUE],
          [172, 82, 84, GREEN],
          [84, 192, 84, GREEN],
          [172, 192, 84, BLUE],
        ],
        5: [
          [72, 82, 84, GREEN],
          [184, 82, 84, BLUE],
          [128, 136, 84, RED],
          [72, 192, 84, BLUE],
          [184, 192, 84, GREEN],
        ],
        6: [
          [72, 84, 80, GREEN],
          [128, 84, 80, GREEN],
          [184, 84, 80, GREEN],
          [72, 192, 80, BLUE],
          [128, 192, 80, BLUE],
          [184, 192, 80, BLUE],
        ],
        7: [
          [128, 68, 60, RED],
          [72, 144, 60, BLUE],
          [128, 144, 60, GREEN],
          [184, 144, 60, BLUE],
          [72, 220, 60, GREEN],
          [128, 220, 60, BLUE],
          [184, 220, 60, GREEN],
        ],
        8: [
          [68, 74, 68, GREEN],
          [128, 84, 64, GREEN, -24],
          [128, 84, 64, GREEN, 24],
          [188, 74, 68, GREEN],
          [68, 202, 68, BLUE],
          [128, 196, 64, BLUE, 24],
          [128, 196, 64, BLUE, -24],
          [188, 202, 68, BLUE],
        ],
        9: [
          [68, 72, 60, RED],
          [128, 72, 60, BLUE],
          [188, 72, 60, GREEN],
          [68, 148, 60, RED],
          [128, 148, 60, BLUE],
          [188, 148, 60, GREEN],
          [68, 224, 60, RED],
          [128, 224, 60, BLUE],
          [188, 224, 60, GREEN],
        ],
      };
      for (const [x, y, sh, color, rot] of layouts[rank] ?? []) {
        drawStalk(ctx, x, y, sh, color, rot);
      }
    }
  }

  // Winds (東 南 西 北)
  if (isWindTile(kind)) {
    applyEngraveGrooveShadow(ctx);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = '800 148px "Noto Serif TC", Georgia, serif';
    ctx.fillText(WIND_LABELS[kind].zh, w / 2, 184);
    clearEngraveGrooveShadow(ctx);
  }

  // Dragons (中 發 白)
  if (isDragonTile(kind)) {
    if (kind === 'B') {
      // Subtle cobalt porcelain tint inside the carved frame so White Dragon never reads as blank
      ctx.fillStyle = 'rgba(12, 45, 94, 0.05)';
      ctx.beginPath();
      ctx.roundRect(54, 82, 148, 188, 12);
      ctx.fill();

      applyEngraveGrooveShadow(ctx);
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 15;
      ctx.beginPath();
      ctx.roundRect(48, 76, 160, 200, 14);
      ctx.stroke();

      // Double-groove inner cobalt porcelain frame
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.roundRect(68, 96, 120, 160, 7);
      ctx.stroke();

      // Inner ornamental corner brackets
      ctx.lineWidth = 7;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(82, 134);
      ctx.lineTo(82, 110);
      ctx.lineTo(106, 110);
      ctx.moveTo(150, 110);
      ctx.lineTo(174, 110);
      ctx.lineTo(174, 134);
      ctx.moveTo(82, 218);
      ctx.lineTo(82, 242);
      ctx.lineTo(106, 242);
      ctx.moveTo(150, 242);
      ctx.lineTo(174, 242);
      ctx.lineTo(174, 218);
      ctx.stroke();

      // Dashed inner porcelain filigree
      ctx.lineWidth = 3.5;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.roundRect(92, 120, 72, 112, 4);
      ctx.stroke();
      ctx.setLineDash([]);
      clearEngraveGrooveShadow(ctx);
    } else {
      applyEngraveGrooveShadow(ctx);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = kind === 'C' ? RED : GREEN;
      ctx.font = '800 156px "Noto Serif TC", Georgia, serif';
      ctx.fillText(kind === 'C' ? '中' : '發', w / 2, 186);
      clearEngraveGrooveShadow(ctx);
    }
  }

  return canvas;
}

export function getTileFaceTexture(
  kind: TileKind,
  showIndex: boolean,
  maxAnisotropy = 16,
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const cacheKey = `${kind}:${showIndex ? '1' : '0'}:${quality}`;
  const existing = faceTextureCache.get(cacheKey);
  if (existing) {
    if (maxAnisotropy > existing.anisotropy) {
      existing.anisotropy = maxAnisotropy;
      existing.needsUpdate = true;
    }
    return existing;
  }

  scheduleFontTextureRefresh();
  const canvas = drawTileFaceCanvas(kind, showIndex, quality);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  faceTextureCache.set(cacheKey, tex);
  return tex;
}

/**
 * Generates a paired carved-relief height/bump map from the tile face (High tier only, compact 128x168).
 */
export function getTileEngraveBumpTexture(
  kind: TileKind,
  showIndex: boolean,
): THREE.CanvasTexture {
  const cacheKey = `${kind}:${showIndex ? '1' : '0'}`;
  const existing = bumpTextureCache.get(cacheKey);
  if (existing) return existing;

  const albedoTex = getTileFaceTexture(kind, showIndex, 1, 'high');
  const srcCanvas = albedoTex.image as HTMLCanvasElement;
  const bw = 128;
  const bh = 168;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bw;
  bumpCanvas.height = bh;
  const bCtx = bumpCanvas.getContext('2d', { willReadFrequently: true })!;
  bCtx.drawImage(srcCanvas, 0, 0, bw, bh);

  try {
    const imgData = bCtx.getImageData(0, 0, bw, bh);
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = d[i]! * 0.299 + d[i + 1]! * 0.587 + d[i + 2]! * 0.114;
      const h = lum > 172 ? 248 : Math.max(32, Math.round(lum * 0.72));
      d[i] = h;
      d[i + 1] = h;
      d[i + 2] = h;
      d[i + 3] = 255;
    }
    bCtx.putImageData(imgData, 0, 0);
  } catch {
    // Fallback neutral bump if getImageData unavailable
  }

  const tex = new THREE.CanvasTexture(bumpCanvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.needsUpdate = true;
  bumpTextureCache.set(cacheKey, tex);
  return tex;
}

/**
 * Cached tile face materials so 3D rebuilds allocate & dispose ZERO materials per turn!
 * - Potato: ultra-fast MeshLambertMaterial (zero PBR clearcoat/bump overhead, instant ANGLE compile)
 * - Balanced: clean MeshStandardMaterial (zero bump readback stalls)
 * - High: crisp MeshStandardMaterial flat faces; standing player tiles use glossy MeshPhysicalMaterial
 *   with carved bump relief attached lazily on idle so Frame 1 never blocks on getImageData!
 */
export function getCachedTileFaceMaterial(options: {
  kind: TileKind;
  showIndex: boolean;
  standing: boolean;
  dimmed?: boolean;
  tsumogiriTint?: boolean;
  maxAnisotropy: number;
  quality?: ResolvedGraphicsTier;
}): THREE.Material {
  const quality: ResolvedGraphicsTier = options.quality ?? 'balanced';
  const key = `${options.kind}:${options.showIndex ? 1 : 0}:${options.standing ? 'P' : 'F'}:${
    options.dimmed ? 1 : 0
  }:${options.tsumogiriTint ? 1 : 0}:${quality}`;
  const cached = faceMaterialCache.get(key);
  if (cached) return cached;

  const faceTex = getTileFaceTexture(
    options.kind,
    options.showIndex,
    options.maxAnisotropy,
    quality,
  );
  let mat: THREE.Material;
  if (quality === 'potato') {
    mat = new THREE.MeshLambertMaterial({
      map: faceTex,
      color: options.dimmed ? 0x8f877b : options.tsumogiriTint ? 0xd6cebe : 0xffffff,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  } else if (options.standing && quality === 'high') {
    const physMat = new THREE.MeshPhysicalMaterial({
      map: faceTex,
      color: options.dimmed ? 0x8f877b : 0xffffff,
      roughness: 0.24,
      metalness: 0.0,
      clearcoat: 0.45,
      clearcoatRoughness: 0.14,
      envMapIntensity: 0.34,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    // Attach gentle porcelain relief bump asynchronously on idle so Frame 1 stays instant
    const attachBump = () => {
      if (physMat.bumpMap) return;
      physMat.bumpMap = getTileEngraveBumpTexture(options.kind, options.showIndex);
      physMat.bumpScale = 0.011;
      physMat.needsUpdate = true;
    };
    const win =
      typeof window !== 'undefined'
        ? (window as Window & {
            requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
          })
        : null;
    if (win?.requestIdleCallback) {
      win.requestIdleCallback(attachBump, { timeout: 1200 });
    } else if (win) {
      win.setTimeout(attachBump, 250);
    }
    mat = physMat;
  } else {
    // Calibrated matte porcelain face kills grazing Fresnel glare & keeps tsumogiri clearly readable
    mat = new THREE.MeshStandardMaterial({
      map: faceTex,
      color: options.dimmed ? 0x8f877b : options.tsumogiriTint ? 0xd6cebe : 0xffffff,
      roughness: options.standing ? 0.52 : 0.62,
      metalness: 0.0,
      envMapIntensity: 0.06,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }
  mat.userData.sharedCachedMaterial = true;
  faceMaterialCache.set(key, mat);
  return mat;
}

function drawBonusTileFaceCanvas(
  bonusKind: AnimalKind | OramaFlowerKind,
  quality: ResolvedGraphicsTier = 'balanced',
  isSeatMatch = false,
): HTMLCanvasElement {
  const scale = quality === 'potato' ? 0.6 : quality === 'high' ? 1.35 : 1.1;
  const w = 256;
  const h = 336;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // Warm bone-ivory carved face matching standard tiles
  drawCarvedIvoryBase(ctx, w, h);

  const isAnimal =
    bonusKind === 'cat' ||
    bonusKind === 'mouse' ||
    bonusKind === 'rooster' ||
    bonusKind === 'centipede';

  if (isSeatMatch) {
    // Subtle warm gold corner shimmer so seat-matching flowers/animals read instantly on the felt
    const shimmerTL = ctx.createRadialGradient(16, 16, 4, 16, 16, 118);
    shimmerTL.addColorStop(0, 'rgba(218, 168, 62, 0.24)');
    shimmerTL.addColorStop(0.55, 'rgba(218, 168, 62, 0.08)');
    shimmerTL.addColorStop(1, 'rgba(218, 168, 62, 0)');
    ctx.fillStyle = shimmerTL;
    ctx.fillRect(12, 12, w - 24, h - 24);

    const shimmerBR = ctx.createRadialGradient(w - 16, h - 16, 4, w - 16, h - 16, 124);
    shimmerBR.addColorStop(0, 'rgba(218, 168, 62, 0.26)');
    shimmerBR.addColorStop(0.55, 'rgba(218, 168, 62, 0.08)');
    shimmerBR.addColorStop(1, 'rgba(218, 168, 62, 0)');
    ctx.fillStyle = shimmerBR;
    ctx.fillRect(12, 12, w - 24, h - 24);

    // Crisp golden-brass double border (#b87f1e)
    ctx.strokeStyle = '#b87f1e';
    ctx.lineWidth = 5;
    ctx.strokeRect(15, 15, w - 30, h - 30);

    ctx.strokeStyle = 'rgba(184, 127, 30, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(22, 22, w - 44, h - 44);
  } else {
    ctx.strokeStyle = isAnimal
      ? 'rgba(117, 70, 16, 0.48)'
      : ORAMA_FLOWER_LABELS[bonusKind].color === 'red'
        ? 'rgba(120, 19, 18, 0.42)'
        : 'rgba(9, 74, 47, 0.42)';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, w - 36, h - 36);
  }

  if (isAnimal) {
    const cornerChar =
      bonusKind === 'cat' ? '貓' : bonusKind === 'mouse' ? '鼠' : bonusKind === 'rooster' ? '雞' : '蚣';
    const cornerColor =
      bonusKind === 'cat' ? GREEN : bonusKind === 'mouse' ? BLUE : RED;
    const engLabel =
      bonusKind === 'cat'
        ? 'CAT'
        : bonusKind === 'mouse'
          ? 'MOUSE'
          : bonusKind === 'rooster'
            ? 'ROOSTER'
            : 'CENTIPEDE';

    clearEngraveGrooveShadow(ctx);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = cornerColor;
    ctx.font = '800 56px "Noto Serif TC", Georgia, serif';
    ctx.fillText(cornerChar, 26, 22);

    ctx.textAlign = 'right';
    ctx.fillStyle = GOLD;
    ctx.font = '800 34px "IBM Plex Mono", monospace';
    ctx.fillText('+1', w - 26, 28);

    // Carved center animal silhouette
    ctx.save();
    if (bonusKind === 'cat') {
      ctx.fillStyle = 'rgba(9, 74, 47, 0.1)';
      ctx.beginPath();
      ctx.arc(128, 186, 74, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      // Curled tail
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 14;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(174, 232);
      ctx.bezierCurveTo(212, 228, 222, 188, 200, 158);
      ctx.stroke();
      // Seated body
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.ellipse(128, 214, 48, 36, 0, 0, Math.PI * 2);
      ctx.fill();
      // Head + ears
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.arc(128, 156, 38, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(92, 148);
      ctx.lineTo(86, 108);
      ctx.lineTo(118, 128);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(164, 148);
      ctx.lineTo(170, 108);
      ctx.lineTo(138, 128);
      ctx.closePath();
      ctx.fill();
      // Eyes & nose
      clearEngraveGrooveShadow(ctx);
      ctx.fillStyle = IVORY;
      ctx.beginPath();
      ctx.arc(112, 154, 8, 0, Math.PI * 2);
      ctx.arc(144, 154, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(113, 154, 3.8, 0, Math.PI * 2);
      ctx.arc(143, 154, 3.8, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.moveTo(121, 166);
      ctx.lineTo(135, 166);
      ctx.lineTo(128, 174);
      ctx.closePath();
      ctx.fill();
      // Collar & gold bell
      ctx.strokeStyle = RED;
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(96, 186);
      ctx.quadraticCurveTo(128, 200, 160, 186);
      ctx.stroke();
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(128, 198, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (bonusKind === 'mouse') {
      ctx.fillStyle = 'rgba(12, 45, 94, 0.1)';
      ctx.beginPath();
      ctx.arc(128, 190, 74, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      // Tail
      ctx.strokeStyle = RED;
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(176, 224);
      ctx.bezierCurveTo(212, 224, 218, 188, 194, 176);
      ctx.stroke();
      // Ears
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.arc(104, 138, 25, 0, Math.PI * 2);
      ctx.arc(146, 140, 21, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(104, 138, 13, 0, Math.PI * 2);
      ctx.arc(146, 140, 11, 0, Math.PI * 2);
      ctx.fill();
      // Body
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.ellipse(126, 202, 62, 42, 0, 0, Math.PI * 2);
      ctx.fill();
      // Eye & red snout
      clearEngraveGrooveShadow(ctx);
      ctx.fillStyle = IVORY;
      ctx.beginPath();
      ctx.arc(92, 188, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(90, 188, 4, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(62, 202, 9, 0, Math.PI * 2);
      ctx.fill();
    } else if (bonusKind === 'rooster') {
      ctx.fillStyle = 'rgba(120, 19, 18, 0.08)';
      ctx.beginPath();
      ctx.arc(128, 190, 74, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      // Tail plumes
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.ellipse(180, 172, 34, 16, -0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.ellipse(184, 196, 32, 14, -0.15, 0, Math.PI * 2);
      ctx.fill();
      // Comb
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(92, 132, 13, 0, Math.PI * 2);
      ctx.arc(110, 124, 15, 0, Math.PI * 2);
      ctx.arc(128, 132, 12, 0, Math.PI * 2);
      ctx.fill();
      // Body
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.ellipse(126, 200, 48, 42, -0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.ellipse(134, 204, 28, 16, 0.15, 0, Math.PI * 2);
      ctx.fill();
      // Beak & eye
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.moveTo(56, 162);
      ctx.lineTo(86, 150);
      ctx.lineTo(86, 172);
      ctx.closePath();
      ctx.fill();
      clearEngraveGrooveShadow(ctx);
      ctx.fillStyle = IVORY;
      ctx.beginPath();
      ctx.arc(98, 156, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(96, 156, 3.6, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Centipede
      ctx.fillStyle = 'rgba(117, 70, 16, 0.12)';
      ctx.beginPath();
      ctx.arc(128, 190, 74, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      const segs = [
        [96, 130, 18, RED],
        [120, 146, 17, GOLD],
        [146, 162, 18, RED],
        [154, 186, 18, GOLD],
        [136, 208, 17, RED],
        [110, 224, 16, GOLD],
        [98, 244, 14, RED],
      ] as const;
      for (const [cx, cy, r, c] of segs) {
        applyEngraveGrooveShadow(ctx);
        ctx.strokeStyle = INK;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(cx - r - 18, cy - 6);
        ctx.lineTo(cx + r + 18, cy + 6);
        ctx.stroke();
        ctx.fillStyle = c;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        clearEngraveGrooveShadow(ctx);
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      applyEngraveGrooveShadow(ctx);
      ctx.strokeStyle = RED;
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(84, 118);
      ctx.quadraticCurveTo(64, 96, 74, 84);
      ctx.moveTo(104, 114);
      ctx.quadraticCurveTo(116, 92, 132, 92);
      ctx.stroke();
    }
    ctx.restore();

    clearEngraveGrooveShadow(ctx);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = '800 28px "IBM Plex Mono", monospace';
    ctx.fillText(engLabel, w / 2, h - 42);
  } else {
    const meta = ORAMA_FLOWER_LABELS[bonusKind];
    const isRed = meta.color === 'red';
    const numColor = isRed ? RED : BLUE;
    const charColor = isRed ? RED : GREEN;
    const ch = meta.zh[0]!;

    // Top-left numeral 1..4
    clearEngraveGrooveShadow(ctx);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = numColor;
    ctx.font = '800 58px "IBM Plex Mono", monospace';
    ctx.fillText(String(meta.num), 28, 22);

    // Top-right carved season/plant calligraphy
    ctx.textAlign = 'right';
    ctx.fillStyle = charColor;
    ctx.font = '800 62px "Noto Serif TC", Georgia, serif';
    ctx.fillText(ch, w - 26, 20);

    // Center botanical motif
    ctx.save();
    const cy = 198;
    if (bonusKind === 'f_r1') {
      // Spring 5-petal blossom
      for (let i = 0; i < 5; i += 1) {
        const a = ((i * 72 - 90) * Math.PI) / 180;
        applyEngraveGrooveShadow(ctx);
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.arc(128 + Math.cos(a) * 40, cy + Math.sin(a) * 40, 27, 0, Math.PI * 2);
        ctx.fill();
        clearEngraveGrooveShadow(ctx);
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(128, cy, 20, 0, Math.PI * 2);
      ctx.fill();
    } else if (bonusKind === 'f_r2') {
      // Summer lotus
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.ellipse(128, cy + 44, 66, 22, 0, 0, Math.PI * 2);
      ctx.fill();
      for (const ang of [-0.65, -0.32, 0, 0.32, 0.65]) {
        ctx.save();
        ctx.translate(128, cy + 28);
        ctx.rotate(ang);
        applyEngraveGrooveShadow(ctx);
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.ellipse(0, -34, 18, 42, 0, 0, Math.PI * 2);
        ctx.fill();
        clearEngraveGrooveShadow(ctx);
        ctx.strokeStyle = IVORY;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.restore();
      }
    } else if (bonusKind === 'f_r3') {
      // Autumn maple sunburst
      ctx.fillStyle = 'rgba(117, 70, 16, 0.14)';
      ctx.beginPath();
      ctx.arc(128, cy, 66, 0, Math.PI * 2);
      ctx.fill();
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = RED;
      ctx.beginPath();
      const pts = [
        [128, 128], [142, 166], [178, 152], [162, 186], [192, 206],
        [154, 216], [160, 240], [128, 224], [96, 240], [102, 216],
        [64, 206], [94, 186], [78, 152], [114, 166],
      ];
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x!, y!) : ctx.lineTo(x!, y!)));
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(128, 224);
      ctx.lineTo(128, 266);
      ctx.stroke();
    } else if (bonusKind === 'f_r4') {
      // Winter snow crystal
      applyEngraveGrooveShadow(ctx);
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i += 1) {
        ctx.save();
        ctx.translate(128, cy);
        ctx.rotate((i * Math.PI) / 3);
        ctx.beginPath();
        ctx.moveTo(0, -64);
        ctx.lineTo(0, 64);
        ctx.stroke();
        ctx.restore();
      }
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.moveTo(128, cy - 28);
      ctx.lineTo(154, cy);
      ctx.lineTo(128, cy + 28);
      ctx.lineTo(102, cy);
      ctx.closePath();
      ctx.fill();
    } else if (bonusKind === 'f_b1') {
      // Plum branch + blossoms
      applyEngraveGrooveShadow(ctx);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(64, 250);
      ctx.quadraticCurveTo(116, 224, 192, 144);
      ctx.stroke();
      for (const [bx, by, r, c] of [[102, 206, 26, BLUE], [160, 164, 21, GREEN]] as const) {
        for (let i = 0; i < 5; i += 1) {
          const a = ((i * 72 - 90) * Math.PI) / 180;
          ctx.fillStyle = c;
          ctx.beginPath();
          ctx.arc(bx + Math.cos(a) * (r * 0.9), by + Math.sin(a) * (r * 0.9), r * 0.62, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = RED;
        ctx.beginPath();
        ctx.arc(bx, by, r * 0.45, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (bonusKind === 'f_b2') {
      // Orchid blades & flower
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.moveTo(128, 262);
      ctx.quadraticCurveTo(76, 220, 64, 160);
      ctx.quadraticCurveTo(96, 200, 128, 244);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(128, 262);
      ctx.quadraticCurveTo(180, 220, 192, 164);
      ctx.quadraticCurveTo(160, 202, 128, 244);
      ctx.fill();
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.ellipse(128, 154, 17, 26, 0, 0, Math.PI * 2);
      ctx.ellipse(100, 178, 24, 14, -0.4, 0, Math.PI * 2);
      ctx.ellipse(156, 178, 24, 14, 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(128, 180, 13, 0, Math.PI * 2);
      ctx.fill();
    } else if (bonusKind === 'f_b3') {
      // Chrysanthemum
      applyEngraveGrooveShadow(ctx);
      for (let i = 0; i < 12; i += 1) {
        ctx.save();
        ctx.translate(128, cy);
        ctx.rotate((i * Math.PI) / 6);
        ctx.fillStyle = i % 2 === 0 ? BLUE : GREEN;
        ctx.beginPath();
        ctx.ellipse(0, -44, 10, 28, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = GOLD;
      ctx.beginPath();
      ctx.arc(128, cy, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.arc(128, cy, 9, 0, Math.PI * 2);
      ctx.fill();
    } else {
      // Bamboo
      drawStalk(ctx, 100, 140, 118, GREEN);
      drawStalk(ctx, 154, 128, 130, BLUE);
      applyEngraveGrooveShadow(ctx);
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.ellipse(72, 168, 24, 7, 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = BLUE;
      ctx.beginPath();
      ctx.ellipse(184, 162, 24, 7, -0.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    clearEngraveGrooveShadow(ctx);
    const flowerShort =
      bonusKind === 'f_r1'
        ? 'SPRING'
        : bonusKind === 'f_r2'
          ? 'SUMMER'
          : bonusKind === 'f_r3'
            ? 'AUTUMN'
            : bonusKind === 'f_r4'
              ? 'WINTER'
              : bonusKind === 'f_b1'
                ? 'PLUM'
                : bonusKind === 'f_b2'
                  ? 'ORCHID'
                  : bonusKind === 'f_b3'
                    ? 'MUM'
                    : 'BAMBOO';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = charColor;
    ctx.font = '800 26px "IBM Plex Mono", monospace';
    ctx.fillText(flowerShort, w / 2, h - 40);
  }

  return canvas;
}

export function getCachedBonusTileFaceMaterial(options: {
  bonusKind: AnimalKind | OramaFlowerKind;
  maxAnisotropy: number;
  quality?: ResolvedGraphicsTier;
  isSeatMatch?: boolean;
}): THREE.Material {
  const quality: ResolvedGraphicsTier = options.quality ?? 'balanced';
  const isSeatMatch = Boolean(options.isSeatMatch);
  const key = `${options.bonusKind}:${quality}:${isSeatMatch ? 1 : 0}`;
  const cached = bonusMaterialCache.get(key);
  if (cached) return cached;

  let tex = bonusTextureCache.get(key);
  if (!tex) {
    scheduleFontTextureRefresh();
    const canvas = drawBonusTileFaceCanvas(options.bonusKind, quality, isSeatMatch);
    tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = options.maxAnisotropy;
    tex.needsUpdate = true;
    bonusTextureCache.set(key, tex);
  }

  const mat: THREE.Material =
    quality === 'potato'
      ? new THREE.MeshLambertMaterial({
          map: tex,
          color: 0xffffff,
          fog: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        })
      : new THREE.MeshStandardMaterial({
          map: tex,
          color: 0xffffff,
          roughness: 0.62,
          metalness: 0.0,
          envMapIntensity: 0.08,
          fog: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
        });

  mat.userData.sharedCachedMaterial = true;
  bonusMaterialCache.set(key, mat);
  return mat;
}

function getFeltWeavePatternCanvas(): HTMLCanvasElement {
  if (feltWeavePatternCanvas) return feltWeavePatternCanvas;
  const p = document.createElement('canvas');
  p.width = 32;
  p.height = 32;
  const pctx = p.getContext('2d')!;
  for (let y = 0; y < 32; y += 2) {
    for (let x = y % 4 === 0 ? 0 : 1; x < 32; x += 2) {
      const h = (x * 73 + y * 151) & 15;
      if (h === 0) {
        pctx.fillStyle = 'rgba(255,255,255,0.032)';
        pctx.fillRect(x, y, 1, 1);
      } else if (h === 1) {
        pctx.fillStyle = 'rgba(0,0,0,0.042)';
        pctx.fillRect(x, y, 1, 1);
      }
    }
  }
  feltWeavePatternCanvas = p;
  return p;
}

function drawFeltAoCanvas(size: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Pure white base (no occlusion)
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);

  // 4 inner wooden rail contact crevices (deep warm AO gradient)
  const edgeW = size * 0.085;
  const gTop = ctx.createLinearGradient(0, 0, 0, edgeW);
  gTop.addColorStop(0, 'rgba(18, 10, 6, 0.78)');
  gTop.addColorStop(0.45, 'rgba(32, 20, 14, 0.36)');
  gTop.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gTop;
  ctx.fillRect(0, 0, size, edgeW);

  const gBot = ctx.createLinearGradient(0, size, 0, size - edgeW);
  gBot.addColorStop(0, 'rgba(18, 10, 6, 0.78)');
  gBot.addColorStop(0.45, 'rgba(32, 20, 14, 0.36)');
  gBot.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gBot;
  ctx.fillRect(0, size - edgeW, size, edgeW);

  const gLeft = ctx.createLinearGradient(0, 0, edgeW, 0);
  gLeft.addColorStop(0, 'rgba(18, 10, 6, 0.78)');
  gLeft.addColorStop(0.45, 'rgba(32, 20, 14, 0.36)');
  gLeft.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gLeft;
  ctx.fillRect(0, 0, edgeW, size);

  const gRight = ctx.createLinearGradient(size, 0, size - edgeW, 0);
  gRight.addColorStop(0, 'rgba(18, 10, 6, 0.78)');
  gRight.addColorStop(0.45, 'rgba(32, 20, 14, 0.36)');
  gRight.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = gRight;
  ctx.fillRect(size - edgeW, 0, edgeW, size);

  // 4 corner pocket contact shadows
  const cornerR = size * 0.11;
  for (const [cx, cy] of [
    [0, 0],
    [size, 0],
    [0, size],
    [size, size],
  ] as const) {
    const cg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cornerR);
    cg.addColorStop(0, 'rgba(14, 8, 5, 0.68)');
    cg.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = cg;
    ctx.fillRect(cx - cornerR, cy - cornerR, cornerR * 2, cornerR * 2);
  }

  // Center ebony compass contact AO skirt (compass is 2.04 / 11.3 of felt width)
  const compassFrac = 2.04 / 11.3;
  const cHalf = (size * compassFrac) / 2;
  const skirtPad = size * 0.032;
  const cx0 = size / 2 - cHalf - skirtPad;
  const cy0 = size / 2 - cHalf - skirtPad;
  const cSpan = (cHalf + skirtPad) * 2;
  const compGrad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    cHalf * 0.85,
    size / 2,
    size / 2,
    cHalf + skirtPad * 1.45,
  );
  compGrad.addColorStop(0, 'rgba(14, 8, 5, 0.76)');
  compGrad.addColorStop(0.65, 'rgba(14, 8, 5, 0.38)');
  compGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = compGrad;
  ctx.fillRect(cx0, cy0, cSpan, cSpan);

  // 4 subtle wall-track ambient occlusion bands (wallRadius = 3.68 / 11.3 from center)
  const wallOffsetPx = size * (3.68 / 11.3);
  const trackHalf = size * 0.028;
  const trackSpan = size * 0.64;
  const drawTrack = (x: number, y: number, w: number, h: number, vertical: boolean) => {
    const g = vertical
      ? ctx.createLinearGradient(x, 0, x + w, 0)
      : ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255, 255, 255, 0)');
    g.addColorStop(0.5, 'rgba(20, 12, 8, 0.28)');
    g.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  };
  drawTrack((size - trackSpan) / 2, size / 2 - wallOffsetPx - trackHalf, trackSpan, trackHalf * 2, false);
  drawTrack((size - trackSpan) / 2, size / 2 + wallOffsetPx - trackHalf, trackSpan, trackHalf * 2, false);
  drawTrack(size / 2 - wallOffsetPx - trackHalf, (size - trackSpan) / 2, trackHalf * 2, trackSpan, true);
  drawTrack(size / 2 + wallOffsetPx - trackHalf, (size - trackSpan) / 2, trackHalf * 2, trackSpan, true);

  return canvas;
}

/** Procedural felt contact AO map (512 high / 256 balanced, NoColorSpace, cached) */
export function createFeltAoMap(quality: ResolvedGraphicsTier = 'balanced'): THREE.CanvasTexture {
  const size = quality === 'high' ? 512 : 256;
  const cacheKey = `felt-ao:${size}`;
  const existing = feltAoCache.get(cacheKey);
  if (existing) return existing;

  const canvas = drawFeltAoCanvas(size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.anisotropy = quality === 'high' ? 16 : 8;
  tex.needsUpdate = true;
  feltAoCache.set(cacheKey, tex);
  return tex;
}

/** Procedural woven baize felt roughness map (512 high / 256 balanced, NoColorSpace, cached) */
export function createFeltRoughnessMap(
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const size = quality === 'high' ? 512 : 256;
  const cacheKey = `felt-rough:${size}`;
  const existing = feltRoughnessCache.get(cacheKey);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Matte wool baize: center (204) -> mid (224) -> edge (238) [0.80..0.93]
  const rad = ctx.createRadialGradient(size / 2, size / 2, size * 0.04, size / 2, size / 2, size * 0.62);
  rad.addColorStop(0, 'rgb(204, 204, 204)');
  rad.addColorStop(0.65, 'rgb(224, 224, 224)');
  rad.addColorStop(1, 'rgb(238, 238, 238)');
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // 2-pass fine cross-hatch twill micro-fibers
  const step = quality === 'high' ? 4 : 3;
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(252, 252, 252, 0.18)';
  ctx.beginPath();
  for (let i = -size; i < size * 2; i += step * 2) {
    ctx.moveTo(i, 0);
    ctx.lineTo(i + size, size);
  }
  ctx.stroke();

  ctx.strokeStyle = 'rgba(130, 130, 130, 0.16)';
  ctx.beginPath();
  for (let i = -size; i < size * 2; i += step * 2) {
    ctx.moveTo(i + size, 0);
    ctx.lineTo(i, size);
  }
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.anisotropy = quality === 'high' ? 16 : 8;
  tex.needsUpdate = true;
  feltRoughnessCache.set(cacheKey, tex);
  return tex;
}

/** Procedural woven felt texture for table surface (zero getImageData stall, <0.3ms, cached) */
export function createFeltTexture(
  baseHex: string,
  vignetteHex: string,
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const size = quality === 'high' ? 512 : 256;
  const cacheKey = `${baseHex}:${vignetteHex}:${size}:${quality}`;
  const existing = feltTextureCache.get(cacheKey);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const rad = ctx.createRadialGradient(size / 2, size / 2, size * 0.05, size / 2, size / 2, size * 0.72);
  rad.addColorStop(0, baseHex);
  rad.addColorStop(1, vignetteHex);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  if (quality !== 'potato') {
    const pattern = ctx.createPattern(getFeltWeavePatternCanvas(), 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, size, size);
    }
  }

  // Subtle inlaid double hairline on the felt (classic Hong Kong parlor table detail)
  const inset1 = Math.round(size * 0.09);
  const inset2 = Math.round(size * 0.105);
  ctx.strokeStyle = 'rgba(240, 212, 158, 0.22)';
  ctx.lineWidth = Math.max(1, size / 256);
  ctx.strokeRect(inset1, inset1, size - inset1 * 2, size - inset1 * 2);

  ctx.strokeStyle = 'rgba(240, 212, 158, 0.11)';
  ctx.lineWidth = 1;
  ctx.strokeRect(inset2, inset2, size - inset2 * 2, size - inset2 * 2);

  // On Potato tier only, bake gentle contact AO directly into the felt albedo (High & Balanced use real aoMap!)
  if (quality === 'potato') {
    const aoCanvas = drawFeltAoCanvas(size);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.globalAlpha = 0.34;
    ctx.drawImage(aoCanvas, 0, 0);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = quality === 'potato' ? 2 : quality === 'balanced' ? 8 : 16;
  tex.needsUpdate = true;
  feltTextureCache.set(cacheKey, tex);
  return tex;
}

/** Procedural wood lacquer roughness map synced to createWoodTexture grain (NoColorSpace, cached) */
export function createWoodRoughnessMap(
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const w = quality === 'high' ? 512 : 256;
  const h = quality === 'high' ? 128 : 64;
  const cacheKey = `wood-rough:${w}x${h}`;
  const existing = woodRoughnessCache.get(cacheKey);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Smooth satin lacquer base (~92)
  ctx.fillStyle = 'rgb(92, 92, 92)';
  ctx.fillRect(0, 0, w, h);

  const fibers = quality === 'high' ? 56 : 32;
  const stepX = 32;
  for (let i = 0; i < fibers; i += 1) {
    const y0 = (i / fibers) * h;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= w; x += stepX) {
      const wave = Math.sin(x * 0.015 + i * 0.7) * 3.0 + Math.cos(x * 0.032 - i) * 1.2;
      ctx.lineTo(x, y0 + wave);
    }
    // Matte pores (148) vs glossy lacquer ridges (56)
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(148, 148, 148, 0.85)' : 'rgba(56, 56, 56, 0.75)';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.1;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = quality === 'high' ? 16 : 8;
  tex.needsUpdate = true;
  woodRoughnessCache.set(cacheKey, tex);
  return tex;
}

/** Procedural wood grain micro-bump map for High tier lacquered rails (NoColorSpace, cached) */
export function createWoodBumpMap(
  quality: ResolvedGraphicsTier = 'high',
): THREE.CanvasTexture {
  const w = quality === 'high' ? 512 : 256;
  const h = quality === 'high' ? 128 : 64;
  const cacheKey = `wood-bump:${w}x${h}`;
  const existing = woodBumpCache.get(cacheKey);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgb(142, 142, 142)';
  ctx.fillRect(0, 0, w, h);

  const fibers = 56;
  const stepX = 32;
  for (let i = 0; i < fibers; i += 1) {
    const y0 = (i / fibers) * h;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= w; x += stepX) {
      const wave = Math.sin(x * 0.015 + i * 0.7) * 3.0 + Math.cos(x * 0.032 - i) * 1.2;
      ctx.lineTo(x, y0 + wave);
    }
    ctx.strokeStyle = i % 3 === 0 ? 'rgba(64, 64, 64, 0.75)' : 'rgba(218, 218, 218, 0.55)';
    ctx.lineWidth = i % 5 === 0 ? 2.0 : 1.0;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  woodBumpCache.set(cacheKey, tex);
  return tex;
}

/** Procedural brushed brass roughness map (256x64, 140 hairline metal streaks 44..96, cached) */
export function createBrushedBrassRoughnessMap(): THREE.CanvasTexture {
  if (brushedBrassRoughnessCache) return brushedBrassRoughnessCache;
  const w = 256;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgb(68, 68, 68)';
  ctx.fillRect(0, 0, w, h);

  let seed = 133791;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 140; i += 1) {
    const y = rand() * h;
    const v = Math.round(44 + rand() * 52);
    ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
    ctx.fillRect(0, y, w, 0.8 + rand() * 0.9);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  brushedBrassRoughnessCache = tex;
  return tex;
}

/** Procedural porcelain ivory roughness map (128x128, base 74 + organic clouds 60..88, High tier) */
export function createIvoryRoughnessMap(): THREE.CanvasTexture {
  if (ivoryRoughnessCache) return ivoryRoughnessCache;
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgb(74, 74, 74)';
  ctx.fillRect(0, 0, s, s);

  let seed = 998244353;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 36; i += 1) {
    const cx = rand() * s;
    const cy = rand() * s;
    const r = 12 + rand() * 26;
    const v = rand() > 0.5 ? 88 : 60;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, `rgba(${v}, ${v}, ${v}, 0.45)`);
    g.addColorStop(1, 'rgba(74, 74, 74, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  ivoryRoughnessCache = tex;
  return tex;
}

/** Soft warm rounded-rect contact AO shadow sprite (64x64, SRGBColorSpace, cached) */
export function createContactShadowTexture(): THREE.CanvasTexture {
  if (contactShadowTextureCache) return contactShadowTextureCache;
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, s, s);

  const g = ctx.createRadialGradient(s / 2, s / 2, s * 0.14, s / 2, s / 2, s * 0.48);
  g.addColorStop(0, 'rgba(10, 5, 3, 0.82)');
  g.addColorStop(0.58, 'rgba(14, 8, 5, 0.42)');
  g.addColorStop(1, 'rgba(14, 8, 5, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.roundRect(2, 2, s - 4, s - 4, 14);
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  contactShadowTextureCache = tex;
  return tex;
}

/** Procedural rich lacquered walnut / mahogany wood grain texture (cached) */
export function createWoodTexture(
  baseHex: string,
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const w = quality === 'high' ? 512 : 256;
  const h = quality === 'high' ? 128 : 64;
  const cacheKey = `${baseHex}:${w}`;
  const existing = woodTextureCache.get(cacheKey);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const base = new THREE.Color(baseHex);
  const darker = base.clone().multiplyScalar(0.52);
  const lighter = base.clone().lerp(new THREE.Color('#f4d6a8'), 0.18);

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, `#${lighter.getHexString()}`);
  grad.addColorStop(0.5, `#${base.getHexString()}`);
  grad.addColorStop(1, `#${darker.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Flowing natural wood fibers
  const fibers = quality === 'potato' ? 22 : 56;
  const stepX = quality === 'potato' ? 48 : 32;
  for (let i = 0; i < fibers; i += 1) {
    const y0 = (i / fibers) * h;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= w; x += stepX) {
      const wave = Math.sin(x * 0.015 + i * 0.7) * 3.0 + Math.cos(x * 0.032 - i) * 1.2;
      ctx.lineTo(x, y0 + wave);
    }
    ctx.strokeStyle =
      i % 3 === 0 ? 'rgba(24, 12, 5, 0.18)' : 'rgba(255, 224, 178, 0.07)';
    ctx.lineWidth = i % 5 === 0 ? 2.0 : 1.0;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = quality === 'potato' ? 2 : quality === 'balanced' ? 8 : 16;
  tex.needsUpdate = true;
  woodTextureCache.set(cacheKey, tex);
  return tex;
}

/** Crisp cached die face textures for 2 or 3 physical 3D dice (Ivory, Emerald Jade, Antique Brass Gold) */
export function createDieFaceTexture(
  pips: number,
  material: DiceMaterialId = 'ivory',
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const pxSize = quality === 'potato' ? 64 : 128;
  const cacheKey = `${material}:${pips}:${pxSize}`;
  const existing = dieFaceTextureCache.get(cacheKey);
  if (existing) return existing;

  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = pxSize;
  canvas.height = pxSize;
  const ctx = canvas.getContext('2d')!;
  if (pxSize !== s) {
    ctx.scale(pxSize / s, pxSize / s);
  }

  const grad = ctx.createLinearGradient(0, 0, s, s);
  if (material === 'jade') {
    grad.addColorStop(0, '#1c5f43');
    grad.addColorStop(1, '#0d3625');
  } else if (material === 'gold') {
    grad.addColorStop(0, '#d8ae52');
    grad.addColorStop(1, '#94661d');
  } else {
    grad.addColorStop(0, '#ede4d2');
    grad.addColorStop(1, '#d9ccb2');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle =
    material === 'jade'
      ? 'rgba(218, 245, 230, 0.24)'
      : material === 'gold'
        ? 'rgba(56, 34, 8, 0.38)'
        : 'rgba(92, 70, 42, 0.3)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, s - 8, s - 8);

  const isRed = pips === 1 || pips === 4;
  const color =
    material === 'jade'
      ? isRed
        ? '#e8523f'
        : '#ede0b8'
      : isRed
        ? '#8f1714'
        : '#141311';
  const r = pips === 1 ? 18 : 11;

  const coords: Record<number, [number, number][]> = {
    1: [[64, 64]],
    2: [
      [34, 34],
      [94, 94],
    ],
    3: [
      [32, 32],
      [64, 64],
      [96, 96],
    ],
    4: [
      [36, 36],
      [92, 36],
      [36, 92],
      [92, 92],
    ],
    5: [
      [34, 34],
      [94, 34],
      [64, 64],
      [34, 94],
      [94, 94],
    ],
    6: [
      [36, 30],
      [92, 30],
      [36, 64],
      [92, 64],
      [36, 98],
      [92, 98],
    ],
  };

  for (const [cx, cy] of coords[pips] ?? []) {
    ctx.save();
    // Subtle lower-right rim highlight catching light on the drilled pip edge
    ctx.beginPath();
    ctx.arc(cx + 0.9, cy + 0.9, r + 0.6, 0, Math.PI * 2);
    ctx.fillStyle =
      material === 'jade'
        ? 'rgba(218, 245, 230, 0.2)'
        : 'rgba(255, 248, 232, 0.34)';
    ctx.fill();

    // Base recessed pip pigment
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // Subtle concave bowl gradient & inner-pip shadow ring so pips look physically drilled
    const pipGrad = ctx.createRadialGradient(
      cx + r * 0.24,
      cy + r * 0.24,
      r * 0.1,
      cx,
      cy,
      r,
    );
    pipGrad.addColorStop(0, 'rgba(255, 250, 240, 0.12)');
    pipGrad.addColorStop(0.62, 'rgba(10, 6, 4, 0.08)');
    pipGrad.addColorStop(1, 'rgba(10, 6, 4, 0.44)');
    ctx.fillStyle = pipGrad;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, cy, r - 0.75, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(10, 6, 4, 0.38)';
    ctx.lineWidth = Math.max(1.5, r * 0.14);
    ctx.stroke();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  dieFaceTextureCache.set(cacheKey, tex);
  return tex;
}

/**
 * Diegetic 3D Center Compass Scoreboard: renders live 4-seat point readouts along each edge,
 * 1-click relative score diffs (+4200 / -1800 vs you), Honba counter, Riichi pot & wall count!
 */
export function drawCenterCompassCanvas(
  canvas: HTMLCanvasElement,
  options: {
    wallRemaining: number;
    prevalentWind: WindCode;
    bottomSeat: SeatIndex;
    activeSeat: SeatIndex;
    phase: string;
    seatScores?: Record<SeatIndex, number>;
    showRelativeDiff?: boolean;
    honbaCount?: number;
    riichiSticks?: number;
  },
): void {
  const rawSize = canvas.width;
  const s = 256;
  const scaleFactor = rawSize / s;
  const ctx = canvas.getContext('2d')!;
  ctx.save();
  ctx.scale(scaleFactor, scaleFactor);

  // Matte rosewood-ebony center hub
  const bg = ctx.createLinearGradient(0, 0, s, s);
  bg.addColorStop(0, '#1e1915');
  bg.addColorStop(1, '#120e0b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // Double inlaid brass rules
  ctx.strokeStyle = 'rgba(212, 166, 83, 0.56)';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, s - 16, s - 16);
  ctx.strokeStyle = 'rgba(212, 166, 83, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(17, 17, s - 34, s - 34);

  const rightSeat = ((options.bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((options.bottomSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((options.bottomSeat + 3) % 4) as SeatIndex;
  const viewerScore = options.seatScores?.[options.bottomSeat] ?? 0;

  // Ordered wind-then-score in each edge's natural reading direction (with wind glyphs rotated cleanly on sides!)
  const dirs: { seat: SeatIndex; x: number; y: number; sx: number; sy: number; rot: number }[] = [
    { seat: topSeat, x: s / 2 - 42, y: 40, sx: s / 2 + 24, sy: 40, rot: 0 },
    { seat: rightSeat, x: s - 40, y: s / 2 + 38, sx: s - 40, sy: s / 2 - 22, rot: -Math.PI / 2 },
    { seat: options.bottomSeat, x: s / 2 - 42, y: s - 40, sx: s / 2 + 24, sy: s - 40, rot: 0 },
    { seat: leftSeat, x: 40, y: s / 2 - 38, sx: 40, sy: s / 2 + 22, rot: Math.PI / 2 },
  ];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const d of dirs) {
    const isAct = d.seat === options.activeSeat && options.phase !== 'finished';
    if (isAct) {
      ctx.fillStyle = 'rgba(196, 48, 37, 0.36)';
      ctx.beginPath();
      ctx.arc(d.x, d.y, 19, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#d4a653';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(d.x, d.y);
    if (d.rot !== 0) ctx.rotate(d.rot);
    ctx.font = '800 23px "Noto Serif TC", Georgia, serif';
    ctx.fillStyle = isAct ? '#f7d08a' : 'rgba(243, 234, 216, 0.6)';
    ctx.fillText(WIND_LABELS[SEAT_WINDS[d.seat]].zh, 0, 1);
    ctx.restore();

    if (options.seatScores) {
      const rawScore = options.seatScores[d.seat] ?? 0;
      const isDiff = Boolean(options.showRelativeDiff && d.seat !== options.bottomSeat);
      const diff = rawScore - viewerScore;
      const label = isDiff
        ? `${diff >= 0 ? '+' : ''}${diff}`
        : String(rawScore);

      ctx.save();
      ctx.translate(d.sx, d.sy);
      if (d.rot !== 0) ctx.rotate(d.rot);
      ctx.font = '700 20px "IBM Plex Mono", monospace';
      ctx.fillStyle = isDiff
        ? diff > 0
          ? '#6ee7b7'
          : diff < 0
            ? '#f87171'
            : '#d4c5ab'
        : isAct
          ? '#f3ead8'
          : 'rgba(243, 234, 216, 0.82)';
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  // Remaining wall count in crisp center display
  ctx.fillStyle = options.wallRemaining <= 16 ? '#f26a5b' : '#f4ece0';
  ctx.font = '700 56px "IBM Plex Mono", monospace';
  ctx.fillText(String(options.wallRemaining), s / 2, s / 2 - 10);

  const honbaPart = options.honbaCount && options.honbaCount > 0 ? ` · ${options.honbaCount}本` : '';
  const subText =
    options.showRelativeDiff
      ? 'DIFF VS YOU'
      : options.riichiSticks && options.riichiSticks > 0
        ? `${WIND_LABELS[options.prevalentWind].zh} · POT ${options.riichiSticks * 1000}${honbaPart}`
        : `${WIND_LABELS[options.prevalentWind].zh} · WALL${honbaPart}`;
  ctx.fillStyle = 'rgba(212, 166, 83, 0.88)';
  ctx.font = '700 14.5px "IBM Plex Mono", monospace';
  ctx.fillText(subText, s / 2, s / 2 + 26);
  ctx.restore();
}
