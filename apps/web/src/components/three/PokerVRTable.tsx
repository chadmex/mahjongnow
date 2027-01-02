import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ClientRoomState, WhiteboardStroke } from '@mahjongnow/engine';
import {
  ArrowLeft,
  Bomb,
  BookOpen,
  Coins,
  Copy,
  Crosshair,
  FastForward,
  Film,
  GraduationCap,
  Hand,
  Maximize2,
  Megaphone,
  Minimize2,
  Minus,
  MoreVertical,
  Palette,
  Pencil,
  Plus,
  Receipt,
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
  startBombPotHand,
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
import { useFullscreen } from '../../lib/useFullscreen';
import { soundEngine } from '../../lib/sound';
import { startVerticalClipRecording, type ActiveClipRecorder } from '../../lib/clipRecorder';
import { createFullRingExtraAvatars, type FullRingExtraAvatars } from './fullRingAvatars';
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
import {
  PokerSettingsModal,
  POKER_FELT_THEMES,
  type CustomPokerGameConfig,
  type PokerFeltThemeId,
} from '../PokerSettingsModal';
import type { PokerLedgerPlayerRow } from '../PokerLedgerModal';
import { getPokerCoachAdvice } from '../../lib/pokerCoach';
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
const PokerLedgerModal = lazy(() =>
  import('../PokerLedgerModal').then((m) => ({ default: m.PokerLedgerModal })),
);

interface PokerVRTableProps {
  playerName: string;
  roomCode?: string | null;
  onEnterPokerRoom?: (code: string) => void;
  onUpdatePlayerName?: (name: string) => Promise<void> | void;
  onGoHome: () => void;
}

export function rotateSeatToRel(
  serverSeat: PokerSeatIndex,
  viewerSeat: PokerSeatIndex,
  seatCount = 4,
): PokerSeatIndex {
  const n = Math.max(2, seatCount);
  return ((((serverSeat - viewerSeat) % n) + n) % n) as PokerSeatIndex;
}

function relToServerSeat(
  relSeat: PokerSeatIndex,
  viewerSeat: PokerSeatIndex,
  seatCount = 4,
): PokerSeatIndex {
  const n = Math.max(2, seatCount);
  return ((relSeat + viewerSeat) % n) as PokerSeatIndex;
}

function rotatePokerTableForViewer(
  raw: PokerTableState,
  viewerSeat: PokerSeatIndex,
): PokerTableState {
  const n = raw.players.length;
  if (viewerSeat === 0 || n <= 0) return raw;
  const r = (s: PokerSeatIndex) => rotateSeatToRel(s, viewerSeat, n);
  const players: PokerPlayerState[] = Array.from({ length: n }, (_, rel) => {
    const src = raw.players[relToServerSeat(rel as PokerSeatIndex, viewerSeat, n)]!;
    return { ...src, seat: rel as PokerSeatIndex };
  });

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
const FELT_THEME_STORAGE_KEY = 'mahjongnow:poker:feltTheme';
const COACH_STORAGE_KEY = 'mahjongnow:poker:coachEnabled';

interface SeatOvalPose {
  betPos: [number, number];
  stackPos: [number, number];
  dealerPos: [number, number];
  cardPositions: [[number, number], [number, number]];
  cardRotY: number;
  stereoPan: number;
  chaosSide: ChaosSide;
}

/** Computes exact 3D oval coordinates for ANY seat index (0..7) on 4-Max, 6-Max, or 8-Max full-ring tables. */
function getSeatOvalPose(relSeat: PokerSeatIndex, seatCount: number): SeatOvalPose {
  const n = Math.max(2, seatCount);
  if (relSeat === 0) {
    return {
      betPos: [0, 1.98],
      stackPos: [-2.85, 2.95],
      dealerPos: [1.95, 2.55],
      cardPositions: [[-0.58, 2.68], [0.58, 2.68]],
      cardRotY: 0,
      stereoPan: 0,
      chaosSide: 'top',
    };
  }
  // Angle goes counter-clockwise around the oval from Seat 0 (bottom, PI/2) -> right (0) -> top (-PI/2) -> left (-PI)
  const angle = Math.PI * 0.5 - (relSeat / n) * Math.PI * 2;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  // Tangential vector for 2-card spread & dealer/stack offsets
  const tx = -sin;
  const tz = cos;
  const cardSpread = n >= 7 ? 0.34 : 0.44;
  const cardRx = 4.35;
  const cardRz = 2.75;
  const cx = cos * cardRx;
  const cz = sin * cardRz;
  const cardPositions: [[number, number], [number, number]] = [
    [cx - tx * cardSpread, cz - tz * cardSpread],
    [cx + tx * cardSpread, cz + tz * cardSpread],
  ];
  const betPos: [number, number] = [cos * 3.25, sin * 2.1];
  const stackPos: [number, number] = [cos * 4.5 + tx * 0.85, sin * 2.85 + tz * 0.65];
  const dealerPos: [number, number] = [cos * 3.6 - tx * 0.72, sin * 2.35 - tz * 0.55];
  const cardRotY = Math.atan2(-cx, -cz);
  const stereoPan = Math.max(-0.75, Math.min(0.75, cos * 0.68));
  const chaosSide: ChaosSide = cos > 0.35 ? 'right' : cos < -0.35 ? 'left' : 'top';
  return { betPos, stackPos, dealerPos, cardPositions, cardRotY, stereoPan, chaosSide };
}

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

/** Builds a crisp high-res striped clay-composite casino chip side-rim texture (multiplied with instanceColor). */
function createClayChipSideTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 64;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, w, h);

  // Molded top/bottom clay edge bevel shading
  ctx.fillStyle = '#929292';
  ctx.fillRect(0, 0, w, 7);
  ctx.fillRect(0, h - 7, w, 7);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.fillRect(0, 7, w, 3);

  // 6 crisp ivory casino edge-spots with fine dark pinstripes
  const spots = 6;
  const stride = w / spots;
  for (let i = 0; i < spots; i += 1) {
    const x = i * stride + stride * 0.24;
    const sw = stride * 0.28;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, 6, sw, h - 12);
    ctx.fillStyle = '#6f6f6f';
    ctx.fillRect(x - 3, 6, 3, h - 12);
    ctx.fillRect(x + sw, 6, 3, h - 12);
    ctx.fillStyle = '#c8c0ad';
    ctx.fillRect(x + sw * 0.42, 6, sw * 0.16, h - 12);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/** Builds a high-res molded clay-composite casino chip top inlay texture (multiplied with instanceColor). */
function createClayChipTopTexture(): THREE.CanvasTexture {
  const s = 256;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  const c = s / 2;

  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, s, s);

  // 6 radial edge stripes matching side spots
  ctx.save();
  ctx.translate(c, c);
  for (let i = 0; i < 6; i += 1) {
    ctx.rotate((Math.PI * 2) / 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-14, -c, 28, 36);
    ctx.fillStyle = '#c8c0ad';
    ctx.fillRect(-3, -c, 6, 36);
  }
  ctx.restore();

  // Molded recessed groove ring + subtle catch highlight
  ctx.strokeStyle = '#7e7e7e';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.71, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.67, 0, Math.PI * 2);
  ctx.stroke();

  // Crisp inner ivory medallion inlay
  ctx.fillStyle = '#f8f4ea';
  ctx.beginPath();
  ctx.arc(c, c, c * 0.57, 0, Math.PI * 2);
  ctx.fill();

  // Concentric scalloped accent ring inside inlay
  ctx.strokeStyle = '#b4a88e';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.46, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([6, 6]);
  ctx.strokeStyle = '#c9be9f';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(c, c, c * 0.37, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Inner emblem diamond crest
  ctx.fillStyle = '#cfc6b0';
  ctx.beginPath();
  ctx.moveTo(c, c - 20);
  ctx.lineTo(c + 16, c);
  ctx.lineTo(c, c + 20);
  ctx.lineTo(c - 16, c);
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 16;
  tex.needsUpdate = true;
  return tex;
}

/** Builds the casino-baize oval felt texture for the selected poker felt theme with gold betting oval & 5 community outlines. */
function createPokerEmeraldFeltTexture(
  quality: ResolvedGraphicsTier,
  themeId: PokerFeltThemeId = 'emerald',
): THREE.CanvasTexture {
  const theme = POKER_FELT_THEMES[themeId] ?? POKER_FELT_THEMES.emerald;
  const w = quality === 'high' ? 2048 : quality === 'balanced' ? 1024 : 512;
  const h = quality === 'high' ? 1360 : quality === 'balanced' ? 680 : 340;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.04, w * 0.5, h * 0.5, w * 0.58);
  grad.addColorStop(0, theme.centerHex);
  grad.addColorStop(0.54, theme.midHex);
  grad.addColorStop(1, theme.edgeHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine woven casino-baize twill texture
  if (quality !== 'potato') {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
    ctx.lineWidth = Math.max(1, w / 1024);
    const step = quality === 'high' ? 12 : 8;
    for (let i = -h; i < w + h; i += step) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
  }

  ctx.save();
  // Brushed gold-foil double casino oval betting line
  ctx.strokeStyle = 'rgba(232, 194, 114, 0.52)';
  ctx.lineWidth = Math.max(2, w / 300);
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, w * 0.37, h * 0.345, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(232, 194, 114, 0.22)';
  ctx.lineWidth = Math.max(1.2, w / 540);
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, w * 0.357, h * 0.327, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Exact world-aligned 5-card community slot outlines (felt spans x in [-5.7,5.7], z in [-3.85,3.85])
  const worldToCanvasX = (wx: number) => ((wx + 5.7) / 11.4) * w;
  const worldToCanvasY = (wz: number) => ((wz + 3.85) / 7.7) * h;
  const slotW = (0.98 / 11.4) * w;
  const slotH = (1.36 / 7.7) * h;
  const slotCenterY = worldToCanvasY(-0.15);

  ctx.strokeStyle = 'rgba(232, 196, 118, 0.40)';
  ctx.fillStyle = 'rgba(7, 26, 18, 0.22)';
  ctx.lineWidth = Math.max(1.6, w / 480);
  for (let i = 0; i < 5; i += 1) {
    const cx = worldToCanvasX((i - 2) * 1.06);
    const rx = cx - slotW * 0.5;
    const ry = slotCenterY - slotH * 0.5;
    ctx.beginPath();
    ctx.roundRect(rx, ry, slotW, slotH, Math.max(5, w / 160));
    ctx.fill();
    ctx.stroke();
  }

  // Subtle gold inner pot circle right below community cards at (0, 1.02)
  const potCx = worldToCanvasX(CENTER_POT_POS[0]);
  const potCy = worldToCanvasY(CENTER_POT_POS[1]);
  const potRx = (0.96 / 11.4) * w;
  const potRy = (0.46 / 7.7) * h;
  ctx.strokeStyle = 'rgba(232, 196, 118, 0.38)';
  ctx.lineWidth = Math.max(1.6, w / 480);
  ctx.beginPath();
  ctx.ellipse(potCx, potCy, potRx, potRy, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle Kowloon parlor felt typography above & below active area
  ctx.fillStyle = 'rgba(238, 206, 138, 0.28)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(w * 0.024)}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillText('KOWLOON PARLOR · NO-LIMIT HOLD’EM', w * 0.5, h * 0.24);
  ctx.font = `700 ${Math.round(w * 0.019)}px "Noto Serif TC", Georgia, serif`;
  ctx.fillText('九龍雀館 · 德州撲克', w * 0.5, h * 0.77);
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = quality === 'high' ? 16 : quality === 'balanced' ? 8 : 4;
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
  onUpdatePlayerName,
  onGoHome,
}: PokerVRTableProps) {
  const { prefs, updatePrefs } = useTheme();
  const { isFullscreen, toggleFullscreen } = useFullscreen();
  const isMultiplayer = Boolean(roomCode);
  const [highRoller, setHighRoller] = useState(false);
  const [feltTheme, setFeltTheme] = useState<PokerFeltThemeId>(() => {
    try {
      const raw = window.localStorage.getItem(FELT_THEME_STORAGE_KEY) as PokerFeltThemeId | null;
      return raw && raw in POKER_FELT_THEMES ? raw : 'emerald';
    } catch {
      return 'emerald';
    }
  });
  const [showPotOdds, setShowPotOdds] = useState(true);
  const [coachEnabled, setCoachEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COACH_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [bluffBanner, setBluffBanner] = useState<string | null>(null);
  const bluffBannerRef = useRef<string | null>(null);
  bluffBannerRef.current = bluffBanner;
  const [runItTwice, setRunItTwice] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pk_run_it_twice') !== '0';
    } catch {
      return true;
    }
  });
  const runItTwiceRef = useRef(runItTwice);
  runItTwiceRef.current = runItTwice;
  const [clippingSec, setClippingSec] = useState<number | null>(null);
  const clipRecorderRef = useRef<ActiveClipRecorder | null>(null);
  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const extraAvatarsRef = useRef<FullRingExtraAvatars | null>(null);
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [vrDockCollapsed, setVrDockCollapsed] = useState(false);
  const [turboPace, setTurboPace] = useState(true);
  const turboPaceRef = useRef(true);
  turboPaceRef.current = turboPace;
  const [autoDealPaused, setAutoDealPaused] = useState(false);
  const [autoDealSec, setAutoDealSec] = useState<number | null>(null);
  const [winStreak, setWinStreak] = useState(0);
  const [dopamineFlash, setDopamineFlash] = useState<'gold' | 'crimson' | null>(null);
  const [winPopup, setWinPopup] = useState<{ id: number; text: string; sub: string } | null>(null);
  const [isFreeWalking, setIsFreeWalking] = useState(false);
  const isFreeWalkingRef = useRef(false);
  isFreeWalkingRef.current = isFreeWalking;
  const roamRef = useRef({
    x: 0,
    y: 0.22,
    z: 10.6,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: -0.14,
    crouchBlend: 0,
    lastStompAt: 0,
    lastStepAt: 0,
    lastPromptAt: 0,
    onRoof: false,
    freefalling: false,
    coyoteTimer: 0,
    jumpBuffer: 0,
    landDip: 0,
    landDipVel: 0,
    strafeRoll: 0,
    climbingDir: 0 as -1 | 0 | 1,
  });
  const roamKeysRef = useRef<Set<string>>(new Set());
  const [roamPrompt, setRoamPrompt] = useState<{ label: string; kind: 'whiteboard' | 'table' | 'window' | 'opponent' | 'ladder' | 'roof_down' } | null>(null);
  const roamPromptRef = useRef<typeof roamPrompt>(null);
  roamPromptRef.current = roamPrompt;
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
      startingChips: 1000,
      smallBlind: 10,
      bigBlind: 20,
      seatCount: 8,
    }),
  );
  const [topDownFocus, setTopDownFocus] = useState(false);
  const [raiseInput, setRaiseInput] = useState(40);
  const [showActionFeed, setShowActionFeed] = useState(false);
  const [mobileFunOpen, setMobileFunOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const [whiteboardOpen, setWhiteboardOpen] = useState(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (mobileMenuRef.current && !mobileMenuRef.current.contains(ev.target as Node)) {
        setMobileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [mobileMenuOpen]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [soloWbStrokes, setSoloWbStrokes] = useState<WhiteboardStroke[]>([]);
  const [liveWbStroke, setLiveWbStroke] = useState<WhiteboardStroke | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(playerName || 'You');
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [soloChat, setSoloChat] = useState<Array<{ id: number; senderName: string; isBot: boolean; text: string }>>([]);
  const [unreadChat, setUnreadChat] = useState(0);
  const [turnSecLeft, setTurnSecLeft] = useState(20);
  const turnAutoActedRef = useRef<string>('');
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
  const viewerGuestIdRef = useRef<string>('');

  const handleIncomingChaos = useCallback((ev: PokerChaosEvent) => {
    // Skip re-playing our own echoed chaos event (already played locally on click)
    if (ev.fromGuestId && viewerGuestIdRef.current && ev.fromGuestId === viewerGuestIdRef.current) {
      return;
    }
    const vSeat = viewerSeatRef.current;
    const seatCount = tableRef.current.players.length;
    const fromRel = ev.fromSeat !== null ? rotateSeatToRel(ev.fromSeat, vSeat, seatCount) : null;
    const targetRel = ev.targetSeat !== null ? rotateSeatToRel(ev.targetSeat, vSeat, seatCount) : null;
    const fromSide: ChaosSide | 'bottom' =
      fromRel === 0 || fromRel === null ? 'bottom' : getSeatOvalPose(fromRel, seatCount).chaosSide;
    const targetSide: ChaosSide | 'bottom' =
      targetRel === 0 || targetRel === null ? 'bottom' : getSeatOvalPose(targetRel, seatCount).chaosSide;

    if (ev.kind === 'table_slam') {
      soundEngine.playTableSlam();
      chaosSystemRef.current?.triggerTableSlam();
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.25, 0), 0xf6c96e, 20, 'slam');
    } else if (ev.kind === 'throw_out_window' && targetSide !== 'bottom') {
      soundEngine.playYeet();
      chaosSystemRef.current?.triggerWindowYeet(targetSide, (wx, wy, wz) => {
        parlorWorldRef.current?.shatterWindowAt(wx, wy, wz);
        soundEngine.playWindowShatterYeet();
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(wx, wy, wz), 0xbae6fd, 32, 'call');
      });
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
  viewerGuestIdRef.current = mpRoom?.viewerGuestId ?? '';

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
      handStartChipsRef.current = table.players[0]!.chips + table.players[0]!.totalCommitted;
    } else if (table.street === 'showdown' && settledHandKeyRef.current !== handKey) {
      settledHandKeyRef.current = handKey;
      const delta = table.players[0]!.chips - handStartChipsRef.current;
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
      if (cur.players[0]!.name === clean) return cur;
      const players = cur.players.map((p, i) => (i === 0 ? { ...p, name: clean } : p)) as typeof cur.players;
      return { ...cur, players };
    });
  }, [playerName]);

  const chaosSystemRef = useRef<VrChaosSystem | null>(null);
  const burstSystemRef = useRef<GameplayBurstSystem | null>(null);
  const shadowDirtyUntilRef = useRef<number>(performance.now() + 900);
  const syncSceneCardsRef = useRef<((st: PokerTableState) => void) | null>(null);
  const flickChipRef = useRef<((targetSeat: PokerSeatIndex) => void) | null>(null);
  const bluffDanceUntilRef = useRef<number>(0);
  const feltMatRef = useRef<THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | null>(null);
  const activeTierRef = useRef<ResolvedGraphicsTier>('balanced');
  const lastEventIdRef = useRef<number>(0);

  // PokerNow-style Room Ledger tracking (persisted per roomCode or solo session)
  const ledgerStorageKey = `mahjongnow:poker:ledger:${roomCode || 'solo'}`;
  const [ledgerMap, setLedgerMap] = useState<Record<string, { buyIn: number; currentStack: number; handsWon: number; lastChips: number }>>(() => {
    try {
      const raw = window.localStorage.getItem(ledgerStorageKey);
      if (raw) return JSON.parse(raw) as Record<string, { buyIn: number; currentStack: number; handsWon: number; lastChips: number }>;
    } catch {
      // ignore parse errors
    }
    return {};
  });
  const ledgerSettledHandRef = useRef<string>('');

  useEffect(() => {
    setLedgerMap((prev) => {
      const next = { ...prev };
      const handKey = `${table.handNumber}:${table.smallBlind}:${table.players.length}`;
      const isShowdownNow = table.street === 'showdown' && ledgerSettledHandRef.current !== handKey;
      if (isShowdownNow) ledgerSettledHandRef.current = handKey;
      const winSeats = new Set(table.winners.map((w) => w.seat));

      let changed = false;
      for (const p of table.players) {
        const liveTotal = p.chips + p.totalCommitted;
        const existing = next[p.name];
        if (!existing) {
          next[p.name] = {
            buyIn: table.startingChips,
            currentStack: liveTotal,
            handsWon: isShowdownNow && winSeats.has(p.seat) ? 1 : 0,
            lastChips: liveTotal,
          };
          changed = true;
        } else {
          let buyIn = existing.buyIn;
          // Detect clean rebuy between hands when a busted player reloads to startingChips
          if (table.street === 'preflop' && table.lastEvent.kind === 'deal' && existing.lastChips < table.bigBlind && liveTotal >= table.startingChips) {
            buyIn += table.startingChips;
          }
          const wonInc = isShowdownNow && winSeats.has(p.seat) ? 1 : 0;
          if (buyIn !== existing.buyIn || liveTotal !== existing.currentStack || wonInc > 0) {
            next[p.name] = {
              buyIn,
              currentStack: liveTotal,
              handsWon: existing.handsWon + wonInc,
              lastChips: liveTotal,
            };
            changed = true;
          }
        }
      }
      if (changed) {
        try {
          window.localStorage.setItem(ledgerStorageKey, JSON.stringify(next));
        } catch {
          // ignore quota
        }
        return next;
      }
      return prev;
    });
  }, [table, ledgerStorageKey]);

  const ledgerRows = useMemo<PokerLedgerPlayerRow[]>(() => {
    return Object.entries(ledgerMap).map(([name, rec]) => ({
      name,
      buyIn: rec.buyIn,
      currentStack: rec.currentStack,
      net: rec.currentStack - rec.buyIn,
      handsWon: rec.handsWon,
    }));
  }, [ledgerMap]);

  const me = table.players[0]!;
  const legal = useMemo(() => getLegalPokerActions(table, 0), [table]);
  const readout = useMemo(() => describeLivePlayerReadout(table, 0), [table]);
  const coachAdvice = useMemo(
    () => (coachEnabled ? getPokerCoachAdvice(table, legal) : null),
    [coachEnabled, table, legal],
  );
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

  // Dramatic street-by-street All-In Runout cadence (Turbo: 580ms, Chill: 1050ms)
  useEffect(() => {
    if (isMultiplayer || !table.isAllInRunout || table.street === 'showdown') return undefined;
    const runoutMs = turboPaceRef.current ? 580 : 1050;
    const timer = window.setTimeout(() => {
      setSoloTable((cur) => advancePokerRunoutStreet(cur, { runItTwice: runItTwiceRef.current }));
    }, runoutMs);
    return () => window.clearTimeout(timer);
  }, [isMultiplayer, table.isAllInRunout, table.street, table.handNumber, turboPace]);

  // Bot turn scheduler (Turbo: 240–420ms snappy Gen-Z pace; 130ms when folded!)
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
    const playerFolded = table.players[0]!.folded;
    const fast = turboPaceRef.current;
    const delay = playerFolded
      ? fast ? 130 : 210
      : fast
        ? 240 + Math.floor(Math.random() * 180)
        : 620 + Math.floor(Math.random() * 440);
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
  }, [isMultiplayer, table.street, table.isAllInRunout, table.actionSeat, table.lastEvent.id, table.players, turboPace]);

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
    const seatCount = table.players.length;
    const pan = ev.seat !== null ? getSeatOvalPose(ev.seat, seatCount).stereoPan : 0;

    if (ev.kind === 'deal') {
      const activeSeats = table.players.filter((p) => !p.folded).map((p) => p.seat);
      activeSeats.slice(0, 8).forEach((s, idx) => {
        window.setTimeout(() => soundEngine.playCardDeal(getSeatOvalPose(s, seatCount).stereoPan), idx * 55);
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
      setDopamineFlash('crimson');
      window.setTimeout(() => setDopamineFlash((cur) => (cur === 'crimson' ? null : cur)), 520);
      if (ev.seat !== null && ev.seat > 0) {
        const allInQuips = ['ALL-IN!! HUAT AH!!', 'PUSH EVERYTHING!!', 'SHOW ME THE MONEY!!', 'NO FEAR LAH!!'];
        const q = allInQuips[Math.floor(Math.random() * allInQuips.length)]!;
        chaosSystemRef.current?.triggerRant(getSeatOvalPose(ev.seat, seatCount).chaosSide, q);
      }
    } else if (ev.kind === 'bet') {
      const amt = ev.amount ?? table.bigBlind;
      const chipCount = amt >= table.bigBlind * 4 ? 4 : amt >= table.bigBlind * 2 ? 3 : 2;
      soundEngine.playChipClink(chipCount, pan);
      if (ev.seat !== null) {
        const [bx, bz] = getSeatOvalPose(ev.seat, seatCount).betPos;
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(bx, 0.22, bz), 0xe8be6a, 10, 'slam');
      }
    } else if (ev.kind === 'check') {
      soundEngine.playCheckTap(pan);
    } else if (ev.kind === 'fold') {
      soundEngine.playCardFold(pan);
    } else if (ev.kind === 'showdown') {
      const myWin = table.winners.find((w) => w.seat === 0);
      const playerWon = Boolean(myWin);
      const contenders = table.players.filter((p) => !p.folded).length;
      if (contenders > 1) {
        soundEngine.playCardFlip(0);
      }
      if (playerWon) {
        setWinStreak((s) => {
          const nextS = s + 1;
          const hypeSubs = [
            nextS >= 3 ? `👑 ${nextS}× UNSTOPPABLE!` : nextS === 2 ? '🔥 BACK-TO-BACK!' : '💰 COOKED EM!',
            '🧧 HUAT AH!!',
            '⚡ PURE DOPAMINE!',
          ];
          const popId = Date.now();
          setWinPopup({
            id: popId,
            text: `+$${(myWin?.amount ?? 0).toLocaleString()}`,
            sub: myWin?.handLabel ? `${myWin.handLabel} · ${hypeSubs[0]!}` : hypeSubs[0]!,
          });
          window.setTimeout(() => setWinPopup((cur) => (cur?.id === popId ? null : cur)), 2100);
          return nextS;
        });
        setDopamineFlash('gold');
        window.setTimeout(() => setDopamineFlash((cur) => (cur === 'gold' ? null : cur)), 620);
        window.setTimeout(() => soundEngine.playPotSweep(), contenders > 1 ? 140 : 20);
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.5, 0.6), 0xffd566, 52, 'call');
        chaosSystemRef.current?.triggerVictoryConfetti('bottom');
        const loser = table.players.find(
          (p) => p.seat > 0 && !p.folded && !table.winners.some((w) => w.seat === p.seat),
        );
        if (loser) {
          chaosSystemRef.current?.triggerChairSpin(getSeatOvalPose(loser.seat, seatCount).chaosSide);
        }
      } else {
        setWinStreak(0);
        const winSeat = table.winners[0]?.seat ?? 1;
        window.setTimeout(
          () => soundEngine.playChipClink(4, getSeatOvalPose(winSeat, seatCount).stereoPan),
          contenders > 1 ? 160 : 20,
        );
        if (winSeat > 0) {
          chaosSystemRef.current?.triggerVictoryConfetti(getSeatOvalPose(winSeat, seatCount).chaosSide);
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
      if (tableRef.current.players[0]!.chips < tableRef.current.bigBlind) {
        void mp.sendRebuy();
      } else {
        void mp.sendNextHand();
      }
      return;
    }
    const rebuyAmt = tableRef.current.startingChips || (highRollerRef.current ? 10000 : 1000);
    setSoloTable((cur) =>
      startNextPokerHand(cur, Math.random, {
        autoRebuyBots: true,
        rebuyPlayerTo: cur.players[0]!.chips < cur.bigBlind ? rebuyAmt : undefined,
      }),
    );
  }, [isMultiplayer, mp]);

  // Zero-dead-air Gen-Z Auto-Deal 3s countdown after Showdown in Solo Poker (pausable anytime!)
  useEffect(() => {
    if (isMultiplayer || table.street !== 'showdown' || autoDealPaused || me.chips < table.bigBlind) {
      setAutoDealSec(null);
      return undefined;
    }
    let remaining = 3;
    setAutoDealSec(remaining);
    const interval = window.setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        window.clearInterval(interval);
        setAutoDealSec(null);
        handleDealNext();
      } else {
        setAutoDealSec(remaining);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [isMultiplayer, table.street, table.handNumber, autoDealPaused, me.chips, table.bigBlind, handleDealNext]);

  const handleFastForward = useCallback(() => {
    if (isMultiplayer) return;
    soundEngine.playCardDeal(0);
    setSoloTable((cur) => {
      let next = cur;
      let guard = 0;
      while (next.street !== 'showdown' && guard < 80) {
        guard += 1;
        if (next.isAllInRunout) {
          next = advancePokerRunoutStreet(next, { runItTwice: runItTwiceRef.current });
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

      if (isFreeWalkingRef.current) {
        if (e.key === 'Escape' || e.key === 'f' || e.key === 'F') {
          e.preventDefault();
          roamKeysRef.current.clear();
          setIsFreeWalking(false);
          setRoamPrompt(null);
          soundEngine.playSelect();
          return;
        }
        if (e.code === 'KeyE' && !e.repeat) {
          e.preventDefault();
          handleRoamInteractRef.current();
          return;
        }
        if (
          e.code === 'KeyW' ||
          e.code === 'KeyA' ||
          e.code === 'KeyS' ||
          e.code === 'KeyD' ||
          e.code === 'KeyC' ||
          e.code === 'ShiftLeft' ||
          e.code === 'ShiftRight' ||
          e.code === 'ControlLeft' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown' ||
          e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight' ||
          e.code === 'Space'
        ) {
          if (e.code === 'Space') e.preventDefault();
          roamKeysRef.current.add(e.code);
          return;
        }
      }

      // [K] Key: Make a REAL seated opponent walk to the ladder, climb to the roof, and skydive past the window!
      if ((e.key === 'k' || e.key === 'K') && !e.repeat) {
        e.preventDefault();
        const sides: ChaosSide[] = ['top', 'left', 'right'];
        const pickSide = sides[Math.floor(Math.random() * sides.length)]!;
        chaosSystemRef.current?.triggerAvatarRoofJump(pickSide);
        chaosSystemRef.current?.triggerRant(pickSide, 'AIGHT IMMA CLIMB TO THE ROOF!! 🪜🪂');
        soundEngine.playYeet();
        showToast('🪜 Opponent climbing to the roof to skydive past the window!');
        return;
      }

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

      const sfxMap: Record<string, 'huat' | 'allin' | 'scammer' | 'vine_boom' | 'airhorn' | 'emotional_damage'> = {
        F1: 'huat',
        F2: 'allin',
        F3: 'scammer',
        F4: 'vine_boom',
        F5: 'airhorn',
        F6: 'emotional_damage',
      };
      const sfxId = sfxMap[e.key];
      if (sfxId) {
        e.preventDefault();
        handleSoundboardRef.current?.(sfxId);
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
        if (cur.players[0]!.folded) {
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
    const onKeyUp = (e: KeyboardEvent) => {
      roamKeysRef.current.delete(e.code);
    };
    const onBlur = () => {
      roamKeysRef.current.clear();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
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
      const msg = err instanceof Error ? err.message : '';
      const isOfflineBackend =
        msg.includes('BACKEND_UNAVAILABLE') ||
        msg.toLowerCase().includes('failed to fetch') ||
        msg.includes('Unexpected server response');
      if (isOfflineBackend) {
        showToast('Poker rooms could not connect. Please try again in a moment.', true);
      } else {
        showToast(msg || 'Unable to create poker room.', true);
      }
    } finally {
      setInviteBusy(false);
    }
  }, [inviteBusy, onEnterPokerRoom, playerName, showToast]);

  const allChatMessages = isMultiplayer ? mp.chatMessages : soloChat;
  const prevChatCountRef = useRef(0);
  useEffect(() => {
    if (allChatMessages.length > prevChatCountRef.current && !chatOpen) {
      setUnreadChat((u) => Math.min(99, u + (allChatMessages.length - prevChatCountRef.current)));
    }
    prevChatCountRef.current = allChatMessages.length;
  }, [allChatMessages.length, chatOpen]);

  const handleSaveName = useCallback(async () => {
    const clean = nameDraft.trim().slice(0, 20);
    setEditingName(false);
    if (!clean) return;
    soundEngine.playSelect();
    setSoloTable((prev) => ({
      ...prev,
      players: prev.players.map((pl, idx) => (idx === 0 ? { ...pl, name: clean } : pl)),
    }));
    try {
      await onUpdatePlayerName?.(clean);
      showToast(`Name updated to ${clean}`);
    } catch {
      showToast(`Name updated to ${clean}`);
    }
  }, [nameDraft, onUpdatePlayerName, showToast]);

  const handleSendPokerChat = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const text = chatInput.trim().slice(0, 200);
      if (!text) return;
      setChatInput('');
      soundEngine.playSelect();
      if (isMultiplayer) {
        mp.sendChat(text);
      } else {
        setSoloChat((prev) => [
          ...prev.slice(-49),
          { id: Date.now(), senderName: playerName || 'You', isBot: false, text },
        ]);
      }
    },
    [chatInput, isMultiplayer, mp, playerName],
  );

  const handlePlayerActionRef = useRef(handlePlayerAction);
  handlePlayerActionRef.current = handlePlayerAction;

  // Server-authoritative 20-second Poker action shot-clock countdown + safe auto-Check/Fold on timeout!
  const mpTurnDeadlineAt = isMultiplayer ? (mpRoom?.turnDeadlineAt ?? null) : null;
  const mpTurnDurationMs = isMultiplayer ? (mpRoom?.turnDurationMs ?? 20_000) : 20_000;

  useEffect(() => {
    const durationSec = Math.max(1, Math.round(mpTurnDurationMs / 1000));
    if (table.street === 'showdown' || table.isAllInRunout || table.actionSeat === null) {
      setTurnSecLeft(durationSec);
      return;
    }
    const actingSeat = table.actionSeat;
    const turnKey = `${table.handNumber}-${table.street}-${actingSeat}-${mpTurnDeadlineAt ?? 'local'}`;
    const deadlineAt = mpTurnDeadlineAt ?? Date.now() + 20_000;

    const updateRemaining = () => {
      const rem = Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      setTurnSecLeft(rem);
      // In solo mode, client auto-acts at 0s; in multiplayer, the server enforces timeout authoritatively!
      if (!isMultiplayer && rem === 0 && actingSeat === 0 && turnAutoActedRef.current !== turnKey) {
        turnAutoActedRef.current = turnKey;
        const meNow = tableRef.current.players[0];
        if (meNow && !meNow.folded && !meNow.allIn) {
          const legalNow = getLegalPokerActions(tableRef.current, 0);
          handlePlayerActionRef.current(legalNow.canCheck ? 'check' : 'fold');
        }
      }
    };

    updateRemaining();
    const timer = window.setInterval(updateRemaining, 200);
    return () => window.clearInterval(timer);
  }, [
    table.handNumber,
    table.street,
    table.actionSeat,
    table.isAllInRunout,
    isMultiplayer,
    mpTurnDeadlineAt,
    mpTurnDurationMs,
  ]);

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

  const handleChangeFeltTheme = useCallback((theme: PokerFeltThemeId) => {
    setFeltTheme(theme);
    try {
      window.localStorage.setItem(FELT_THEME_STORAGE_KEY, theme);
    } catch {
      // ignore
    }
  }, []);

  const handleToggleCoach = useCallback(() => {
    setCoachEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COACH_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleApplyCustomGame = useCallback(
    (cfg: CustomPokerGameConfig) => {
      if (isMultiplayer) {
        void mp.sendUpdateConfig(cfg);
        showToast(`Synced Room Rules: ${cfg.seatCount}-Max · $${cfg.startingChips.toLocaleString()} · $${cfg.smallBlind}/${cfg.bigBlind}`);
        return;
      }
      const nextTable = createInitialPokerTable({
        playerName: playerName || 'You',
        startingChips: cfg.startingChips,
        smallBlind: cfg.smallBlind,
        bigBlind: cfg.bigBlind,
        seatCount: cfg.seatCount,
      });
      setHighRoller(cfg.bigBlind >= 100);
      setSoloTable(nextTable);
      setSessionPnL(0);
      setHandsWon(0);
      // Reset ledger for fresh custom table
      const freshLedger: Record<string, { buyIn: number; currentStack: number; handsWon: number; lastChips: number }> = {};
      for (const p of nextTable.players) {
        const tot = p.chips + p.totalCommitted;
        freshLedger[p.name] = { buyIn: cfg.startingChips, currentStack: tot, handsWon: 0, lastChips: tot };
      }
      setLedgerMap(freshLedger);
      try {
        window.localStorage.setItem(ledgerStorageKey, JSON.stringify(freshLedger));
      } catch {
        // ignore
      }
      showToast(`Started ${cfg.seatCount}-Max Table · $${cfg.startingChips.toLocaleString()} Stack · $${cfg.smallBlind}/${cfg.bigBlind}`);
    },
    [isMultiplayer, mp, playerName, ledgerStorageKey, showToast],
  );

  const handleResetLedger = useCallback(() => {
    const fresh: Record<string, { buyIn: number; currentStack: number; handsWon: number; lastChips: number }> = {};
    for (const p of tableRef.current.players) {
      const tot = p.chips + p.totalCommitted;
      fresh[p.name] = { buyIn: tot, currentStack: tot, handsWon: 0, lastChips: tot };
    }
    setLedgerMap(fresh);
    try {
      window.localStorage.setItem(ledgerStorageKey, JSON.stringify(fresh));
    } catch {
      // ignore
    }
    showToast('Room ledger reset to current stacks!');
  }, [ledgerStorageKey, showToast]);

  const pickActiveOpponentSeat = useCallback((): PokerSeatIndex => {
    const opps = tableRef.current.players.filter((p) => p.seat > 0 && !p.folded);
    if (opps.length > 0) {
      return opps[Math.floor(Math.random() * opps.length)]!.seat;
    }
    return (tableRef.current.players[1]?.seat ?? 1) as PokerSeatIndex;
  }, []);

  const handleSlapOpponent = useCallback(
    (seat: PokerSeatIndex) => {
      const n = tableRef.current.players.length;
      const side = getSeatOvalPose(seat, n).chaosSide;
      soundEngine.playSlap();
      chaosSystemRef.current?.launchSlap('bottom', side, () => {
        soundEngine.playBonk();
      });
      if (isMultiplayer) {
        mp.sendChaosEvent({ kind: 'slap', targetSeat: relToServerSeat(seat, viewerSeatRef.current, n) });
      }
    },
    [isMultiplayer, mp],
  );

  const handlePunchOpponent = useCallback(
    (seat?: PokerSeatIndex) => {
      const n = tableRef.current.players.length;
      const targetSeat = seat ?? pickActiveOpponentSeat();
      const side = getSeatOvalPose(targetSeat, n).chaosSide;
      soundEngine.playYeet();
      chaosSystemRef.current?.launchBoxingPunch('bottom', side, () => {
        soundEngine.playTableSlam();
      });
      if (isMultiplayer) {
        mp.sendChaosEvent({ kind: 'slap', targetSeat: relToServerSeat(targetSeat, viewerSeatRef.current, n) });
      }
    },
    [isMultiplayer, mp, pickActiveOpponentSeat],
  );

  const handleThrowOutWindow = useCallback(
    (seat?: PokerSeatIndex) => {
      const n = tableRef.current.players.length;
      const targetSeat = seat ?? pickActiveOpponentSeat();
      const side = getSeatOvalPose(targetSeat, n).chaosSide;
      const targetName = tableRef.current.players[targetSeat]?.name ?? 'Opponent';
      soundEngine.playYeet();
      chaosSystemRef.current?.triggerWindowYeet(side, (wx, wy, wz) => {
        parlorWorldRef.current?.shatterWindowAt(wx, wy, wz);
        soundEngine.playWindowShatterYeet();
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(wx, wy, wz), 0xbae6fd, 32, 'call');
      });
      showToast(`🪟 YEETED ${targetName} OUT THE 48TH-FLOOR WINDOW!!`);
      if (isMultiplayer) {
        mp.sendChaosEvent({
          kind: 'throw_out_window',
          targetSeat: relToServerSeat(targetSeat, viewerSeatRef.current, n),
        });
      }
    },
    [isMultiplayer, mp, pickActiveOpponentSeat, showToast],
  );

  const handleThrowProp = useCallback(
    (kind: 'cash' | 'slipper' | 'pie' | 'chicken') => {
      const n = tableRef.current.players.length;
      const targetSeat = pickActiveOpponentSeat();
      const side = getSeatOvalPose(targetSeat, n).chaosSide;
      soundEngine.playYeet();
      chaosSystemRef.current?.launchProp(kind, 'bottom', side, null, () => {
        soundEngine.playBonk();
      });
      if (isMultiplayer && (kind === 'cash' || kind === 'slipper' || kind === 'pie')) {
        mp.sendChaosEvent({
          kind,
          targetSeat: relToServerSeat(targetSeat, viewerSeatRef.current, n),
        });
      }
    },
    [isMultiplayer, mp, pickActiveOpponentSeat],
  );

  const handleTableSlam = useCallback(() => {
    soundEngine.playTableSlam();
    chaosSystemRef.current?.triggerTableSlam();
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.25, 0), 0xf6c96e, 20, 'slam');
    if (isMultiplayer) {
      mp.sendChaosEvent({ kind: 'table_slam', targetSeat: null });
    }
  }, [isMultiplayer, mp]);

  const handleTableFlip = useCallback(() => {
    soundEngine.playTableSlam();
    chaosSystemRef.current?.triggerTableFlip(false);
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.45, 0), 0xff8c42, 36, 'call');
    if (isMultiplayer) {
      mp.sendChaosEvent({ kind: 'table_slam', targetSeat: null });
    }
  }, [isMultiplayer, mp]);

  const handleChairSpin = useCallback(() => {
    const n = tableRef.current.players.length;
    const targetSeat = pickActiveOpponentSeat();
    const side = getSeatOvalPose(targetSeat, n).chaosSide;
    soundEngine.playSelect();
    chaosSystemRef.current?.triggerChairSpin(side);
  }, [pickActiveOpponentSeat]);

  const handleTauntOpponent = useCallback(() => {
    const n = tableRef.current.players.length;
    const targetSeat = pickActiveOpponentSeat();
    const side = getSeatOvalPose(targetSeat, n).chaosSide;
    const quips = ['STOP BLUFFING!!', 'RIGGED DECK!!', 'CALL ME LAH!!', 'WAH SO LUCKY!!', 'PAY UP!!'];
    const text = quips[Math.floor(Math.random() * quips.length)]!;
    soundEngine.playSlap();
    chaosSystemRef.current?.triggerRudeFinger(side);
    chaosSystemRef.current?.triggerRant(side, text);
  }, [pickActiveOpponentSeat]);

  const handleShuffleChips = useCallback(() => {
    soundEngine.playChipClink(5, -0.35);
    window.setTimeout(() => soundEngine.playChipClink(4, -0.25), 110);
    window.setTimeout(() => soundEngine.playChipClink(3, -0.3), 220);
    const [sx, sz] = getSeatOvalPose(0, tableRef.current.players.length).stackPos;
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(sx, 0.35, sz), 0xf6c96e, 18, 'bonus');
    shadowDirtyUntilRef.current = performance.now() + 600;
  }, []);

  const handleFlickChip = useCallback(() => {
    const targetSeat = pickActiveOpponentSeat();
    const targetName = tableRef.current.players[targetSeat]?.name ?? 'opponent';
    soundEngine.playChipShove(0);
    flickChipRef.current?.(targetSeat);
    shadowDirtyUntilRef.current = performance.now() + 750;
    showToast(`🪙 Flicked a chip at ${targetName}!`);
  }, [pickActiveOpponentSeat, showToast]);

  const handleBluffDance = useCallback(() => {
    const memes = [
      '🕺 HITTING THE GRIDDY MID-BLUFF',
      '🧢 DEFINITELY NOT BLUFFING (TRUST)',
      '💀 CALL ME IF YOU DARE BRO',
      '🔥 100% NUTS NO CAP',
      '😎 STONE COLD POKER FACE',
    ];
    const banner = memes[Math.floor(Math.random() * memes.length)]!;
    setBluffBanner(banner);
    window.setTimeout(() => setBluffBanner((cur) => (cur === banner ? null : cur)), 2300);
    bluffDanceUntilRef.current = performance.now() + 2200;
    soundEngine.playPotSweep();
    chaosSystemRef.current?.triggerVictoryConfetti('bottom');
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.65, 1.3), 0xffd86b, 38, 'call');
    const targetSeat = pickActiveOpponentSeat();
    const side = getSeatOvalPose(targetSeat, tableRef.current.players.length).chaosSide;
    chaosSystemRef.current?.triggerRant(side, 'OI STOP DANCING!!');
  }, [pickActiveOpponentSeat]);

  const handlePartyPop = useCallback(() => {
    soundEngine.playPotSweep();
    chaosSystemRef.current?.triggerVictoryConfetti('bottom');
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.65, 1.2), 0xffd86b, 42, 'call');
    extraAvatarsRef.current?.pulseHype();
  }, []);

  const handleToggleRunItTwice = useCallback(() => {
    setRunItTwice((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('pk_run_it_twice', next ? '1' : '0');
      } catch {
        // ignore
      }
      showToast(next ? '2× Run It Twice ON (All-In deals 2 boards!)' : 'Run It Twice OFF (Standard 1-board All-In)');
      return next;
    });
  }, [showToast]);

  const handleSoundboard = useCallback(
    (id: 'huat' | 'allin' | 'scammer' | 'vine_boom' | 'airhorn' | 'emotional_damage') => {
      const labels: Record<typeof id, string> = {
        huat: '🧧 HUAT AH!! ONG LAI HUAT AH!!',
        allin: '🔥 ALL-IN LAH!! NO FEAR BRO!!',
        scammer: '🚨 SCAMMER!! CONFIRM RIGGED!!',
        vine_boom: '🤨 VINE BOOM · SUSPECT PLAY DETECTED',
        airhorn: '📯 AIRHORN · MLG POKER MOMENT!!',
        emotional_damage: '💀 EMOTIONAL DAMAGE!!',
      };
      const banner = labels[id];
      soundEngine.playViralSoundboard(id);
      setBluffBanner(banner);
      window.setTimeout(() => setBluffBanner((cur) => (cur === banner ? null : cur)), 2400);
      extraAvatarsRef.current?.pulseHype();
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.6, 0.2), 0xffd166, 26, 'call');
      if (id === 'vine_boom' || id === 'allin') {
        chaosSystemRef.current?.triggerTableSlam();
      }
    },
    [],
  );
  const handleSoundboardRef = useRef(handleSoundboard);
  handleSoundboardRef.current = handleSoundboard;

  const handleBombPot = useCallback(() => {
    soundEngine.playViralSoundboard('allin');
    chaosSystemRef.current?.triggerTableSlam();
    extraAvatarsRef.current?.pulseHype();
    const banner = '💣 BOMB POT!! 5× BB ANTE STRAIGHT TO FLOP!!';
    setBluffBanner(banner);
    window.setTimeout(() => setBluffBanner((cur) => (cur === banner ? null : cur)), 2600);
    if (isMultiplayer) {
      void mp.sendBombPot();
      return;
    }
    setSoloTable((cur) => startBombPotHand(cur, 5));
  }, [isMultiplayer, mp]);

  const handleToggleClipRecording = useCallback(() => {
    if (clipRecorderRef.current) {
      clipRecorderRef.current.stop();
      clipRecorderRef.current = null;
      setClippingSec(null);
      return;
    }
    const canvas = canvasElRef.current;
    if (!canvas) {
      showToast('3D table is still loading — try again in a second!');
      return;
    }
    soundEngine.playSelect();
    setClippingSec(0);
    const rec = startVerticalClipRecording(canvas, {
      roomCode: isMultiplayer && roomCode ? roomCode : 'solo',
      rulesetName: `${tableRef.current.players.length}-Max Hold'em`,
      brandTitle: '♠ KOWLOON VR POKER',
      getCaption: () => bluffBannerRef.current || tableRef.current.statusLine,
      maxSeconds: 15,
      onTick: (sec) => setClippingSec(sec),
      onComplete: (status, msg) => {
        clipRecorderRef.current = null;
        setClippingSec(null);
        if (status === 'downloaded') {
          showToast('🎬 9:16 TikTok clip downloaded! Ready to post!');
        } else if (msg) {
          showToast(msg);
        }
      },
    });
    clipRecorderRef.current = rec;
  }, [isMultiplayer, roomCode, showToast]);

  const toggleFreeWalk = useCallback((force?: boolean) => {
    soundEngine.playSelect();
    setTopDownFocus(false);
    setIsFreeWalking((prev) => {
      const next = typeof force === 'boolean' ? force : !prev;
      if (next) {
        roamRef.current = {
          x: 0,
          y: 0.22,
          z: 10.6,
          vx: 0,
          vy: 0,
          vz: 0,
          yaw: 0,
          pitch: -0.14,
          crouchBlend: 0,
          lastStompAt: 0,
          lastStepAt: 0,
          lastPromptAt: 0,
          onRoof: false,
          freefalling: false,
          coyoteTimer: 0,
          jumpBuffer: 0,
          landDip: 0,
          landDipVel: 0,
          strafeRoll: 0,
          climbingDir: 0,
        };
      } else {
        roamKeysRef.current.clear();
        setRoamPrompt(null);
      }
      return next;
    });
  }, []);

  const handleRoamInteract = useCallback(() => {
    const p = roamPromptRef.current;
    if (!p) return;
    soundEngine.playSelect();
    if (p.kind === 'ladder') {
      roamRef.current.freefalling = false;
      roamRef.current.climbingDir = 1;
      roamRef.current.vy = 0;
      soundEngine.playFootstep();
    } else if (p.kind === 'roof_down') {
      roamRef.current.freefalling = false;
      roamRef.current.climbingDir = -1;
      roamRef.current.vy = 0;
      soundEngine.playFootstep();
    } else if (p.kind === 'whiteboard') {
      setWhiteboardOpen(true);
    } else if (p.kind === 'table') {
      handleTableSlam();
      handlePartyPop();
    } else if (p.kind === 'window') {
      handleBluffDance();
    } else if (p.kind === 'opponent') {
      handleSlapOpponent(pickActiveOpponentSeat());
    }
  }, [handleTableSlam, handlePartyPop, handleBluffDance, handleSlapOpponent, pickActiveOpponentSeat]);
  const handleRoamInteractRef = useRef(handleRoamInteract);
  handleRoamInteractRef.current = handleRoamInteract;

  useEffect(() => {
    return () => {
      clipRecorderRef.current?.stop();
      clipRecorderRef.current = null;
    };
  }, []);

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
      ? Math.min(dprRaw, 1.0)
      : isHigh
        ? Math.min(dprRaw, coarse ? 1.35 : 1.5)
        : Math.min(dprRaw, 1.25);
    renderer.setPixelRatio(targetDpr);
    renderer.shadowMap.enabled = isRich;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = isRich;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = isPotato ? 0.96 : isHigh ? 0.92 : 0.94;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    canvasElRef.current = renderer.domElement;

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

    const extraAvatars = createFullRingExtraAvatars(scene);
    extraAvatarsRef.current = extraAvatars;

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
      const sm = isHigh ? 1024 : 512;
      keyDirLight.shadow.mapSize.set(sm, sm);
      keyDirLight.shadow.bias = -0.00024;
      keyDirLight.shadow.normalBias = 0.018;
      keyDirLight.shadow.radius = 2.0;
      keyDirLight.shadow.intensity = 0.82;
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

    activeTierRef.current = activeTier;
    const initTheme = POKER_FELT_THEMES[feltTheme] ?? POKER_FELT_THEMES.emerald;
    const pokerFeltTex = trackTex(createPokerEmeraldFeltTexture(activeTier, feltTheme));
    const feltMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: pokerFeltTex,
            roughnessMap: createFeltRoughnessMap(activeTier),
            roughness: 1.0,
            metalness: 0.01,
            sheen: 0.38,
            sheenRoughness: 0.76,
            sheenColor: new THREE.Color(initTheme.sheenHex),
            envMapIntensity: 0.42,
          })
        : new THREE.MeshStandardMaterial({
            map: pokerFeltTex,
            roughness: 0.88,
            metalness: 0.01,
          }),
    );
    feltMatRef.current = feltMat;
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

    // Padded Oxblood Leather Armrest Rail (0x471219) with tactile pebble-grain bump map
    const leatherBumpCanvas = document.createElement('canvas');
    leatherBumpCanvas.width = 128;
    leatherBumpCanvas.height = 128;
    const lbCtx = leatherBumpCanvas.getContext('2d')!;
    lbCtx.fillStyle = 'rgb(128,128,128)';
    lbCtx.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 4) {
      for (let x = 0; x < 128; x += 4) {
        const hash = ((x * 73 + y * 151) ^ (x * 29)) & 31;
        const v = 104 + hash * 2;
        lbCtx.fillStyle = `rgb(${v},${v},${v})`;
        lbCtx.fillRect(x, y, 3, 3);
      }
    }
    const leatherBumpTex = trackTex(new THREE.CanvasTexture(leatherBumpCanvas));
    leatherBumpTex.colorSpace = THREE.NoColorSpace;
    leatherBumpTex.wrapS = THREE.RepeatWrapping;
    leatherBumpTex.wrapT = THREE.RepeatWrapping;
    leatherBumpTex.repeat.set(16, 12);
    leatherBumpTex.needsUpdate = true;

    const leatherMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            color: 0x471219,
            bumpMap: leatherBumpTex,
            bumpScale: 0.012,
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

    // Recessed brushed-brass VIP trim ring framing the emerald baize inside the rosewood racetrack
    if (isRich) {
      const brassTrimGeo = trackGeo(createOvalRingGeometry(5.63, 3.79, 5.56, 3.72, 0.045, 56));
      const brassTrim = new THREE.Mesh(brassTrimGeo, brassMat);
      brassTrim.position.y = 0.008;
      brassTrim.receiveShadow = true;
      scene.add(brassTrim);
    }

    // Sleek flush-inlaid rosewood & brushed-brass VIP card ledge grounding the 5 community cards
    const boardLedgeGeo = trackGeo(new THREE.BoxGeometry(5.48, 0.022, 0.068));
    const boardLedge = new THREE.Mesh(boardLedgeGeo, woodMat);
    boardLedge.position.set(0, 0.011, 0.245);
    boardLedge.receiveShadow = isRich;
    const boardTrimGeo = trackGeo(new THREE.BoxGeometry(5.50, 0.008, 0.022));
    const boardTrim = new THREE.Mesh(boardTrimGeo, brassMat);
    boardTrim.position.set(0, 0.023, 0.268);
    boardTrim.receiveShadow = isRich;
    scene.add(boardLedge, boardTrim);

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
    flickChipRef.current = (targetSeat: PokerSeatIndex) => {
      const n = tableRef.current.players.length;
      const fromPos = getSeatOvalPose(0, n).stackPos;
      const toPos = getSeatOvalPose(targetSeat, n).betPos;
      launchChipFlight(fromPos, toPos, 100, 3, 0.78, 0.46);
    };

    // 8. Dynamic 3D Playing Cards Layer (Rounded Cards + Physical Dealer Deck Stack + Burn Pile!)
    const cardsGroup = new THREE.Group();
    scene.add(cardsGroup);
    const cardGeo = trackGeo(createRoundedCardGeometry(0.86, 1.2, 0.022, 0.065));
    const cardEdgeMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xe4dac6, roughness: 0.5 }),
    );
    // Shared procedural air-cushion linen bump map for tactile casino card finish (128x128, 0 extra draw calls)
    let cardLinenBumpTex: THREE.CanvasTexture | undefined;
    if (isRich) {
      const lCanvas = document.createElement('canvas');
      lCanvas.width = 128;
      lCanvas.height = 128;
      const lCtx = lCanvas.getContext('2d')!;
      lCtx.fillStyle = 'rgb(128,128,128)';
      lCtx.fillRect(0, 0, 128, 128);
      for (let y = 0; y < 128; y += 4) {
        for (let x = 0; x < 128; x += 4) {
          const odd = ((x + y) >> 2) & 1;
          lCtx.fillStyle = odd ? 'rgb(156,156,156)' : 'rgb(102,102,102)';
          lCtx.fillRect(x, y, 2, 2);
          lCtx.fillStyle = odd ? 'rgb(112,112,112)' : 'rgb(146,146,146)';
          lCtx.fillRect(x + 2, y + 2, 2, 2);
        }
      }
      cardLinenBumpTex = trackTex(new THREE.CanvasTexture(lCanvas));
      cardLinenBumpTex.colorSpace = THREE.NoColorSpace;
      cardLinenBumpTex.wrapS = THREE.RepeatWrapping;
      cardLinenBumpTex.wrapT = THREE.RepeatWrapping;
      cardLinenBumpTex.repeat.set(5, 7);
      cardLinenBumpTex.needsUpdate = true;
    }

    const cardBackMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: getPokerCardBackTexture(activeTier),
            roughnessMap: getPokerCardRoughnessMap(),
            bumpMap: cardLinenBumpTex,
            bumpScale: 0.0055,
            roughness: 1.0,
            clearcoat: 0.18,
            clearcoatRoughness: 0.30,
            envMapIntensity: 0.48,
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
                bumpMap: cardLinenBumpTex,
                bumpScale: 0.0045,
                roughness: 1.0,
                clearcoat: 0.18,
                clearcoatRoughness: 0.30,
                envMapIntensity: 0.48,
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
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    );

    const shortestAngleDelta = (from: number, to: number): number => {
      let d = (to - from) % (Math.PI * 2);
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      return d;
    };

    let cardSlotCounter = 0;
    let deckShuffleStartSec = -10;
    const DECK_SHUFFLE_DURATION = 0.44;
    let lastShuffledHandPrefix = '';

    interface AnimatedCardEntry {
      mesh: THREE.Mesh;
      shadow: THREE.Mesh;
      shadowMat: THREE.MeshBasicMaterial;
      shadowOffsetY: number;
      baseScale: number;
      handPrefix: string;
      materialKey: string;
      faceUp: boolean;
      targetPos: THREE.Vector3;
      targetRot: THREE.Euler;
      delayUntilSec: number;
      // Parabolic deal flight from deck
      dealActive: boolean;
      dealStartSec: number;
      dealDuration: number;
      dealFromPos: THREE.Vector3;
      dealFromRotY: number;
      // Smooth flip transition (face-down -> face-up)
      flipStartSec: number;
      flipDuration: number;
      flipFromPos: THREE.Vector3;
      flipFromRotX: number;
      flipFromRotY: number;
      flipFromRotZ: number;
      // Smooth muck arc (folded cards)
      mucking: boolean;
      muckStartSec: number;
      muckUntilSec: number;
      muckFromPos: THREE.Vector3;
      muckFromRotX: number;
      muckFromRotY: number;
      muckFromRotZ: number;
      highlight?: THREE.Mesh;
    }
    const cardEntryMap = new Map<string, AnimatedCardEntry>();

    const syncWinHaloToMesh = (hl: THREE.Mesh, mesh: THREE.Mesh, scale: number, pulse: number) => {
      if (Math.abs(mesh.rotation.x) > 0.08) {
        hl.position.set(mesh.position.x, mesh.position.y - 0.018, mesh.position.z - 0.022);
        hl.rotation.set(mesh.rotation.x, mesh.rotation.y, 0);
      } else {
        hl.position.set(mesh.position.x, Math.max(0.016, mesh.position.y - 0.014), mesh.position.z);
        hl.rotation.set(0, mesh.rotation.y, 0);
      }
      hl.scale.set(scale * 0.92 * pulse, 1, scale * 1.24 * pulse);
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
        // Smooth physical mid-air flip lift arc when transitioning face-down -> face-up (zero Y-snap!)
        if (!existing.faceUp && faceUp) {
          existing.dealActive = false;
          existing.flipStartSec = nowSec;
          existing.flipDuration = 0.42;
          existing.flipFromPos.copy(existing.mesh.position);
          existing.flipFromRotX = existing.mesh.rotation.x;
          existing.flipFromRotY = existing.mesh.rotation.y;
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
          hl.renderOrder = 2;
          syncWinHaloToMesh(hl, existing.mesh, scale, 1);
          cardsGroup.add(hl);
          existing.highlight = hl;
        } else if (!isWinning && existing.highlight) {
          cardsGroup.remove(existing.highlight);
          existing.highlight = undefined;
        }
        return;
      }

      // Brand-new card for this hand/street: parabolic deal flight from the physical Dealer Deck Stack!
      const materials = [cardEdgeMat, topMat, cardBackMat];
      const mesh = new THREE.Mesh(cardGeo, materials);
      mesh.castShadow = isRich;
      mesh.receiveShadow = isRich;
      mesh.scale.setScalar(scale);
      const startY = DEALER_DECK_POS[1] + 0.095;
      mesh.position.set(DEALER_DECK_POS[0], startY, DEALER_DECK_POS[2]);
      mesh.rotation.set(0, Math.PI / 2, Math.PI);
      if (delaySec > 0.005) {
        mesh.visible = false;
      }

      const shadowOffsetY = 0.009 + (cardSlotCounter++ % 16) * 0.00035;
      const shadowMat = new THREE.MeshBasicMaterial({
        map: contactShadowTex,
        transparent: true,
        opacity: delaySec > 0.005 ? 0 : 0.56,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
      });
      const shadow = new THREE.Mesh(cardShadowGeo, shadowMat);
      shadow.renderOrder = 1;
      shadow.position.set(DEALER_DECK_POS[0], shadowOffsetY, DEALER_DECK_POS[2]);
      shadow.rotation.y = rot[1];
      shadow.scale.setScalar(scale);

      let highlight: THREE.Mesh | undefined;
      if (isWinning) {
        highlight = new THREE.Mesh(winHaloGeo, winHaloMat);
        highlight.renderOrder = 2;
        syncWinHaloToMesh(highlight, mesh, scale, 1);
        cardsGroup.add(highlight);
      }
      cardsGroup.add(mesh, shadow);
      cardEntryMap.set(slotKey, {
        mesh,
        shadow,
        shadowMat,
        shadowOffsetY,
        baseScale: scale,
        handPrefix,
        materialKey: matKey,
        faceUp,
        targetPos: new THREE.Vector3(pos[0], desiredY, pos[2]),
        targetRot: new THREE.Euler(rot[0], rot[1], desiredRotZ),
        delayUntilSec: nowSec + delaySec,
        dealActive: true,
        dealStartSec: nowSec + delaySec,
        dealDuration: 0.36,
        dealFromPos: new THREE.Vector3(DEALER_DECK_POS[0], startY, DEALER_DECK_POS[2]),
        dealFromRotY: Math.PI / 2,
        flipStartSec: 0,
        flipDuration: 0.42,
        flipFromPos: new THREE.Vector3(pos[0], desiredY, pos[2]),
        flipFromRotX: rot[0],
        flipFromRotY: rot[1],
        flipFromRotZ: Math.PI,
        mucking: false,
        muckStartSec: 0,
        muckUntilSec: 0,
        muckFromPos: new THREE.Vector3(),
        muckFromRotX: 0,
        muckFromRotY: 0,
        muckFromRotZ: 0,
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
      const isBrandNewHand = lastShuffledHandPrefix !== '' && lastShuffledHandPrefix !== handPrefix;
      if (isBrandNewHand) {
        deckShuffleStartSec = nowSec;
      }
      lastShuffledHandPrefix = handPrefix;
      const shuffleLeadDelay = isBrandNewHand ? 0.24 : 0;

      const seatCount = st.players.length;

      // Crown the richest opponent with the spinning golden VR Leader Crown!
      let topOppSeat: PokerSeatIndex | null = null;
      let topOppChips = st.players[0]!.chips;
      for (let s = 1; s < seatCount; s += 1) {
        const p = st.players[s]!;
        if (p.chips > topOppChips) {
          topOppChips = p.chips;
          topOppSeat = p.seat;
        }
      }
      chaosSys.setLeaderSide(topOppSeat !== null ? getSeatOvalPose(topOppSeat, seatCount).chaosSide : null);
      extraAvatars.setSeatCount(seatCount);

      // Update physical Burn Pile card count (1 on Flop, 2 on Turn, 3 on River)
      const burnCount =
        st.community.length >= 5 ? 3 : st.community.length >= 4 ? 2 : st.community.length >= 3 ? 1 : 0;
      for (let i = 0; i < burnCards.length; i += 1) {
        burnCards[i]!.visible = i < burnCount;
      }

      // Trigger animated chip flights based on state delta
      const prevSt = prevSyncedState;
      if (prevSt && prevSt.handNumber === st.handNumber && prevSt.smallBlind === st.smallBlind && prevSt.players.length === seatCount) {
        // 1. Player or bot placed a bet / call / raise / all-in: SEAT_STACK -> SEAT_BET
        for (const p of st.players) {
          const prevP = prevSt.players[p.seat];
          if (!prevP) continue;
          const deltaBet = p.streetBet - prevP.streetBet;
          if (deltaBet > 0) {
            const pose = getSeatOvalPose(p.seat, seatCount);
            const chipsToFly = p.allIn ? 6 : deltaBet >= st.bigBlind * 3 ? 4 : 3;
            launchChipFlight(
              pose.stackPos,
              pose.betPos,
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
                getSeatOvalPose(prevP.seat, seatCount).betPos,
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
              getSeatOvalPose(w.seat, seatCount).stackPos,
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
      const myP = st.players[0]!;
      if (!myP.folded && myP.holeCards.length === 2) {
        const k0 = `${handPrefix}:seat-0-0`;
        const k1 = `${handPrefix}:seat-0-1`;
        seenKeys.add(k0);
        seenKeys.add(k1);
        const d0 = !cardEntryMap.has(k0) ? shuffleLeadDelay + dealOrder++ * 0.075 : 0;
        const d1 = !cardEntryMap.has(k1) ? shuffleLeadDelay + dealOrder++ * 0.075 : 0;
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

      // 3. Opponent Hole Cards for ALL seated opponents (supports 4-Max, 6-Max, and 8-Max Full-Ring!)
      const revealAll =
        (isShowdown || st.isAllInRunout) && st.players.filter((p) => !p.folded).length > 1;
      const oppCardScale = seatCount >= 7 ? 0.78 : 0.88;
      for (let s = 1; s < seatCount; s += 1) {
        const opp = st.players[s]!;
        const cardCount = Math.max(opp.holeCards.length, opp.holeCardCount ?? 0);
        if (opp.folded || cardCount < 2) continue;
        const pose = getSeatOvalPose(opp.seat, seatCount);
        for (let idx = 0; idx < 2; idx += 1) {
          const card = opp.holeCards[idx] ?? null;
          const showFace = revealAll && card !== null;
          const [cx, cz] = pose.cardPositions[idx]!;
          const key = `${handPrefix}:seat-${opp.seat}-${idx}`;
          seenKeys.add(key);
          const d = !cardEntryMap.has(key) ? shuffleLeadDelay + dealOrder++ * 0.055 : 0;
          const pos: [number, number, number] = showFace ? [cx, 0.36, cz] : [cx, 0.032, cz];
          const rot: [number, number, number] = showFace
            ? [0.48, pose.stereoPan * -0.45 + (idx === 0 ? -0.06 : 0.06), 0]
            : [0, pose.cardRotY + (idx === 0 ? -0.08 : 0.08), 0];
          upsertCardEntry(
            key,
            handPrefix,
            showFace ? card : null,
            showFace,
            pos,
            rot,
            isShowdown && showFace && card !== null && winIds.has(card.id),
            showFace ? oppCardScale + 0.08 : oppCardScale,
            d,
          );
        }
      }

      // Folded cards & previous-hand cards arc cleanly face-down into the muck (zero sudden teleport or felt-clipping!)
      for (const [key, entry] of cardEntryMap.entries()) {
        if (!seenKeys.has(key) && !entry.mucking) {
          const isPrevHand = entry.handPrefix !== handPrefix;
          entry.mucking = true;
          entry.dealActive = false;
          entry.flipStartSec = 0;
          entry.muckStartSec = nowSec;
          entry.muckUntilSec = nowSec + (isPrevHand ? 0.26 : 0.42);
          entry.muckFromPos.copy(entry.mesh.position);
          entry.muckFromRotX = entry.mesh.rotation.x;
          entry.muckFromRotY = entry.mesh.rotation.y;
          entry.muckFromRotZ = entry.mesh.rotation.z;
          entry.faceUp = false;
          entry.targetPos.set(
            isPrevHand ? DEALER_DECK_POS[0] : BURN_PILE_POS[0] + (Math.random() - 0.5) * 0.22,
            isPrevHand ? DEALER_DECK_POS[1] + 0.06 : 0.045,
            isPrevHand ? DEALER_DECK_POS[2] : BURN_PILE_POS[2] + (Math.random() - 0.5) * 0.16,
          );
          entry.targetRot.set(0, Math.PI * 0.5 + (Math.random() - 0.5) * 0.35, Math.PI);
          if (entry.highlight) {
            cardsGroup.remove(entry.highlight);
            entry.highlight = undefined;
          }
        }
      }
      // 4. Move Dealer Puck smoothly to current dealer
      const [dx, dz] = getSeatOvalPose(st.dealerSeat, seatCount).dealerPos;
      dealerTarget.set(dx, 0.06, dz);

      // 5. Instanced 3D Clay Chip Stacks — push Center Pot & Street Bets BEFORE Bankrolls (Zero double-counting!)
      let chipIdx = 0;
      const pushStack = (cx: number, cz: number, totalAmount: number, maxCols: number, isBankroll: boolean) => {
        if (totalAmount <= 0 || chipIdx >= MAX_CHIPS) return;
        const cols = decomposeCasinoChips(totalAmount, maxCols, isBankroll);
        for (let col = 0; col < cols.length && chipIdx < MAX_CHIPS; col += 1) {
          const stack = cols[col]!;
          const ox = cx + (col - (cols.length - 1) * 0.5) * 0.42;
          const oz = cz + ((col % 2) - 0.5) * 0.14;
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
        const [bx, bz] = getSeatOvalPose(p.seat, seatCount).betPos;
        pushStack(bx, bz, p.streetBet, 2, false);
      }

      // Priority 3: Rich colorful multi-denomination player bankroll stacks
      const maxBankrollCols = seatCount >= 7 ? 2 : 3;
      for (const p of st.players) {
        const [sx, sz] = getSeatOvalPose(p.seat, seatCount).stackPos;
        pushStack(sx, sz, p.chips, maxBankrollCols, true);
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
    let avatarClickCombo = 0;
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
        avatarClickCombo += 1;
        if (e.shiftKey || avatarClickCombo % 3 === 0) {
          soundEngine.playYeet();
          chaosSys.launchBoxingPunch('bottom', side, () => soundEngine.playTableSlam());
        } else {
          soundEngine.playSlap();
          chaosSys.launchSlap('bottom', side, () => soundEngine.playBonk());
        }
      }
    };
    let roamDrag: { id: number; lastX: number; lastY: number } | null = null;
    const handleCanvasDown = (e: PointerEvent) => {
      if (!isFreeWalkingRef.current) return;
      roamDrag = { id: e.pointerId, lastX: e.clientX, lastY: e.clientY };
      renderer.domElement.setPointerCapture?.(e.pointerId);
    };
    const handleCanvasUp = (e: PointerEvent) => {
      if (roamDrag && roamDrag.id === e.pointerId) {
        roamDrag = null;
      }
    };
    let lastHoverCheck = 0;
    const handleCanvasMove = (e: PointerEvent) => {
      if (isFreeWalkingRef.current && roamDrag && roamDrag.id === e.pointerId) {
        const dx = e.clientX - roamDrag.lastX;
        const dy = e.clientY - roamDrag.lastY;
        roamDrag.lastX = e.clientX;
        roamDrag.lastY = e.clientY;
        roamRef.current.yaw -= dx * 0.0062;
        roamRef.current.pitch = THREE.MathUtils.clamp(roamRef.current.pitch - dy * 0.0046, -0.78, 0.72);
        return;
      }
      const now = performance.now();
      if (now - lastHoverCheck < 32) return;
      lastHoverCheck = now;
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      chaosSys.setPointerAim(ndc.x, ndc.y);
      raycaster.setFromCamera(ndc, camera);
      const wbHit = raycaster.intersectObject(parlorWorld.whiteboardMesh, false).length > 0;
      parlorWorld.setWhiteboardHover(wbHit);
      const avHit = !wbHit && raycaster.intersectObjects(chaosSys.avatarHitProxies, false).length > 0;
      renderer.domElement.style.cursor = isFreeWalkingRef.current ? 'grab' : wbHit || avHit ? 'pointer' : '';
    };
    renderer.domElement.addEventListener('click', handleCanvasClick);
    renderer.domElement.addEventListener('pointerdown', handleCanvasDown);
    renderer.domElement.addEventListener('pointerup', handleCanvasUp);
    renderer.domElement.addEventListener('pointercancel', handleCanvasUp);
    renderer.domElement.addEventListener('pointermove', handleCanvasMove);

    // Measure .pk-bottom-dock dynamically & apply camera.setViewOffset so hole cards & pot sit cleanly ABOVE the dock!
    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      const dockH = dockRef.current ? dockRef.current.getBoundingClientRect().height : 0;
      if (container.parentElement) {
        container.parentElement.style.setProperty('--pk-dock-h', `${Math.round(dockH)}px`);
      }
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
      const aspect = Math.max(0.45, camera.aspect);
      const portraitExtra = aspect < 0.9 ? (0.9 - aspect) * 7.2 : 0;
      const isWidePhone = aspect > 1.75 && container.clientHeight > 0 && container.clientHeight < 520;
      const landscapePull = isWidePhone ? 1.15 : 0;
      const targetCamY = (isFocus ? 13.4 : 8.35) + portraitExtra * 0.62 - landscapePull * 0.55;
      const targetCamZ = (isFocus ? 8.2 : 14.0) + portraitExtra - landscapePull;
      const targetLookY = isFocus ? -0.1 : portraitExtra > 0 ? 0.25 : 0.45;
      const targetLookZ = isFocus ? 0.1 : portraitExtra > 0 ? -0.25 : -0.55;

      smoothCamY += (targetCamY - smoothCamY) * damp;
      smoothCamZ += (targetCamZ - smoothCamZ) * damp;
      smoothLookY += (targetLookY - smoothLookY) * damp;
      smoothLookZ += (targetLookZ - smoothLookZ) * damp;

      // Animate physical 3D dealer deck riffle-shuffle on new hand (zero glitchy teleport!)
      let anyMotionActive = false;
      const shuffleElapsed = nowSec - deckShuffleStartSec;
      if (shuffleElapsed >= 0 && shuffleElapsed < DECK_SHUFFLE_DURATION) {
        anyMotionActive = true;
        const u = shuffleElapsed / DECK_SHUFFLE_DURATION;
        const riffleHop = Math.abs(Math.sin(u * Math.PI * 2)) * 0.14 * (1 - u * 0.35);
        const riffleTilt = Math.sin(u * Math.PI * 4) * 0.08 * (1 - u);
        deckMesh.position.set(DEALER_DECK_POS[0], DEALER_DECK_POS[1] + riffleHop, DEALER_DECK_POS[2]);
        deckMesh.rotation.set(riffleTilt, Math.PI / 2 + 0.06, riffleTilt * 0.7);
        deckMesh.scale.set(1 + riffleHop * 0.28, 1 - riffleHop * 0.18, 1 + riffleHop * 0.16);
        deckShadowMat.opacity = Math.max(0.24, 0.54 - riffleHop * 1.4);
      } else if (deckMesh.position.y !== DEALER_DECK_POS[1] || deckMesh.scale.x !== 1) {
        deckMesh.position.set(DEALER_DECK_POS[0], DEALER_DECK_POS[1], DEALER_DECK_POS[2]);
        deckMesh.rotation.set(0, Math.PI / 2 + 0.06, 0);
        deckMesh.scale.set(1, 1, 1);
        deckShadowMat.opacity = 0.54;
      }

      // Animate dealer puck + dealt cards (parabolic deal arcs, glitch-free flips, lifted mucks & live shadows!)
      if (dealerPuck.position.distanceToSquared(dealerTarget) > 0.0001) {
        dealerPuck.position.lerp(dealerTarget, damp);
        anyMotionActive = true;
      }
      const lerpAlpha = 1 - Math.exp(-17.5 * dtSec);

      for (const [key, entry] of cardEntryMap.entries()) {
        if (entry.mucking) {
          anyMotionActive = true;
          const muckDur = Math.max(0.12, entry.muckUntilSec - entry.muckStartSec);
          const u = Math.min(1, Math.max(0, (nowSec - entry.muckStartSec) / muckDur));
          if (u >= 1) {
            cardsGroup.remove(entry.mesh, entry.shadow);
            entry.shadowMat.dispose();
            if (entry.highlight) cardsGroup.remove(entry.highlight);
            cardEntryMap.delete(key);
            continue;
          }
          const ease = 1 - Math.pow(1 - u, 3);
          const muckLift = Math.sin(u * Math.PI) * 0.24;
          entry.mesh.visible = true;
          entry.mesh.position.lerpVectors(entry.muckFromPos, entry.targetPos, ease);
          entry.mesh.position.y += muckLift;
          entry.mesh.rotation.x = entry.muckFromRotX + shortestAngleDelta(entry.muckFromRotX, entry.targetRot.x) * ease;
          entry.mesh.rotation.y = entry.muckFromRotY + shortestAngleDelta(entry.muckFromRotY, entry.targetRot.y) * ease;
          entry.mesh.rotation.z = entry.muckFromRotZ + shortestAngleDelta(entry.muckFromRotZ, entry.targetRot.z) * ease;
          entry.shadow.position.set(entry.mesh.position.x, entry.shadowOffsetY, entry.mesh.position.z);
          entry.shadow.rotation.y = entry.mesh.rotation.y;
          entry.shadowMat.opacity = Math.max(0, 0.48 * (1 - u));
          continue;
        }

        if (nowSec < entry.delayUntilSec) {
          anyMotionActive = true;
          entry.mesh.visible = false;
          entry.shadowMat.opacity = 0;
          if (entry.highlight) entry.highlight.visible = false;
          continue;
        }
        entry.mesh.visible = true;

        if (entry.dealActive) {
          anyMotionActive = true;
          const u = Math.min(1, Math.max(0, (nowSec - entry.dealStartSec) / entry.dealDuration));
          const ease = 1 - Math.pow(1 - u, 3.4);
          const dealArcLift = Math.sin(Math.pow(u, 0.82) * Math.PI) * 0.36;
          entry.mesh.position.lerpVectors(entry.dealFromPos, entry.targetPos, ease);
          entry.mesh.position.y += dealArcLift;
          entry.mesh.rotation.x = entry.targetRot.x * ease;
          entry.mesh.rotation.y =
            entry.dealFromRotY + shortestAngleDelta(entry.dealFromRotY, entry.targetRot.y) * ease;
          // Stay face-down while gliding off deck, then crisply flip face-up on landing (zero felt clipping!)
          if (entry.faceUp) {
            const flipPhase = Math.max(0, Math.min(1, (u - 0.56) / 0.44));
            const flipEase = flipPhase * flipPhase * (3 - 2 * flipPhase);
            entry.mesh.rotation.z = Math.PI + shortestAngleDelta(Math.PI, entry.targetRot.z) * flipEase;
          } else {
            entry.mesh.rotation.z = Math.PI;
          }
          if (u >= 1) {
            entry.dealActive = false;
            entry.mesh.position.copy(entry.targetPos);
            entry.mesh.rotation.copy(entry.targetRot);
          }
        } else if (entry.flipStartSec > 0) {
          const flipElapsed = nowSec - entry.flipStartSec;
          if (flipElapsed >= 0 && flipElapsed < entry.flipDuration) {
            anyMotionActive = true;
            const u = flipElapsed / entry.flipDuration;
            const ease = u * u * (3 - 2 * u);
            const lift = Math.sin(u * Math.PI) * 0.48;
            entry.mesh.position.lerpVectors(entry.flipFromPos, entry.targetPos, ease);
            entry.mesh.position.y += lift;
            entry.mesh.rotation.x =
              entry.flipFromRotX + shortestAngleDelta(entry.flipFromRotX, entry.targetRot.x) * ease;
            entry.mesh.rotation.y =
              entry.flipFromRotY + shortestAngleDelta(entry.flipFromRotY, entry.targetRot.y) * ease;
            entry.mesh.rotation.z =
              entry.flipFromRotZ + shortestAngleDelta(entry.flipFromRotZ, entry.targetRot.z) * ease;
          } else {
            entry.flipStartSec = 0;
            entry.mesh.position.copy(entry.targetPos);
            entry.mesh.rotation.copy(entry.targetRot);
          }
        } else {
          const distSq = entry.mesh.position.distanceToSquared(entry.targetPos);
          if (distSq > 0.00008) {
            anyMotionActive = true;
            entry.mesh.position.lerp(entry.targetPos, lerpAlpha);
          } else {
            entry.mesh.position.copy(entry.targetPos);
          }
          entry.mesh.rotation.x += shortestAngleDelta(entry.mesh.rotation.x, entry.targetRot.x) * lerpAlpha;
          entry.mesh.rotation.y += shortestAngleDelta(entry.mesh.rotation.y, entry.targetRot.y) * lerpAlpha;
          entry.mesh.rotation.z += shortestAngleDelta(entry.mesh.rotation.z, entry.targetRot.z) * lerpAlpha;
        }

        // Sync contact shadow live beneath flying/flipping card + height-scaled opacity (zero Z-fighting!)
        entry.shadow.position.set(entry.mesh.position.x, entry.shadowOffsetY, entry.mesh.position.z);
        entry.shadow.rotation.y = entry.mesh.rotation.y;
        const heightAboveFelt = Math.max(0, entry.mesh.position.y - 0.03);
        entry.shadowMat.opacity = Math.max(0.1, 0.56 * (1 - Math.min(0.8, heightAboveFelt * 0.56)));

        if (entry.highlight) {
          entry.highlight.visible = !entry.dealActive;
          const pulse = 1 + Math.sin(nowSec * 6.0) * 0.05;
          syncWinHaloToMesh(entry.highlight, entry.mesh, entry.baseScale, pulse);
        }
      }

      // Animate parabolic flying chip stacks (bets, street sweeps, showdown pot rake!)
      for (const fc of flyingChips) {
        if (!fc.active) continue;
        anyMotionActive = true;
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
      // Dramatic high-stakes shading: warm pendant spotlight tightens & brightens on All-In / Showdown!
      const isHighDrama = cur.isAllInRunout || cur.street === 'showdown' || cur.players.some((p) => p.allIn);
      const lightDamp = 1 - Math.exp(-4.8 * dtSec);
      if (overheadSpot) {
        const targetSpotInt = isHighDrama ? (isHigh ? 28 : 24) : isHigh ? 21 : 18;
        const targetSpotAngle = isHighDrama ? Math.PI / 3.9 : Math.PI / 3.3;
        overheadSpot.intensity += (targetSpotInt - overheadSpot.intensity) * lightDamp;
        overheadSpot.angle += (targetSpotAngle - overheadSpot.angle) * lightDamp;
      }
      const targetHemi = isPotato ? 0.7 : isHighDrama ? 0.28 : isHigh ? 0.36 : 0.38;
      hemiLight.intensity += (targetHemi - hemiLight.intensity) * lightDamp;

      const activeSide: ChaosSide | 'bottom' | null =
        cur.actionSeat === 0
          ? 'bottom'
          : cur.actionSeat !== null && cur.actionSeat > 0
            ? getSeatOvalPose(cur.actionSeat, cur.players.length).chaosSide
            : null;
      const fx = chaosSys.update(now, dtSec, activeSide);
      const dancing = now < bluffDanceUntilRef.current;
      const danceX = dancing ? Math.sin(nowSec * 14.5) * 0.28 : 0;
      const danceY = dancing ? Math.abs(Math.sin(nowSec * 14.5)) * 0.24 : 0;
      const walkingNow = isFreeWalkingRef.current;

      if (walkingNow) {
        const r = roamRef.current;
        const held = roamKeysRef.current;
        const fwd = (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) - (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0);
        const str = (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) - (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
        const sprinting = (held.has('ShiftLeft') || held.has('ShiftRight')) && fwd > 0;
        const crouching = held.has('KeyC') || held.has('ControlLeft');
        let overTable = false;
        let hSpd = 0;
        if (r.climbingDir !== 0) {
          r.vx = 0;
          r.vz = 0;
          r.vy = 0;
          const climbDamp = 1 - Math.exp(-14 * dtSec);
          r.x += (-6.8 - r.x) * climbDamp;
          const targetZ = r.climbingDir > 0 ? -12.0 : -11.5;
          r.z += (targetZ - r.z) * climbDamp;
          r.y += r.climbingDir * 9.8 * dtSec;
          if (now - r.lastStepAt > 195) {
            r.lastStepAt = now;
            soundEngine.playFootstep();
          }
          if (r.climbingDir > 0 && r.y >= 13.85) {
            r.y = 13.85;
            r.onRoof = true;
            r.climbingDir = 0;
            r.landDipVel = -2.2;
            soundEngine.playYeet();
          } else if (r.climbingDir < 0 && r.y <= 0.22) {
            r.y = 0.22;
            r.onRoof = false;
            r.climbingDir = 0;
            r.landDipVel = -2.6;
            soundEngine.playFootstep();
          }
        } else {
          const maxSpd = crouching ? 5.8 : sprinting ? 16.4 : 10.8;
          let dvx = 0;
          let dvz = 0;
          if (fwd !== 0 || str !== 0) {
            const sy = Math.sin(r.yaw);
            const cy = Math.cos(r.yaw);
            const mx = -sy * fwd + cy * str;
            const mz = -cy * fwd - sy * str;
            const len = Math.hypot(mx, mz) || 1;
            dvx = (mx / len) * maxSpd;
            dvz = (mz / len) * maxSpd;
          }
          const isGroundedPre = !r.freefalling && r.vy === 0;
          const b = 1 - Math.exp(-(isGroundedPre ? (fwd !== 0 || str !== 0 ? 17.5 : 15.0) : 5.5) * dtSec);
          r.vx += (dvx - r.vx) * b;
          r.vz += (dvz - r.vz) * b;
          if (r.onRoof) {
            r.x = THREE.MathUtils.clamp(r.x + r.vx * dtSec, -24.5, 24.5);
            r.z = THREE.MathUtils.clamp(r.z + r.vz * dtSec, -23.5, 24.5);
          } else {
            r.x = THREE.MathUtils.clamp(r.x + r.vx * dtSec, -16.4, 16.4);
            r.z = THREE.MathUtils.clamp(r.z + r.vz * dtSec, -14.0, 16.4);
          }

          hSpd = Math.hypot(r.vx, r.vz);
          if (hSpd > 1.2 && now - r.lastStepAt > (sprinting ? 195 : 275) && r.vy === 0 && !r.freefalling) {
            r.lastStepAt = now;
            soundEngine.playFootstep();
          }

          const overRoofDeck = r.onRoof && Math.abs(r.x) <= 18.2 && r.z >= -15.3 && r.z <= 17.8;
          if (r.onRoof && !overRoofDeck && !r.freefalling) {
            r.freefalling = true;
            soundEngine.playYeet();
            soundEngine.playCartoonFallWhistle(true);
          }
          overTable = !r.onRoof && Math.abs(r.x) < 6.4 && Math.abs(r.z) < 4.4;
          const floorY = r.freefalling ? -12.0 : r.onRoof ? 13.85 : overTable ? 1.85 : 0.22;
          const prevVy = r.vy;
          if (!r.freefalling && r.y <= floorY + 0.1) r.coyoteTimer = 0.11;
          else r.coyoteTimer = Math.max(0, r.coyoteTimer - dtSec);
          if (held.has('Space')) r.jumpBuffer = 0.12;
          else r.jumpBuffer = Math.max(0, r.jumpBuffer - dtSec);
          if (r.jumpBuffer > 0 && r.coyoteTimer > 0 && !r.freefalling) {
            r.vy = sprinting ? 10.8 : 9.6;
            r.coyoteTimer = 0;
            r.jumpBuffer = 0;
            r.landDipVel = 1.6;
            soundEngine.playYeet();
          }
          r.vy = Math.max(-24.0, r.vy - (r.freefalling ? 17.5 : 26.5) * dtSec);
          r.y += r.vy * dtSec;
          if (r.freefalling && r.y <= -8.2) {
            r.onRoof = false;
            r.freefalling = false;
            r.climbingDir = 0;
            r.x = 0;
            r.y = 0.22;
            r.z = 10.6;
            r.vx = 0;
            r.vy = 0;
            r.vz = 0;
            r.landDip = 0;
            r.landDipVel = 0;
            roamKeysRef.current.clear();
            setRoamPrompt(null);
            setIsFreeWalking(false);
            soundEngine.playSelect();
            showToast('🪂 Landed on a Kowloon taxi! Back at your poker seat.');
          } else if (r.y <= floorY) {
            if (prevVy < -3.0) {
              r.landDipVel = Math.max(-6.5, prevVy * 0.45);
              if (overTable && prevVy < -4.2 && now - r.lastStompAt > 1200) {
                r.lastStompAt = now;
                chaosSys.triggerTableSlam();
                chaosSys.triggerRant('top', 'OI GET OFF THE POKER TABLE!!');
                soundEngine.playBonk(1.25);
              } else if (prevVy < -5.5) {
                soundEngine.playFootstep();
              }
            }
            r.y = floorY;
            r.vy = 0;
          }
        }
        r.landDipVel += (-120 * r.landDip - 16 * r.landDipVel) * dtSec;
        r.landDip = THREE.MathUtils.clamp(r.landDip + r.landDipVel * dtSec, -0.45, 0.22);
        r.crouchBlend += ((crouching ? 1 : 0) - r.crouchBlend) * (1 - Math.exp(-14 * dtSec));
        const climbBob = r.climbingDir !== 0 ? Math.sin(r.y * 2.8) * 0.08 : 0;
        const walkBob = r.climbingDir === 0 && hSpd > 1.0 && r.vy === 0 && !r.freefalling ? Math.sin(now * (sprinting ? 0.021 : 0.015)) * (sprinting ? 0.16 : 0.11) : 0;
        const eyeY = r.y + THREE.MathUtils.lerp(3.25, 1.72, r.crouchBlend) + walkBob + climbBob + r.landDip;
        camera.position.set(r.x + fx.shakeX + (r.climbingDir !== 0 ? Math.cos(r.y * 2.8) * 0.04 : 0), eyeY + fx.shakeY, r.z);
        const cp = Math.cos(r.pitch);
        camera.lookAt(r.x - Math.sin(r.yaw) * cp * 8, eyeY + Math.sin(r.pitch) * 8, r.z - Math.cos(r.yaw) * cp * 8);

        if (now - r.lastPromptAt > 120) {
          r.lastPromptAt = now;
          let nextP: { label: string; kind: 'whiteboard' | 'table' | 'window' | 'opponent' | 'ladder' | 'roof_down' } | null = null;
          if (r.freefalling) nextP = null;
          else if (r.onRoof) {
            nextP = Math.hypot(r.x - (-6.8), r.z - (-13.2)) < 4.5
              ? { label: '[E] Climb Ladder Back Down to Parlor', kind: 'roof_down' }
              : { label: '🪜 ROOFTOP SKYDECK · Walk off edge to Skydive & Respawn!', kind: 'window' };
          } else if (Math.hypot(r.x - (-6.8), r.z - (-13.8)) < 4.5) nextP = { label: '[E] Climb Ladder to Rooftop Skydeck! 🪜', kind: 'ladder' };
          else if (overTable) nextP = { label: '[E] Slam & Party on Poker Table!', kind: 'table' };
          else if (Math.abs(r.x) < 5.6 && r.z < -10.8) nextP = { label: '[E] Draw on Parlor Whiteboard', kind: 'whiteboard' };
          else if (r.z < -11.5 || Math.abs(r.x) > 13.5) nextP = { label: '[E] Flex at the Skyline (Press [K] to Sky-Drop Bot!)', kind: 'window' };
          else if (Math.hypot(r.x, r.z + 7.5) < 4.5 || Math.hypot(r.x + 8.2, r.z) < 4.5 || Math.hypot(r.x - 8.2, r.z) < 4.5) nextP = { label: '[E] Slap Nearby Player', kind: 'opponent' };
          if (nextP?.kind !== roamPromptRef.current?.kind) setRoamPrompt(nextP);
        }
      } else {
        camera.position.set(fx.shakeX + danceX, smoothCamY + fx.shakeY + fx.povLaunchY + danceY, smoothCamZ);
        camera.lookAt(danceX * 0.4, smoothLookY + fx.povLaunchY * 0.3 + danceY * 0.25, smoothLookZ);
      }

      const brokeSet = new Set<ChaosSide>();
      for (let s = 1; s < cur.players.length; s += 1) {
        const p = cur.players[s]!;
        if (p.chips < cur.bigBlind * 4) {
          brokeSet.add(getSeatOvalPose(p.seat, cur.players.length).chaosSide);
        }
      }

      hdriRig.update(nowSec, 0);
      volumetricCone?.update(nowSec, 0);
      lanternHalos.update(nowSec, 0);
      sunbeams?.update(nowSec, 0);
      feltVelvetHandle?.update(0);
      dustMotes?.update(nowSec, 0);
      burstSystem.update(nowSec);
      extraAvatars.update(nowSec, cur.actionSeat);
      parlorWorld.update(now, dtSec, {
        chaosMode: walkingNow,
        blackoutActive: false,
        policeRaidActive: false,
        fanCranked: false,
        brokeSides: brokeSet,
        chipLevels: { bottom: 1, top: 1, left: 1, right: 1 },
        pointerNdcX: ndc.x,
        pointerNdcY: ndc.y,
        isFreeWalking: walkingNow,
      });

      // Throttle directional shadow re-bakes to ~5Hz during card/chip motion so GPU stays locked at 60+ FPS!
      if (isRich && (anyMotionActive || now < shadowDirtyUntilRef.current) && Math.floor(now / 200) !== Math.floor((now - dtSec * 1000) / 200)) {
        renderer.shadowMap.needsUpdate = true;
      }

      renderer.render(scene, camera);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('click', handleCanvasClick);
      renderer.domElement.removeEventListener('pointerdown', handleCanvasDown);
      renderer.domElement.removeEventListener('pointerup', handleCanvasUp);
      renderer.domElement.removeEventListener('pointercancel', handleCanvasUp);
      renderer.domElement.removeEventListener('pointermove', handleCanvasMove);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLoss);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      parlorWorldRef.current = null;
      for (const entry of cardEntryMap.values()) {
        entry.shadowMat.dispose();
      }
      cardEntryMap.clear();
      syncSceneCardsRef.current = null;
      flickChipRef.current = null;
      feltMatRef.current = null;
      chaosSystemRef.current = null;
      burstSystemRef.current = null;
      canvasElRef.current = null;
      extraAvatarsRef.current = null;
      extraAvatars.dispose();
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

  // Instant zero-flicker live Poker Felt Theme swap
  useEffect(() => {
    const mat = feltMatRef.current;
    if (!mat) return;
    const oldMap = mat.map;
    const nextTex = createPokerEmeraldFeltTexture(activeTierRef.current, feltTheme);
    mat.map = nextTex;
    if (mat instanceof THREE.MeshPhysicalMaterial) {
      const t = POKER_FELT_THEMES[feltTheme] ?? POKER_FELT_THEMES.emerald;
      mat.sheenColor.set(t.sheenHex);
    }
    mat.needsUpdate = true;
    oldMap?.dispose();
  }, [feltTheme]);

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

          <div className="pk-desktop-controls">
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
                    {mpRoom.humanCount}/{table.players.length} Humans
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
              className={`pk-btn ${clippingSec !== null ? 'pk-btn--rec' : ''}`}
              onClick={handleToggleClipRecording}
              title="Record 15s 9:16 TikTok Vertical Clip with live meme captions"
            >
              <Film size={13} />
              <span>{clippingSec !== null ? `REC 0:${String(clippingSec).padStart(2, '0')}` : 'Clip'}</span>
            </button>

            <button
              type="button"
              className={`pk-btn ${soundboardOpen ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playSelect();
                setSoundboardOpen((v) => !v);
              }}
              title="Viral Cantonese / Singlish / Gen-Z Soundboard (F1–F6)"
            >
              <Megaphone size={13} />
              <span>SFX</span>
            </button>

            <button
              type="button"
              className={`pk-btn ${settingsOpen ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playSelect();
                setSettingsOpen(true);
              }}
              title="Poker Table Settings (Custom Stack, Blinds, 4-8 Seats, Felt, Run It Twice)"
              aria-label="Poker Table Settings"
            >
              <SlidersHorizontal size={13} />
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
              title={prefs.soundEnabled ? 'Mute sound' : 'Unmute sound'}
            >
              {prefs.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
            </button>
          </div>

          {/* 1-Tap Fullscreen (always visible on Mobile & Desktop; locks landscape on phones!) */}
          <button
            type="button"
            className={`pk-btn pk-btn--fullscreen ${isFullscreen ? 'is-active' : ''}`}
            onClick={() => {
              soundEngine.playSelect();
              void toggleFullscreen();
            }}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter landscape fullscreen'}
            title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen / Landscape Mode'}
          >
            {isFullscreen ? <Minimize2 size={13} /> : <Maximize2 size={13} />}
            <span>{isFullscreen ? 'Exit' : 'Full'}</span>
          </button>

          {/* Unified Table Tools Menu (always visible on Desktop & Mobile — keeps topbar sleek while preserving 100% of features!) */}
          <div ref={mobileMenuRef} className="pk-mobile-more-wrap">
            <button
              type="button"
              className={`pk-btn pk-btn--more ${mobileMenuOpen || coachEnabled || showActionFeed || topDownFocus ? 'is-active' : ''}`}
              onClick={() => {
                soundEngine.playSelect();
                setMobileMenuOpen((v) => !v);
              }}
              aria-label="Table tools and features"
              aria-expanded={mobileMenuOpen}
              title="Table Tools: Bomb Pot, Coach, Ledger, Whiteboard, Log, View & Deck"
            >
              <MoreVertical size={14} />
              <span className="pk-more-label">Tools</span>
            </button>

            {mobileMenuOpen && (
              <div className="pk-mobile-menu" role="menu">
                <div className="pk-mobile-menu__head">
                  <span>Hand #{table.handNumber} · {table.smallBlind}/{table.bigBlind}</span>
                  <span className={sessionPnL >= 0 ? 'is-up' : 'is-down'}>
                    {sessionPnL >= 0 ? `+$${sessionPnL.toLocaleString()}` : `-$${Math.abs(sessionPnL).toLocaleString()}`} · {handsWon}W
                  </span>
                </div>
                <div className="pk-mobile-menu__grid">
                  {isMultiplayer && roomCode ? (
                    <button
                      type="button"
                      className="pk-menu-tile pk-menu-tile--accent"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleCopyInviteLink();
                      }}
                    >
                      <Copy size={14} />
                      <span>Copy {roomCode.toUpperCase()}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="pk-menu-tile pk-menu-tile--accent"
                      disabled={inviteBusy}
                      onClick={() => {
                        setMobileMenuOpen(false);
                        void handleInviteFriends();
                      }}
                    >
                      <Users size={14} />
                      <span>{inviteBusy ? 'Creating…' : 'Invite Friends'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`pk-menu-tile ${whiteboardOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setMobileMenuOpen(false);
                      setWhiteboardOpen(true);
                    }}
                  >
                    <Pencil size={14} />
                    <span>Whiteboard</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${topDownFocus ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setTopDownFocus((v) => !v);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Crosshair size={14} />
                    <span>{topDownFocus ? 'VR Seat View' : 'Overhead View'}</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${fourColorDeck ? 'is-active' : ''}`}
                    onClick={() => {
                      handleToggleFourColor();
                    }}
                  >
                    <Palette size={14} />
                    <span>{fourColorDeck ? '4-Color Deck' : '2-Color Deck'}</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${activeHighRoller ? 'is-active' : ''}`}
                    onClick={() => {
                      handleToggleStakes();
                      setMobileMenuOpen(false);
                    }}
                  >
                    <Sparkles size={14} />
                    <span>{activeHighRoller ? 'High Roller' : 'Street 25/50'}</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${showActionFeed ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setShowActionFeed((v) => !v);
                      setMobileMenuOpen(false);
                    }}
                  >
                    <ScrollText size={14} />
                    <span>Action Log</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${coachEnabled ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      handleToggleCoach();
                      setMobileMenuOpen(false);
                    }}
                  >
                    <GraduationCap size={14} />
                    <span>Poker Coach</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${ledgerOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setMobileMenuOpen(false);
                      setLedgerOpen(true);
                    }}
                  >
                    <Receipt size={14} />
                    <span>Room Ledger</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${clippingSec !== null ? 'is-active' : ''}`}
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleToggleClipRecording();
                    }}
                  >
                    <Film size={14} />
                    <span>{clippingSec !== null ? `Stop REC (${clippingSec}s)` : 'Clip 9:16'}</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${turboPace ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setTurboPace((v) => !v);
                    }}
                  >
                    <Sparkles size={14} />
                    <span>{turboPace ? '⚡ Turbo 2×' : '🐢 Chill Pace'}</span>
                  </button>
                  <button
                    type="button"
                    className="pk-menu-tile"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleBombPot();
                    }}
                  >
                    <Bomb size={14} />
                    <span>Bomb Pot 5×</span>
                  </button>
                  <button
                    type="button"
                    className={`pk-menu-tile ${soundboardOpen ? 'is-active' : ''}`}
                    onClick={() => {
                      soundEngine.playSelect();
                      setMobileMenuOpen(false);
                      setSoundboardOpen((v) => !v);
                    }}
                  >
                    <Megaphone size={14} />
                    <span>Viral SFX</span>
                  </button>
                  <button
                    type="button"
                    className="pk-menu-tile"
                    onClick={() => {
                      soundEngine.playSelect();
                      setMobileMenuOpen(false);
                      setSettingsOpen(true);
                    }}
                  >
                    <SlidersHorizontal size={14} />
                    <span>Poker Settings</span>
                  </button>
                  <button
                    type="button"
                    className="pk-menu-tile"
                    onClick={() => {
                      const next = !prefs.soundEnabled;
                      updatePrefs({ soundEnabled: next });
                      soundEngine.setEnabled(next);
                    }}
                  >
                    {prefs.soundEnabled ? <Volume2 size={14} /> : <VolumeX size={14} />}
                    <span>{prefs.soundEnabled ? 'Sound On' : 'Muted'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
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

        {/* Dopamine Screen-Edge Vignette Flash + Kinetic Win Popup */}
        {dopamineFlash && <div className={`pk-dopamine-flash is-${dopamineFlash}`} aria-hidden="true" />}
        {winPopup && (
          <div key={winPopup.id} className="pk-win-popup" aria-live="polite">
            <span className="pk-win-popup__amt">{winPopup.text}</span>
            <span className="pk-win-popup__sub">{winPopup.sub}</span>
          </div>
        )}

        {/* Quick VR Fun Toys (Collapsible Desktop Left Mini-Dock — Zero Viewport Clip!) */}
        {vrDockCollapsed ? (
          <button
            type="button"
            className="pk-vr-dock-expand"
            onClick={() => setVrDockCollapsed(false)}
            title="Open VR Parlor Toys & Free Roam"
          >
            🎮 VR Toys
          </button>
        ) : (
          <div className="pk-vr-fun-dock" aria-label="VR Poker Parlor Fun">
            <div className="pk-vr-fun-dock__head">
              <span className="pk-vr-fun-dock__eyebrow">VR PARLOR</span>
              <button
                type="button"
                className="pk-vr-fun-dock__collapse"
                onClick={() => setVrDockCollapsed(true)}
                title="Collapse VR Dock for unobstructed skyline view"
                aria-label="Collapse VR Dock"
              >
                ◀
              </button>
            </div>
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
                className="pk-fun-btn pk-fun-btn--punch"
                onClick={() => handlePunchOpponent()}
                title="Uppercut Boxing Punch (or Shift+Click any opponent!)"
              >
                <span>🥊 Punch</span>
              </button>
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--flip"
                onClick={() => handleThrowOutWindow()}
                title="Throw opponent straight through the 48th-floor glass window!"
              >
                <span>🪟 Yeet!</span>
              </button>
            </div>
            <div className="pk-vr-fun-dock__row">
              <button type="button" className="pk-fun-btn" onClick={handleTableSlam} title="Slam the poker table">
                <span>💥 Slam</span>
              </button>
              <button type="button" className="pk-fun-btn pk-fun-btn--flip" onClick={handleTableFlip} title="Dramatic Table Flip shockwave!">
                <span>🪑 Flip!</span>
              </button>
              <button type="button" className="pk-fun-btn" onClick={handleChairSpin} title="180° Superstitious Chair Spin">
                <span>🌀 Spin</span>
              </button>
              <button type="button" className="pk-fun-btn" onClick={handleTauntOpponent} title="Megaphone Rant & Taunt">
                <span>🤬 Taunt</span>
              </button>
            </div>
            <div className="pk-vr-fun-dock__row">
              <button type="button" className="pk-fun-btn pk-fun-btn--chips" onClick={handleShuffleChips} title="Fidget: Riffle-Shuffle Your Chips!">
                <span>🪙 Riffle</span>
              </button>
              <button type="button" className="pk-fun-btn pk-fun-btn--chips" onClick={handleFlickChip} title="Flick a Chip Across the Felt!">
                <span>🎯 Flick</span>
              </button>
              <button type="button" className="pk-fun-btn pk-fun-btn--dance" onClick={handleBluffDance} title="Bluff Emote Dance & Flex!">
                <span>🕺 Bluff!</span>
              </button>
            </div>
            <div className="pk-vr-fun-dock__row">
              <button type="button" className="pk-fun-btn" onClick={() => handleThrowProp('cash')}>
                <span>💵 Rain</span>
              </button>
              <button type="button" className="pk-fun-btn" onClick={() => handleThrowProp('pie')}>
                <span>🥧 Pie</span>
              </button>
              <button type="button" className="pk-fun-btn" onClick={() => handleThrowProp('chicken')} title="Yeet Rubber Chicken">
                <span>🐔 Yeet</span>
              </button>
              <button type="button" className="pk-fun-btn" onClick={handlePartyPop} title="Confetti Celebration">
                <span>🎉</span>
              </button>
            </div>
            <div className="pk-vr-fun-dock__row">
              <button
                type="button"
                className={`pk-fun-btn pk-fun-btn--roam ${isFreeWalking ? 'is-active' : ''}`}
                onClick={() => toggleFreeWalk()}
                title="Stand up & walk around the 3D Cyberpunk Penthouse (WASD + Shift Sprint + C Crouch + Space Jump + Drag Look)"
              >
                <span>{isFreeWalking ? '🪑 Sit Down (F)' : '🚶 VR Free Roam'}</span>
              </button>
            </div>
          </div>
        )}

        {isFreeWalking && (
          <>
            <div className="pk-fps-reticle" aria-hidden="true" />
            {roamPrompt && (
              <button type="button" className="pk-roam-interact-pill" onClick={handleRoamInteract}>
                {roamPrompt.label}
              </button>
            )}
            <div className="pk-freeroam-bar" role="toolbar" aria-label="360° Poker Penthouse Freeroam">
              <span>🚶 <strong>ROAMING</strong> · WASD · Shift Sprint · C Crouch · Space Jump · E Interact · Drag Look</span>
              <button type="button" className="pk-btn pk-btn--invite" onClick={() => toggleFreeWalk(false)}>
                🪑 Sit Down (F)
              </button>
            </div>
          </>
        )}

        {bluffBanner && (
          <div className={`pk-bluff-banner ${isFreeWalking ? 'is-roaming' : ''}`} role="status">
            {bluffBanner}
          </div>
        )}

        {soundboardOpen && (
          <div className="pk-soundboard-popover" role="dialog" aria-label="Viral Soundboard">
            <div className="pk-soundboard-head">
              <span>📢 Viral Parlor Soundboard (F1–F6)</span>
              <button type="button" onClick={() => setSoundboardOpen(false)} aria-label="Close Soundboard">
                <X size={13} />
              </button>
            </div>
            <div className="pk-soundboard-grid">
              <button type="button" className="pk-sfx-btn" onClick={() => handleSoundboard('huat')}>🧧 HUAT AH! <kbd>F1</kbd></button>
              <button type="button" className="pk-sfx-btn" onClick={() => handleSoundboard('allin')}>🔥 ALL-IN LAH! <kbd>F2</kbd></button>
              <button type="button" className="pk-sfx-btn" onClick={() => handleSoundboard('scammer')}>🚨 SCAMMER! <kbd>F3</kbd></button>
              <button type="button" className="pk-sfx-btn" onClick={() => handleSoundboard('vine_boom')}>🤨 VINE BOOM <kbd>F4</kbd></button>
              <button type="button" className="pk-sfx-btn" onClick={() => handleSoundboard('airhorn')}>📯 AIRHORN <kbd>F5</kbd></button>
              <button type="button" className="pk-sfx-btn" onClick={() => handleSoundboard('emotional_damage')}>💀 EMOTIONAL DMG <kbd>F6</kbd></button>
            </div>
          </div>
        )}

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
                className="pk-fun-btn pk-fun-btn--punch"
                onClick={() => {
                  handlePunchOpponent();
                  setMobileFunOpen(false);
                }}
              >
                🥊 Punch
              </button>
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--flip"
                onClick={() => {
                  handleThrowOutWindow();
                  setMobileFunOpen(false);
                }}
              >
                🪟 Yeet!
              </button>
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--flip"
                onClick={() => {
                  handleTableFlip();
                  setMobileFunOpen(false);
                }}
              >
                🪑 Flip!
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
                  handleChairSpin();
                  setMobileFunOpen(false);
                }}
              >
                🌀 Spin
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handleTauntOpponent();
                  setMobileFunOpen(false);
                }}
              >
                🤬 Taunt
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
                  handleThrowProp('pie');
                  setMobileFunOpen(false);
                }}
              >
                🥧 Pie
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handleThrowProp('chicken');
                  setMobileFunOpen(false);
                }}
              >
                🐔 Yeet
              </button>
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--chips"
                onClick={() => {
                  handleShuffleChips();
                  setMobileFunOpen(false);
                }}
              >
                🪙 Riffle
              </button>
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--chips"
                onClick={() => {
                  handleFlickChip();
                  setMobileFunOpen(false);
                }}
              >
                🎯 Flick
              </button>
              <button
                type="button"
                className="pk-fun-btn pk-fun-btn--dance"
                onClick={() => {
                  handleBluffDance();
                  setMobileFunOpen(false);
                }}
              >
                🕺 Bluff!
              </button>
              <button
                type="button"
                className="pk-fun-btn"
                onClick={() => {
                  handlePartyPop();
                  setMobileFunOpen(false);
                }}
              >
                🎉 Party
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

        {/* Opponent Seat Badges — hidden during 360° Free Roam so skyline & HUD NEVER overlap! */}
        {!isFreeWalking && (
        <div className={`pk-opponents-layer ${table.players.length > 4 ? 'is-fullring' : ''}`}>
          {table.players.slice(1).map((p) => {
            const seatIdx = p.seat;
            const n = table.players.length;
            const isActing = table.actionSeat === seatIdx;
            const isWin = winnerSeatSet.has(seatIdx);
            const showCards = revealContenderCards && !p.folded && p.holeCards.length === 2;
            const oppEval =
              showCards && table.community.length >= 3
                ? evaluateBestHand([...p.holeCards, ...table.community])
                : null;
            const serverSeat = relToServerSeat(seatIdx, viewerSeat, n);
            const oppGuestId =
              p.guestId ?? mpRoom?.seats.find((s) => s.seat === serverSeat)?.guestId ?? null;
            const oppVideoStream = oppGuestId
              ? voiceBridge.videoStreamsByGuestId[oppGuestId]
              : undefined;
            const oppVoiceEntry = oppGuestId
              ? mpRoom?.voiceParticipants.find((vp) => vp.guestId === oppGuestId)
              : undefined;
            const posClass =
              n <= 4
                ? seatIdx === 3
                  ? 'left'
                  : seatIdx === 2
                    ? 'top'
                    : 'right'
                : `ring-${n}-${seatIdx}`;
            return (
              <div
                key={seatIdx}
                className={`pk-seat-badge pk-seat-badge--${posClass} ${isActing ? 'is-acting' : ''} ${
                  isWin ? 'is-winner' : ''
                } ${p.folded ? 'is-folded' : ''}`}
              >
                <div className="pk-seat-badge__head">
                  <span className="pk-seat-badge__name">{p.name}</span>
                  <span
                    className={`pk-role-pill ${
                      isMultiplayer && mpRoom && mpRoom.seats[serverSeat] && !mpRoom.seats[serverSeat]!.isBot
                        ? 'is-human'
                        : 'is-bot'
                    }`}
                  >
                    {isMultiplayer && mpRoom && mpRoom.seats[serverSeat] && !mpRoom.seats[serverSeat]!.isBot
                      ? 'LIVE'
                      : 'BOT'}
                  </span>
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
                    <button
                      type="button"
                      className="pk-seat-badge__slap"
                      onClick={() => handleThrowOutWindow(seatIdx)}
                      title={`Throw ${p.name} out the 48th-floor window!`}
                      aria-label={`Throw ${p.name} out the window`}
                    >
                      🪟
                    </button>
                  </div>
                </div>
                <div className="pk-seat-badge__tags">
                  {table.dealerSeat === seatIdx && <span className="pk-tag pk-tag--dealer">D</span>}
                  {table.smallBlindSeat === seatIdx && <span className="pk-tag pk-tag--blind">SB</span>}
                  {table.bigBlindSeat === seatIdx && <span className="pk-tag pk-tag--blind">BB</span>}
                  {isActing && table.street !== 'showdown' && !p.isBot && (
                    <span className={`pk-countdown-pill ${turnSecLeft <= 5 ? 'is-urgent' : turnSecLeft <= 8 ? 'is-warn' : ''}`}>
                      ⏱ {turnSecLeft}s
                    </span>
                  )}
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
                        position={getSeatOvalPose(seatIdx, n).chaosSide}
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
        )}

        {/* Status / Showdown Celebration Toast (Hidden during Free Roam for zero overlap!) */}
        {!isFreeWalking && (
          <div
            className={`pk-status-toast ${playerWonShowdown ? 'is-win' : ''} ${
              table.isAllInRunout ? 'is-runout' : ''
            } ${revealContenderCards && table.players[2] && !table.players[2].folded ? 'has-top-reveal' : ''}`}
            role="status"
          >
            {table.statusLine}
          </div>
        )}

        {/* Bottom Poker Control Dock (Measured via ResizeObserver for 3D camera.setViewOffset!) */}
        <div ref={dockRef} className="pk-bottom-dock">
          {table.secondBoard && table.secondBoard.length > 0 && (
            <div className="pk-board2-strip" aria-label="Run It Twice Board 2">
              <span className="pk-board2-strip__label">2× BOARD 2</span>
              {table.secondBoard.map((card) => (
                <PokerCard2D
                  key={card.id}
                  card={card}
                  size="xs"
                  fourColor={fourColorDeck}
                  highlighted={table.street === 'showdown' && winningCardSet.has(card.id)}
                />
              ))}
            </div>
          )}
          {/* Compact 2D mini-cards board strip on narrow/mobile screens (hidden on desktop where 3D cards shine!) */}
          {table.community.length > 0 && (
            <div className="pk-community-strip" aria-label="Community Board Cards">
              <span className="pk-community-strip__label">{table.isBombPot ? '💣 BOMB' : table.street}</span>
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
                  {editingName ? (
                    <form
                      className="pk-name-inline-form"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void handleSaveName();
                      }}
                    >
                      <input
                        type="text"
                        value={nameDraft}
                        maxLength={20}
                        autoFocus
                        onChange={(e) => setNameDraft(e.target.value)}
                        onBlur={() => void handleSaveName()}
                        aria-label="Edit your display name"
                      />
                    </form>
                  ) : (
                    <button
                      type="button"
                      className="pk-name-edit-btn"
                      onClick={() => {
                        setNameDraft(me.name);
                        setEditingName(true);
                      }}
                      title="Tap to change your display name"
                    >
                      <span>{me.name}</span>
                      <span className="pk-name-edit-btn__ico" aria-hidden="true">✏️</span>
                    </button>
                  )}
                  <span className="pk-role-pill is-human">YOU</span>
                  {table.dealerSeat === 0 && <span className="pk-tag pk-tag--dealer">D</span>}
                  {table.smallBlindSeat === 0 && <span className="pk-tag pk-tag--blind">SB</span>}
                  {table.bigBlindSeat === 0 && <span className="pk-tag pk-tag--blind">BB</span>}
                  {winStreak >= 2 && (
                    <span className="pk-tag pk-tag--streak">
                      {winStreak >= 3 ? `👑 ${winStreak}× ON FIRE` : `🔥 ${winStreak}× STREAK`}
                    </span>
                  )}
                  {isMyTurn && (
                    <span className={`pk-countdown-pill ${turnSecLeft <= 5 ? 'is-urgent' : turnSecLeft <= 8 ? 'is-warn' : ''}`}>
                      YOUR TURN · {turnSecLeft}s
                    </span>
                  )}
                </div>
                {isMyTurn && (
                  <div className="pk-countdown-bar" aria-hidden="true">
                    <div
                      className={`pk-countdown-bar__fill ${turnSecLeft <= 5 ? 'is-urgent' : turnSecLeft <= 8 ? 'is-warn' : ''}`}
                      style={{
                        width: `${Math.min(100, Math.max(0, (turnSecLeft / Math.max(1, Math.round(mpTurnDurationMs / 1000))) * 100))}%`,
                      }}
                    />
                  </div>
                )}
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
                {!me.folded && showPotOdds && (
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
                        ? `Rebuy $${(table.startingChips || (activeHighRoller ? 10000 : 1000)).toLocaleString()} & Deal Next`
                        : autoDealSec !== null
                          ? `Deal Next (${autoDealSec}s · Space)`
                          : 'Deal Next Hand (Space)'}
                    </span>
                  </button>
                  {!isMultiplayer && me.chips >= table.bigBlind && (
                    <button
                      type="button"
                      className="pk-act-btn pk-act-btn--pause"
                      onClick={() => setAutoDealPaused((p) => !p)}
                      title={autoDealPaused ? 'Resume 3s Auto-Deal' : 'Pause Auto-Deal to inspect showdown'}
                    >
                      <span>{autoDealPaused ? '▶ Auto' : '⏸ Pause'}</span>
                    </button>
                  )}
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
                      <div className="pk-raise-presets">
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
                      </div>
                      <div className="pk-raise-slider-row">
                        <button
                          type="button"
                          className="pk-step-btn"
                          aria-label="Decrease bet"
                          disabled={raiseInput <= legal.minRaiseTo}
                          onClick={() => {
                            const step = Math.max(5, table.smallBlind);
                            setRaiseInput((v) => Math.max(legal.minRaiseTo, v - step));
                            soundEngine.playSelect();
                          }}
                        >
                          <Minus size={12} />
                        </button>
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
                        <button
                          type="button"
                          className="pk-step-btn"
                          aria-label="Increase bet"
                          disabled={raiseInput >= legal.maxRaiseTo}
                          onClick={() => {
                            const step = Math.max(5, table.smallBlind);
                            setRaiseInput((v) => Math.min(legal.maxRaiseTo, v + step));
                            soundEngine.playSelect();
                          }}
                        >
                          <Plus size={12} />
                        </button>
                        <span className="pk-sizing-badge">{raiseSizingBadge}</span>
                      </div>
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
                        <span className="pk-act-btn__label">Fold</span>
                        <kbd className="pk-kbd">F</kbd>
                      </button>
                    )}
                    {legal.canCheck && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--check"
                        onClick={() => handlePlayerAction('check')}
                        title="Shortcut: C or Space"
                      >
                        <span className="pk-act-btn__label">Check</span>
                        <kbd className="pk-kbd">C</kbd>
                      </button>
                    )}
                    {legal.canCall && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--check"
                        onClick={() => handlePlayerAction('call')}
                        title="Shortcut: C or Space"
                      >
                        <span className="pk-act-btn__label">
                          {legal.isAllInCall ? 'Call All-In' : 'Call'}
                        </span>
                        <span className="pk-act-btn__amt">${legal.callAmount.toLocaleString()}</span>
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
                          <span className="pk-act-btn__label">
                            {table.currentBet === 0 ? 'Bet' : 'Raise'}
                          </span>
                          <span className="pk-act-btn__amt">${raiseInput.toLocaleString()}</span>
                          <kbd className="pk-kbd">R</kbd>
                        </button>
                        <button
                          type="button"
                          className="pk-act-btn pk-act-btn--allin"
                          onClick={() => handlePlayerAction('raise', legal.maxRaiseTo)}
                          title="Shortcut: A"
                        >
                          <span className="pk-act-btn__label">ALL-IN</span>
                          <span className="pk-act-btn__amt">${legal.maxRaiseTo.toLocaleString()}</span>
                          <kbd className="pk-kbd">A</kbd>
                        </button>
                      </>
                    )}
                  </div>
                </>
              ) : (
                <div className="pk-action-row">
                  <span className="pk-pill">
                    {table.actionSeat !== null
                      ? table.players[table.actionSeat]?.isBot
                        ? `${table.players[table.actionSeat]?.name ?? 'Opponent'} is thinking…`
                        : `${table.players[table.actionSeat]?.name ?? 'Opponent'} is thinking… (${turnSecLeft}s)`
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

        {/* Compact Floating Table Chat Bar (works live in multiplayer + solo) */}
        <div className="pk-chat-dock">
          {chatOpen ? (
            <div className="pk-chat-panel" role="dialog" aria-label="Table Chat">
              <div className="pk-chat-panel__head">
                <span>💬 Table Chat</span>
                <button
                  type="button"
                  className="pk-chat-panel__close"
                  onClick={() => setChatOpen(false)}
                  aria-label="Close chat"
                >
                  ✕
                </button>
              </div>
              <div className="pk-chat-panel__list">
                {allChatMessages.length === 0 ? (
                  <div className="pk-chat-panel__empty">No messages yet — say hi!</div>
                ) : (
                  allChatMessages.map((m) => (
                    <div key={m.id} className="pk-chat-msg">
                      <span className={`pk-role-pill ${m.isBot ? 'is-bot' : 'is-human'}`}>
                        {m.isBot ? 'BOT' : 'LIVE'}
                      </span>
                      <span className="pk-chat-msg__who">{m.senderName}:</span>
                      <span>{m.text}</span>
                    </div>
                  ))
                )}
              </div>
              <form className="pk-chat-panel__form" onSubmit={handleSendPokerChat}>
                <input
                  type="text"
                  value={chatInput}
                  maxLength={200}
                  placeholder="Type a message…"
                  onChange={(e) => setChatInput(e.target.value)}
                />
                <button type="submit">Send</button>
              </form>
            </div>
          ) : (
            <button
              type="button"
              className="pk-chat-fab"
              onClick={() => {
                setChatOpen(true);
                setUnreadChat(0);
              }}
              title="Open Table Chat"
              aria-label="Open Table Chat"
            >
              💬
              {unreadChat > 0 && <span className="pk-chat-fab__badge">{unreadChat}</span>}
            </button>
          )}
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
        {/* Live On-The-Spot Poker Teacher / Coach HUD + Cheat Sheet */} 
        {coachEnabled && coachAdvice && (
          <aside className="pk-coach-card" aria-label="Poker Teacher Coach">
            <div className="pk-coach-card__top">
              <span className={`pk-coach-badge pk-coach-badge--${coachAdvice.badgeTone}`}>
                🎓 {coachAdvice.action}
              </span>
              <strong className="pk-coach-card__headline">{coachAdvice.headline}</strong>
              <span className="pk-coach-card__eq">~{coachAdvice.equityPct}% Eq</span>
              {coachAdvice.recommendedAmount !== null && legal.canRaise && coachAdvice.badgeTone === 'raise' && (
                <button
                  type="button"
                  className="pk-coach-apply-btn"
                  onClick={() => {
                    soundEngine.playSelect();
                    setRaiseInput(coachAdvice.recommendedAmount!);
                  }}
                >
                  Use ${coachAdvice.recommendedAmount.toLocaleString()}
                </button>
              )}
              <button
                type="button"
                className="pk-coach-sheet-btn"
                onClick={() => setCheatSheetOpen((v) => !v)}
                title="Toggle Poker Cheat Sheet"
              >
                <BookOpen size={12} />
                <span>{cheatSheetOpen ? 'Hide Sheet' : 'Cheat Sheet'}</span>
              </button>
            </div>
            <div className="pk-coach-card__reason">
              <span>{coachAdvice.reason}</span>
              <em> · Tip: {coachAdvice.cheatTip}</em>
            </div>
            {cheatSheetOpen && (
              <div className="pk-coach-sheet">
                <div><strong>Rankings (Best→Worst):</strong> Royal Flush &gt; Straight Flush &gt; Quads &gt; Full House &gt; Flush &gt; Straight &gt; Trips &gt; 2 Pair &gt; 1 Pair &gt; High Card</div>
                <div><strong>Bet Sizing:</strong> Open 2.5–3× BB preflop · Value Bet 60–75% Pot · Semi-Bluff 50% Pot · Rule of 2 &amp; 4: Outs × 4 (Flop) or × 2 (Turn) = Hit %</div>
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Interactive Parlor Whiteboard, Poker Settings & Room Ledger Modals */}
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
          <PokerSettingsModal
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            feltTheme={feltTheme}
            onChangeFeltTheme={handleChangeFeltTheme}
            fourColorDeck={fourColorDeck}
            onToggleFourColor={handleToggleFourColor}
            highRoller={activeHighRoller}
            onToggleStakes={handleToggleStakes}
            topDownFocus={topDownFocus}
            onToggleTopDown={() => setTopDownFocus((v) => !v)}
            showPotOdds={showPotOdds}
            onTogglePotOdds={() => setShowPotOdds((v) => !v)}
            coachEnabled={coachEnabled}
            onToggleCoach={handleToggleCoach}
            runItTwice={runItTwice}
            onToggleRunItTwice={handleToggleRunItTwice}
            isMultiplayer={isMultiplayer}
            currentStartingChips={table.startingChips}
            currentSmallBlind={table.smallBlind}
            currentBigBlind={table.bigBlind}
            currentSeatCount={table.players.length}
            onApplyCustomGame={handleApplyCustomGame}
          />
        )}
        {ledgerOpen && (
          <PokerLedgerModal
            open={ledgerOpen}
            onClose={() => setLedgerOpen(false)}
            roomLabel={isMultiplayer && roomCode ? `Room ${roomCode.toUpperCase()}` : `${table.players.length}-Max Table`}
            handsPlayed={table.handNumber}
            rows={ledgerRows}
            onResetLedger={handleResetLedger}
          />
        )}
      </Suspense>
    </div>
  );
}
