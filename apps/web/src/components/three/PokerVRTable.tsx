import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ClientRoomState, WhiteboardStroke } from '@mahjongnow/engine';
import {
  ArrowLeft,
  Coins,
  Copy,
  Crosshair,
  FastForward,
  Hand,
  Palette,
  Pencil,
  RefreshCw,
  RotateCw,
  ScrollText,
  SlidersHorizontal,
  Sparkles,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  advancePokerRunoutStreet,
  applyPokerAction,
  choosePokerBotAction,
  computeLivePots,
  createInitialPokerTable,
  describeLivePlayerReadout,
  evaluateBestHand,
  formatRankShort,
  getLegalPokerActions,
  startNextPokerHand,
  SUIT_SYMBOLS,
  type PokerCard,
  type PokerPlayerState,
  type PokerSeatIndex,
  type PokerTableState,
} from '../../lib/pokerEngine';
import {
  createPokerRoom,
  usePokerRoom,
  type PokerChaosEvent,
} from '../../lib/usePokerRoom';
import type { RoomVoiceBridge } from '../RoomMediaDock';
import {
  applyDocumentGraphicsTier,
  estimateGraphicsTier,
  resolveGraphicsTier,
  type ResolvedGraphicsTier,
} from '../../lib/graphicsTier';
import { useTheme } from '../../theme/ThemeContext';
import { soundEngine } from '../../lib/sound';
import { createParlorHdriEnvironment, type ParlorHdriRig } from './hdriEnvironment';
import { createParlorWorld, type ParlorWorld } from './parlorWorld';
import {
  createClerestorySunbeams,
  createGameplayBurstSystem,
  createLanternGlowHalos,
  createParlorDustMotes,
  createVolumetricLightCone,
  enhanceFeltMaterialWithVelvetShader,
  type ClerestorySunbeams,
  type FeltVelvetShaderHandle,
  type GameplayBurstSystem,
  type LanternGlowHalos,
  type ParlorDustMotes,
  type VolumetricLightCone,
} from './parlorShaders';
import { createVrChaosSystem, type ChaosSide, type VrChaosSystem } from './vrChaosScene';
import {
  createBrushedBrassRoughnessMap,
  createContactShadowTexture,
  createFeltRoughnessMap,
  createWoodBumpMap,
  createWoodRoughnessMap,
  createWoodTexture,
} from './tileTextures';
import {
  getPokerCardBackTexture,
  getPokerCardFaceTexture,
  getPokerCardRoughnessMap,
} from './pokerCardTextures';
import '../../styles/poker-vr.css';

const PokerParlorMediaDock = lazy(() =>
  import('../PokerParlorMediaDock').then((m) => ({ default: m.PokerParlorMediaDock })),
);
const RoomMediaDock = lazy(() =>
  import('../RoomMediaDock').then((m) => ({ default: m.RoomMediaDock })),
);
const AvatarVideoBubble = lazy(() =>
  import('../AvatarVideoBubble').then((m) => ({ default: m.AvatarVideoBubble })),
);
const WhiteboardOverlay = lazy(() =>
  import('../WhiteboardOverlay').then((m) => ({ default: m.WhiteboardOverlay })),
);
const TableSettingsModal = lazy(() =>
  import('../TableSettingsModal').then((m) => ({ default: m.TableSettingsModal })),
);

interface PokerVRTableProps {
  playerName: string;
  roomCode?: string | null;
  onEnterPokerRoom?: (code: string) => void;
  onGoHome: () => void;
}

export function rotateSeatToRel(
  serverSeat: PokerSeatIndex,
  viewerSeat: PokerSeatIndex,
): PokerSeatIndex {
  return ((((serverSeat - viewerSeat) % 4) + 4) % 4) as PokerSeatIndex;
}

function relToServerSeat(
  relSeat: PokerSeatIndex,
  viewerSeat: PokerSeatIndex,
): PokerSeatIndex {
  return ((relSeat + viewerSeat) % 4) as PokerSeatIndex;
}

function rotatePokerTableForViewer(
  raw: PokerTableState,
  viewerSeat: PokerSeatIndex,
): PokerTableState {
  if (viewerSeat === 0) return raw;
  const r = (s: PokerSeatIndex) => rotateSeatToRel(s, viewerSeat);
  const players = [0, 1, 2, 3].map((rel) => {
    const src = raw.players[relToServerSeat(rel as PokerSeatIndex, viewerSeat)];
    return { ...src, seat: rel as PokerSeatIndex };
  }) as [PokerPlayerState, PokerPlayerState, PokerPlayerState, PokerPlayerState];

  return {
    ...raw,
    dealerSeat: r(raw.dealerSeat),
    smallBlindSeat: r(raw.smallBlindSeat),
    bigBlindSeat: r(raw.bigBlindSeat),
    actionSeat: raw.actionSeat !== null ? r(raw.actionSeat) : null,
    players,
    winners: raw.winners.map((w) => ({ ...w, seat: r(w.seat) })),
    pots: raw.pots.map((pot) => ({
      ...pot,
      eligibleSeats: pot.eligibleSeats.map(r),
      winnerSeats: pot.winnerSeats.map(r),
    })),
    lastEvent: {
      ...raw.lastEvent,
      seat: raw.lastEvent.seat !== null ? r(raw.lastEvent.seat) : null,
    },
  };
}

const FOUR_COLOR_STORAGE_KEY = 'mahjongnow:poker:fourColorDeck';

const SEAT_TO_CHAOS_SIDE: Record<1 | 2 | 3, ChaosSide> = {
  1: 'right',
  2: 'top',
  3: 'left',
};

const SEAT_STEREO_PAN: Record<PokerSeatIndex, number> = {
  0: 0,
  1: 0.58,
  2: 0,
  3: -0.58,
};

const DEALER_PUCK_POS: Record<PokerSeatIndex, [number, number]> = {
  0: [1.95, 2.55],
  1: [3.65, -0.95],
  2: [-1.95, -2.55],
  3: [-3.65, 0.95],
};

const SEAT_BET_POS: Record<PokerSeatIndex, [number, number]> = {
  0: [0, 1.98],
  1: [3.2, 0.05],
  2: [0, -2.18],
  3: [-3.2, 0.05],
};

const SEAT_STACK_POS: Record<PokerSeatIndex, [number, number]> = {
  0: [-2.85, 2.95],
  1: [4.35, 1.55],
  2: [2.55, -2.95],
  3: [-4.35, -1.55],
};

const DEALER_DECK_POS: [number, number, number] = [0.22, 0.08, -1.52];
const BURN_PILE_POS: [number, number, number] = [-0.88, 0.02, -1.52];
const CENTER_POT_POS: [number, number] = [0, 1.02];

const CHIP_DENOMS: ReadonlyArray<{ value: number; color: number }> = [
  { value: 5000, color: 0xd45d79 },
  { value: 1000, color: 0xe6a632 },
  { value: 500, color: 0x8b46d9 },
  { value: 100, color: 0x3c414d },
  { value: 25, color: 0x1e965e },
  { value: 5, color: 0xd9382e },
];

interface RaisePreset {
  key: '1' | '2' | '3' | '4';
  label: string;
  amount: number;
}

function roundToBlindStep(val: number, smallBlind: number, min: number, max: number): number {
  const step = Math.max(5, smallBlind);
  const rounded = Math.round(val / step) * step;
  return Math.max(min, Math.min(max, rounded));
}

function decomposeCasinoChips(
  totalAmount: number,
  maxCols: number,
  isBankroll: boolean,
): Array<{ color: number; count: number }> {
  if (totalAmount <= 0 || maxCols <= 0) return [];
  const cols: Array<{ color: number; count: number }> = [];
  let rem = totalAmount;
  const maxPerCol = isBankroll ? 12 : 10;

  for (let i = 0; i < CHIP_DENOMS.length; i += 1) {
    if (cols.length >= maxCols || rem < 5) break;
    const denom = CHIP_DENOMS[i]!;
    if (rem < denom.value) continue;

    const isLastCol = cols.length === maxCols - 1 || i === CHIP_DENOMS.length - 1;
    // For player bankrolls, reserve ~42% of value for smaller denominations so $2,000 looks like a rich multi-color casino stack!
    const budget = isBankroll && !isLastCol ? Math.max(denom.value, Math.floor(rem * 0.58)) : rem;
    const cnt = Math.min(maxPerCol, Math.floor(budget / denom.value));
    if (cnt <= 0) continue;
    rem -= cnt * denom.value;
    cols.push({ color: denom.color, count: cnt });
  }

  // Ensure even tiny non-zero amounts show at least 1 chip
  if (cols.length === 0 && totalAmount > 0) {
    cols.push({ color: CHIP_DENOMS[CHIP_DENOMS.length - 1]!.color, count: 1 });
  }
  return cols;
}

/** Builds a crisp striped clay-composite casino chip side-rim texture (multiplied with instanceColor). */
function createClayChipSideTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 32;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#cfcfcf';
  ctx.fillRect(0, 0, w, h);

  // Subtle top/bottom molded edge bevel shadows
  ctx.fillStyle = '#9e9e9e';
  ctx.fillRect(0, 0, w, 4);
  ctx.fillRect(0, h - 4, w, 4);

  // 6 crisp ivory casino edge-spots evenly spaced around rim
  const spots = 6;
  const stride = w / spots;
  for (let i = 0; i < spots; i += 1) {
    const x = i * stride + stride * 0.25;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, 3, stride * 0.26, h - 6);
    ctx.fillStyle = '#7c7c7c';
    ctx.fillRect(x - 2, 3, 2, h - 6);
    ctx.fillRect(x + stride * 0.26, 3, 2, h - 6);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** Builds a molded clay-composite casino chip top inlay texture (multiplied with instanceColor). */
function createClayChipTopTexture(): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const c = s / 2;

  ctx.fillStyle = '#d2d2d2';
  ctx.fillRect(0, 0, s, s);

  // 6 radial edge stripes matching side spots
  ctx.save();
  ctx.translate(c, c);
  for (let i = 0; i < 6; i += 1) {
    ctx.rotate((Math.PI * 2) / 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-7, -c, 14, 18);
  }
  ctx.restore();

  // Molded recessed groove ring
  ctx.strokeStyle = '#858585';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.7, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp inner ivory medallion inlay
  ctx.fillStyle = '#f5f2ea';
  ctx.beginPath();
  ctx.arc(c, c, c * 0.56, 0, Math.PI * 2);
  ctx.fill();

  // Subtle concentric accent ring inside inlay
  ctx.strokeStyle = '#b4b0a4';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.44, 0, Math.PI * 2);
  ctx.stroke();

  // Inner emblem diamond
  ctx.fillStyle = '#d8d2c4';
  ctx.beginPath();
  ctx.moveTo(c, c - 10);
  ctx.lineTo(c + 8, c);
  ctx.lineTo(c, c + 10);
  ctx.lineTo(c - 8, c);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** Builds the deep emerald casino-baize oval felt texture with gold betting oval, 5 community card outlines & inner pot circle. */
function createPokerEmeraldFeltTexture(quality: ResolvedGraphicsTier): THREE.CanvasTexture {
  const w = quality === 'high' ? 1024 : 512;
  const h = quality === 'high' ? 680 : 340;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Calibrated deep emerald casino baize (#1a5c42 -> #134833 -> #0b2d1f)
  const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.05, w * 0.5, h * 0.5, w * 0.58);
  grad.addColorStop(0, '#1a5c42');
  grad.addColorStop(0.55, '#134833');
  grad.addColorStop(1, '#0b2d1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven baize diagonal texture
  if (quality !== 'potato') {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)';
    ctx.lineWidth = 1;
    for (let i = -h; i < w + h; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
  }

  ctx.save();
  // Brushed gold casino oval betting line
  ctx.strokeStyle = 'rgba(222, 184, 106, 0.46)';
  ctx.lineWidth = Math.max(2, w / 290);
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, w * 0.37, h * 0.345, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(222, 184, 106, 0.18)';
  ctx.lineWidth = Math.max(1, w / 512);
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, w * 0.356, h * 0.326, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Exact world-aligned 5-card community slot outlines (felt spans x in [-5.7,5.7], z in [-3.85,3.85])
  const worldToCanvasX = (wx: number) => ((wx + 5.7) / 11.4) * w;
  const worldToCanvasY = (wz: number) => ((wz + 3.85) / 7.7) * h;
  const slotW = (0.98 / 11.4) * w;
  const slotH = (1.36 / 7.7) * h;
  const slotCenterY = worldToCanvasY(-0.15);

  ctx.strokeStyle = 'rgba(226, 190, 114, 0.34)';
  ctx.fillStyle = 'rgba(8, 28, 19, 0.18)';
  ctx.lineWidth = Math.max(1.5, w / 460);
  for (let i = 0; i < 5; i += 1) {
    const cx = worldToCanvasX((i - 2) * 1.06);
    const rx = cx - slotW * 0.5;
    const ry = slotCenterY - slotH * 0.5;
    ctx.beginPath();
    ctx.roundRect(rx, ry, slotW, slotH, Math.max(4, w / 160));
    ctx.fill();
    ctx.stroke();
  }

  // Subtle gold inner pot circle right below community cards at (0, 1.02)
  const potCx = worldToCanvasX(CENTER_POT_POS[0]);
  const potCy = worldToCanvasY(CENTER_POT_POS[1]);
  const potRx = (0.96 / 11.4) * w;
  const potRy = (0.46 / 7.7) * h;
  ctx.strokeStyle = 'rgba(226, 190, 114, 0.32)';
  ctx.lineWidth = Math.max(1.5, w / 460);
  ctx.beginPath();
  ctx.ellipse(potCx, potCy, potRx, potRy, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle Kowloon parlor felt typography above & below active area
  ctx.fillStyle = 'rgba(232, 200, 134, 0.24)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(w * 0.025)}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillText('KOWLOON PARLOR · NO-LIMIT HOLD’EM', w * 0.5, h * 0.24);
  ctx.font = `700 ${Math.round(w * 0.02)}px "Noto Serif TC", Georgia, serif`;
  ctx.fillText('九龍雀館 · 德州撲克', w * 0.5, h * 0.77);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = quality === 'high' ? 8 : 4;
  tex.needsUpdate = true;
  return tex;
}

/** Creates an extruded rounded-stadium shape for the casino poker table felt, racetrack, and padded armrest rail. */
function createOvalTableShape(rx: number, rz: number, segments = 48): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i <= segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * rz;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function createOvalRingGeometry(
  outerRx: number,
  outerRz: number,
  innerRx: number,
  innerRz: number,
  depth: number,
  segments = 48,
): THREE.ExtrudeGeometry {
  const outer = createOvalTableShape(outerRx, outerRz, segments);
  const hole = new THREE.Path();
  for (let i = segments; i >= 0; i -= 1) {
    const a = (i / segments) * Math.PI * 2;
    const x = Math.cos(a) * innerRx;
    const y = Math.sin(a) * innerRz;
    if (i === segments) hole.moveTo(x, y);
    else hole.lineTo(x, y);
  }
  hole.closePath();
  outer.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(outer, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.1,
    bevelSize: 0.08,
    bevelSegments: 3,
    curveSegments: segments,
  });
  geo.rotateX(-Math.PI / 2);
  return geo;
}

/**
 * Physical rounded-corner playing card BufferGeometry with 3 exact material groups:
 * 0 = card edge, 1 = card face (+Y), 2 = card back (-Y, horizontally mirrored for Z-flip).
 */
function createRoundedCardGeometry(
  width: number,
  height: number,
  thickness: number,
  radius: number,
): THREE.BufferGeometry {
  const hw = width * 0.5;
  const hh = height * 0.5;
  const r = Math.min(radius, hw * 0.45, hh * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + r, -hh);
  shape.lineTo(hw - r, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
  shape.lineTo(hw, hh - r);
  shape.quadraticCurveTo(hw, hh, hw - r, hh);
  shape.lineTo(-hw + r, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
  shape.lineTo(-hw, -hh + r);
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

  const raw = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: false,
    curveSegments: 6,
  });
  raw.translate(0, 0, -thickness * 0.5);
  raw.rotateX(-Math.PI / 2);
  raw.computeVertexNormals();

  const srcPos = raw.attributes.position as THREE.BufferAttribute;
  const srcNorm = raw.attributes.normal as THREE.BufferAttribute;
  const triCount = Math.floor(srcPos.count / 3);

  const edgeTris: number[] = [];
  const topTris: number[] = [];
  const botTris: number[] = [];

  for (let t = 0; t < triCount; t += 1) {
    const i0 = t * 3;
    const ny = (srcNorm.getY(i0) + srcNorm.getY(i0 + 1) + srcNorm.getY(i0 + 2)) / 3;
    if (ny > 0.65) topTris.push(t);
    else if (ny < -0.65) botTris.push(t);
    else edgeTris.push(t);
  }

  const totalVerts = (edgeTris.length + topTris.length + botTris.length) * 3;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);

  let vOut = 0;
  const copyGroup = (tris: number[], mode: 'edge' | 'top' | 'bot') => {
    for (const t of tris) {
      for (let k = 0; k < 3; k += 1) {
        const vi = t * 3 + k;
        const x = srcPos.getX(vi);
        const y = srcPos.getY(vi);
        const z = srcPos.getZ(vi);
        positions[vOut * 3] = x;
        positions[vOut * 3 + 1] = y;
        positions[vOut * 3 + 2] = z;

        normals[vOut * 3] = srcNorm.getX(vi);
        normals[vOut * 3 + 1] = srcNorm.getY(vi);
        normals[vOut * 3 + 2] = srcNorm.getZ(vi);

        if (mode === 'top') {
          uvs[vOut * 2] = (x + hw) / width;
          uvs[vOut * 2 + 1] = 1 - (z + hh) / height;
        } else if (mode === 'bot') {
          uvs[vOut * 2] = 1 - (x + hw) / width;
          uvs[vOut * 2 + 1] = 1 - (z + hh) / height;
        } else {
          uvs[vOut * 2] = 0.5;
          uvs[vOut * 2 + 1] = (y + thickness * 0.5) / Math.max(0.001, thickness);
        }
        vOut += 1;
      }
    }
  };

  copyGroup(edgeTris, 'edge');
  copyGroup(topTris, 'top');
  copyGroup(botTris, 'bot');
  raw.dispose();

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.addGroup(0, edgeTris.length * 3, 0);
  geo.addGroup(edgeTris.length * 3, topTris.length * 3, 1);
  geo.addGroup((edgeTris.length + topTris.length) * 3, botTris.length * 3, 2);
  return geo;
}

function createDeckEdgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e5dbc7';
  ctx.fillRect(0, 0, 16, 64);
  for (let y = 0; y < 64; y += 3) {
    ctx.fillStyle = y % 6 === 0 ? 'rgba(92, 74, 52, 0.24)' : 'rgba(255, 252, 244, 0.35)';
    ctx.fillRect(0, y, 16, 1);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createDealerButtonTexture(): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#f2ead9';
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = '#c49638';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = '#181411';
  ctx.font = '900 40px Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('D', s / 2, s / 2 - 4);
  ctx.font = '800 13px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#8f6318';
  ctx.fillText('DEALER', s / 2, s / 2 + 28);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function PokerCard2D({
  card,
  size = 'md',
  highlighted = false,
  fourColor = false,
}: {
  card: PokerCard;
  size?: 'xs' | 'sm' | 'md';
  highlighted?: boolean;
  fourColor?: boolean;
}) {
  const suitClass = fourColor
    ? card.suit === 'H'
      ? 'is-red'
      : card.suit === 'D'
        ? 'is-blue'
        : card.suit === 'C'
          ? 'is-green'
          : ''
    : card.suit === 'H' || card.suit === 'D'
      ? 'is-red'
      : '';

  return (
    <div
      className={`pk-card-2d ${size === 'xs' ? 'pk-card-2d--xs' : size === 'sm' ? 'pk-card-2d--sm' : ''} ${suitClass} ${
        highlighted ? 'is-highlight' : ''
      }`}
    >
      <span className="pk-card-2d__corner">{formatRankShort(card.rank)}</span>
      <span className="pk-card-2d__suit">{SUIT_SYMBOLS[card.suit]}</span>
    </div>
  );
}

export function PokerVRTable({
  playerName,
  roomCode = null,
  onEnterPokerRoom,
  onGoHome,
}: PokerVRTableProps) {
  const { prefs, updatePrefs } = useTheme();
  const isMultiplayer = Boolean(roomCode);
  const [highRoller, setHighRoller] = useState(false);
  const [fourColorDeck, setFourColorDeck] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(FOUR_COLOR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [soloTable, setSoloTable] = useState<PokerTableState>(() =>
    createInitialPokerTable({
      playerName: playerName || 'You',
      startingChips: 2000,
      smallBlind: 25,
      bigBlind: 50,
    }),
  );
  const [topDownFocus, setTopDownFocus] = useState(false);
  const [raiseInput, setRaiseInput] = useState(100);
  const [showActionFeed, setShowActionFeed] = useState(false);
  const [mobileFunOpen, setMobileFunOpen] = useState(false);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [soloWbStrokes, setSoloWbStrokes] = useState<WhiteboardStroke[]>([]);
  const [liveWbStroke, setLiveWbStroke] = useState<WhiteboardStroke | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; isError?: boolean } | null>(null);
  const [voiceBridge, setVoiceBridge] = useState<RoomVoiceBridge>({
    speakingGuestIds: new Set<string>(),
    videoStreamsByGuestId: {},
    inVoice: false,
    toggleMute: () => {},
    triggerVoiceEffect: () => {},
  });
  const [sessionPnL, setSessionPnL] = useState(0);
  const [handsWon, setHandsWon] = useState(0);
  const [webglError, setWebglError] = useState(false);

  const showToast = useCallback((text: string, isError = false) => {
    setToastMsg({ text, isError });
    window.setTimeout(() => {
      setToastMsg((prev) => (prev?.text === text ? null : prev));
    }, 4000);
  }, []);

  const viewerSeatRef = useRef<PokerSeatIndex>(0);

  const handleIncomingChaos = useCallback((ev: PokerChaosEvent) => {
    const vSeat = viewerSeatRef.current;
    const fromRel = ev.fromSeat !== null ? rotateSeatToRel(ev.fromSeat, vSeat) : null;
    const targetRel = ev.targetSeat !== null ? rotateSeatToRel(ev.targetSeat, vSeat) : null;
    const fromSide: ChaosSide | 'bottom' =
      fromRel === 0 || fromRel === null ? 'bottom' : SEAT_TO_CHAOS_SIDE[fromRel];
    const targetSide: ChaosSide | 'bottom' =
      targetRel === 0 || targetRel === null ? 'bottom' : SEAT_TO_CHAOS_SIDE[targetRel];

    if (ev.kind === 'table_slam') {
      soundEngine.playTableSlam();
      chaosSystemRef.current?.triggerTableSlam();
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.25, 0), 0xf6c96e, 20, 'slam');
    } else if (ev.kind === 'slap') {
      soundEngine.playSlap();
      chaosSystemRef.current?.launchSlap(fromSide, targetSide, () => soundEngine.playBonk());
    } else if (ev.kind === 'cash' || ev.kind === 'slipper' || ev.kind === 'pie') {
      soundEngine.playYeet();
      chaosSystemRef.current?.launchProp(ev.kind, fromSide, targetSide, null, () =>
        soundEngine.playBonk(),
      );
    }
  }, []);

  const mp = usePokerRoom({
    roomCode: roomCode ?? null,
    playerName: playerName || 'You',
    onChaosEvent: handleIncomingChaos,
  });
  const mpRoom = mp.room;
  const viewerSeat: PokerSeatIndex = isMultiplayer ? (mpRoom?.viewerSeat ?? 0) : 0;
  viewerSeatRef.current = viewerSeat;

  const activeHighRoller = isMultiplayer && mpRoom ? mpRoom.highRoller : highRoller;
  const table: PokerTableState = useMemo(() => {
    if (isMultiplayer && mpRoom?.table) {
      return rotatePokerTableForViewer(mpRoom.table, viewerSeat);
    }
    return soloTable;
  }, [isMultiplayer, mpRoom?.table, viewerSeat, soloTable]);

  const activeWbStrokes = isMultiplayer
    ? (mpRoom?.whiteboardStrokes ?? [])
    : soloWbStrokes;

  const mountRef = useRef<HTMLDivElement | null>(null);
  const dockRef = useRef<HTMLDivElement | null>(null);
  const parlorWorldRef = useRef<ParlorWorld | null>(null);
  const wbStrokesRef = useRef<readonly WhiteboardStroke[]>(activeWbStrokes);
  wbStrokesRef.current = activeWbStrokes;
  const liveWbStrokeRef = useRef<WhiteboardStroke | null>(liveWbStroke);
  liveWbStrokeRef.current = liveWbStroke;
  const tableRef = useRef<PokerTableState>(table);
  tableRef.current = table;
  const highRollerRef = useRef(activeHighRoller);
  highRollerRef.current = activeHighRoller;
  const fourColorRef = useRef(fourColorDeck);
  fourColorRef.current = fourColorDeck;
  const topDownRef = useRef(topDownFocus);
  topDownRef.current = topDownFocus;
  const showFeedRef = useRef(showActionFeed);
  showFeedRef.current = showActionFeed;
  const mobileFunRef = useRef(mobileFunOpen);
  mobileFunRef.current = mobileFunOpen;

  // Repaint 3D parlor back-wall whiteboard whenever strokes or live stroke preview update
  useEffect(() => {
    parlorWorldRef.current?.redrawWhiteboard(activeWbStrokes, liveWbStroke);
  }, [activeWbStrokes, liveWbStroke]);

  // Lightweight ClientRoomState adapter for RoomMediaDock in Multiplayer Poker mode
  const mediaRoomAdapter = useMemo<ClientRoomState | null>(() => {
    if (!isMultiplayer || !mpRoom) return null;
    return {
      roomCode: mpRoom.code || roomCode || '',
      viewerGuestId: mpRoom.viewerGuestId,
      viewerName: mpRoom.viewerName || playerName || 'You',
      viewerSeat: mpRoom.viewerSeat,
      music: mpRoom.music,
      watch: mpRoom.watch,
      voiceParticipants: mpRoom.voiceParticipants,
      whiteboardStrokes: mpRoom.whiteboardStrokes,
    } as unknown as ClientRoomState;
  }, [isMultiplayer, mpRoom, roomCode, playerName]);

  // Track exact settled Session P&L & Hands Won per hand
  const handStartChipsRef = useRef<number>(2000);
  const settledHandKeyRef = useRef<string>('');
  const prevRunoutRef = useRef<boolean>(false);

  useEffect(() => {
    const handKey = `${table.handNumber}:${table.smallBlind}`;
    if (table.street === 'preflop' && table.lastEvent.kind === 'deal') {
      // Starting chips before blinds = current chips + already committed blinds
      handStartChipsRef.current = table.players[0].chips + table.players[0].totalCommitted;
    } else if (table.street === 'showdown' && settledHandKeyRef.current !== handKey) {
      settledHandKeyRef.current = handKey;
      const delta = table.players[0].chips - handStartChipsRef.current;
      setSessionPnL((prev) => prev + delta);
      if (table.winners.some((w) => w.seat === 0)) {
        setHandsWon((prev) => prev + 1);
      }
    }
  }, [table]);

  // Keep player display name synced if session hydrates after direct /poker URL load
  useEffect(() => {
    const clean = playerName.trim();
    if (!clean) return;
    setSoloTable((cur) => {
      if (cur.players[0].name === clean) return cur;
      const players = cur.players.map((p, i) => (i === 0 ? { ...p, name: clean } : p)) as typeof cur.players;
      return { ...cur, players };
    });
  }, [playerName]);

  const chaosSystemRef = useRef<VrChaosSystem | null>(null);
  const burstSystemRef = useRef<GameplayBurstSystem | null>(null);
  const shadowDirtyUntilRef = useRef<number>(performance.now() + 900);
  const syncSceneCardsRef = useRef<((st: PokerTableState) => void) | null>(null);
  const lastEventIdRef = useRef<number>(0);

  const me = table.players[0];
  const legal = useMemo(() => getLegalPokerActions(table, 0), [table]);
  const readout = useMemo(() => describeLivePlayerReadout(table, 0), [table]);
  const livePots = useMemo(() => computeLivePots(table.players), [table.players]);
  const activeContenderCount = useMemo(
    () => table.players.filter((p) => !p.folded).length,
    [table.players],
  );
  const revealContenderCards =
    (table.street === 'showdown' || table.isAllInRunout) && activeContenderCount > 1;

  const winningCardSet = useMemo(() => {
    const ids = new Set<string>();
    for (const w of table.winners) {
      for (const id of w.bestCardIds) ids.add(id);
    }
    return ids;
  }, [table.winners]);
  const winnerSeatSet = useMemo(
    () => new Set<PokerSeatIndex>(table.winners.map((w) => w.seat)),
    [table.winners],
  );

  // Casino-standard raise presets (2.5x / 3x BB preflop open; 1/2 Pot / 3/4 Pot / Pot postflop & 3-bet)
  const raisePresets = useMemo<RaisePreset[]>(() => {
    if (!legal.canRaise) return [];
    const { minRaiseTo, maxRaiseTo, callAmount } = legal;
    const potAfterCall = table.pot + callAmount;
    const fullPotRaise = roundToBlindStep(
      table.currentBet + potAfterCall,
      table.smallBlind,
      minRaiseTo,
      maxRaiseTo,
    );

    if (table.street === 'preflop' && table.currentBet <= table.bigBlind) {
      return [
        { key: '1', label: 'Min', amount: minRaiseTo },
        {
          key: '2',
          label: '2.5× BB',
          amount: roundToBlindStep(table.bigBlind * 2.5, table.smallBlind, minRaiseTo, maxRaiseTo),
        },
        {
          key: '3',
          label: '3× BB',
          amount: roundToBlindStep(table.bigBlind * 3, table.smallBlind, minRaiseTo, maxRaiseTo),
        },
        { key: '4', label: 'Pot', amount: fullPotRaise },
      ];
    }

    return [
      { key: '1', label: 'Min', amount: minRaiseTo },
      {
        key: '2',
        label: '½ Pot',
        amount: roundToBlindStep(
          table.currentBet + potAfterCall * 0.5,
          table.smallBlind,
          minRaiseTo,
          maxRaiseTo,
        ),
      },
      {
        key: '3',
        label: '¾ Pot',
        amount: roundToBlindStep(
          table.currentBet + potAfterCall * 0.75,
          table.smallBlind,
          minRaiseTo,
          maxRaiseTo,
        ),
      },
      { key: '4', label: 'Pot', amount: fullPotRaise },
    ];
  }, [legal, table.street, table.currentBet, table.bigBlind, table.smallBlind, table.pot]);

  const raiseSizingBadge = useMemo(() => {
    if (!legal.canRaise) return '';
    if (raiseInput >= legal.maxRaiseTo) return `$${raiseInput.toLocaleString()} · ALL-IN`;
    if (table.street === 'preflop' && table.currentBet <= table.bigBlind) {
      const bbMult = (raiseInput / Math.max(1, table.bigBlind)).toFixed(1);
      return `$${raiseInput.toLocaleString()} · ${bbMult}× BB`;
    }
    const denomPot = Math.max(1, table.pot + legal.callAmount);
    const pct = Math.round(((raiseInput - table.currentBet) / denomPot) * 100);
    return `$${raiseInput.toLocaleString()} · ${pct}% Pot`;
  }, [legal.canRaise, legal.maxRaiseTo, legal.callAmount, raiseInput, table.street, table.currentBet, table.bigBlind, table.pot]);

  // Fix sticky raise slider: ALWAYS reset raiseInput cleanly on every new hand, street, turn, or bet jump!
  useEffect(() => {
    if (legal.canRaise) {
      setRaiseInput(legal.minRaiseTo);
    }
  }, [legal.canRaise, legal.minRaiseTo, legal.maxRaiseTo, table.handNumber, table.street, table.actionSeat, table.currentBet]);

  const raiseInputRef = useRef(raiseInput);
  raiseInputRef.current = raiseInput;
  const legalRef = useRef(legal);
  legalRef.current = legal;
  const presetsRef = useRef(raisePresets);
  presetsRef.current = raisePresets;

  // Dramatic 1050ms street-by-street All-In Runout cadence (Solo mode only; server drives Multiplayer!)
  useEffect(() => {
    if (isMultiplayer || !table.isAllInRunout || table.street === 'showdown') return undefined;
    const timer = window.setTimeout(() => {
      setSoloTable((cur) => advancePokerRunoutStreet(cur));
    }, 1050);
    return () => window.clearTimeout(timer);
  }, [isMultiplayer, table.isAllInRunout, table.street, table.handNumber]);

  // Bot turn scheduler (Solo mode only; auto-accelerates to 210ms when player folds!)
  useEffect(() => {
    if (
      isMultiplayer ||
      table.street === 'showdown' ||
      table.isAllInRunout ||
      table.actionSeat === null ||
      table.actionSeat === 0
    ) {
      return undefined;
    }
    const actingSeat = table.actionSeat;
    const playerFolded = table.players[0].folded;
    const delay = playerFolded ? 210 : 620 + Math.floor(Math.random() * 440);
    const timer = window.setTimeout(() => {
      setSoloTable((cur) => {
        if (cur.street === 'showdown' || cur.isAllInRunout || cur.actionSeat !== actingSeat) {
          return cur;
        }
        const { action, banter } = choosePokerBotAction(cur, actingSeat);
        return applyPokerAction(cur, actingSeat, action, banter);
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [isMultiplayer, table.street, table.isAllInRunout, table.actionSeat, table.lastEvent.id, table.players]);

  // Re-sync 3D card face materials immediately when 4-Color Deck is toggled
  useEffect(() => {
    syncSceneCardsRef.current?.(tableRef.current);
    shadowDirtyUntilRef.current = performance.now() + 250;
  }, [fourColorDeck]);

  // Sync 3D cards & chips + trigger all 7 authentic spatial casino sounds & particle bursts
  useEffect(() => {
    syncSceneCardsRef.current?.(table);
    shadowDirtyUntilRef.current =
      performance.now() + (table.lastEvent.kind === 'deal' ? 1150 : 800);

    // Play crisp card-flip sound right when All-In Runout exposes contenders' hole cards
    if (table.isAllInRunout && !prevRunoutRef.current) {
      soundEngine.playCardFlip(0);
    }
    prevRunoutRef.current = table.isAllInRunout;

    const eventKey = table.handNumber * 10000 + table.lastEvent.id;
    if (eventKey === lastEventIdRef.current) return;
    lastEventIdRef.current = eventKey;
    const ev = table.lastEvent;
    const pan = ev.seat !== null ? SEAT_STEREO_PAN[ev.seat] : 0;

    if (ev.kind === 'deal') {
      const activeSeats = table.players.filter((p) => !p.folded).map((p) => p.seat);
      activeSeats.slice(0, 4).forEach((s, idx) => {
        window.setTimeout(() => soundEngine.playCardDeal(SEAT_STEREO_PAN[s]), idx * 75);
      });
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.22, -0.35), 0xf0c975, 10, 'bonus');
    } else if (ev.kind === 'flop') {
      for (let i = 0; i < 3; i += 1) {
        window.setTimeout(() => soundEngine.playCardFlip((i - 1) * 0.22), i * 95);
      }
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.24, -0.15), 0xf6d07a, 14, 'bonus');
    } else if (ev.kind === 'turn' || ev.kind === 'river') {
      soundEngine.playCardFlip(ev.kind === 'turn' ? 0.14 : 0.26);
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(ev.kind === 'turn' ? 1.06 : 2.12, 0.24, -0.15), 0xf6d07a, 12, 'bonus');
    } else if (ev.kind === 'all_in') {
      soundEngine.playChipShove(pan);
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.35, 0.4), 0xffc845, 34, 'call');
      chaosSystemRef.current?.triggerTableSlam();
    } else if (ev.kind === 'bet') {
      const amt = ev.amount ?? table.bigBlind;
      const chipCount = amt >= table.bigBlind * 4 ? 4 : amt >= table.bigBlind * 2 ? 3 : 2;
      soundEngine.playChipClink(chipCount, pan);
      if (ev.seat !== null) {
        const [bx, bz] = SEAT_BET_POS[ev.seat];
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(bx, 0.22, bz), 0xe8be6a, 10, 'slam');
      }
    } else if (ev.kind === 'check') {
      soundEngine.playCheckTap(pan);
    } else if (ev.kind === 'fold') {
      soundEngine.playCardFold(pan);
    } else if (ev.kind === 'showdown') {
      const playerWon = table.winners.some((w) => w.seat === 0);
      const contenders = table.players.filter((p) => !p.folded).length;
      if (contenders > 1) {
        soundEngine.playCardFlip(0);
      }
      if (playerWon) {
        window.setTimeout(() => soundEngine.playPotSweep(), contenders > 1 ? 140 : 20);
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.5, 0.6), 0xffd566, 52, 'call');
        chaosSystemRef.current?.triggerVictoryConfetti('bottom');
      } else {
        const winSeat = table.winners[0]?.seat ?? 2;
        window.setTimeout(
          () => soundEngine.playChipClink(4, SEAT_STEREO_PAN[winSeat]),
          contenders > 1 ? 160 : 20,
        );
        if (winSeat === 1 || winSeat === 2 || winSeat === 3) {
          chaosSystemRef.current?.triggerVictoryConfetti(SEAT_TO_CHAOS_SIDE[winSeat]);
        }
      }
    }
  }, [table]);

  const handlePlayerAction = useCallback(
    (kind: 'fold' | 'check' | 'call' | 'raise', amount?: number) => {
      if (isMultiplayer) {
        void mp.sendAction({ kind, amount });
        return;
      }
      setSoloTable((cur) => applyPokerAction(cur, 0, { kind, amount }));
    },
    [isMultiplayer, mp],
  );

  const handleDealNext = useCallback(() => {
    if (isMultiplayer) {
      if (tableRef.current.players[0].chips < tableRef.current.bigBlind) {
        void mp.sendRebuy();
      } else {
        void mp.sendNextHand();
      }
      return;
    }
    const rebuyAmt = highRollerRef.current ? 10000 : 2000;
    setSoloTable((cur) =>
      startNextPokerHand(cur, Math.random, {
        autoRebuyBots: true,
        rebuyPlayerTo: cur.players[0].chips < cur.bigBlind ? rebuyAmt : undefined,
      }),
    );
  }, [isMultiplayer, mp]);

  const handleFastForward = useCallback(() => {
    if (isMultiplayer) return;
    soundEngine.playCardDeal(0);
    setSoloTable((cur) => {
      let next = cur;
      let guard = 0;
      while (next.street !== 'showdown' && guard < 80) {
        guard += 1;
        if (next.isAllInRunout) {
          next = advancePokerRunoutStreet(next);
        } else if (next.actionSeat !== null && next.actionSeat !== 0) {
          const { action, banter } = choosePokerBotAction(next, next.actionSeat);
          next = applyPokerAction(next, next.actionSeat, action, banter);
        } else {
          break;
        }
      }
      return next;
    });
  }, [isMultiplayer]);

  // Full Casino Keyboard Hotkeys (Escape ONLY closes drawers/Look-Down — NEVER leaves table!)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const cur = tableRef.current;
      const curLegal = legalRef.current;

      if (e.key === 'Escape') {
        if (showFeedRef.current || mobileFunRef.current || topDownRef.current) {
          e.preventDefault();
          soundEngine.playSelect();
          if (showFeedRef.current) setShowActionFeed(false);
          if (mobileFunRef.current) setMobileFunOpen(false);
          if (topDownRef.current) setTopDownFocus(false);
        }
        return;
      }

      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        soundEngine.playSelect();
        setTopDownFocus((v) => !v);
        return;
      }

      if (e.code === 'Space') {
        if (cur.street === 'showdown') {
          e.preventDefault();
          handleDealNext();
          return;
        }
        if (cur.players[0].folded) {
          e.preventDefault();
          handleFastForward();
          return;
        }
        if (cur.actionSeat === 0) {
          e.preventDefault();
          if (curLegal.canCheck) handlePlayerAction('check');
          else if (curLegal.canCall) handlePlayerAction('call');
        }
        return;
      }

      if (cur.actionSeat !== 0 || cur.street === 'showdown' || cur.isAllInRunout) return;

      if (e.key === 'f' || e.key === 'F') {
        // Guarded: never fold when Check is free!
        if (curLegal.canFold) {
          e.preventDefault();
          handlePlayerAction('fold');
        }
      } else if (e.key === 'c' || e.key === 'C') {
        e.preventDefault();
        if (curLegal.canCheck) handlePlayerAction('check');
        else if (curLegal.canCall) handlePlayerAction('call');
      } else if (e.key === 'r' || e.key === 'R' || e.key === 'Enter') {
        if (curLegal.canRaise) {
          e.preventDefault();
          handlePlayerAction('raise', raiseInputRef.current);
        }
      } else if (e.key === 'a' || e.key === 'A') {
        if (curLegal.canRaise) {
          e.preventDefault();
          handlePlayerAction('raise', curLegal.maxRaiseTo);
        } else if (curLegal.isAllInCall) {
          e.preventDefault();
          handlePlayerAction('call');
        }
      } else if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        const preset = presetsRef.current.find((pr) => pr.key === e.key);
        if (preset && curLegal.canRaise) {
          e.preventDefault();
          soundEngine.playSelect();
          setRaiseInput(preset.amount);
        }
      } else if (e.key === 'ArrowUp' && curLegal.canRaise) {
        e.preventDefault();
        setRaiseInput((prev) => Math.min(curLegal.maxRaiseTo, prev + cur.bigBlind));
      } else if (e.key === 'ArrowDown' && curLegal.canRaise) {
        e.preventDefault();
        setRaiseInput((prev) => Math.max(curLegal.minRaiseTo, prev - cur.bigBlind));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleDealNext, handleFastForward, handlePlayerAction]);

  const handleToggleStakes = useCallback(() => {
    soundEngine.playSelect();
    if (isMultiplayer) {
      void mp.sendToggleStakes();
      return;
    }
    const next = !highRoller;
    lastEventIdRef.current = -1;
    settledHandKeyRef.current = '';
    setHighRoller(next);
    setSessionPnL(0);
    setHandsWon(0);
    const startChips = next ? 10000 : 2000;
    handStartChipsRef.current = startChips;
    setSoloTable(
      createInitialPokerTable({
        playerName: playerName || 'You',
        startingChips: startChips,
        smallBlind: next ? 100 : 25,
        bigBlind: next ? 200 : 50,
      }),
    );
  }, [isMultiplayer, mp, highRoller, playerName]);

  const handleInviteFriends = useCallback(async () => {
    if (inviteBusy) return;
    soundEngine.playSelect();
    setInviteBusy(true);
    try {
      const created = await createPokerRoom(playerName || 'You', highRollerRef.current);
      const inviteUrl = `${window.location.origin}/poker/${created.code}`;
      onEnterPokerRoom?.(created.code);
      try {
        await navigator.clipboard.writeText(inviteUrl);
        showToast(`Room ${created.code} created — invite link copied!`);
      } catch {
        showToast(`Room ${created.code} created — share ${inviteUrl}`);
      }
    } catch (err: unknown) {
      showToast(err instanceof Error ? err.message : 'Unable to create poker room.', true);
    } finally {
      setInviteBusy(false);
    }
  }, [inviteBusy, onEnterPokerRoom, playerName, showToast]);

  const handleCopyInviteLink = useCallback(async () => {
    if (!roomCode) return;
    soundEngine.playSelect();
    const url = `${window.location.origin}/poker/${roomCode.toUpperCase()}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast(`Invite link copied for Room ${roomCode.toUpperCase()}!`);
    } catch {
      showToast(url);
    }
  }, [roomCode, showToast]);

  const handleWhiteboardStroke = useCallback(
    (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => {
      if (isMultiplayer) {
        mp.sendWhiteboardStroke(stroke);
        return;
      }
      const full: WhiteboardStroke = {
        ...stroke,
        guestId: 'poker-local-player',
        name: playerName || 'You',
      };
      setSoloWbStrokes((prev) => [...prev.slice(-349), full]);
    },
    [isMultiplayer, mp, playerName],
  );

  const handleWhiteboardClear = useCallback(() => {
    if (isMultiplayer) {
      mp.sendWhiteboardClear();
      return;
    }
    setSoloWbStrokes([]);
  }, [isMultiplayer, mp]);

  const handleToggleFourColor = useCallback(() => {
    soundEngine.playSelect();
    setFourColorDeck((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(FOUR_COLOR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore storage quota
      }
      return next;
    });
  }, []);

  const handleSlapOpponent = useCallback(
    (seat: 1 | 2 | 3) => {
      const side = SEAT_TO_CHAOS_SIDE[seat];
      soundEngine.playSlap();
      chaosSystemRef.current?.launchSlap('bottom', side, () => {
        soundEngine.playBonk();
      });
      if (isMultiplayer) {
        mp.sendChaosEvent({ kind: 'slap', targetSeat: relToServerSeat(seat, viewerSeatRef.current) });
      }
    },
    [isMultiplayer, mp],
  );

  const handleThrowProp = useCallback(
    (kind: 'cash' | 'slipper' | 'pie') => {
      const activeOpps = ([2, 1, 3] as const).filter((s) => !tableRef.current.players[s].folded);
      const targetSeat = activeOpps[Math.floor(Math.random() * activeOpps.length)] ?? 2;
      const side = SEAT_TO_CHAOS_SIDE[targetSeat];
      soundEngine.playYeet();
      chaosSystemRef.current?.launchProp(kind, 'bottom', side, null, () => {
        soundEngine.playBonk();
      });
      if (isMultiplayer) {
        mp.sendChaosEvent({
          kind,
          targetSeat: relToServerSeat(targetSeat, viewerSeatRef.current),
        });
      }
    },
    [isMultiplayer, mp],
  );

  const handleTableSlam = useCallback(() => {
    soundEngine.playTableSlam();
    chaosSystemRef.current?.triggerTableSlam();
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.25, 0), 0xf6c96e, 20, 'slam');
    if (isMultiplayer) {
      mp.sendChaosEvent({ kind: 'table_slam', targetSeat: null });
    }
  }, [isMultiplayer, mp]);

  // ============================================================================
  // Mount Filmic 3D Kowloon VR Poker Parlor Scene (ACESFilmic Calibrated Rig)
  // ============================================================================
  useEffect(() => {
    const container = mountRef.current;
    if (!container || typeof ResizeObserver === 'undefined') {
      setWebglError(true);
      return;
    }

    const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    const preTier = estimateGraphicsTier(prefs.graphicsQuality);
    const dprRaw = window.devicePixelRatio || 1;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: preTier === 'high' || (preTier === 'balanced' && !(coarse && dprRaw >= 2)),
        alpha: false,
        powerPreference: preTier === 'potato' ? 'low-power' : 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch {
      setWebglError(true);
      return;
    }

    const gpuProbe = resolveGraphicsTier(prefs.graphicsQuality, renderer.getContext());
    const activeTier: ResolvedGraphicsTier = gpuProbe.tier;
    const isPotato = activeTier === 'potato';
    const isHigh = activeTier === 'high';
    const isRich = !isPotato;
    applyDocumentGraphicsTier(activeTier);

    const targetDpr = isPotato
      ? Math.min(dprRaw, 0.9)
      : isHigh
        ? Math.min(dprRaw, 2.0)
        : Math.min(dprRaw, coarse ? 1.35 : 1.5);
    renderer.setPixelRatio(targetDpr);
    renderer.shadowMap.enabled = isRich;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = isRich;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isPotato ? 0.96 : isHigh ? 0.92 : 0.94;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const handleContextLoss = (e: Event) => {
      e.preventDefault();
      setWebglError(true);
    };
    const handleContextRestored = () => {
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLoss);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x160f0d);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 130);

    // 1. Dark-Ceiling Interior Parlor PMREM + Sky Dome + Kowloon Mahogany Parlor Room
    const hdriRig: ParlorHdriRig = createParlorHdriEnvironment(renderer, activeTier);
    if (hdriRig.envTarget) {
      scene.environment = hdriRig.envTarget.texture;
      scene.environmentIntensity = isHigh ? 0.52 : 0.46;
    }
    if (hdriRig.skyDome) scene.add(hdriRig.skyDome);
    scene.fog = hdriRig.fog;

    const parlorWorld: ParlorWorld = createParlorWorld({
      quality: activeTier,
      hideTableRailToys: true,
      whiteboardMode: 'poker',
      chairPositions: {
        top: { x: 0, z: -6.35 },
        left: { x: -7.85, z: -0.2 },
        right: { x: 7.85, z: -0.2 },
      },
    });
    scene.add(parlorWorld.group);
    parlorWorldRef.current = parlorWorld;
    parlorWorld.redrawWhiteboard(wbStrokesRef.current, liveWbStrokeRef.current);

    // 2. Calibrated 5-Light Filmic Casino Rig (Color Grader Bible)
    const keyDirLight = new THREE.DirectionalLight(0xfff0d8, isPotato ? 2.4 : 2.15);
    keyDirLight.position.set(3.6, 12.2, 5.4);
    if (isRich) {
      keyDirLight.castShadow = true;
      keyDirLight.shadow.camera.left = -8.2;
      keyDirLight.shadow.camera.right = 8.2;
      keyDirLight.shadow.camera.top = 7.4;
      keyDirLight.shadow.camera.bottom = -7.4;
      keyDirLight.shadow.camera.near = 3.5;
      keyDirLight.shadow.camera.far = 26;
      const sm = isHigh ? 2048 : 1024;
      keyDirLight.shadow.mapSize.set(sm, sm);
      keyDirLight.shadow.bias = -0.00022;
      keyDirLight.shadow.normalBias = 0.018;
      keyDirLight.shadow.radius = isHigh ? 3.2 : 2.4;
      keyDirLight.shadow.intensity = 0.85;
    }
    const hemiLight = new THREE.HemisphereLight(
      0xf5e5cf,
      0x3b2016,
      isPotato ? 0.7 : isHigh ? 0.36 : 0.38,
    );
    const rimLight = new THREE.DirectionalLight(
      0x72c8ea,
      isPotato ? 0.55 : isHigh ? 0.52 : 0.48,
    );
    rimLight.position.set(-9.5, 7.2, -11.5);
    const fillLight = new THREE.DirectionalLight(
      0xfff0dc,
      isPotato ? 0.68 : isHigh ? 0.62 : 0.6,
    );
    fillLight.position.set(-2.6, 5.8, 13.5);
    scene.add(keyDirLight, hemiLight, rimLight, fillLight);

    let overheadSpot: THREE.SpotLight | null = null;
    if (isRich) {
      overheadSpot = new THREE.SpotLight(0xffc978, isHigh ? 20 : 18, 28, Math.PI / 3.3, 0.82, 1.45);
      overheadSpot.position.set(0, 12.6, 0.35);
      overheadSpot.target.position.set(0, 0, 0.15);
      scene.add(overheadSpot, overheadSpot.target);
    }

    // 3. Atmospheric Effects (Non-hazy Volumetric Cone + Lantern Halos + Sunbeams + Dust + Burst Sparks)
    const lanternHalos: LanternGlowHalos = createLanternGlowHalos(activeTier);
    scene.add(lanternHalos.group);
    const volumetricCone: VolumetricLightCone | null = isRich ? createVolumetricLightCone(activeTier) : null;
    if (volumetricCone) scene.add(volumetricCone.mesh);
    const sunbeams: ClerestorySunbeams | null = isRich ? createClerestorySunbeams(activeTier) : null;
    if (sunbeams) scene.add(sunbeams.mesh);
    const dustMotes: ParlorDustMotes | null = isRich ? createParlorDustMotes(activeTier, targetDpr) : null;
    if (dustMotes) scene.add(dustMotes.points);
    const burstSystem: GameplayBurstSystem = createGameplayBurstSystem(activeTier, targetDpr);
    scene.add(burstSystem.points);
    burstSystemRef.current = burstSystem;

    // 4. Sculpted Oval Casino Poker Table (Deep Emerald Baize + Rosewood Racetrack + Oxblood Leather + Raised Brass Cupholders)
    const ownedGeos: THREE.BufferGeometry[] = [];
    const ownedMats: THREE.Material[] = [];
    const ownedTexs: THREE.Texture[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      ownedGeos.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      ownedMats.push(m);
      return m;
    };
    const trackTex = <T extends THREE.Texture>(t: T): T => {
      ownedTexs.push(t);
      return t;
    };

    const pokerFeltTex = trackTex(createPokerEmeraldFeltTexture(activeTier));
    const feltMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: pokerFeltTex,
            roughnessMap: createFeltRoughnessMap(activeTier),
            roughness: 1.0,
            metalness: 0.01,
            sheen: 0.38,
            sheenRoughness: 0.76,
            sheenColor: new THREE.Color('#3c8a66'),
            envMapIntensity: 0.42,
          })
        : new THREE.MeshStandardMaterial({
            map: pokerFeltTex,
            roughness: 0.88,
            metalness: 0.01,
          }),
    );
    let feltVelvetHandle: FeltVelvetShaderHandle | null = null;
    if (feltMat instanceof THREE.MeshPhysicalMaterial) {
      feltVelvetHandle = enhanceFeltMaterialWithVelvetShader(feltMat, {
        railRx: 5.55,
        railRz: 3.72,
        poolSpread: 0.032,
      });
    }

    // Oval Emerald Felt Slab
    const feltShape = createOvalTableShape(5.7, 3.85, 56);
    const feltGeo = trackGeo(
      new THREE.ExtrudeGeometry(feltShape, { depth: 0.24, bevelEnabled: false, curveSegments: 56 }),
    );
    feltGeo.rotateX(-Math.PI / 2);
    const fPos = feltGeo.attributes.position as THREE.BufferAttribute;
    const fUv = feltGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < fPos.count; i += 1) {
      fUv.setXY(i, (fPos.getX(i) + 5.7) / 11.4, 1 - (fPos.getZ(i) + 3.85) / 7.7);
    }
    fUv.needsUpdate = true;
    const feltMesh = new THREE.Mesh(feltGeo, feltMat);
    feltMesh.position.y = -0.24;
    feltMesh.receiveShadow = isRich;
    scene.add(feltMesh);

    // Deep Lacquered Rosewood Racetrack Collar (#5a2e1a)
    const woodTex = createWoodTexture('#5a2e1a', activeTier);
    const woodMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: woodTex,
            roughnessMap: createWoodRoughnessMap(activeTier),
            roughness: 1.0,
            ...(isHigh ? { bumpMap: createWoodBumpMap('high'), bumpScale: 0.018 } : {}),
            metalness: 0.03,
            clearcoat: isHigh ? 0.72 : 0.48,
            clearcoatRoughness: 0.18,
            envMapIntensity: 0.88,
          })
        : new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.38 }),
    );
    const racetrackGeo = trackGeo(createOvalRingGeometry(6.15, 4.25, 5.58, 3.74, 0.22, 56));
    const racetrack = new THREE.Mesh(racetrackGeo, woodMat);
    racetrack.position.y = -0.14;
    racetrack.castShadow = isRich;
    racetrack.receiveShadow = isRich;
    scene.add(racetrack);

    // Padded Oxblood Leather Armrest Rail (0x471219)
    const leatherMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            color: 0x471219,
            roughness: 0.38,
            metalness: 0.03,
            clearcoat: 0.32,
            clearcoatRoughness: 0.3,
            sheen: 0.18,
            sheenColor: new THREE.Color(0x8e3844),
            envMapIntensity: 0.78,
          })
        : new THREE.MeshStandardMaterial({ color: 0x471219, roughness: 0.46 }),
    );
    const armrestGeo = trackGeo(createOvalRingGeometry(6.78, 4.82, 6.08, 4.18, 0.38, 56));
    const armrest = new THREE.Mesh(armrestGeo, leatherMat);
    armrest.position.y = -0.04;
    armrest.castShadow = isRich;
    armrest.receiveShadow = isRich;
    scene.add(armrest);

    // Brushed Brass Cup-Holders cleanly seated flush atop the Racetrack centerline (fixed buried height!)
    const brassMat = trackMat(
      isRich
        ? new THREE.MeshStandardMaterial({
            color: 0xd9ad52,
            roughnessMap: createBrushedBrassRoughnessMap(),
            roughness: 1.0,
            metalness: 0.9,
            envMapIntensity: 1.15,
          })
        : new THREE.MeshStandardMaterial({ color: 0xd9ad52, roughness: 0.26, metalness: 0.88 }),
    );
    const cupGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.045, 10, 22));
    cupGeo.rotateX(Math.PI / 2);
    const cupWellGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.025, 18));
    const cupWellMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x110d0b, roughness: 0.72 }));
    for (const [cx, cz] of [
      [3.45, 3.22],
      [-3.45, -3.22],
      [5.48, -1.42],
      [-5.48, 1.42],
    ] as [number, number][]) {
      const rim = new THREE.Mesh(cupGeo, brassMat);
      rim.position.set(cx, 0.188, cz);
      rim.castShadow = isRich;
      const well = new THREE.Mesh(cupWellGeo, cupWellMat);
      well.position.set(cx, 0.178, cz);
      scene.add(rim, well);
    }

    // Dark sculpted table apron under the oval
    const apronGeo = trackGeo(
      new THREE.ExtrudeGeometry(createOvalTableShape(6.2, 4.3, 40), {
        depth: 0.56,
        bevelEnabled: false,
      }),
    );
    apronGeo.rotateX(-Math.PI / 2);
    const apronMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x1d130e, roughness: 0.65 }));
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.y = -0.78;
    scene.add(apron);

    // 5. Glowing Dealer Puck ('D')
    const dealerTex = trackTex(createDealerButtonTexture());
    const dealerSideMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xeae0cc, roughness: 0.3, metalness: 0.08 }),
    );
    const dealerTopMat = trackMat(
      new THREE.MeshStandardMaterial({ map: dealerTex, roughness: 0.28, metalness: 0.06 }),
    );
    const dealerPuck = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.32, 0.34, 0.1, 24)),
      [dealerSideMat, dealerTopMat, dealerSideMat],
    );
    dealerPuck.position.set(1.95, 0.06, 2.55);
    dealerPuck.castShadow = isRich;
    scene.add(dealerPuck);
    const dealerTarget = new THREE.Vector3(1.95, 0.06, 2.55);

    // 6. Upgraded Pixar-Figurine 3D VR Opponents seated around the Poker Table!
    const chaosSys: VrChaosSystem = createVrChaosSystem({ quality: activeTier });
    chaosSys.avatars.top.basePos.set(0, 0.22, -5.65);
    chaosSys.avatars.top.root.position.copy(chaosSys.avatars.top.basePos);
    chaosSys.avatars.left.basePos.set(-7.55, 0.22, -0.2);
    chaosSys.avatars.left.root.position.copy(chaosSys.avatars.left.basePos);
    chaosSys.avatars.right.basePos.set(7.55, 0.22, -0.2);
    chaosSys.avatars.right.root.position.copy(chaosSys.avatars.right.basePos);
    chaosSys.applyAvatarStyle('top', { hat: 'straw', face: 'stache', shirtHex: '#1d7a56' });
    chaosSys.applyAvatarStyle('right', { hat: 'crown', face: 'shades', shirtHex: '#b82a34' });
    chaosSys.applyAvatarStyle('left', { hat: 'propeller', face: 'shades', shirtHex: '#2563eb' });
    scene.add(chaosSys.group);
    chaosSystemRef.current = chaosSys;

    // 7. Striped Clay-Composite Casino Chips (InstancedMesh up to 480 chips + Reusable Flying Chip Pool!)
    const chipGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.056, isPotato ? 10 : 20));
    const chipSideTex = trackTex(createClayChipSideTexture());
    const chipTopTex = trackTex(createClayChipTopTexture());
    const makeChipMat = (map: THREE.Texture, tintHex = 0xffffff) =>
      trackMat(
        isRich
          ? new THREE.MeshPhysicalMaterial({
              color: tintHex,
              map,
              roughness: 0.52,
              metalness: 0.03,
              clearcoat: 0.14,
              clearcoatRoughness: 0.38,
              envMapIntensity: 0.5,
            })
          : new THREE.MeshStandardMaterial({ color: tintHex, map, roughness: 0.54 }),
      );
    const chipSideMat = makeChipMat(chipSideTex);
    const chipTopMat = makeChipMat(chipTopTex);
    const MAX_CHIPS = 480;
    const chipInst = new THREE.InstancedMesh(chipGeo, [chipSideMat, chipTopMat, chipTopMat], MAX_CHIPS);
    chipInst.frustumCulled = false;
    chipInst.castShadow = isRich;
    chipInst.receiveShadow = isRich;
    chipInst.count = 0;
    scene.add(chipInst);

    // Pre-allocated animated flying chip stack pool (bet -> street, street -> pot, pot -> winner!)
    const flyChipMatByColor = new Map<number, THREE.Material[]>();
    const getFlyChipMats = (colorHex: number): THREE.Material[] => {
      let mats = flyChipMatByColor.get(colorHex);
      if (!mats) {
        const sideM = makeChipMat(chipSideTex, colorHex);
        const topM = makeChipMat(chipTopTex, colorHex);
        mats = [sideM, topM, topM];
        flyChipMatByColor.set(colorHex, mats);
      }
      return mats;
    };

    interface FlyingChip {
      mesh: THREE.Mesh;
      active: boolean;
      startSec: number;
      duration: number;
      from: THREE.Vector3;
      to: THREE.Vector3;
      arcHeight: number;
    }
    const flyingChipsGroup = new THREE.Group();
    scene.add(flyingChipsGroup);
    const FLY_POOL_SIZE = 36;
    const flyingChips: FlyingChip[] = [];
    const defaultFlyMats = getFlyChipMats(CHIP_DENOMS[3]!.color);
    for (let i = 0; i < FLY_POOL_SIZE; i += 1) {
      const m = new THREE.Mesh(chipGeo, defaultFlyMats);
      m.visible = false;
      flyingChipsGroup.add(m);
      flyingChips.push({
        mesh: m,
        active: false,
        startSec: 0,
        duration: 0.36,
        from: new THREE.Vector3(),
        to: new THREE.Vector3(),
        arcHeight: 0.45,
      });
    }
    let flyCursor = 0;
    const startMs = performance.now();
    const getNowSec = () => (performance.now() - startMs) * 0.001;

    const launchChipFlight = (
      fromXZ: [number, number],
      toXZ: [number, number],
      amount: number,
      count: number,
      duration: number,
      arcHeight: number,
      baseDelay = 0,
    ) => {
      const nowSec = getNowSec();
      const breakdown = decomposeCasinoChips(Math.max(25, amount), 3, false);
      for (let i = 0; i < count; i += 1) {
        const slot = flyingChips[flyCursor]!;
        flyCursor = (flyCursor + 1) % FLY_POOL_SIZE;
        const denomColor = breakdown[i % breakdown.length]?.color ?? 0x1e965e;
        slot.mesh.material = getFlyChipMats(denomColor);
        slot.active = true;
        slot.startSec = nowSec + baseDelay + i * 0.032;
        slot.duration = duration;
        slot.arcHeight = arcHeight + (i % 3) * 0.08;
        slot.from.set(
          fromXZ[0] + (Math.random() - 0.5) * 0.24,
          0.08 + i * 0.035,
          fromXZ[1] + (Math.random() - 0.5) * 0.24,
        );
        slot.to.set(
          toXZ[0] + (Math.random() - 0.5) * 0.28,
          0.06 + (i % 4) * 0.04,
          toXZ[1] + (Math.random() - 0.5) * 0.28,
        );
        slot.mesh.position.copy(slot.from);
        slot.mesh.visible = false;
      }
    };

    // 8. Dynamic 3D Playing Cards Layer (Rounded Cards + Physical Dealer Deck Stack + Burn Pile!)
    const cardsGroup = new THREE.Group();
    scene.add(cardsGroup);
    const cardGeo = trackGeo(createRoundedCardGeometry(0.86, 1.2, 0.022, 0.065));
    const cardEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe4dac6, roughness: 0.5 }),
    );
    const cardBackMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: getPokerCardBackTexture(activeTier),
            roughnessMap: getPokerCardRoughnessMap(),
            roughness: 1.0,
            clearcoat: 0.14,
            clearcoatRoughness: 0.34,
            envMapIntensity: 0.42,
          })
        : new THREE.MeshStandardMaterial({
            map: getPokerCardBackTexture(activeTier),
            roughness: 0.56,
          }),
    );

    // Visible 3D Dealer Deck Stack & Burn Pile near (0.22, 0.08, -1.52)
    const deckEdgeTex = trackTex(createDeckEdgeTexture());
    const deckEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({ map: deckEdgeTex, roughness: 0.56 }),
    );
    const deckGeo = trackGeo(createRoundedCardGeometry(0.78, 1.08, 0.16, 0.058));
    const deckMesh = new THREE.Mesh(deckGeo, [deckEdgeMat, cardBackMat, cardBackMat]);
    deckMesh.position.set(DEALER_DECK_POS[0], DEALER_DECK_POS[1], DEALER_DECK_POS[2]);
    deckMesh.rotation.set(0, Math.PI / 2 + 0.06, 0);
    deckMesh.castShadow = isRich;
    deckMesh.receiveShadow = isRich;
    scene.add(deckMesh);

    const contactShadowTex = createContactShadowTexture();
    const deckShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
      }),
    );
    const deckShadow = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.92, 1.22)), deckShadowMat);
    deckShadow.rotation.set(-Math.PI / 2, 0, Math.PI / 2 + 0.06);
    deckShadow.position.set(DEALER_DECK_POS[0], 0.007, DEALER_DECK_POS[2]);
    scene.add(deckShadow);

    // Physical Burn Pile (1 card on Flop, 2 on Turn, 3 on River)
    const burnCards: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i += 1) {
      const bm = new THREE.Mesh(cardGeo, [cardEdgeMat, cardBackMat, cardBackMat]);
      bm.scale.setScalar(0.86);
      bm.position.set(
        BURN_PILE_POS[0] + (i - 1) * 0.04,
        0.015 + i * 0.022,
        BURN_PILE_POS[2] + (i - 1) * 0.03,
      );
      bm.rotation.set(0, Math.PI / 2 - 0.14 + i * 0.11, 0);
      bm.castShadow = isRich;
      bm.visible = false;
      scene.add(bm);
      burnCards.push(bm);
    }

    const cardFaceMatCache = new Map<string, THREE.Material>();
    const getCardFaceMat = (card: PokerCard, fourColor: boolean): THREE.Material => {
      const key = `${card.id}:${fourColor ? '4c' : '2c'}`;
      let mat = cardFaceMatCache.get(key);
      if (!mat) {
        mat = trackMat(
          isRich
            ? new THREE.MeshPhysicalMaterial({
                map: getPokerCardFaceTexture(card, { quality: activeTier, fourColorDeck: fourColor }),
                roughnessMap: getPokerCardRoughnessMap(),
                roughness: 1.0,
                clearcoat: 0.14,
                clearcoatRoughness: 0.34,
                envMapIntensity: 0.42,
              })
            : new THREE.MeshStandardMaterial({
                map: getPokerCardFaceTexture(card, { quality: activeTier, fourColorDeck: fourColor }),
                roughness: 0.56,
              }),
        );
        cardFaceMatCache.set(key, mat);
      }
      return mat;
    };

    const cardShadowGeo = trackGeo(new THREE.PlaneGeometry(0.98, 1.32));
    cardShadowGeo.rotateX(-Math.PI / 2);

    const winHaloGeo = trackGeo(new THREE.RingGeometry(0.62, 0.74, 4));
    winHaloGeo.rotateZ(Math.PI / 4);
    winHaloGeo.rotateX(-Math.PI / 2);
    const winHaloMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xf7cf5c,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
      }),
    );

    interface AnimatedCardEntry {
      mesh: THREE.Mesh;
      shadow: THREE.Mesh;
      shadowMat: THREE.MeshBasicMaterial;
      baseScale: number;
      handPrefix: string;
      materialKey: string;
      faceUp: boolean;
      targetPos: THREE.Vector3;
      targetRot: THREE.Euler;
      delayUntilSec: number;
      flipStartSec: number;
      flipDuration: number;
      flipFromRotZ: number;
      mucking: boolean;
      muckUntilSec: number;
      highlight?: THREE.Mesh;
    }
    const cardEntryMap = new Map<string, AnimatedCardEntry>();

    const positionWinHalo = (
      hl: THREE.Mesh,
      pos: [number, number, number],
      rot: [number, number, number],
      desiredY: number,
      scale: number,
    ) => {
      if (Math.abs(rot[0]) > 0.05) {
        // Player's tilted POV hole cards: wrap cleanly behind the tilted card plane
        hl.position.set(pos[0], desiredY - 0.018, pos[2] - 0.015);
        hl.rotation.set(rot[0], rot[1], 0);
      } else {
        // Flat community & opponent cards: align rotation.y with card!
        hl.position.set(pos[0], 0.016, pos[2]);
        hl.rotation.set(0, rot[1], 0);
      }
      hl.scale.set(scale * 0.92, 1, scale * 1.24);
    };

    const upsertCardEntry = (
      slotKey: string,
      handPrefix: string,
      card: PokerCard | null,
      faceUp: boolean,
      pos: [number, number, number],
      rot: [number, number, number],
      isWinning: boolean,
      scale = 1.0,
      delaySec = 0,
    ) => {
      const fourColor = fourColorRef.current;
      const topMat = card ? getCardFaceMat(card, fourColor) : cardBackMat;
      const matKey = `${card?.id ?? 'back'}:${fourColor ? '4c' : '2c'}`;
      const desiredY = pos[1] + (isWinning ? 0.14 : 0);
      const desiredRotZ = faceUp ? rot[2] : rot[2] + Math.PI;
      const nowSec = getNowSec();
      const existing = cardEntryMap.get(slotKey);

      if (existing) {
        existing.mucking = false;
        if (existing.materialKey !== matKey) {
          const mats = existing.mesh.material as THREE.Material[];
          mats[1] = topMat;
          existing.materialKey = matKey;
        }
        // Trigger physical mid-air flip lift arc when transitioning face-down -> face-up!
        if (!existing.faceUp && faceUp) {
          existing.flipStartSec = nowSec;
          existing.flipDuration = 0.36;
          existing.flipFromRotZ = existing.mesh.rotation.z;
        }
        existing.faceUp = faceUp;
        existing.baseScale = scale;
        existing.mesh.scale.setScalar(scale);
        existing.targetPos.set(pos[0], desiredY, pos[2]);
        existing.targetRot.set(rot[0], rot[1], desiredRotZ);
        existing.shadow.scale.setScalar(scale);

        if (isWinning && !existing.highlight) {
          const hl = new THREE.Mesh(winHaloGeo, winHaloMat);
          positionWinHalo(hl, pos, rot, desiredY, scale);
          cardsGroup.add(hl);
          existing.highlight = hl;
        } else if (isWinning && existing.highlight) {
          positionWinHalo(existing.highlight, pos, rot, desiredY, scale);
        } else if (!isWinning && existing.highlight) {
          cardsGroup.remove(existing.highlight);
          existing.highlight = undefined;
        }
        return;
      }

      // Brand-new card for this hand/street: glide smoothly from the physical Dealer Deck Stack!
      const materials = [cardEdgeMat, topMat, cardBackMat];
      const mesh = new THREE.Mesh(cardGeo, materials);
      mesh.castShadow = isRich;
      mesh.receiveShadow = isRich;
      mesh.scale.setScalar(scale);
      mesh.position.set(DEALER_DECK_POS[0], DEALER_DECK_POS[1] + 0.1, DEALER_DECK_POS[2]);
      mesh.rotation.set(0, Math.PI / 2, Math.PI);
      if (delaySec > 0.005) {
        mesh.visible = false;
      }

      const shadowMat = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: delaySec > 0.005 ? 0 : 0.58,
        depthWrite: false,
      });
      const shadow = new THREE.Mesh(cardShadowGeo, shadowMat);
      shadow.position.set(DEALER_DECK_POS[0], 0.008, DEALER_DECK_POS[2]);
      shadow.rotation.y = rot[1];
      shadow.scale.setScalar(scale);

      let highlight: THREE.Mesh | undefined;
      if (isWinning) {
        highlight = new THREE.Mesh(winHaloGeo, winHaloMat);
        positionWinHalo(highlight, pos, rot, desiredY, scale);
        cardsGroup.add(highlight);
      }
      cardsGroup.add(mesh, shadow);
      cardEntryMap.set(slotKey, {
        mesh,
        shadow,
        shadowMat,
        baseScale: scale,
        handPrefix,
        materialKey: matKey,
        faceUp,
        targetPos: new THREE.Vector3(pos[0], desiredY, pos[2]),
        targetRot: new THREE.Euler(rot[0], rot[1], desiredRotZ),
        delayUntilSec: nowSec + delaySec,
        flipStartSec: 0,
        flipDuration: 0.36,
        flipFromRotZ: Math.PI,
        mucking: false,
        muckUntilSec: 0,
        highlight,
      });
    };

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();
    let prevSyncedState: PokerTableState | null = null;

    const syncPoker3DScene = (st: PokerTableState) => {
      const seenKeys = new Set<string>();
      const handPrefix = `h${st.handNumber}:${st.smallBlind}`;
      const winIds = new Set<string>();
      for (const w of st.winners) {
        for (const id of w.bestCardIds) winIds.add(id);
      }
      const isShowdown = st.street === 'showdown';
      const nowSec = getNowSec();

      // Update physical Burn Pile card count (1 on Flop, 2 on Turn, 3 on River)
      const burnCount =
        st.community.length >= 5 ? 3 : st.community.length >= 4 ? 2 : st.community.length >= 3 ? 1 : 0;
      for (let i = 0; i < burnCards.length; i += 1) {
        burnCards[i]!.visible = i < burnCount;
      }

      // Trigger animated chip flights based on state delta
      const prevSt = prevSyncedState;
      if (prevSt && prevSt.handNumber === st.handNumber && prevSt.smallBlind === st.smallBlind) {
        // 1. Player or bot placed a bet / call / raise / all-in: SEAT_STACK -> SEAT_BET
        for (const p of st.players) {
          const prevP = prevSt.players[p.seat];
          const deltaBet = p.streetBet - prevP.streetBet;
          if (deltaBet > 0) {
            const chipsToFly = p.allIn ? 6 : deltaBet >= st.bigBlind * 3 ? 4 : 3;
            launchChipFlight(
              SEAT_STACK_POS[p.seat],
              SEAT_BET_POS[p.seat],
              deltaBet,
              chipsToFly,
              0.32,
              0.42,
            );
          }
        }

        // 2. Street advanced or all-in runout started: sweep active street bets -> CENTER POT
        const streetChanged = prevSt.street !== st.street;
        const enteredRunout = !prevSt.isAllInRunout && st.isAllInRunout;
        if ((streetChanged || enteredRunout) && st.street !== 'showdown') {
          for (const prevP of prevSt.players) {
            if (prevP.streetBet > 0) {
              launchChipFlight(
                SEAT_BET_POS[prevP.seat],
                CENTER_POT_POS,
                prevP.streetBet,
                3,
                0.38,
                0.35,
              );
            }
          }
        }

        // 3. Showdown settled: rake pot chips from CENTER POT -> WINNER STACK(S)!
        if (st.street === 'showdown' && prevSt.street !== 'showdown') {
          st.winners.forEach((w, idx) => {
            launchChipFlight(
              CENTER_POT_POS,
              SEAT_STACK_POS[w.seat],
              w.amount,
              Math.min(8, Math.max(4, Math.round(w.amount / Math.max(50, st.bigBlind * 2)))),
              0.56,
              0.58,
              0.12 + idx * 0.12,
            );
          });
        }
      }
      prevSyncedState = st;

      // 1. Center 5 Community Cards — tilted cleanly UP toward the seated player camera!
      const comCount = st.community.length;
      let newComOrder = 0;
      for (let i = 0; i < comCount; i += 1) {
        const card = st.community[i]!;
        const x = (i - 2) * 1.06;
        const key = `${handPrefix}:com-${i}`;
        seenKeys.add(key);
        const isNew = !cardEntryMap.has(key);
        const delay = isNew ? newComOrder * 0.095 : 0;
        if (isNew) newComOrder += 1;
        upsertCardEntry(
          key,
          handPrefix,
          card,
          true,
          [x, 0.44, -0.18],
          [0.56, 0, 0],
          isShowdown && winIds.has(card.id),
          1.14,
          delay,
        );
      }

      // 2. Player's 2 Large Tilted POV Hole Cards near bottom rail (staggered 75ms on deal!)
      let dealOrder = 0;
      const myP = st.players[0];
      if (!myP.folded && myP.holeCards.length === 2) {
        const k0 = `${handPrefix}:seat-0-0`;
        const k1 = `${handPrefix}:seat-0-1`;
        seenKeys.add(k0);
        seenKeys.add(k1);
        const d0 = !cardEntryMap.has(k0) ? dealOrder++ * 0.075 : 0;
        const d1 = !cardEntryMap.has(k1) ? dealOrder++ * 0.075 : 0;
        upsertCardEntry(
          k0,
          handPrefix,
          myP.holeCards[0]!,
          true,
          [-0.58, 0.48, 2.68],
          [0.62, 0.09, 0],
          isShowdown && winIds.has(myP.holeCards[0]!.id),
          1.18,
          d0,
        );
        upsertCardEntry(
          k1,
          handPrefix,
          myP.holeCards[1]!,
          true,
          [0.58, 0.48, 2.68],
          [0.62, -0.09, 0],
          isShowdown && winIds.has(myP.holeCards[1]!.id),
          1.18,
          d1,
        );
      }

      // 3. Opponent Hole Cards (flat face-down during play; lifted & tilted toward player at Showdown / All-In Runout!)
      const oppSpecs: Array<{
        seat: 1 | 2 | 3;
        positions: [[number, number], [number, number]];
        rotY: number;
      }> = [
        { seat: 2, positions: [[-0.48, -2.72], [0.48, -2.72]], rotY: 0 },
        { seat: 3, positions: [[-4.15, -0.52], [-4.15, 0.48]], rotY: Math.PI / 2 },
        { seat: 1, positions: [[4.15, 0.52], [4.15, -0.48]], rotY: -Math.PI / 2 },
      ];
      const revealAll =
        (isShowdown || st.isAllInRunout) && st.players.filter((p) => !p.folded).length > 1;
      for (const spec of oppSpecs) {
        const opp = st.players[spec.seat];
        const cardCount = Math.max(opp.holeCards.length, opp.holeCardCount ?? 0);
        if (opp.folded || cardCount < 2) continue;
        for (let idx = 0; idx < 2; idx += 1) {
          const card = opp.holeCards[idx] ?? null;
          const showFace = revealAll && card !== null;
          const [cx, cz] = spec.positions[idx]!;
          const key = `${handPrefix}:seat-${spec.seat}-${idx}`;
          seenKeys.add(key);
          const d = !cardEntryMap.has(key) ? dealOrder++ * 0.075 : 0;
          const pos: [number, number, number] = showFace ? [cx, 0.36, cz] : [cx, 0.032, cz];
          const rot: [number, number, number] = showFace
            ? [
                0.48,
                spec.seat === 2
                  ? idx === 0
                    ? -0.06
                    : 0.06
                  : spec.seat === 3
                    ? 0.28
                    : -0.28,
                0,
              ]
            : [0, spec.rotY + (idx === 0 ? -0.08 : 0.08), 0];
          upsertCardEntry(
            key,
            handPrefix,
            showFace ? card : null,
            showFace,
            pos,
            rot,
            isShowdown && showFace && card !== null && winIds.has(card.id),
            showFace ? 0.98 : 0.88,
            d,
          );
        }
      }

      // Folded cards slide face-down into the muck; previous-hand cards clear immediately!
      for (const [key, entry] of cardEntryMap.entries()) {
        if (!seenKeys.has(key)) {
          if (entry.handPrefix === handPrefix && !entry.mucking) {
            entry.mucking = true;
            entry.muckUntilSec = nowSec + 0.44;
            entry.faceUp = false;
            entry.targetPos.set(
              BURN_PILE_POS[0] + (Math.random() - 0.5) * 0.22,
              0.045,
              BURN_PILE_POS[2] + (Math.random() - 0.5) * 0.16,
            );
            entry.targetRot.set(0, Math.PI * 0.5 + (Math.random() - 0.5) * 0.45, Math.PI);
            if (entry.highlight) {
              cardsGroup.remove(entry.highlight);
              entry.highlight = undefined;
            }
          } else if (entry.handPrefix !== handPrefix) {
            cardsGroup.remove(entry.mesh, entry.shadow);
            entry.shadowMat.dispose();
            if (entry.highlight) cardsGroup.remove(entry.highlight);
            cardEntryMap.delete(key);
          }
        }
      }
      // 4. Move Dealer Puck smoothly to current dealer
      const [dx, dz] = DEALER_PUCK_POS[st.dealerSeat];
      dealerTarget.set(dx, 0.06, dz);

      // 5. Instanced 3D Clay Chip Stacks — push Center Pot & Street Bets BEFORE Bankrolls (Zero double-counting!)
      let chipIdx = 0;
      const pushStack = (cx: number, cz: number, totalAmount: number, maxCols: number, isBankroll: boolean) => {
        if (totalAmount <= 0 || chipIdx >= MAX_CHIPS) return;
        const cols = decomposeCasinoChips(totalAmount, maxCols, isBankroll);
        for (let col = 0; col < cols.length && chipIdx < MAX_CHIPS; col += 1) {
          const stack = cols[col]!;
          const ox = cx + (col - (cols.length - 1) * 0.5) * 0.46;
          const oz = cz + ((col % 2) - 0.5) * 0.16;
          tmpColor.setHex(stack.color);
          for (let h = 0; h < stack.count && chipIdx < MAX_CHIPS; h += 1) {
            dummy.position.set(ox, 0.03 + h * 0.058, oz);
            dummy.rotation.set(0, h * 0.42 + col * 0.7, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            chipInst.setMatrixAt(chipIdx, dummy.matrix);
            chipInst.setColorAt(chipIdx, tmpColor);
            chipIdx += 1;
          }
        }
      };

      // Fix pot chip double-counting: subtract live street bets already placed in front of seats
      const totalStreetBets = st.players.reduce((s, p) => s + p.streetBet, 0);
      const collectedPot = Math.max(0, st.pot - totalStreetBets);

      // Priority 1: Center collected pot pyramid
      pushStack(CENTER_POT_POS[0], CENTER_POT_POS[1], collectedPot, 4, false);

      // Priority 2: Active street bets in front of seats
      for (const p of st.players) {
        const [bx, bz] = SEAT_BET_POS[p.seat];
        pushStack(bx, bz, p.streetBet, 2, false);
      }

      // Priority 3: Rich colorful multi-denomination player bankroll stacks
      for (const p of st.players) {
        const [sx, sz] = SEAT_STACK_POS[p.seat];
        pushStack(sx, sz, p.chips, 4, true);
      }

      chipInst.count = chipIdx;
      chipInst.instanceMatrix.needsUpdate = true;
      if (chipInst.instanceColor) chipInst.instanceColor.needsUpdate = true;
    };

    syncSceneCardsRef.current = syncPoker3DScene;
    syncPoker3DScene(tableRef.current);

    // Click the 3D back-wall Whiteboard to draw, or click any 3D VR avatar directly to slap them!
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const handleCanvasClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const wbHits = raycaster.intersectObject(parlorWorld.whiteboardMesh, false);
      if (wbHits.length > 0) {
        soundEngine.playSelect();
        setWhiteboardOpen(true);
        return;
      }
      const hits = raycaster.intersectObjects(chaosSys.avatarHitProxies, false);
      const side = hits[0]?.object?.userData?.chaosSide as ChaosSide | undefined;
      if (side === 'top' || side === 'left' || side === 'right') {
        soundEngine.playSlap();
        chaosSys.launchSlap('bottom', side, () => soundEngine.playBonk());
      }
    };
    let lastHoverCheck = 0;
    const handleCanvasMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverCheck < 50) return;
      lastHoverCheck = now;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const wbHit = raycaster.intersectObject(parlorWorld.whiteboardMesh, false).length > 0;
      parlorWorld.setWhiteboardHover(wbHit);
      const avHit = !wbHit && raycaster.intersectObjects(chaosSys.avatarHitProxies, false).length > 0;
      renderer.domElement.style.cursor = wbHit || avHit ? 'pointer' : '';
    };
    renderer.domElement.addEventListener('click', handleCanvasClick);
    renderer.domElement.addEventListener('pointermove', handleCanvasMove);

    // Measure .pk-bottom-dock dynamically & apply camera.setViewOffset so hole cards & pot sit cleanly ABOVE the dock!
    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      const dockH = dockRef.current ? dockRef.current.getBoundingClientRect().height : 0;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      const offsetY = Math.round(Math.min(h * 0.24, dockH * 0.38));
      if (offsetY > 4) {
        camera.setViewOffset(w, h, 0, offsetY, w, h);
      } else {
        camera.clearViewOffset();
      }
      camera.updateProjectionMatrix();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);
    if (dockRef.current) ro.observe(dockRef.current);

    let rafId = 0;
    let lastMs = startMs;
    let smoothCamY = 8.4;
    let smoothCamZ = 14.1;
    let smoothLookY = 0.45;
    let smoothLookZ = -0.55;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden || renderer.getContext().isContextLost()) {
        lastMs = now;
        return;
      }
      const dtSec = Math.min(0.05, Math.max(0.001, (now - lastMs) / 1000));
      lastMs = now;
      const nowSec = (now - startMs) * 0.001;
      const damp = 1 - Math.exp(-8 * dtSec);

      const isFocus = topDownRef.current;
      const aspect = Math.max(0.5, camera.aspect);
      const portraitExtra = aspect < 0.9 ? (0.9 - aspect) * 6.5 : 0;
      const targetCamY = (isFocus ? 13.4 : 8.35) + portraitExtra * 0.65;
      const targetCamZ = (isFocus ? 8.2 : 14.0) + portraitExtra;
      const targetLookY = isFocus ? -0.1 : 0.45;
      const targetLookZ = isFocus ? 0.1 : -0.55;

      smoothCamY += (targetCamY - smoothCamY) * damp;
      smoothCamZ += (targetCamZ - smoothCamZ) * damp;
      smoothLookY += (targetLookY - smoothLookY) * damp;
      smoothLookZ += (targetLookZ - smoothLookZ) * damp;

      // Animate dealer puck + dealt cards (with stagger, flip lift arc, shadow sync & muck prune)
      dealerPuck.position.lerp(dealerTarget, damp);
      const lerpAlpha = Math.min(1, dtSec * 11.5);

      for (const [key, entry] of cardEntryMap.entries()) {
        if (entry.mucking && nowSec >= entry.muckUntilSec) {
          cardsGroup.remove(entry.mesh, entry.shadow);
          entry.shadowMat.dispose();
          if (entry.highlight) cardsGroup.remove(entry.highlight);
          cardEntryMap.delete(key);
          continue;
        }

        if (nowSec < entry.delayUntilSec) {
          entry.mesh.visible = false;
          entry.shadowMat.opacity = 0;
          continue;
        }
        entry.mesh.visible = true;

        const flipElapsed = entry.flipStartSec > 0 ? nowSec - entry.flipStartSec : -1;
        if (entry.flipStartSec > 0 && flipElapsed >= 0 && flipElapsed < entry.flipDuration) {
          const u = flipElapsed / entry.flipDuration;
          const ease = u * u * (3 - 2 * u);
          const lift = Math.sin(u * Math.PI) * 0.45;
          entry.mesh.position.x += (entry.targetPos.x - entry.mesh.position.x) * lerpAlpha;
          entry.mesh.position.z += (entry.targetPos.z - entry.mesh.position.z) * lerpAlpha;
          entry.mesh.position.y = entry.targetPos.y + lift;
          entry.mesh.rotation.x += (entry.targetRot.x - entry.mesh.rotation.x) * lerpAlpha;
          entry.mesh.rotation.y += (entry.targetRot.y - entry.mesh.rotation.y) * lerpAlpha;
          entry.mesh.rotation.z =
            entry.flipFromRotZ + (entry.targetRot.z - entry.flipFromRotZ) * ease;
        } else {
          if (entry.flipStartSec > 0 && flipElapsed >= entry.flipDuration) {
            entry.flipStartSec = 0;
          }
          entry.mesh.position.lerp(entry.targetPos, lerpAlpha);
          entry.mesh.rotation.x += (entry.targetRot.x - entry.mesh.rotation.x) * lerpAlpha;
          entry.mesh.rotation.y += (entry.targetRot.y - entry.mesh.rotation.y) * lerpAlpha;
          entry.mesh.rotation.z += (entry.targetRot.z - entry.mesh.rotation.z) * lerpAlpha;
        }

        // Sync contact shadow live beneath flying/flipping card + height-scaled opacity
        entry.shadow.position.set(entry.mesh.position.x, 0.008, entry.mesh.position.z);
        entry.shadow.rotation.y = entry.mesh.rotation.y;
        const heightAboveFelt = Math.max(0, entry.mesh.position.y - 0.03);
        const muckFade = entry.mucking
          ? Math.max(0, (entry.muckUntilSec - nowSec) / 0.44)
          : 1;
        entry.shadowMat.opacity =
          Math.max(0.1, 0.58 * (1 - Math.min(0.8, heightAboveFelt * 0.58))) * muckFade;

        if (entry.highlight) {
          const pulse = 1 + Math.sin(nowSec * 6.0) * 0.05;
          entry.highlight.scale.set(
            entry.baseScale * 0.92 * pulse,
            1,
            entry.baseScale * 1.24 * pulse,
          );
        }
      }

      // Animate parabolic flying chip stacks (bets, street sweeps, showdown pot rake!)
      for (const fc of flyingChips) {
        if (!fc.active) continue;
        const t = (nowSec - fc.startSec) / fc.duration;
        if (t < 0) {
          fc.mesh.visible = false;
          continue;
        }
        if (t >= 1) {
          fc.active = false;
          fc.mesh.visible = false;
          continue;
        }
        fc.mesh.visible = true;
        const ease = 1 - Math.pow(1 - t, 3);
        fc.mesh.position.lerpVectors(fc.from, fc.to, ease);
        fc.mesh.position.y += Math.sin(t * Math.PI) * fc.arcHeight;
        fc.mesh.rotation.y = t * Math.PI * 2.5;
      }

      const cur = tableRef.current;
      const activeSide: ChaosSide | 'bottom' | null =
        cur.actionSeat === 0
          ? 'bottom'
          : cur.actionSeat === 1 || cur.actionSeat === 2 || cur.actionSeat === 3
            ? SEAT_TO_CHAOS_SIDE[cur.actionSeat]
            : null;
      const fx = chaosSys.update(now, dtSec, activeSide);

      camera.position.set(fx.shakeX, smoothCamY + fx.shakeY + fx.povLaunchY, smoothCamZ);
      camera.lookAt(0, smoothLookY + fx.povLaunchY * 0.3, smoothLookZ);

      const brokeSet = new Set<ChaosSide>();
      for (const s of [1, 2, 3] as const) {
        if (cur.players[s].chips < cur.bigBlind * 4) {
          brokeSet.add(SEAT_TO_CHAOS_SIDE[s]);
        }
      }

      hdriRig.update(nowSec, 0);
      volumetricCone?.update(nowSec, 0);
      lanternHalos.update(nowSec, 0);
      sunbeams?.update(nowSec, 0);
      feltVelvetHandle?.update(0);
      dustMotes?.update(nowSec, 0);
      burstSystem.update(nowSec);
      parlorWorld.update(now, dtSec, {
        chaosMode: false,
        blackoutActive: false,
        policeRaidActive: false,
        fanCranked: false,
        brokeSides: brokeSet,
        chipLevels: { bottom: 1, top: 1, left: 1, right: 1 },
        pointerNdcX: 0,
        pointerNdcY: 0,
      });

      // Keep directional shadows live until cards/chips/puck settle cleanly onto the felt!
      if (isRich && now < shadowDirtyUntilRef.current) {
        renderer.shadowMap.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('click', handleCanvasClick);
      renderer.domElement.removeEventListener('pointermove', handleCanvasMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLoss);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      parlorWorldRef.current = null;
      for (const entry of cardEntryMap.values()) {
        entry.shadowMat.dispose();
      }
      cardEntryMap.clear();
      syncSceneCardsRef.current = null;
      chaosSystemRef.current = null;
      burstSystemRef.current = null;
      chaosSys.dispose();
      parlorWorld.dispose();
      hdriRig.dispose();
      volumetricCone?.dispose();
      lanternHalos.dispose();
      sunbeams?.dispose();
      dustMotes?.dispose();
      burstSystem.dispose();
      chipInst.dispose();
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTexs) t.dispose();
      renderer.dispose();
    };
  }, [prefs.graphicsQuality]);

  const playerWonShowdown = table.street === 'showdown' && winnerSeatSet.has(0);
  const isMyTurn = table.actionSeat === 0 && table.street !== 'showdown' && !table.isAllInRunout;
  const shownPots = table.street === 'showdown' ? table.pots : livePots;

  return (
    <div className="pk-shell">
      <header className="pk-topbar">
        <div className="pk-topbar__left">
          <button
            type="button"
            className="pk-btn"
            onClick={() => {
              soundEngine.playSelect();
              onGoHome();
            }}
          >
            <ArrowLeft size={14} />
            <span>Home</span>
          </button>
          <div className="pk-brand">
            <span className="pk-brand__suit" aria-hidden="true">♠</span>
            <span>KOWLOON VR POKER</span>
          </div>
          <span className="pk-pill pk-pill--hide-sm">
            Hand #{table.handNumber} · {table.smallBlind}/{table.bigBlind}
          </span>
          <span className="pk-pill pk-pill--pot">
            <Coins size={12} />
            <span>Pot ${table.pot.toLocaleString()}</span>
          </span>
          {shownPots.length > 1 && (
            <span className="pk-pill pk-pill--sidepot pk-pill--hide-sm">
              {shownPots.map((sp) => `${sp.name.replace(' Pot', '')} $${sp.amount.toLocaleString()}`).join(' · ')}
            </span>
          )}
          <span
            className={`pk-pill pk-pill--hide-sm ${
              sessionPnL > 0 ? 'pk-pill--pnl-up' : sessionPnL < 0 ? 'pk-pill--pnl-down' : ''
            }`}
            title="Session Profit/Loss & Hands Won"
          >
            {sessionPnL >= 0 ? `+$${sessionPnL.toLocaleString()}` : `-$${Math.abs(sessionPnL).toLocaleString()}`} · {handsWon}W
          </span>
        </div>

        <div className="pk-topbar__right">
          {/* Full Parlor Media Suite: Watch Together, Table Music, Voice Chat & Live Camera */}
          <Suspense fallback={null}>
            {isMultiplayer && mediaRoomAdapter && roomCode ? (
              <RoomMediaDock
                roomCode={roomCode.toUpperCase()}
                roomState={mediaRoomAdapter}
                connectionState={mp.connectionState === 'disconnected' ? 'error' : mp.connectionState}
                musicError={mp.musicError}
                clearMusicError={mp.clearMusicError}
                watchError={mp.watchError}
                clearWatchError={mp.clearWatchError}
                sendMusicSet={mp.sendMusicSet}
                sendMusicControl={mp.sendMusicControl}
                sendMusicStreamRequest={mp.sendMusicStreamRequest}
                sendMusicSignal={mp.sendMusicSignal}
                sendWatchSet={mp.sendWatchSet}
                sendWatchControl={mp.sendWatchControl}
                sendWatchStreamRequest={mp.sendWatchStreamRequest}
                sendWatchSignal={mp.sendWatchSignal}
                sendVoiceJoin={mp.sendVoiceJoin}
                sendVoiceLeave={mp.sendVoiceLeave}
                sendVoiceMute={mp.sendVoiceMute}
                sendVoiceSignal={mp.sendVoiceSignal}
                sendVoiceAudio={mp.sendVoiceAudio}
                setMediaHandlers={mp.setMediaHandlers}
                onVoiceBridgeChange={setVoiceBridge}
              />
            ) : (
              <PokerParlorMediaDock playerName={playerName || 'You'} />
            )}
          </Suspense>

          <button
            type="button"
            className={`pk-btn ${whiteboardOpen ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              setWhiteboardOpen(true);
            }}
            title="Open Interactive Parlor Whiteboard (or click the wall board!)"
          >
            <Pencil size={13} />
            <span>Board</span>
          </button>

          {isMultiplayer && roomCode ? (
            <>
              <button
                type="button"
                className="pk-btn pk-btn--room-code"
                onClick={() => void handleCopyInviteLink()}
                title="Copy multiplayer invite link for friends"
              >
                <Copy size={12} />
                <span>{roomCode.toUpperCase()}</span>
              </button>
              {mpRoom && (
                <span className="pk-pill pk-pill--humans pk-pill--hide-sm">
                  {mpRoom.humanCount}/4 Humans
                </span>
              )}
            </>
          ) : (
            <button
              type="button"
              className="pk-btn pk-btn--invite"
              disabled={inviteBusy}
              onClick={() => void handleInviteFriends()}
              title="Create a live Multiplayer Poker Room & copy invite link for friends"
            >
              <Users size={13} />
              <span>{inviteBusy ? 'Creating…' : 'Invite Friends'}</span>
            </button>
          )}

          <button
            type="button"
            className={`pk-btn ${settingsOpen ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              setSettingsOpen(true);
            }}
            title="Table & Graphics Settings"
            aria-label="Table Settings"
          >
            <SlidersHorizontal size={13} />
          </button>

          <button
            type="button"
            className={`pk-btn ${fourColorDeck ? 'is-active' : ''}`}
            onClick={handleToggleFourColor}
            title="Toggle 4-Color Casino Deck (Red ♥ · Blue ♦ · Green ♣ · Black ♠)"
          >
            <Palette size={13} />
            <span>{fourColorDeck ? '4-Color' : '2-Color'}</span>
          </button>
          <button
            type="button"
            className={`pk-btn ${activeHighRoller ? 'is-active' : ''}`}
            onClick={handleToggleStakes}
            title="Switch between Street (25/50) and High Roller (100/200) blinds"
          >
            <Sparkles size={13} />
            <span>{activeHighRoller ? 'High Roller' : 'Street 25/50'}</span>
          </button>
          <button
            type="button"
            className={`pk-btn ${topDownFocus ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              setTopDownFocus((v) => !v);
            }}
            title="Toggle overhead poker table angle (Shortcut: V)"
          >
            <Crosshair size={13} />
            <span>{topDownFocus ? 'VR Seat' : 'Look Down (V)'}</span>
          </button>
          <button
            type="button"
            className={`pk-btn ${showActionFeed ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              setShowActionFeed((v) => !v);
            }}
            title="Toggle recent hand action log"
            aria-label="Toggle Action Feed"
          >
            <ScrollText size={13} />
            <span>Log</span>
          </button>
          <button
            type="button"
            className="pk-btn"
            onClick={() => {
              const next = !prefs.soundEnabled;
              updatePrefs({ soundEnabled: next });
              soundEngine.setEnabled(next);
            }}
            aria-label={prefs.soundEnabled ? 'Mute sound' : 'Unmute sound'}
          >
            {prefs.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
          </button>
        </div>
      </header>

      <div className="pk-stage">
        {webglError ? (
          <div className="mj-webgl-fallback">
            <p>WebGL 3D is unavailable in this browser.</p>
            <button type="button" className="pk-btn" onClick={onGoHome}>
              Return Home
            </button>
          </div>
        ) : (
          <div ref={mountRef} className="pk-canvas-mount" />
        )}

        {/* Quick VR Fun Toys (Desktop Left Mini-Dock) */}
        <div className="pk-vr-fun-dock" aria-label="VR Poker Parlor Fun">
          <span className="pk-vr-fun-dock__eyebrow">VR PARLOR</span>
          <div className="pk-vr-fun-dock__row">
            <button
              type="button"
              className="pk-fun-btn pk-fun-btn--slap"
              onClick={() => handleSlapOpponent(2)}
              title="Slap Uncle Ah Seng (or click any 3D opponent!)"
            >
              <Hand size={12} />
              <span>Slap</span>
            </button>
            <button
              type="button"
              className="pk-fun-btn"
              onClick={handleTableSlam}
              title="Slam the poker table"
            >
              <span>💥 Slam</span>
            </button>
          </div>
          <div className="pk-vr-fun-dock__row">
            <button type="button" className="pk-fun-btn" onClick={() => handleThrowProp('cash')}>
              <span>💵 Rain</span>
            </button>
            <button type="button" className="pk-fun-btn" onClick={() => handleThrowProp('slipper')}>
              <span>🩴 Toss</span>
            </button>
            <button type="button" className="pk-fun-btn" onClick={() => handleThrowProp('pie')}>
              <span>🥧 Pie</span>
            </button>
          </div>
        </div>

        {/* Mobile VR Fun FAB (<=780px) */}
        <div className="pk-mobile-fun-wrap">
          {mobileFunOpen && (
            <div className="pk-mobile-fun-popover" role="menu">
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--slap"
                onClick={() => {
                  handleSlapOpponent(2);
                  setMobileFunOpen(false);
                }}
              >
                👋 Slap
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handleTableSlam();
                  setMobileFunOpen(false);
                }}
              >
                💥 Slam
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handleThrowProp('cash');
                  setMobileFunOpen(false);
                }}
              >
                💵 Rain
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handleThrowProp('slipper');
                  setMobileFunOpen(false);
                }}
              >
                🩴 Toss
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handleThrowProp('pie');
                  setMobileFunOpen(false);
                }}
              >
                🥧 Pie
              </button>
            </div>
          )}
          <button
            type="button"
            className={`pk-mobile-fun-fab ${mobileFunOpen ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              setMobileFunOpen((v) => !v);
            }}
            aria-label="VR Parlor Toys"
            title="VR Parlor Toys"
          >
            {mobileFunOpen ? <X size={16} /> : '🎭'}
          </button>
        </div>

        {/* Collapsible Action Feed Drawer */}
        {showActionFeed && (
          <aside className="pk-action-feed" aria-label="Poker Action Feed">
            <div className="pk-action-feed__head">
              <span>ACTION FEED</span>
              <button
                type="button"
                className="pk-action-feed__close"
                onClick={() => setShowActionFeed(false)}
                aria-label="Close Action Feed"
              >
                <X size={13} />
              </button>
            </div>
            <ul className="pk-action-feed__list">
              {table.actionLog.slice().reverse().map((item) => (
                <li key={item.id} className="pk-action-feed__item">
                  <span className="pk-action-feed__street">{item.street.slice(0, 3)}</span>
                  <span className="pk-action-feed__text">{item.text}</span>
                </li>
              ))}
            </ul>
          </aside>
        )}

        {/* Opponent Seat Badges (Dedicated corner 👋 Slap button + Showdown mini-cards & kickers!) */}
        <div className="pk-opponents-layer">
          {([
            [3, 'left'],
            [2, 'top'],
            [1, 'right'],
          ] as const).map(([seatIdx, posClass]) => {
            const p = table.players[seatIdx];
            const isActing = table.actionSeat === seatIdx;
            const isWin = winnerSeatSet.has(seatIdx);
            const showCards = revealContenderCards && !p.folded && p.holeCards.length === 2;
            const oppEval =
              showCards && table.community.length >= 3
                ? evaluateBestHand([...p.holeCards, ...table.community])
                : null;
            const serverSeat = relToServerSeat(seatIdx, viewerSeat);
            const oppGuestId =
              p.guestId ?? mpRoom?.seats.find((s) => s.seat === serverSeat)?.guestId ?? null;
            const oppVideoStream = oppGuestId
              ? voiceBridge.videoStreamsByGuestId[oppGuestId]
              : undefined;
            const oppVoiceEntry = oppGuestId
              ? mpRoom?.voiceParticipants.find((vp) => vp.guestId === oppGuestId)
              : undefined;
            return (
              <div
                key={seatIdx}
                className={`pk-seat-badge pk-seat-badge--${posClass} ${isActing ? 'is-acting' : ''} ${
                  isWin ? 'is-winner' : ''
                } ${p.folded ? 'is-folded' : ''}`}
              >
                <div className="pk-seat-badge__head">
                  <span className="pk-seat-badge__name">{p.name}</span>
                  <div className="pk-seat-badge__head-right">
                    <span className="pk-seat-badge__chips">${p.chips.toLocaleString()}</span>
                    <button
                      type="button"
                      className="pk-seat-badge__slap"
                      onClick={() => handleSlapOpponent(seatIdx)}
                      title={`Slap ${p.name}!`}
                      aria-label={`Slap ${p.name}`}
                    >
                      👋
                    </button>
                  </div>
                </div>
                <div className="pk-seat-badge__tags">
                  {table.dealerSeat === seatIdx && <span className="pk-tag pk-tag--dealer">D</span>}
                  {table.smallBlindSeat === seatIdx && <span className="pk-tag pk-tag--blind">SB</span>}
                  {table.bigBlindSeat === seatIdx && <span className="pk-tag pk-tag--blind">BB</span>}
                  {p.lastActionLabel && (
                    <span className={`pk-tag ${p.allIn ? 'pk-tag--allin' : 'pk-tag--action'}`}>
                      {p.lastActionLabel}
                    </span>
                  )}
                </div>
                {oppVideoStream && oppGuestId && (
                  <div className="pk-seat-badge__cam">
                    <Suspense fallback={null}>
                      <AvatarVideoBubble
                        stream={oppVideoStream}
                        name={p.name}
                        isSpeaking={voiceBridge.speakingGuestIds.has(oppGuestId)}
                        isMuted={Boolean(oppVoiceEntry?.muted)}
                        position={posClass}
                      />
                    </Suspense>
                  </div>
                )}
                {showCards && (
                  <div className="pk-seat-badge__reveal">
                    <div className="pk-seat-badge__cards">
                      {p.holeCards.map((card) => (
                        <PokerCard2D
                          key={card.id}
                          card={card}
                          size="xs"
                          fourColor={fourColorDeck}
                          highlighted={table.street === 'showdown' && winningCardSet.has(card.id)}
                        />
                      ))}
                    </div>
                    {oppEval && <span className="pk-seat-badge__eval">{oppEval.detailLabel}</span>}
                  </div>
                )}
                {p.banter && !showCards && (
                  <span className="pk-seat-badge__banter">“{p.banter}”</span>
                )}
              </div>
            );
          })}
        </div>

        {/* Status / Showdown Celebration Toast (Positioned cleanly clear of Top Seat Badge!) */}
        <div
          className={`pk-status-toast ${playerWonShowdown ? 'is-win' : ''} ${
            table.isAllInRunout ? 'is-runout' : ''
          } ${revealContenderCards && !table.players[2].folded ? 'has-top-reveal' : ''}`}
          role="status"
        >
          {table.statusLine}
        </div>

        {/* Bottom Poker Control Dock (Measured via ResizeObserver for 3D camera.setViewOffset!) */}
        <div ref={dockRef} className="pk-bottom-dock">
          {/* Compact 2D mini-cards board strip on narrow/mobile screens (hidden on desktop where 3D cards shine!) */}
          {table.community.length > 0 && (
            <div className="pk-community-strip" aria-label="Community Board Cards">
              <span className="pk-community-strip__label">{table.street}</span>
              {table.community.map((card) => (
                <PokerCard2D
                  key={card.id}
                  card={card}
                  size="sm"
                  fourColor={fourColorDeck}
                  highlighted={table.street === 'showdown' && winningCardSet.has(card.id)}
                />
              ))}
            </div>
          )}

          <div className={`pk-dock-card ${isMyTurn ? 'is-my-turn' : ''}`}>
            <div className="pk-player-hand">
              <div className="pk-hole-pair">
                {me.holeCards.map((card) => (
                  <PokerCard2D
                    key={card.id}
                    card={card}
                    fourColor={fourColorDeck}
                    highlighted={table.street === 'showdown' && winningCardSet.has(card.id)}
                  />
                ))}
              </div>
              <div className="pk-hand-meta">
                <div className="pk-hand-meta__top">
                  <span>{me.name}</span>
                  {table.dealerSeat === 0 && <span className="pk-tag pk-tag--dealer">D</span>}
                  {table.smallBlindSeat === 0 && <span className="pk-tag pk-tag--blind">SB</span>}
                  {table.bigBlindSeat === 0 && <span className="pk-tag pk-tag--blind">BB</span>}
                  {isMyTurn && <span className="pk-tag pk-tag--turn">YOUR TURN</span>}
                </div>
                <div className="pk-hand-meta__chips-row">
                  <span className="pk-hand-meta__chips">${me.chips.toLocaleString()}</span>
                  {table.community.length > 0 && (
                    <span className="pk-inline-board" aria-label="Board summary">
                      <span className="pk-inline-board__st">{table.street}</span>
                      {table.community.map((c) => {
                        const red = fourColorDeck ? c.suit === 'H' : c.suit === 'H' || c.suit === 'D';
                        const blue = fourColorDeck && c.suit === 'D';
                        const green = fourColorDeck && c.suit === 'C';
                        return (
                          <span
                            key={c.id}
                            className={`pk-inline-board__card ${
                              red ? 'is-red' : blue ? 'is-blue' : green ? 'is-green' : ''
                            }`}
                          >
                            {formatRankShort(c.rank)}
                            {SUIT_SYMBOLS[c.suit]}
                          </span>
                        );
                      })}
                    </span>
                  )}
                </div>
                <div className="pk-hand-meta__rank">{me.folded ? 'Folded' : readout.label}</div>
                {!me.folded && (
                  <div className="pk-hand-meta__extras">
                    <div
                      className="pk-strength-bar"
                      aria-label={`Hand strength ${readout.strengthPct}%`}
                    >
                      <div
                        className="pk-strength-bar__fill"
                        style={{ width: `${readout.strengthPct}%` }}
                      />
                    </div>
                    {readout.draws.map((d) => (
                      <span key={d} className="pk-readout-pill pk-readout-pill--draw">
                        {d}
                      </span>
                    ))}
                    {readout.potOdds && (
                      <span
                        className="pk-readout-pill pk-readout-pill--odds"
                        title={`Call $${readout.potOdds.callAmount} into $${table.pot} pot`}
                      >
                        Odds {readout.potOdds.potOddsPct}% ({readout.potOdds.ratioLabel})
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>

            <div className="pk-actions">
              {table.street === 'showdown' ? (
                <div className="pk-action-row">
                  <button
                    type="button"
                    className="pk-act-btn pk-act-btn--raise"
                    onClick={handleDealNext}
                  >
                    {me.chips < table.bigBlind ? <RefreshCw size={15} /> : <RotateCw size={15} />}
                    <span>
                      {me.chips < table.bigBlind
                        ? `Rebuy $${(activeHighRoller ? 10000 : 2000).toLocaleString()} & Deal Next`
                        : 'Deal Next Hand (Space)'}
                    </span>
                  </button>
                </div>
              ) : table.isAllInRunout ? (
                <div className="pk-action-row">
                  <span className="pk-pill pk-pill--runout">
                    ALL-IN RUNOUT · Sweating{' '}
                    {table.street === 'preflop'
                      ? 'the Flop'
                      : table.street === 'flop'
                        ? 'the Turn'
                        : table.street === 'turn'
                          ? 'the River'
                          : 'Showdown'}
                    …
                  </span>
                </div>
              ) : table.actionSeat === 0 ? (
                <>
                  {legal.canRaise && (
                    <div className="pk-raise-bar">
                      {raisePresets.map((pr) => (
                        <button
                          key={pr.key}
                          type="button"
                          className={`pk-preset-chip ${raiseInput === pr.amount ? 'is-selected' : ''}`}
                          onClick={() => {
                            soundEngine.playSelect();
                            setRaiseInput(pr.amount);
                          }}
                          title={`Shortcut: ${pr.key}`}
                        >
                          <span className="pk-hotkey-mini">{pr.key}</span>
                          {pr.label}
                        </button>
                      ))}
                      <input
                        type="range"
                        className="pk-raise-slider"
                        min={legal.minRaiseTo}
                        max={legal.maxRaiseTo}
                        step={Math.max(5, table.smallBlind)}
                        value={raiseInput}
                        aria-label="Bet or Raise amount"
                        onChange={(e) => setRaiseInput(Number(e.target.value))}
                      />
                      <span className="pk-sizing-badge">{raiseSizingBadge}</span>
                    </div>
                  )}

                  <div className="pk-action-row">
                    {legal.canFold && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--fold"
                        onClick={() => handlePlayerAction('fold')}
                        title="Shortcut: F"
                      >
                        Fold <kbd className="pk-kbd">F</kbd>
                      </button>
                    )}
                    {legal.canCheck && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--check"
                        onClick={() => handlePlayerAction('check')}
                        title="Shortcut: C or Space"
                      >
                        Check <kbd className="pk-kbd">C</kbd>
                      </button>
                    )}
                    {legal.canCall && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--check"
                        onClick={() => handlePlayerAction('call')}
                        title="Shortcut: C or Space"
                      >
                        {legal.isAllInCall
                          ? `Call All-In ($${legal.callAmount.toLocaleString()})`
                          : `Call $${legal.callAmount.toLocaleString()}`}{' '}
                        <kbd className="pk-kbd">C</kbd>
                      </button>
                    )}
                    {legal.canRaise && (
                      <>
                        <button
                          type="button"
                          className="pk-act-btn pk-act-btn--raise"
                          onClick={() => handlePlayerAction('raise', raiseInput)}
                          title="Shortcut: R or Enter"
                        >
                          {table.currentBet === 0
                            ? `Bet $${raiseInput.toLocaleString()}`
                            : `Raise to $${raiseInput.toLocaleString()}`}{' '}
                          <kbd className="pk-kbd">R</kbd>
                        </button>
                        <button
                          type="button"
                          className="pk-act-btn pk-act-btn--allin"
                          onClick={() => handlePlayerAction('raise', legal.maxRaiseTo)}
                          title="Shortcut: A"
                        >
                          ALL-IN ${legal.maxRaiseTo.toLocaleString()} <kbd className="pk-kbd">A</kbd>
                        </button>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div className="pk-action-row">
                  <span className="pk-pill">
                    {table.actionSeat !== null
                      ? `${table.players[table.actionSeat].name} is thinking…`
                      : 'Dealing board…'}
                  </span>
                  {!isMultiplayer && me.folded && (
                    <button
                      type="button"
                      className="pk-act-btn pk-act-btn--fast"
                      onClick={handleFastForward}
                      title="Skip directly to Showdown (Shortcut: Space)"
                    >
                      <FastForward size={14} />
                      <span>Fast-Forward &gt;&gt;</span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Multiplayer Self Camera Bubble (Solo mode mounts its own inside PokerParlorMediaDock) */}
        {isMultiplayer &&
          mpRoom?.viewerGuestId &&
          voiceBridge.videoStreamsByGuestId[mpRoom.viewerGuestId] && (
            <div className="pk-self-cam-bubble">
              <Suspense fallback={null}>
                <AvatarVideoBubble
                  stream={voiceBridge.videoStreamsByGuestId[mpRoom.viewerGuestId]!}
                  name={playerName || 'You'}
                  isSelf
                  isSpeaking={voiceBridge.speakingGuestIds.has(mpRoom.viewerGuestId)}
                  position="bottom"
                />
              </Suspense>
            </div>
          )}

        {/* Toast for Invite Link Copied / Multiplayer Errors */}
        {(toastMsg || mp.error) && (
          <div
            className={`pk-invite-toast ${toastMsg?.isError || (!toastMsg && mp.error) ? 'is-error' : ''}`}
            role="status"
          >
            {toastMsg ? toastMsg.text : mp.error}
          </div>
        )}
      </div>

      {/* Interactive Parlor Whiteboard & Table Settings Modals */}
      <Suspense fallback={null}>
        {whiteboardOpen && (
          <WhiteboardOverlay
            open={whiteboardOpen}
            strokes={activeWbStrokes}
            localGuestId={mpRoom?.viewerGuestId ?? 'poker-local-player'}
            localName={playerName || 'You'}
            onStroke={handleWhiteboardStroke}
            onLiveStrokePreview={setLiveWbStroke}
            onClear={handleWhiteboardClear}
            onClose={() => setWhiteboardOpen(false)}
          />
        )}
        {settingsOpen && (
          <TableSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        )}
      </Suspense>
    </div>
  );
}
