import * as THREE from 'three';
import {
  SEAT_WINDS,
  WIND_LABELS,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isWindTile,
} from '@mahjongnow/engine/tiles';
import type { DiceMaterialId, SeatIndex, TileKind, WindCode } from '@mahjongnow/engine';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';

const CHINESE_NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

const INK = '#151311';
const RED = '#b81d13';
const GREEN = '#0e6b46';
const BLUE = '#12407a';

const faceTextureCache = new Map<string, THREE.CanvasTexture>();
const bumpTextureCache = new Map<string, THREE.CanvasTexture>();
const faceMaterialCache = new Map<string, THREE.Material>();
const feltTextureCache = new Map<string, THREE.CanvasTexture>();
const woodTextureCache = new Map<string, THREE.CanvasTexture>();
const dieFaceTextureCache = new Map<string, THREE.CanvasTexture>();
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
      }
    };
    if (queue.length > 0) {
      window.requestAnimationFrame(step);
    }
  });
}

function drawDot(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.58, 0, Math.PI * 2);
  ctx.strokeStyle = '#f8f2e4';
  ctx.lineWidth = r * 0.22;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = '#f8f2e4';
  ctx.fill();
}

function drawStalk(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  h: number,
  color: string,
  rotateDeg = 0,
): void {
  const w = 27;
  ctx.save();
  ctx.translate(x, y + h / 2);
  if (rotateDeg !== 0) {
    ctx.rotate((rotateDeg * Math.PI) / 180);
  }
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, 12);
  ctx.fill();

  // Center bamboo node highlight
  ctx.fillStyle = '#f8f2e4';
  ctx.fillRect(-w / 2 - 3, -4.5, w + 6, 9);
  ctx.restore();
}

function drawTileFaceCanvas(
  kind: TileKind,
  showIndex: boolean,
  quality: ResolvedGraphicsTier = 'balanced',
): HTMLCanvasElement {
  // High = 1.5x (384x504), Balanced = 1x (256x336), Potato = 0.75x (192x252 -> ~4x less VRAM & upload cost!)
  const scale = quality === 'potato' ? 0.75 : quality === 'high' ? 1.5 : 1;
  const w = 256;
  const h = 336;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);

  // High-contrast bright warm ivory face so symbols pop dramatically against the felt on phones!
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#fffbf0');
  grad.addColorStop(1, '#efe4cb');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Crisp carved face bevel inset
  ctx.strokeStyle = 'rgba(92, 68, 36, 0.42)';
  ctx.lineWidth = 8;
  ctx.strokeRect(7, 7, w - 14, h - 14);

  const suit = getTileSuit(kind);
  const rank = getTileRank(kind);

  // Bold corner index badge — super readable at a glance even on small phone screens!
  if (showIndex) {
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
    ctx.strokeStyle = 'rgba(255, 252, 244, 0.98)';
    ctx.strokeText(cornerText, 14, 13);
    ctx.fillStyle = cornerColor;
    ctx.fillText(cornerText, 14, 13);
  }

  // Characters (萬)
  if (suit === 'm' && rank !== null) {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = '900 100px "Noto Serif TC", Georgia, serif';
    ctx.fillText(CHINESE_NUMERALS[rank]!, w / 2, 122);

    ctx.fillStyle = RED;
    ctx.font = '900 106px "Noto Serif TC", Georgia, serif';
    ctx.fillText('萬', w / 2, 236);
  }

  // Dots (筒)
  if (suit === 'p' && rank !== null) {
    if (rank === 1) {
      // Ornate carved 8-petal flower rosette for 1-Dot (一筒)
      ctx.beginPath();
      ctx.arc(w / 2, 178, 76, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(168, 35, 28, 0.08)';
      ctx.fill();

      for (let p = 0; p < 8; p += 1) {
        const ang = (p * Math.PI) / 4;
        const px = w / 2 + Math.cos(ang) * 58;
        const py = 178 + Math.sin(ang) * 58;
        ctx.beginPath();
        ctx.arc(px, py, 14, 0, Math.PI * 2);
        ctx.fillStyle = p % 2 === 0 ? GREEN : BLUE;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(px, py, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#fbf6ea';
        ctx.fill();
      }

      ctx.beginPath();
      ctx.arc(w / 2, 178, 52, 0, Math.PI * 2);
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 5;
      ctx.stroke();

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
      ctx.fillStyle = 'rgba(19, 92, 64, 0.08)';
      ctx.fill();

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

      ctx.beginPath();
      ctx.arc(154, 146, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = '#fbf7ee';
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
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK;
    ctx.font = '800 148px "Noto Serif TC", Georgia, serif';
    ctx.fillText(WIND_LABELS[kind].zh, w / 2, 184);
  }

  // Dragons (中 發 白)
  if (isDragonTile(kind)) {
    if (kind === 'B') {
      ctx.strokeStyle = BLUE;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.roundRect(56, 82, 144, 192, 16);
      ctx.stroke();

      ctx.lineWidth = 5;
      ctx.setLineDash([16, 10]);
      ctx.beginPath();
      ctx.roundRect(76, 102, 104, 152, 8);
      ctx.stroke();
      ctx.setLineDash([]);
    } else {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = kind === 'C' ? RED : GREEN;
      ctx.font = '800 156px "Noto Serif TC", Georgia, serif';
      ctx.fillText(kind === 'C' ? '中' : '發', w / 2, 186);
    }
  }

  return canvas;
}

export function getTileFaceTexture(
  kind: TileKind,
  showIndex: boolean,
  maxAnisotropy = 4,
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
      const h = lum > 205 ? 248 : Math.max(36, Math.round(lum * 0.65));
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
      color: options.dimmed ? 0x9b958a : options.tsumogiriTint ? 0xf2ece0 : 0xffffff,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  } else if (options.standing && quality === 'high') {
    const physMat = new THREE.MeshPhysicalMaterial({
      map: faceTex,
      color: options.dimmed ? 0x9b958a : 0xffffff,
      roughness: 0.42,
      metalness: 0.0,
      clearcoat: 0.42,
      clearcoatRoughness: 0.24,
      envMapIntensity: 0.22,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    // Attach carved bump map asynchronously on idle so Frame 1 never stalls on 14x getImageData!
    const attachBump = () => {
      if (physMat.bumpMap) return;
      physMat.bumpMap = getTileEngraveBumpTexture(options.kind, options.showIndex);
      physMat.bumpScale = 0.016;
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
    // Matte flat/balanced face material kills grazing Fresnel glare & avoids heavy clearcoat/bump shaders!
    mat = new THREE.MeshStandardMaterial({
      map: faceTex,
      color: options.dimmed ? 0x9b958a : options.tsumogiriTint ? 0xf2ece0 : 0xffffff,
      roughness: options.standing ? 0.46 : 0.72,
      metalness: 0.0,
      envMapIntensity: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
  }
  mat.userData.sharedCachedMaterial = true;
  faceMaterialCache.set(key, mat);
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

/** Procedural woven felt texture for table surface (zero getImageData stall, <0.3ms, cached) */
export function createFeltTexture(
  baseHex: string,
  vignetteHex: string,
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const size = quality === 'high' ? 512 : 256;
  const cacheKey = `${baseHex}:${vignetteHex}:${size}`;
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
  ctx.strokeStyle = 'rgba(235, 206, 152, 0.16)';
  ctx.lineWidth = Math.max(1, size / 256);
  ctx.strokeRect(inset1, inset1, size - inset1 * 2, size - inset1 * 2);

  ctx.strokeStyle = 'rgba(235, 206, 152, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(inset2, inset2, size - inset2 * 2, size - inset2 * 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = quality === 'potato' ? 1 : quality === 'balanced' ? 2 : 4;
  tex.needsUpdate = true;
  feltTextureCache.set(cacheKey, tex);
  return tex;
}

/** Procedural rich lacquered walnut / mahogany wood grain texture (cached) */
export function createWoodTexture(
  baseHex: string,
  quality: ResolvedGraphicsTier = 'balanced',
): THREE.CanvasTexture {
  const w = quality === 'potato' ? 256 : 512;
  const h = quality === 'potato' ? 64 : 128;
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
  tex.anisotropy = quality === 'potato' ? 1 : quality === 'balanced' ? 2 : 4;
  tex.needsUpdate = true;
  woodTextureCache.set(cacheKey, tex);
  return tex;
}

/** Crisp cached die face textures for 2 or 3 physical 3D dice (Ivory, Emerald Jade, Antique Brass Gold) */
export function createDieFaceTexture(
  pips: number,
  material: DiceMaterialId = 'ivory',
): THREE.CanvasTexture {
  const cacheKey = `${material}:${pips}`;
  const existing = dieFaceTextureCache.get(cacheKey);
  if (existing) return existing;

  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, s, s);
  if (material === 'jade') {
    grad.addColorStop(0, '#277a58');
    grad.addColorStop(1, '#124632');
  } else if (material === 'gold') {
    grad.addColorStop(0, '#f0cc78');
    grad.addColorStop(1, '#b5842e');
  } else {
    grad.addColorStop(0, '#fffdf8');
    grad.addColorStop(1, '#ebe2cf');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle =
    material === 'jade'
      ? 'rgba(218, 245, 230, 0.28)'
      : material === 'gold'
        ? 'rgba(72, 46, 12, 0.34)'
        : 'rgba(130, 110, 80, 0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, s - 8, s - 8);

  const isRed = pips === 1 || pips === 4;
  const color =
    material === 'jade'
      ? isRed
        ? '#f2604c'
        : '#f4e3b2'
      : material === 'gold'
        ? isRed
          ? '#a61c17'
          : '#24180c'
        : isRed
          ? '#bf2d22'
          : '#1b1d20';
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
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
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
