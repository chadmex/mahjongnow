import * as THREE from 'three';
import {
  SEAT_WINDS,
  WIND_LABELS,
  getTileRank,
  getTileSuit,
  isDragonTile,
  isWindTile,
} from '@mahjongnow/engine';
import type { SeatIndex, TileKind, WindCode } from '@mahjongnow/engine';

const CHINESE_NUMERALS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;

const INK = '#07080a';
const RED = '#c4120c';
const GREEN = '#066640';
const BLUE = '#0b3c7c';

const faceTextureCache = new Map<string, THREE.CanvasTexture>();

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

function drawTileFaceCanvas(kind: TileKind, showIndex: boolean): HTMLCanvasElement {
  // Higher-resolution 384x504 crisp canvas (scaled 1.5x) so 3D discards stay razor-sharp on mobile!
  const scale = 1.5;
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
    ctx.font = '900 46px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255, 251, 240, 0.92)';
    ctx.strokeText(cornerText, 16, 14);
    ctx.fillStyle = cornerColor;
    ctx.fillText(cornerText, 16, 14);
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
      ctx.beginPath();
      ctx.arc(w / 2, 178, 74, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(184, 45, 35, 0.12)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(w / 2, 178, 66, 0, Math.PI * 2);
      ctx.strokeStyle = GREEN;
      ctx.lineWidth = 10;
      ctx.setLineDash([14, 9]);
      ctx.stroke();
      ctx.setLineDash([]);

      drawDot(ctx, w / 2, 178, 46, RED);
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
      ctx.beginPath();
      ctx.arc(w / 2, 180, 68, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(22, 110, 77, 0.12)';
      ctx.fill();

      // Stylized 1-Bamboo sparrow
      ctx.fillStyle = GREEN;
      ctx.beginPath();
      ctx.moveTo(84, 224);
      ctx.bezierCurveTo(88, 170, 116, 138, 160, 132);
      ctx.bezierCurveTo(176, 128, 188, 136, 180, 152);
      ctx.bezierCurveTo(172, 168, 156, 180, 156, 200);
      ctx.bezierCurveTo(156, 224, 132, 244, 96, 244);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = RED;
      ctx.beginPath();
      ctx.moveTo(112, 212);
      ctx.bezierCurveTo(128, 192, 148, 180, 172, 180);
      ctx.bezierCurveTo(160, 208, 136, 228, 104, 232);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(146, 150, 7, 0, Math.PI * 2);
      ctx.fillStyle = '#fbf7ee';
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
): THREE.CanvasTexture {
  const cacheKey = `${kind}:${showIndex ? '1' : '0'}`;
  const existing = faceTextureCache.get(cacheKey);
  if (existing) return existing;

  const canvas = drawTileFaceCanvas(kind, showIndex);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  faceTextureCache.set(cacheKey, tex);
  return tex;
}

/** Procedural woven felt texture for realistic close-up table surface */
export function createFeltTexture(baseHex: string, vignetteHex: string): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const rad = ctx.createRadialGradient(size / 2, size / 2, 24, size / 2, size / 2, size * 0.72);
  rad.addColorStop(0, baseHex);
  rad.addColorStop(1, vignetteHex);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, size, size);

  // Fine woven baize felt micro-fiber texture
  for (let y = 0; y < size; y += 2) {
    for (let x = (y % 4 === 0 ? 0 : 1); x < size; x += 2) {
      const hash = (x * 73 + y * 151) & 15;
      if (hash === 0) {
        ctx.fillStyle = 'rgba(255, 245, 225, 0.032)';
        ctx.fillRect(x, y, 1.5, 1.5);
      } else if (hash === 1) {
        ctx.fillStyle = 'rgba(0, 0, 0, 0.042)';
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
  }

  // Subtle inlaid double hairline on the felt (classic Hong Kong parlor table detail)
  ctx.strokeStyle = 'rgba(235, 206, 152, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(46, 46, size - 92, size - 92);

  ctx.strokeStyle = 'rgba(235, 206, 152, 0.08)';
  ctx.lineWidth = 1;
  ctx.strokeRect(54, 54, size - 108, size - 108);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Procedural rich lacquered walnut / mahogany wood grain texture */
export function createWoodTexture(baseHex: string): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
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
  for (let i = 0; i < 64; i += 1) {
    const y0 = (i / 64) * h;
    ctx.beginPath();
    ctx.moveTo(0, y0);
    for (let x = 0; x <= w; x += 32) {
      const wave = Math.sin(x * 0.015 + i * 0.7) * 3.5 + Math.cos(x * 0.032 - i) * 1.4;
      ctx.lineTo(x, y0 + wave);
    }
    ctx.strokeStyle =
      i % 3 === 0 ? 'rgba(24, 12, 5, 0.18)' : 'rgba(255, 224, 178, 0.07)';
    ctx.lineWidth = i % 5 === 0 ? 2.2 : 1.1;
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Crisp ivory die face textures for the two 3D dice on the center block (HK red 1 & 4) */
export function createDieFaceTexture(pips: number): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, s, s);
  grad.addColorStop(0, '#fffdf8');
  grad.addColorStop(1, '#ebe2cf');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, s, s);

  ctx.strokeStyle = 'rgba(130, 110, 80, 0.25)';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, s - 8, s - 8);

  const isRed = pips === 1 || pips === 4;
  const color = isRed ? '#bf2d22' : '#1b1d20';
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
  return tex;
}

/** Crisp 3D Center Compass Block top texture showing wall count & active wind seat */
export function drawCenterCompassCanvas(
  canvas: HTMLCanvasElement,
  options: {
    wallRemaining: number;
    prevalentWind: WindCode;
    bottomSeat: SeatIndex;
    activeSeat: SeatIndex;
    phase: string;
  },
): void {
  const s = canvas.width;
  const ctx = canvas.getContext('2d')!;

  // Matte ebony center hub
  const bg = ctx.createLinearGradient(0, 0, s, s);
  bg.addColorStop(0, '#222220');
  bg.addColorStop(1, '#141413');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, s, s);

  // Fine brass border
  ctx.strokeStyle = 'rgba(207, 165, 86, 0.48)';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, s - 20, s - 20);

  const rightSeat = ((options.bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((options.bottomSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((options.bottomSeat + 3) % 4) as SeatIndex;

  const dirs: { seat: SeatIndex; x: number; y: number }[] = [
    { seat: topSeat, x: s / 2, y: 46 },
    { seat: rightSeat, x: s - 44, y: s / 2 },
    { seat: options.bottomSeat, x: s / 2, y: s - 46 },
    { seat: leftSeat, x: 44, y: s / 2 },
  ];

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const d of dirs) {
    const isAct = d.seat === options.activeSeat && options.phase !== 'finished';
    if (isAct) {
      // Illuminated active wind indicator pill
      ctx.fillStyle = 'rgba(224, 122, 62, 0.25)';
      ctx.beginPath();
      ctx.arc(d.x, d.y, 26, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#e58a4b';
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    ctx.font = '800 32px "Noto Serif TC", Georgia, serif';
    ctx.fillStyle = isAct ? '#f7c588' : 'rgba(235, 228, 214, 0.45)';
    ctx.fillText(WIND_LABELS[SEAT_WINDS[d.seat]].zh, d.x, d.y + 2);
  }

  // Remaining wall count in crisp center display
  ctx.fillStyle = '#f4efe4';
  ctx.font = '700 66px "JetBrains Mono", monospace';
  ctx.fillText(String(options.wallRemaining), s / 2, s / 2 - 6);

  ctx.fillStyle = 'rgba(207, 165, 86, 0.8)';
  ctx.font = '700 18px "DM Sans", sans-serif';
  ctx.fillText(`${WIND_LABELS[options.prevalentWind].zh} · WALL`, s / 2, s / 2 + 38);
}
