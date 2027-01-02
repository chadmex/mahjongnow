import React, { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Crosshair,
  Eye,
  Footprints,
  Hand,
  Mic,
  MicOff,
  Palette,
  Shield,
  Siren,
  Sparkles,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import {
  SEAT_WINDS,
  WIND_LABELS,
  formatTileName,
  formatTileShort,
} from '@mahjongnow/engine';
import type {
  AnimalKind,
  ClientRoomState,
  DiceMaterialId,
  DiceRollEvent,
  Meld,
  OramaFlowerKind,
  SeatActivityKind,
  SeatIndex,
  SeatPresence,
  TileInstance,
  TileKind,
  VrAvatarHat,
  VrAvatarFace,
  VrAvatarStyle,
  VrEmoteKind,
  WhiteboardStroke,
} from '@mahjongnow/engine';
import { MahjongTile } from '../MahjongTile';
import { BonusMahjongTile, isSeatMatchingFlower } from '../BonusTile';
import { AvatarVideoBubble } from '../AvatarVideoBubble';
import { KowloonSealBadge, RankTabletBadge } from '../icons/ParlorGlyphs';
import { useTheme } from '../../theme/ThemeContext';
import { DEPTH_LEVEL_VARS, FELT_PRESETS, TILE_BACK_PRESETS, clampTableZoom } from '../../theme/themes';
import { soundEngine } from '../../lib/sound';
import { ambientRadio } from '../../lib/ambientRadio';
import type { ActiveClipRecorder } from '../../lib/clipRecorder';
import {
  applyDocumentGraphicsTier,
  estimateGraphicsTier,
  resolveGraphicsTier,
} from '../../lib/graphicsTier';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';
import type {
  ChaosEventKind,
  IncomingChaosEvent,
  IncomingTableReaction,
} from '../../lib/useRoomSocket';
import type { ChaosSide, VrChaosPropKind, VrChaosSystem } from './vrChaosScene';
import type { RankOrdinal } from '../../lib/arcadeRank';
import '../../styles/table3d.css';
import type { ParlorWorld } from './parlorWorld';
import type { ParlorHdriRig } from './hdriEnvironment';
import type {
  ClerestorySunbeams,
  FeltVelvetShaderHandle,
  GameplayBurstSystem,
  LanternGlowHalos,
  ParlorDustMotes,
  VolumetricLightCone,
} from './parlorShaders';
import {
  createBrushedBrassRoughnessMap,
  createContactShadowTexture,
  createDieFaceTexture,
  createFeltAoMap,
  createFeltRoughnessMap,
  createFeltTexture,
  createIvoryRoughnessMap,
  createWoodBumpMap,
  createWoodRoughnessMap,
  createWoodTexture,
  drawCenterCompassCanvas,
  getCachedBonusTileFaceMaterial,
  getCachedTileBackTexture,
  getCachedTileFaceMaterial,
} from './tileTextures';

let parlorWorldModulePromise: Promise<typeof import('./parlorWorld')> | null = null;
function loadParlorWorldModule(): Promise<typeof import('./parlorWorld')> {
  parlorWorldModulePromise ??= import('./parlorWorld');
  return parlorWorldModulePromise;
}

let hdriEnvironmentModulePromise: Promise<typeof import('./hdriEnvironment')> | null = null;
function loadHdriEnvironmentModule(): Promise<typeof import('./hdriEnvironment')> {
  hdriEnvironmentModulePromise ??= import('./hdriEnvironment');
  return hdriEnvironmentModulePromise;
}

let parlorShadersModulePromise: Promise<typeof import('./parlorShaders')> | null = null;
function loadParlorShadersModule(): Promise<typeof import('./parlorShaders')> {
  parlorShadersModulePromise ??= import('./parlorShaders');
  return parlorShadersModulePromise;
}

const LazyWhiteboardOverlay = lazy(() =>
  import('../WhiteboardOverlay').then((m) => ({ default: m.WhiteboardOverlay })),
);
const LazyParlorWardrobeSelector = lazy(() =>
  import('../ParlorWardrobeDrawer').then((m) => ({ default: m.ParlorWardrobeSelector })),
);

let vrChaosModulePromise: Promise<typeof import('./vrChaosScene')> | null = null;
function loadVrChaosModule(): Promise<typeof import('./vrChaosScene')> {
  vrChaosModulePromise ??= import('./vrChaosScene');
  return vrChaosModulePromise;
}
import {
  STAND_D,
  STAND_H,
  STAND_W,
  TILE_D,
  TILE_H,
  TILE_W,
  getSharedTileGeometries,
} from './tileGeometry';

interface MahjongTable3DProps {
  room: ClientRoomState;
  selectedTileId: number | null;
  canDiscard: boolean;
  chaosMode?: boolean;
  chaosEvents?: IncomingChaosEvent[];
  externalFlipNonce?: number;
  avatarStyle?: VrAvatarStyle;
  onUpdateAvatarStyle?: (style: VrAvatarStyle) => void;
  riichiAllowedTileIds?: Set<number> | null;
  lockedTileId?: number | null;
  illegalDiscardTileIds?: Set<number> | null;
  highlightedTileKind?: TileKind | null;
  speakingGuestIds?: Set<string>;
  videoStreamsByGuestId?: Record<string, MediaStream>;
  seatReactions?: Record<string, IncomingTableReaction>;
  seatPresences?: Record<string, SeatPresence>;
  onSelectTile: (tileId: number | null) => void;
  onHoverTile?: (kind: TileKind | null) => void;
  onDiscardTile: (tileId: number) => void;
  onSendChaos?: (
    kind: ChaosEventKind,
    targetSeat: SeatIndex | null,
    tileKind?: TileKind,
    extra?: {
      stingerId?: string;
      comboCount?: number;
      rantText?: string;
      originPos?: [number, number, number];
    },
  ) => void;
  onSendPresence?: (payload: {
    activity: SeatActivityKind;
    detail?: string | null;
    holdingProp?: string | null;
    aimTargetSeat?: SeatIndex | null;
    lookX?: number;
    lookY?: number;
    roamX?: number;
    roamY?: number;
    roamZ?: number;
    roamRotY?: number;
    emote?: VrEmoteKind | null;
  }) => void;
  onSendWhiteboardStroke?: (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => void;
  onSendWhiteboardClear?: () => void;
  whiteboardOpen?: boolean;
  onToggleWhiteboard?: (open: boolean) => void;
  whiteboardStrokes?: readonly WhiteboardStroke[];
  onSendReaction?: (emoji: string, label: string) => void;
  onTriggerRaid?: (kind: 'police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb') => void;
  onRaidHide?: () => void;
  onPassRaidBomb?: (targetSeat: SeatIndex) => void;
  onStartRoulette?: () => void;
  onPullRoulette?: (target: SeatIndex | 'self') => void;
  onCallBluff?: (targetSeat: SeatIndex, claim: 'tenpai' | 'bluff') => void;
  onVoiceEffect?: (effect: 'normal' | 'helium' | 'demon', durationMs?: number) => void;
  onEnterChaos?: () => void;
  onExitChaos?: () => void;
  onFallbackToClub?: () => void;
  /** Standing rank (1st..4th) per seat for enamel corner rank pills */
  seatRanks?: Record<SeatIndex, RankOrdinal>;
  /** Strict #1 leader seat for floating 3D Gold Crown */
  leaderSeat?: SeatIndex | null;
  /** True during Sea-Bottom Last 16 tiles for subtle crimson rim glow */
  isFinalLap?: boolean;
  /** Optimistic frame-0 local discard launched before WS roundtrip confirms */
  optimisticDiscard?: { tileId: number; kind: TileKind; startedAt: number } | null;
  /** Latest server-authoritative 2-or-3 dice throw event (animates 3D physics + wall break) */
  liveDiceRoll?: DiceRollEvent | null;
  /** Called when the player clicks the 3D dice on the center hub */
  onRequestDiceRoll?: () => void;
  /** Server clock skew (serverNow - Date.now()) for accurate 3D LED shot clock */
  clockOffsetMs?: number;
  /** Kau Cim Fortune Tube mounted cleanly inside the right HUD column */
  itemBoxNode?: React.ReactNode;
  /** Exposes instant local+WS chaos trigger for external controls like ArcadeItemBox */
  externalChaosActionRef?: React.MutableRefObject<
    ((kind: ChaosEventKind, targetSeat: SeatIndex | null) => void) | null
  >;
  /** Floating bottom HUD (Action Dock + AI Coach + Player Tile Rack) stacked cleanly over the full-bleed 3D room */
  bottomHud?: React.ReactNode;
  /** Optional external sibling bottom HUD ref (avoids re-rendering MahjongTable3D on every rack/turn update!) */
  bottomHudRef?: React.RefObject<HTMLDivElement | null>;
  /** Optional extra overlay stacked cleanly inside the right HUD column below Last Discard (e.g. Loan Shark toast) */
  rightColumnExtra?: React.ReactNode;
}

const EMPTY_STROKES: readonly WhiteboardStroke[] = [];

const WEAPON_LABEL: Record<ArmedChaosWeapon, string> = {
  slap: 'Backhand Slap',
  pop_gun: 'Parlor Revolver',
  chair_throw: 'Folding Chair',
  bottle_smash: 'Beer Bottle',
  rude_finger: 'Censor Hand',
  slipper: 'Flying Slipper',
  pie: 'Cream Pie',
  tomato: 'Ripe Tomato',
  coffee: 'Hot Kopi',
  duck: 'Rubber Duck',
  boba: 'Iced Boba',
  plunger: 'Toilet Plunger',
  cash: 'Cash Cannon',
  chicken: 'Rubber Chicken',
  firecracker: 'Firecrackers',
  incense: 'Lucky Incense',
  ricochet_duck: 'Ricochet Duck',
  throw_out_window: 'Throw Out Window',
};

const PARLOR_TOY_TIPS: Record<string, { emoji: string; label: string }> = {
  whiteboard: { emoji: '🎨', label: 'Click whiteboard to doodle together' },
  light_switch: { emoji: '💡', label: 'Click light switch for Parlor Blackout' },
  lucky_cat: { emoji: '🐱', label: 'Tap Lucky Cat for Tsumo luck' },
  dim_sum: { emoji: '🥟', label: 'Open steamer for fresh dim sum' },
  dice_roll: { emoji: '🎲', label: 'Click ivory dice to roll' },
  fan_crank: { emoji: '🌀', label: 'Click ceiling fan to turbo-spin' },
  boss_npc: { emoji: '🍲', label: 'Click Boss Ah Fatt to spill his milk tea!' },
};

type RelSide = 'bottom' | 'right' | 'top' | 'left';
type FreeroamSpot = 'seat' | 'switch' | 'peek_left' | 'peek_top' | 'peek_right';
type ArmedChaosWeapon =
  | 'slap'
  | 'pop_gun'
  | 'chair_throw'
  | 'bottle_smash'
  | 'rude_finger'
  | 'slipper'
  | 'pie'
  | 'tomato'
  | 'coffee'
  | 'duck'
  | 'boba'
  | 'plunger'
  | 'cash'
  | 'chicken'
  | 'firecracker'
  | 'incense'
  | 'ricochet_duck'
  | 'throw_out_window';

const WEAPON_EMOJI: Record<ArmedChaosWeapon, string> = {
  slap: '👋',
  pop_gun: '🔫',
  chair_throw: '🪑',
  bottle_smash: '🍾',
  rude_finger: '🖕',
  slipper: '🩴',
  pie: '🥧',
  tomato: '🍅',
  coffee: '☕',
  duck: '🦆',
  boba: '🧋',
  plunger: '🪠',
  cash: '💵',
  chicken: '🐔',
  firecracker: '🧨',
  incense: '🪔',
  ricochet_duck: '🪃',
  throw_out_window: '🪟',
};

const SCOLD_RANTS: readonly { id: string; short: string; text: string }[] = [
  { id: 'diu', short: 'DIU #@!%', text: '🤬 DIU!! #@!$%!!' },
  { id: 'knn', short: 'KNN FASTER', text: '🤬 KNN!! PLAY FASTER!!' },
  { id: 'wahlan', short: 'WAH LAN EH', text: '🤬 WAH LAN EH @#$%!!' },
  { id: 'pokgai', short: 'POK GAI!!', text: '🤬 POK GAI!! MY TILE!!' },
  { id: 'rigged', short: 'RIGGED #@!', text: '🤬 RIGGED PARLOR #@!%!!' },
  { id: 'hurry', short: 'HURRY #@!', text: '🤬 DISCARD ALREADY #@!%!!' },
];

const VR_EMOTES: readonly { id: VrEmoteKind; emoji: string; label: string }[] = [
  { id: 'dance', emoji: '💃', label: 'Dance' },
  { id: 'tpose', emoji: '🧍', label: 'T-Pose' },
  { id: 'ragdoll', emoji: '💀', label: 'Flop' },
  { id: 'rude_finger', emoji: '🖕', label: 'Censor' },
];

/** Rotates local freeroam (x, z, yaw) from sender's seat perspective into viewer's seat perspective. */
function transformRoamPose(
  lx: number,
  lz: number,
  lyaw: number,
  fromSeat: SeatIndex,
  toSeat: SeatIndex,
): { x: number; z: number; rotY: number } {
  const k = ((fromSeat - toSeat) % 4 + 4) % 4;
  const a = (k * Math.PI) / 2;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const x = lx * c + lz * s;
  const z = -lx * s + lz * c;
  // Camera looks along (-sin(lyaw), -cos(lyaw)); rotate that look vector by `a` and point avatar +Z along it!
  const dx = -Math.sin(lyaw + a);
  const dz = -Math.cos(lyaw + a);
  return { x, z, rotY: Math.atan2(dx, dz) };
}

const VR_HAT_OPTIONS: { id: VrAvatarHat; emoji: string; label: string }[] = [
  { id: 'propeller', emoji: '🧢', label: 'Propeller' },
  { id: 'straw', emoji: '👒', label: 'Uncle Straw' },
  { id: 'cone', emoji: '🎉', label: 'Party Cone' },
  { id: 'dragon_tile', emoji: '🀄', label: 'Giant 中' },
  { id: 'crown', emoji: '👑', label: 'King Crown' },
  { id: 'frog', emoji: '🐸', label: 'Frog Hat' },
  { id: 'pot', emoji: '🍲', label: 'Shame Pot' },
];

const VR_FACE_OPTIONS: { id: VrAvatarFace; emoji: string; label: string }[] = [
  { id: 'shades', emoji: '🕶️', label: 'Boss Shades' },
  { id: 'stache', emoji: '🥸', label: 'Uncle Stache' },
  { id: 'clown', emoji: '🤡', label: 'Clown Nose' },
  { id: 'googly', emoji: '🤪', label: 'Derp Eyes' },
];

const VR_SHIRT_COLORS = ['#b82e24', '#167050', '#5c35b0', '#b5600a', '#1e4db8', '#a61f5c', '#1f242c'];

const SOUNDBOARD_STINGERS: { id: 'airhorn' | 'trombone' | 'crickets' | 'gong'; emoji: string; label: string }[] = [
  { id: 'airhorn', emoji: '📢', label: 'Airhorn' },
  { id: 'trombone', emoji: '🎺', label: 'Sad Horn' },
  { id: 'crickets', emoji: '🦗', label: 'Crickets' },
  { id: 'gong', emoji: '🥁', label: 'Gong' },
];

const QUICK_SHOUTS: { emoji: string; text: string }[] = [
  { emoji: '🤬', text: 'RIGGED!' },
  { emoji: '😱', text: 'MY TILE!!' },
  { emoji: '💸', text: 'PAY UP!' },
  { emoji: '🛑', text: "DON'T PONG!" },
];

/** Formats short target chip label so "Bot Mei" shows "Mei" instead of "Bot | Bot | Bot"! */
function formatShortTargetName(name: string): string {
  const cleaned = name.replace(/^Bot\s+/i, '').trim();
  const first = (cleaned || name).split(/\s+/)[0] || name;
  return first.slice(0, 9);
}

function getComboLabel(count: number): string {
  if (count >= 10) return `×${count} CALL THE POLICE!! 🚨`;
  if (count >= 7) return `×${count} MENACE!!`;
  if (count >= 5) return `×${count} BULLYING!!`;
  if (count === 4) return '×4 STOP IT!!';
  if (count === 3) return '×3 TRIPLE BONK!';
  return '×2 DOUBLE HIT!';
}

function playChaosImpactSound(kind: ChaosEventKind, comboCount = 1) {
  const boost = Math.min(1.45, 1 + Math.max(0, comboCount - 1) * 0.055);
  if (comboCount >= 10) {
    soundEngine.playPoliceSiren();
  }
  if (kind === 'slap') soundEngine.playSlap(boost);
  else if (kind === 'pop_gun') soundEngine.playCartoonGunshot();
  else if (kind === 'scold_rant' || kind === 'rude_finger') soundEngine.playCensorScold();
  else if (kind === 'bottle_smash') soundEngine.playBottleSmash();
  else if (kind === 'chair_throw') soundEngine.playChairCrash();
  else if (kind === 'throw_out_window') soundEngine.playWindowShatterYeet();
  else if (kind === 'slipper') soundEngine.playSlipperWhack();
  else if (kind === 'coffee') soundEngine.playCoffeeSizzle();
  else if (kind === 'boba') soundEngine.playBobaSplash();
  else if (kind === 'pie' || kind === 'tomato') soundEngine.playSplat();
  else if (kind === 'duck' || kind === 'ricochet_duck') soundEngine.playDuckSqueak();
  else if (kind === 'plunger') soundEngine.playPlungerSchluck();
  else if (kind === 'cash') soundEngine.playCashCannon();
  else if (kind === 'chicken') soundEngine.playRubberChicken();
  else if (kind === 'firecracker') soundEngine.playFirecracker();
  else if (kind === 'incense') soundEngine.playLuckyCatBell();
  else if (kind === 'parry') soundEngine.playParryCrack();
  else if (kind === 'table_flip') soundEngine.playTableFlipCrash();
  else if (kind === 'dice_roll') soundEngine.playDiceRoll();
  else if (kind === 'light_switch') soundEngine.playLightSwitch();
  else if (kind === 'blue_shell') soundEngine.playBlueShellStrike();
  else if (kind === 'lightning_shrink') soundEngine.playLightningShrink();
  else if (kind === 'blooper_ink') soundEngine.playBobaSplash();
  else if (kind === 'rainbow_star') soundEngine.playStarPower();
  else if (kind === 'banana_slip') soundEngine.playSlipperWhack();
  else if (kind === 'golden_cat') {
    soundEngine.playCashCannon();
    soundEngine.playLuckyCatBell();
  } else if (kind === 'hot_bomb_boom' || kind === 'roulette_boom') {
    soundEngine.playBombExplosion();
  } else if (kind === 'roulette_click') {
    soundEngine.playDryClick();
  } else soundEngine.playBonk(boost);
}

interface FlyingTileAnim {
  group: THREE.Group;
  tileId?: number;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startRot: THREE.Euler;
  endRot: THREE.Euler;
  arcHeight: number;
  startTime: number;
  duration: number;
  revealOnLand?: THREE.Object3D | null;
  onRevealLand?: (() => void) | null;
  spawnRippleOnLand?: boolean;
  impactSound?: { side: RelSide; isRiichi?: boolean; hasNeighbor?: boolean };
  impactFired?: boolean;
}

interface ImpactRipple {
  mesh: THREE.Mesh;
  startTime: number;
  duration: number;
}

interface DiscardTileMeta {
  tileId: number;
  faceMesh: THREE.Mesh;
  ivoryIdx: number;
  backIdx: number;
  x: number;
  baseY: number;
  z: number;
  rotX: number;
  rotY: number;
  scale: number;
  kind: TileKind;
  hidden: boolean;
}

const discardMatrixDummy = new THREE.Object3D();
const discardLocalUp = new THREE.Vector3();

function writeDiscardTileTransform(
  inst: { ivory: THREE.InstancedMesh; back: THREE.InstancedMesh } | null,
  meta: DiscardTileMeta,
  isPotatoTier: boolean,
  liftY = 0,
): void {
  const flatIvoryH = TILE_H * 0.62;
  const flatBackH = TILE_H * 0.42;
  const s = meta.scale;
  const basePosY = meta.baseY + liftY;

  if (meta.hidden) {
    meta.faceMesh.visible = false;
    if (inst) {
      discardMatrixDummy.position.set(meta.x, -10, meta.z);
      discardMatrixDummy.rotation.set(0, 0, 0);
      discardMatrixDummy.scale.set(0, 0, 0);
      discardMatrixDummy.updateMatrix();
      if (meta.ivoryIdx >= 0) inst.ivory.setMatrixAt(meta.ivoryIdx, discardMatrixDummy.matrix);
      if (meta.backIdx >= 0) inst.back.setMatrixAt(meta.backIdx, discardMatrixDummy.matrix);
    }
    return;
  }

  discardMatrixDummy.rotation.order = 'YXZ';
  discardMatrixDummy.rotation.set(meta.rotX, meta.rotY, 0);
  discardLocalUp.set(0, 1, 0).applyEuler(discardMatrixDummy.rotation);

  const faceLocalY = (isPotatoTier ? TILE_H + 0.004 : flatBackH + flatIvoryH - 0.015) * s;
  meta.faceMesh.visible = true;
  meta.faceMesh.rotation.order = 'YXZ';
  meta.faceMesh.rotation.set(meta.rotX, meta.rotY, 0);
  meta.faceMesh.position.set(
    meta.x + discardLocalUp.x * faceLocalY,
    basePosY + discardLocalUp.y * faceLocalY,
    meta.z + discardLocalUp.z * faceLocalY,
  );
  meta.faceMesh.scale.setScalar(s);

  if (inst) {
    if (!isPotatoTier) {
      if (meta.backIdx >= 0) {
        discardMatrixDummy.position.set(meta.x, basePosY, meta.z);
        discardMatrixDummy.scale.setScalar(s);
        discardMatrixDummy.updateMatrix();
        inst.back.setMatrixAt(meta.backIdx, discardMatrixDummy.matrix);
      }
      if (meta.ivoryIdx >= 0) {
        const ivoryLocalY = (flatBackH - 0.018) * s;
        discardMatrixDummy.position.set(
          meta.x + discardLocalUp.x * ivoryLocalY,
          basePosY + discardLocalUp.y * ivoryLocalY,
          meta.z + discardLocalUp.z * ivoryLocalY,
        );
        discardMatrixDummy.scale.setScalar(s);
        discardMatrixDummy.updateMatrix();
        inst.ivory.setMatrixAt(meta.ivoryIdx, discardMatrixDummy.matrix);
      }
    } else if (meta.ivoryIdx >= 0) {
      discardMatrixDummy.position.set(meta.x, basePosY, meta.z);
      discardMatrixDummy.scale.set(s, s * (TILE_H / flatIvoryH), s);
      discardMatrixDummy.updateMatrix();
      inst.ivory.setMatrixAt(meta.ivoryIdx, discardMatrixDummy.matrix);
    }
  }
}

interface PlayerTileEntry {
  tileId: number;
  kind: TileKind;
  isDrawn: boolean;
  group: THREE.Group;
  baseY: number;
  baseZ: number;
  baseRotX: number;
}

interface SharedMaterials {
  ivory: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  ivoryDim: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  back: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
}

/**
 * Builds a glossy, rounded, beveled 2-tone physical Hong Kong Mahjong tile.
 * - For opponent standing tiles (`standing: 'opponent'`):
 *     +Z = colored backing (faces INWARD toward the table center & camera!)
 *     -Z = white bone-ivory (faces OUTWARD behind the opponent!)
 * - For player standing tiles (`standing: 'player'`):
 *     +Z = carved white bone-ivory face (faces YOU / camera!)
 *     -Z = colored backing (faces outward toward the felt!)
 */
function createBeveledTileGroup(options: {
  kind?: TileKind;
  faceUp: boolean;
  standing?: 'opponent' | 'player';
  mats: SharedMaterials;
  showIndex: boolean;
  dimmed?: boolean;
  tsumogiriTint?: boolean;
  maxAnisotropy: number;
  quality: ResolvedGraphicsTier;
  tileId?: number;
  jokerRim?: { geo: THREE.BufferGeometry; mat: THREE.Material } | null;
}): THREE.Group {
  const geos = getSharedTileGeometries(options.quality);
  const isPotato = options.quality === 'potato';
  const castsShadow = options.quality === 'high';
  const group = new THREE.Group();
  const ivoryMat = options.dimmed ? options.mats.ivoryDim : options.mats.ivory;
  const backMat = options.mats.back;

  if (options.standing === 'opponent') {
    const ivoryT = STAND_D * 0.58;
    const ivoryMesh = new THREE.Mesh(geos.standIvory, ivoryMat);
    ivoryMesh.position.z = -ivoryT + 0.01;
    ivoryMesh.castShadow = castsShadow;
    ivoryMesh.receiveShadow = castsShadow;
    group.add(ivoryMesh);

    const backMesh = new THREE.Mesh(geos.standBack, backMat);
    backMesh.position.z = -0.01;
    backMesh.castShadow = castsShadow;
    backMesh.receiveShadow = castsShadow;
    group.add(backMesh);

    return group;
  }

  if (options.standing === 'player' && options.kind) {
    const backT = 0.12;
    const backMesh = new THREE.Mesh(geos.playerStandBack, backMat);
    backMesh.position.z = -backT + 0.01;
    backMesh.castShadow = castsShadow;
    backMesh.receiveShadow = castsShadow;
    group.add(backMesh);

    const ivoryT = 0.17;
    const ivoryMesh = new THREE.Mesh(geos.playerStandIvory, ivoryMat);
    ivoryMesh.position.z = -0.01;
    ivoryMesh.castShadow = castsShadow;
    ivoryMesh.receiveShadow = castsShadow;
    if (options.tileId !== undefined) {
      ivoryMesh.userData.playerTileId = options.tileId;
    }
    group.add(ivoryMesh);

    const faceMat = getCachedTileFaceMaterial({
      kind: options.kind,
      showIndex: options.showIndex,
      standing: true,
      dimmed: options.dimmed,
      maxAnisotropy: options.maxAnisotropy,
      quality: options.quality,
    });
    const faceMesh = new THREE.Mesh(geos.playerStandFacePlate, faceMat);
    faceMesh.position.z = ivoryT - 0.008;
    if (options.tileId !== undefined) {
      faceMesh.userData.playerTileId = options.tileId;
    }
    group.userData.faceMesh = faceMesh;
    group.add(faceMesh);

    if (options.jokerRim) {
      const rimMesh = new THREE.Mesh(options.jokerRim.geo, options.jokerRim.mat);
      rimMesh.position.z = ivoryT - 0.004;
      rimMesh.renderOrder = 2;
      group.add(rimMesh);
    }

    return group;
  }

  const flatIvoryH = TILE_H * 0.62;
  const flatBackH = TILE_H * 0.42;

  if (options.faceUp && options.kind) {
    if (!isPotato) {
      const backMesh = new THREE.Mesh(geos.flatBack, backMat);
      backMesh.position.y = 0;
      backMesh.castShadow = false;
      backMesh.receiveShadow = castsShadow;
      group.add(backMesh);
    }

    const ivoryMesh = new THREE.Mesh(geos.flatIvory, ivoryMat);
    if (isPotato) {
      ivoryMesh.position.y = 0;
      ivoryMesh.scale.y = TILE_H / flatIvoryH;
    } else {
      ivoryMesh.position.y = flatBackH - 0.018;
    }
    ivoryMesh.castShadow = castsShadow;
    ivoryMesh.receiveShadow = castsShadow;
    group.add(ivoryMesh);

    const faceMat = getCachedTileFaceMaterial({
      kind: options.kind,
      showIndex: options.showIndex,
      standing: false,
      dimmed: options.dimmed,
      tsumogiriTint: options.tsumogiriTint,
      maxAnisotropy: options.maxAnisotropy,
      quality: options.quality,
    });
    const faceMesh = new THREE.Mesh(geos.flatFacePlate, faceMat);
    faceMesh.position.y = isPotato ? TILE_H + 0.004 : flatBackH + flatIvoryH - 0.015;
    group.add(faceMesh);
  } else {
    const ivoryMesh = new THREE.Mesh(geos.flatIvory, ivoryMat);
    ivoryMesh.position.y = 0;
    ivoryMesh.castShadow = false;
    ivoryMesh.receiveShadow = castsShadow;
    group.add(ivoryMesh);

    const backMesh = new THREE.Mesh(geos.flatBack, backMat);
    backMesh.position.y = flatIvoryH - 0.018;
    backMesh.castShadow = castsShadow;
    backMesh.receiveShadow = castsShadow;
    group.add(backMesh);
  }

  return group;
}

/** Creates a tile-proportioned rounded rectangular collar geometry (flat in XZ or upright in XY). */
function createTileCollarGeometry(
  outerW: number,
  outerD: number,
  thickness: number,
  cornerRadius: number,
  flatXZ = true,
): THREE.ShapeGeometry {
  const traceRounded = <T extends THREE.Path>(path: T, w: number, h: number, r: number): T => {
    const hw = w / 2;
    const hh = h / 2;
    const cr = Math.min(r, hw * 0.45, hh * 0.45);
    path.moveTo(-hw + cr, -hh);
    path.lineTo(hw - cr, -hh);
    path.quadraticCurveTo(hw, -hh, hw, -hh + cr);
    path.lineTo(hw, hh - cr);
    path.quadraticCurveTo(hw, hh, hw - cr, hh);
    path.lineTo(-hw + cr, hh);
    path.quadraticCurveTo(-hw, hh, -hw, hh - cr);
    path.lineTo(-hw, -hh + cr);
    path.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
    return path;
  };
  const outer = traceRounded(new THREE.Shape(), outerW, outerD, cornerRadius);
  const inner = traceRounded(
    new THREE.Path(),
    Math.max(0.05, outerW - thickness * 2),
    Math.max(0.05, outerD - thickness * 2),
    Math.max(0.01, cornerRadius - thickness * 0.55),
  );
  outer.holes.push(inner);
  const geo = new THREE.ShapeGeometry(outer, 5);
  if (flatXZ) {
    geo.rotateX(-Math.PI / 2);
  }
  return geo;
}

/** Computes world coordinates for all 112 double-stacked wall tiles (14 stacks × 4 sides) cleanly framing the felt */
function computeWallSlots(): { pos: THREE.Vector3; rotY: number }[] {
  const slots: { pos: THREE.Vector3; rotY: number }[] = [];
  const stacksPerSide = 14;
  const step = TILE_W + 0.022;
  const span = (stacksPerSide - 1) * step;
  const wallRadius = 3.68;
  // Exact top of lower face-down tile = flatIvoryH - 0.018 + flatBackH = 0.242 (zero air gap!)
  const upperTileY = TILE_H * 0.62 - 0.018 + TILE_H * 0.42;

  const sides: { build: (i: number) => { x: number; z: number; rotY: number } }[] = [
    { build: (i) => ({ x: -span / 2 + i * step, z: -wallRadius, rotY: Math.PI }) },
    { build: (i) => ({ x: wallRadius, z: -span / 2 + i * step, rotY: Math.PI / 2 }) },
    { build: (i) => ({ x: span / 2 - i * step, z: wallRadius, rotY: 0 }) },
    { build: (i) => ({ x: -wallRadius, z: span / 2 - i * step, rotY: -Math.PI / 2 }) },
  ];

  for (const side of sides) {
    for (let i = 0; i < stacksPerSide; i += 1) {
      const { x, z, rotY } = side.build(i);
      slots.push({ pos: new THREE.Vector3(x, upperTileY, z), rotY });
      slots.push({ pos: new THREE.Vector3(x, 0, z), rotY });
    }
  }

  return slots;
}

const WALL_SLOTS = computeWallSlots();

function getSideHandOrigin(side: RelSide): { pos: THREE.Vector3; rotY: number } {
  switch (side) {
    case 'bottom':
      return { pos: new THREE.Vector3(0.3, 0.55, 5.05), rotY: 0 };
    case 'right':
      return { pos: new THREE.Vector3(5.05, 0.5, 0), rotY: -Math.PI / 2 };
    case 'top':
      return { pos: new THREE.Vector3(0, 0.5, -5.05), rotY: Math.PI };
    case 'left':
      return { pos: new THREE.Vector3(-5.05, 0.5, 0), rotY: Math.PI / 2 };
  }
}

function getDiscardSlotTransform(
  side: RelSide,
  idx: number,
  tileScale = 1,
): { pos: THREE.Vector3; rotY: number } {
  const cols = 6;
  // Authentic parlor rule: 19th+ discard extends along the end of row 3 instead of crashing into the stacked wall!
  const row = idx >= 18 ? 2 : Math.floor(idx / cols);
  const col = idx >= 18 ? 6 + (idx - 18) : idx % cols;
  const stepX = (TILE_W + 0.022) * tileScale;
  const stepZ = (TILE_D + 0.02) * tileScale;
  // Authentic pinwheel offset (-0.24) guarantees ZERO corner collisions across all 4 rivers (even with Riichi sideways tiles) & clears Riichi sticks!
  const localX = (col - (cols - 1) / 2) * stepX - 0.24;
  const localZ = 1.48 + row * stepZ;

  switch (side) {
    case 'bottom':
      return { pos: new THREE.Vector3(localX, 0, localZ), rotY: 0 };
    case 'top':
      return { pos: new THREE.Vector3(-localX, 0, -localZ), rotY: Math.PI };
    case 'right':
      return { pos: new THREE.Vector3(localZ, 0, -localX), rotY: Math.PI / 2 };
    case 'left':
      return { pos: new THREE.Vector3(-localZ, 0, localX), rotY: -Math.PI / 2 };
  }
}

function disposeDynamicGroup(group: THREE.Group, sharedMats: SharedMaterials): void {
  const protectedMats = new Set<THREE.Material>([
    sharedMats.ivory,
    sharedMats.ivoryDim,
    sharedMats.back,
  ]);
  while (group.children.length > 0) {
    const child = group.children[0]!;
    group.remove(child);
    child.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        // Shared tile geometries & cached face/chip/riichi materials are NOT disposed here
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => {
            if (!protectedMats.has(m) && !m.userData?.sharedCachedMaterial) m.dispose();
          });
        } else if (!protectedMats.has(obj.material) && !obj.material.userData?.sharedCachedMaterial) {
          obj.material.dispose();
        }
      }
    });
  }
}

/** Authentic opposite-faces-sum-to-7 mapping for BoxGeometry [+X=3, -X=4, +Y=1, -Y=6, +Z=2, -Z=5] */
const DIE_BOX_PIPS: readonly number[] = [3, 4, 1, 6, 2, 5];

function getDieRestEuler(pips: number, yaw: number): [number, number, number] {
  switch (pips) {
    case 1:
      return [0, yaw, 0];
    case 6:
      return [Math.PI, yaw, 0];
    case 2:
      return [-Math.PI / 2, yaw, 0];
    case 5:
      return [Math.PI / 2, yaw, 0];
    case 3:
      return [0, yaw, Math.PI / 2];
    case 4:
      return [0, yaw, -Math.PI / 2];
    default:
      return [0, yaw, 0];
  }
}

export const MahjongTable3D = React.memo(function MahjongTable3D({
  room,
  selectedTileId,
  canDiscard,
  chaosMode = false,
  chaosEvents = [],
  externalFlipNonce = 0,
  avatarStyle,
  onUpdateAvatarStyle,
  riichiAllowedTileIds = null,
  lockedTileId = null,
  illegalDiscardTileIds = null,
  highlightedTileKind = null,
  speakingGuestIds,
  videoStreamsByGuestId,
  seatReactions,
  seatPresences,
  onSelectTile,
  onHoverTile,
  onDiscardTile,
  onSendChaos,
  onSendPresence,
  onSendWhiteboardStroke,
  onSendWhiteboardClear,
  whiteboardOpen: externalWhiteboardOpen,
  onToggleWhiteboard,
  whiteboardStrokes: externalWhiteboardStrokes,
  onSendReaction,
  onTriggerRaid,
  onRaidHide,
  onPassRaidBomb,
  onStartRoulette,
  onPullRoulette,
  onCallBluff,
  onVoiceEffect,
  onEnterChaos,
  onExitChaos,
  onFallbackToClub,
  seatRanks,
  leaderSeat = null,
  isFinalLap = false,
  optimisticDiscard = null,
  liveDiceRoll = null,
  onRequestDiceRoll,
  clockOffsetMs = 0,
  itemBoxNode,
  externalChaosActionRef,
  bottomHud,
  bottomHudRef,
  rightColumnExtra,
}: MahjongTable3DProps) {
  const { prefs, updatePrefs } = useTheme();
  const [runtimeTierOverride, setRuntimeTierOverride] = useState<ResolvedGraphicsTier | null>(null);
  const watchdogSteppedDownRef = useRef(false);
  const [isSoftwareWebgl, setIsSoftwareWebgl] = useState(false);
  const [sceneEpoch, setSceneEpoch] = useState(0);
  useEffect(() => {
    watchdogSteppedDownRef.current = false;
    setRuntimeTierOverride(null);
  }, [prefs.graphicsQuality]);
  const effectiveQualityPref =
    prefs.graphicsQuality === 'auto' && runtimeTierOverride
      ? runtimeTierOverride
      : prefs.graphicsQuality;
  const tableZoomRef = useRef(clampTableZoom(prefs.tableZoom));
  useEffect(() => {
    tableZoomRef.current = clampTableZoom(prefs.tableZoom);
  }, [prefs.tableZoom]);
  const updatePrefsRef = useRef(updatePrefs);
  updatePrefsRef.current = updatePrefs;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);
  useEffect(() => {
    // Only fires when WebGL init fails or a lost context fails to auto-restore while visible.
    if (webglError) onFallbackToClub?.();
  }, [webglError, onFallbackToClub]);
  const [discardInspectorOpen, setDiscardInspectorOpen] = useState(false);
  const [chaosTargetSide, setChaosTargetSide] = useState<ChaosSide>('top');
  const [armedWeapon, setArmedWeapon] = useState<ArmedChaosWeapon>('slap');
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [internalWhiteboardOpen, setInternalWhiteboardOpen] = useState(false);
  const whiteboardOpen = externalWhiteboardOpen ?? internalWhiteboardOpen;
  const setWhiteboardOpen = (next: boolean | ((prev: boolean) => boolean)) => {
    const resolved = typeof next === 'function' ? next(whiteboardOpen) : next;
    if (onToggleWhiteboard) onToggleWhiteboard(resolved);
    else setInternalWhiteboardOpen(resolved);
  };
  const [dockTab, setDockTab] = useState<'chaos' | 'rant' | 'roam'>('chaos');
  const [isFreeWalking, setIsFreeWalking] = useState(false);
  const [activeEmote, setActiveEmote] = useState<VrEmoteKind | null>(null);
  // Default desktop Chaos dock collapsed to a slim brass edge rail so >= 80% of the 3D parlor stays unobstructed!
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(true);
  const [showCompassDiff, setShowCompassDiff] = useState<boolean>(false);
  const showCompassDiffRef = useRef<boolean>(false);
  showCompassDiffRef.current = showCompassDiff;
  // VR Sharpening & Anti-Spam UX controls: 1-tap Table Focus (V) + Calm Props mute + live per-prop cooldowns!
  const [vrTableFocus, setVrTableFocus] = useState<boolean>(false);
  const vrTableFocusRef = useRef<boolean>(false);
  vrTableFocusRef.current = vrTableFocus;
  const [calmProps, setCalmProps] = useState<boolean>(false);
  const calmPropsRef = useRef<boolean>(false);
  calmPropsRef.current = calmProps;
  const chaosCooldownUntilRef = useRef<Map<string, number>>(new Map());
  const chaosBurstTimestampsRef = useRef<number[]>([]);
  const [cooldownTick, setCooldownTick] = useState<number>(0);
  const [cooldownNotice, setCooldownNotice] = useState<string | null>(null);
  const latestDiscardInfoRef = useRef<{
    x: number;
    z: number;
    rotX: number;
    rotY: number;
    scale: number;
    kind: TileKind;
    baseY: number;
  } | null>(null);
  const latestDiscardLiftRef = useRef<number>(0);
  const canViewerActClaimRef = useRef<boolean>(false);
  const highlightBeaconRef = useRef<THREE.Mesh | null>(null);
  const seatPresencesRef = useRef(seatPresences);
  seatPresencesRef.current = seatPresences;
  const illegalDiscardRef = useRef<Set<number> | null>(illegalDiscardTileIds);
  illegalDiscardRef.current = illegalDiscardTileIds;
  const optimisticFlightTileIdRef = useRef<number | null>(null);
  const [mobileDockOpen, setMobileDockOpen] = useState(false);
  const [hoveredWorldTip, setHoveredWorldTip] = useState<{
    emoji: string;
    label: string;
    isProp?: boolean;
  } | null>(null);
  const [grabbingProp, setGrabbingProp] = useState<{
    id: string;
    kind: VrChaosPropKind;
    emoji: string;
    label: string;
  } | null>(null);
  const [grabAimSide, setGrabAimSide] = useState<ChaosSide | null>(null);
  const [freeroamSpot, setFreeroamSpot] = useState<FreeroamSpot>('seat');
  const wbStrokes = externalWhiteboardStrokes ?? room.whiteboardStrokes ?? EMPTY_STROKES;
  const wbStrokesRef = useRef<readonly WhiteboardStroke[]>(wbStrokes);
  wbStrokesRef.current = wbStrokes;
  const discardBackdropDownRef = useRef(false);
  const [localBlackout, setLocalBlackout] = useState(false);
  const [fanCranked, setFanCranked] = useState(false);
  const [starShieldActive, setStarShieldActive] = useState(false);
  const starShieldUntilRef = useRef<number>(0);
  const starShieldTimerRef = useRef<number | null>(null);
  const isFinalLapRef = useRef<boolean>(false);
  isFinalLapRef.current = Boolean(isFinalLap);
  const activeRaidRef = useRef(room.activeRaid ?? null);
  activeRaidRef.current = room.activeRaid ?? null;
  const viewerSeatRef = useRef<SeatIndex | null>(room.viewerSeat);
  viewerSeatRef.current = room.viewerSeat;
  const onPassRaidBombRef = useRef(onPassRaidBomb);
  onPassRaidBombRef.current = onPassRaidBomb;
  const [clipRecording, setClipRecording] = useState(false);
  const [clipSeconds, setClipSeconds] = useState(0);
  const [clipToast, setClipToast] = useState<string | null>(null);
  const [parryRally, setParryRally] = useState(0);
  const [parryWindow, setParryWindow] = useState<{
    id: number;
    fromName: string;
    emoji: string;
  } | null>(null);
  const [nonVrBaitToast, setNonVrBaitToast] = useState<{
    id: number;
    text: string;
  } | null>(null);
  const [flipHoldProgress, setFlipHoldProgress] = useState(0);
  const flipHoldTimerRef = useRef<number | null>(null);
  const flipHoldIntervalRef = useRef<number | null>(null);
  const flipTriggeredRef = useRef(false);
  const pointerDownOnFlipRef = useRef(false);
  const firstFlipDoneRef = useRef(false);
  const clipRecorderRef = useRef<ActiveClipRecorder | null>(null);
  const wipeStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const peekTimerRef = useRef<number | null>(null);
  const [chaosBanner, setChaosBanner] = useState<{
    id: number;
    text: string;
    sub: string;
    slappedMe: boolean;
    comboLabel?: string | null;
  } | null>(null);
  const [povSplat, setPovSplat] = useState<{
    id: number;
    kind: ChaosEventKind | 'boxing_punch';
    wipeHits: number;
  } | null>(null);
  const botRetaliateTimerRef = useRef<number | null>(null);
  const comboRef = useRef<{ count: number; lastAt: number }>({ count: 0, lastAt: 0 });
  const processedChaosIdsRef = useRef<Set<number>>(new Set());
  const isCompactPhoneViewport = () =>
    typeof window !== 'undefined' && (window.innerWidth <= 820 || window.innerHeight <= 500);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(isCompactPhoneViewport);
  const effectiveCollapsed = dockCollapsed && !isMobileViewport;
  const shellRef = useRef<HTMLDivElement | null>(null);
  const bottomStackRef = useRef<HTMLDivElement | null>(null);
  const bottomHudHeightRef = useRef<number>(0);
  const canvasSizeRef = useRef<{ w: number; h: number }>({ w: 800, h: 600 });
  const chaosPopoverRef = useRef<HTMLDivElement | null>(null);
  const leftColumnRef = useRef<HTMLDivElement | null>(null);
  const mobileFabRef = useRef<HTMLDivElement | null>(null);
  const mobileDrawerRef = useRef<HTMLElement | null>(null);
  const isFreeWalkingRef = useRef(false);
  isFreeWalkingRef.current = isFreeWalking;
  const activeEmoteRef = useRef<VrEmoteKind | null>(null);
  activeEmoteRef.current = activeEmote;
  const roamRef = useRef({
    x: 0,
    y: 0.22,
    z: 10.6,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: -0.16,
    crouchBlend: 0,
    lastStompAt: 0,
    onRoof: false,
    freefalling: false,
    coyoteTimer: 0,
    jumpBuffer: 0,
    landDip: 0,
    landDipVel: 0,
    strafeRoll: 0,
    climbingDir: 0 as -1 | 0 | 1,
  });
  const [roamPrompt, setRoamPrompt] = useState<{ label: string; kind: 'whiteboard' | 'switch' | 'table' | 'window' | 'left' | 'top' | 'right' | 'ladder' | 'roof_down' } | null>(null);
  const roamPromptRef = useRef<typeof roamPrompt>(null);
  roamPromptRef.current = roamPrompt;
  const keysHeldRef = useRef<Set<string>>(new Set());
  const lookDragRef = useRef<{
    pointerId: number;
    lastX: number;
    lastY: number;
    moved: boolean;
  } | null>(null);
  const lastRoamSyncRef = useRef(0);
  const lastStepSoundRef = useRef(0);
  const myConcealedRef = useRef<TileInstance[]>([]);
  const handleParryAttemptRef = useRef<() => void>(() => {});
  const parryWindowRef = useRef(parryWindow);
  parryWindowRef.current = parryWindow;
  const lastRaidIdRef = useRef<string | null>(null);
  const discardMetaRef = useRef<DiscardTileMeta[]>([]);
  const meldMetaRef = useRef<DiscardTileMeta[]>([]);

  useEffect(() => {
    const onResize = () => setIsMobileViewport(isCompactPhoneViewport());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const hasBottomHud = Boolean(bottomHud || bottomHudRef);
  // Measure the live Bottom HUD Stack height so Three.js camera framing & floating mobile controls NEVER collide with Turn Bar / Rack!
  useEffect(() => {
    const stackEl = bottomStackRef.current ?? bottomHudRef?.current ?? null;
    const shellEl = shellRef.current;
    if (!stackEl || !shellEl) {
      bottomHudHeightRef.current = 0;
      shellEl?.style.setProperty('--mj-bottom-hud-h', '0px');
      return;
    }
    const syncHeight = () => {
      const h = Math.round(stackEl.getBoundingClientRect().height);
      bottomHudHeightRef.current = h;
      shellEl.style.setProperty('--mj-bottom-hud-h', `${h}px`);
      shellEl.closest<HTMLElement>('.mj-game-shell')?.style.setProperty('--mj-bottom-hud-h', `${h}px`);
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(stackEl);
    return () => ro.disconnect();
  }, [hasBottomHud, bottomHudRef]);

  // Dismiss Big Discard Inspector with Escape key
  useEffect(() => {
    if (!discardInspectorOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setDiscardInspectorOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [discardInspectorOpen]);

  // Persistent Three.js refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const feltMatRef = useRef<
    THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | null
  >(null);
  const woodMatRef = useRef<
    THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | THREE.MeshLambertMaterial | null
  >(null);
  const sharedMatsRef = useRef<SharedMaterials | null>(null);
  const graphicsTierRef = useRef<ResolvedGraphicsTier>(estimateGraphicsTier(prefs.graphicsQuality));
  const shadowDirtyRef = useRef<boolean>(true);
  const compassCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compassTexRef = useRef<THREE.CanvasTexture | null>(null);
  const turnLedRef = useRef<THREE.Mesh | null>(null);

  const compassBlockRef = useRef<THREE.Mesh | null>(null);
  const chipStacksGroupRef = useRef<THREE.Group | null>(null);
  const chipInstRef = useRef<THREE.InstancedMesh | null>(null);
  const wallGroupRef = useRef<THREE.Group | null>(null);
  const deadWallIndicatorsGroupRef = useRef<THREE.Group | null>(null);
  const wallInstRef = useRef<{ ivory: THREE.InstancedMesh; back: THREE.InstancedMesh } | null>(null);
  const oppRacksGroupRef = useRef<THREE.Group | null>(null);
  const oppStandingInstRef = useRef<{
    ivory: THREE.InstancedMesh;
    back: THREE.InstancedMesh;
    layout: Array<{ side: RelSide; seat: SeatIndex; slotIdx: number; x: number; y: number; z: number; rotY: number }>;
  } | null>(null);
  const playerRackGroupRef = useRef<THREE.Group | null>(null);
  const playerFaceMeshesRef = useRef<THREE.Object3D[]>([]);
  const discardsGroupRef = useRef<THREE.Group | null>(null);
  const discardBodyInstRef = useRef<{ ivory: THREE.InstancedMesh; back: THREE.InstancedMesh } | null>(
    null,
  );
  const meldsGroupRef = useRef<THREE.Group | null>(null);
  const meldBodyInstRef = useRef<{ ivory: THREE.InstancedMesh; back: THREE.InstancedMesh } | null>(null);
  const riichiSticksGroupRef = useRef<THREE.Group | null>(null);
  const highlightMeshRef = useRef<THREE.Mesh | null>(null);
  const ringGeoRef = useRef<THREE.BufferGeometry | null>(null);
  const matchRingInstRef = useRef<THREE.InstancedMesh | null>(null);
  const jokerRimAssetsRef = useRef<{ geo: THREE.BufferGeometry; mat: THREE.MeshBasicMaterial } | null>(null);
  const animLayerRef = useRef<THREE.Group | null>(null);
  const rippleLayerRef = useRef<THREE.Group | null>(null);
  const chaosSystemRef = useRef<VrChaosSystem | null>(null);
  const parlorWorldRef = useRef<ParlorWorld | null>(null);
  const prevOppHoverKeyRef = useRef<string>('');
  const roomSeatsRef = useRef(room.seats);
  const diceRef = useRef<{
    meshes: THREE.Mesh[];
    materialSets: Partial<Record<DiceMaterialId, (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[]>> & {
      ivory: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[];
    };
    getOrBuildMaterialSet: (
      matId: DiceMaterialId,
    ) => (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[];
    activeMaterial: DiceMaterialId;
    activeCount: number;
    animTime: number;
    animDuration: number;
    power: number;
    style: 'flick' | 'lob' | 'slam';
    spin: number;
    starts: THREE.Vector3[];
    targets: THREE.Vector3[];
    targetEulers: [number, number, number][];
    spinAxes: [number, number, number][];
    bounceSoundFired: boolean;
    wallBreakRing: THREE.Mesh;
    wallBreakTimer: number;
  } | null>(null);
  const lastAnimatedDiceIdRef = useRef<string>('');
  const onRequestDiceRollRef = useRef(onRequestDiceRoll);
  onRequestDiceRollRef.current = onRequestDiceRoll;
  const turnClockRef = useRef<{
    deadlineAt: number | null;
    durationMs: number;
    offsetMs: number;
  }>({ deadlineAt: null, durationMs: 0, offsetMs: 0 });
  const prevFeltRef = useRef<string>(prefs.feltColor);
  const sharedChipAssetsRef = useRef<{
    geo: THREE.CylinderGeometry;
    chipInstMat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
    riichiBarMat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
    riichiDotMat: THREE.MeshStandardMaterial | THREE.MeshLambertMaterial;
  } | null>(null);
  const lightsRef = useRef<{
    key: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    spot: THREE.SpotLight | null;
    rim: THREE.DirectionalLight;
    fill: THREE.DirectionalLight;
  } | null>(null);
  const burstSystemRef = useRef<GameplayBurstSystem | null>(null);
  const contactAoInstRef = useRef<THREE.InstancedMesh | null>(null);
  const pointerNdcRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const freeroamSpotRef = useRef<FreeroamSpot>('seat');
  const blackoutActiveRef = useRef<boolean>(false);
  const policeRaidActiveRef = useRef<boolean>(false);
  const fanCrankedRef = useRef<boolean>(false);
  const directorZoomRef = useRef<{ timer: number; targetX: number; targetY: number; targetZ: number }>({
    timer: 0,
    targetX: 0,
    targetY: 0,
    targetZ: 0,
  });
  const brokeSidesRef = useRef<Set<ChaosSide>>(new Set());
  const chipLevelsRef = useRef<Record<ChaosSide | 'bottom', number>>({
    bottom: 1,
    top: 1,
    left: 1,
    right: 1,
  });
  const riichiSharedGeosRef = useRef<{ bar: THREE.BoxGeometry; dot: THREE.CylinderGeometry } | null>(null);

  // Interactive & animation state refs
  const activeAnimsRef = useRef<FlyingTileAnim[]>([]);
  const activeRipplesRef = useRef<ImpactRipple[]>([]);
  const playerTileEntriesRef = useRef<PlayerTileEntry[]>([]);
  const playerTilePositionsRef = useRef<Map<number, THREE.Vector3>>(new Map());
  const hoveredTileIdRef = useRef<number | null>(null);
  const selectedTileIdRef = useRef<number | null>(selectedTileId);
  const canDiscardRef = useRef<boolean>(canDiscard);
  const riichiAllowedRef = useRef<Set<number> | null>(riichiAllowedTileIds);
  const lockedTileIdRef = useRef<number | null>(lockedTileId);
  const chaosModeRef = useRef<boolean>(chaosMode);
  const armedWeaponRef = useRef<ArmedChaosWeapon>(armedWeapon);
  const speakingSidesRef = useRef<Set<ChaosSide>>(new Set());
  const activeSideRef = useRef<RelSide | null>(null);
  const onSelectRef = useRef(onSelectTile);
  const onHoverTileRef = useRef(onHoverTile);
  const onDiscardRef = useRef(onDiscardTile);
  const onSendChaosRef = useRef(onSendChaos);
  const onSendPresenceRef = useRef(onSendPresence);
  const chaosTargetSideRef = useRef<ChaosSide>(chaosTargetSide);
  const liveWbStrokeRef = useRef<WhiteboardStroke | null>(null);
  const grabRef = useRef<{
    id: string;
    kind: VrChaosPropKind;
    emoji: string;
    label: string;
    pointerId: number;
    startX: number;
    startY: number;
    lastWorldPos: THREE.Vector3;
  } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const lastPresenceSendRef = useRef<number>(0);
  const triggerLocalChaosRef = useRef<
    (
      kind: ChaosEventKind,
      targetSeat: SeatIndex | null,
      tileKind?: TileKind | null,
      extra?: {
        stingerId?: string;
        customStartPos?: THREE.Vector3 | null;
        rantText?: string;
      },
    ) => void
  >(() => {});
  const seatBySideRef = useRef<Record<ChaosSide, SeatIndex>>({ top: 2, left: 3, right: 1 });

  // Steeper readable VR camera pitch (0.58 rad = 33.2°, vs old grazing 0.45 rad!) so thrown tiles read razor-clear!
  const targetPitchRef = useRef<number>(
    chaosMode ? 0.58 : DEPTH_LEVEL_VARS[prefs.depthLevel].camPitch,
  );
  const prevHandNumRef = useRef<number>(room.hand?.handNumber ?? 0);
  const prevHistoryIdRef = useRef<number>(0);
  const prevWallCountRef = useRef<number>(room.hand?.wallRemaining ?? 83);
  const discardMeshMapRef = useRef<Map<number, DiscardTileMeta>>(new Map());

  selectedTileIdRef.current = selectedTileId;
  canDiscardRef.current = canDiscard;
  riichiAllowedRef.current = riichiAllowedTileIds;
  lockedTileIdRef.current = lockedTileId;
  chaosModeRef.current = chaosMode;
  armedWeaponRef.current = armedWeapon;
  chaosTargetSideRef.current = chaosTargetSide;
  onSelectRef.current = onSelectTile;
  onHoverTileRef.current = onHoverTile;
  onDiscardRef.current = onDiscardTile;
  onSendChaosRef.current = onSendChaos;
  onSendPresenceRef.current = onSendPresence;

  const hand = room.hand;
  const isSpectator = room.viewerSeat === null;
  const bottomSeat: SeatIndex = room.viewerSeat ?? 0;
  myConcealedRef.current = hand?.players[bottomSeat]?.concealed ?? [];
  const rightSeat = ((bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((bottomSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((bottomSeat + 3) % 4) as SeatIndex;
  seatBySideRef.current = { top: topSeat, left: leftSeat, right: rightSeat };
  roomSeatsRef.current = room.seats;
  freeroamSpotRef.current = freeroamSpot;
  const raidBlackout = room.activeRaid?.kind === 'blackout';
  blackoutActiveRef.current = localBlackout || raidBlackout;
  policeRaidActiveRef.current = room.activeRaid?.kind === 'police_raid';
  fanCrankedRef.current = fanCranked;

  // Compute Visible Poverty (Red Plastic Kopitiam Stool + BROKE sign) & Physical Chip Stack heights!
  const allScores = ([0, 1, 2, 3] as SeatIndex[]).map((s) => room.seats[s].score);
  const minScore = Math.min(...allScores);
  const maxScore = Math.max(...allScores);
  const brokeSet = new Set<ChaosSide>();
  for (const [side, seatIdx] of [
    ['top', topSeat],
    ['left', leftSeat],
    ['right', rightSeat],
  ] as [ChaosSide, SeatIndex][]) {
    const sc = room.seats[seatIdx].score;
    if (sc < 0 || (maxScore - minScore >= 150 && sc === minScore)) {
      brokeSet.add(side);
    }
  }
  brokeSidesRef.current = brokeSet;
  const denom = Math.max(100, Math.abs(maxScore));
  chipLevelsRef.current = {
    bottom: Math.max(0.15, Math.min(1.6, room.seats[bottomSeat].score / denom)),
    top: Math.max(0.15, Math.min(1.6, room.seats[topSeat].score / denom)),
    left: Math.max(0.15, Math.min(1.6, room.seats[leftSeat].score / denom)),
    right: Math.max(0.15, Math.min(1.6, room.seats[rightSeat].score / denom)),
  };

  // Keep live voice-chat speaking sides synced into the 3D VR avatar mouth animator
  const liveSpeakingSides = new Set<ChaosSide>();
  if (speakingGuestIds && speakingGuestIds.size > 0) {
    const checkSide = (side: ChaosSide, seatIdx: SeatIndex) => {
      const gid = room.seats[seatIdx]?.guestId;
      if (gid && speakingGuestIds.has(gid)) liveSpeakingSides.add(side);
    };
    checkSide('top', topSeat);
    checkSide('left', leftSeat);
    checkSide('right', rightSeat);
  }
  speakingSidesRef.current = liveSpeakingSides;

  const seatToRelSide = (seat: SeatIndex): RelSide => {
    if (seat === bottomSeat) return 'bottom';
    if (seat === rightSeat) return 'right';
    if (seat === topSeat) return 'top';
    return 'left';
  };
  activeSideRef.current = hand && hand.phase !== 'finished' ? seatToRelSide(hand.activeSeat) : null;
  canViewerActClaimRef.current = Boolean(hand?.pendingClaim?.canViewerAct);
  turnClockRef.current = {
    deadlineAt: hand?.turnDeadlineAt ?? null,
    durationMs: hand?.turnDurationMs ?? 0,
    offsetMs: clockOffsetMs,
  };

  useEffect(() => {
    const vrBasePitch =
      prefs.depthLevel === 'subtle' ? 0.62 : prefs.depthLevel === 'deep' ? 0.54 : 0.58;
    const vrClaimBoost = hand?.phase === 'claim' ? 0.1 : 0;
    targetPitchRef.current = chaosMode
      ? vrTableFocus
        ? 0.92
        : vrBasePitch + vrClaimBoost
      : DEPTH_LEVEL_VARS[prefs.depthLevel].camPitch;
    let cancelled = false;
    // Lazy-load VrChaosSystem off Frame 1 so Classic & VR entry render immediately!
    if (chaosMode && !chaosSystemRef.current && sceneRef.current) {
      const targetScene = sceneRef.current;
      void loadVrChaosModule()
        .then((mod) => {
          if (cancelled || sceneRef.current !== targetScene || chaosSystemRef.current || !chaosModeRef.current) {
            return;
          }
          const sys = mod.createVrChaosSystem({ quality: graphicsTierRef.current });
          sys.group.visible = true;
          targetScene.add(sys.group);
          chaosSystemRef.current = sys;
          const seats = roomSeatsRef.current;
          const sides = seatBySideRef.current;
          sys.applyAvatarStyle('top', seats[sides.top]?.avatarStyle);
          sys.applyAvatarStyle('left', seats[sides.left]?.avatarStyle);
          sys.applyAvatarStyle('right', seats[sides.right]?.avatarStyle);
          shadowDirtyRef.current = true;
        })
        .catch(() => {
          // Ignore transient chunk load failure
        });
    }
    if (chaosSystemRef.current) {
      chaosSystemRef.current.group.visible = chaosMode;
      if (!chaosMode) {
        // Clear active projectiles, grabs & timers immediately when exiting VR Chaos so no ghost slaps or peek penalties fire!
        chaosSystemRef.current.clearActiveChaos();
        if (grabRef.current) {
          parlorWorldRef.current?.releaseHeldProp(grabRef.current.id, false);
          grabRef.current = null;
          setGrabbingProp(null);
          setGrabAimSide(null);
          onSendPresenceRef.current?.({ activity: 'idle' });
        }
        if (peekTimerRef.current) {
          window.clearTimeout(peekTimerRef.current);
          peekTimerRef.current = null;
          onSendPresenceRef.current?.({ activity: 'idle' });
        }
        setHoveredWorldTip(null);
        setParryWindow(null);
        setPovSplat(null);
        setFreeroamSpot('seat');
        setIsFreeWalking(false);
        setVrTableFocus(false);
        setActiveEmote(null);
        keysHeldRef.current.clear();
        setMobileDockOpen(false);
        setSoundboardOpen(false);
        setAvatarPickerOpen(false);
        if (botRetaliateTimerRef.current) {
          window.clearTimeout(botRetaliateTimerRef.current);
          botRetaliateTimerRef.current = null;
        }
      }
    }
    return () => {
      cancelled = true;
    };
  }, [prefs.depthLevel, chaosMode, vrTableFocus, hand?.phase, sceneEpoch]);

  // Press 'V' in VR mode to toggle crisp top-down Table Focus view of all 4 discard rivers!
  useEffect(() => {
    if (!chaosMode) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'v' || e.key === 'V') {
        e.preventDefault();
        setVrTableFocus((prev) => !prev);
        soundEngine.playSelect();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [chaosMode]);

  // Keep 3D Back-Wall Whiteboard texture live-synced with shared room strokes
  useEffect(() => {
    parlorWorldRef.current?.redrawWhiteboard(wbStrokes, liveWbStrokeRef.current);
  }, [wbStrokes]);

  // Keep 3D Opponents animated with live presence (holding props, aiming, drawing, typing, peeking, roaming & emotes!)
  useEffect(() => {
    const sys = chaosSystemRef.current;
    if (!sys) return;
    const pairs: [ChaosSide, SeatIndex][] = [
      ['top', topSeat],
      ['left', leftSeat],
      ['right', rightSeat],
    ];
    for (const [side, seatIdx] of pairs) {
      const guestId = room.seats[seatIdx]?.guestId;
      const pres = guestId ? seatPresences?.[guestId] : undefined;
      if (!pres || (pres.activity === 'idle' && !pres.emote)) {
        sys.setAvatarPresence(side, null);
      } else {
        const aimSide =
          pres.aimTargetSeat !== null && pres.aimTargetSeat !== undefined
            ? seatToRelSide(pres.aimTargetSeat)
            : null;
        let roamX: number | undefined;
        let roamY: number | undefined;
        let roamZ: number | undefined;
        let roamRotY: number | undefined;
        if (
          pres.activity === 'roaming' &&
          typeof pres.roamX === 'number' &&
          typeof pres.roamZ === 'number' &&
          pres.seat !== null &&
          pres.seat !== undefined
        ) {
          const transformed = transformRoamPose(
            pres.roamX,
            pres.roamZ,
            pres.roamRotY ?? 0,
            pres.seat,
            bottomSeat,
          );
          roamX = transformed.x;
          roamY = pres.roamY ?? 0.22;
          roamZ = transformed.z;
          roamRotY = transformed.rotY;
        }
        sys.setAvatarPresence(side, {
          activity: pres.activity,
          holdingProp: pres.holdingProp,
          aimSide,
          lookX: pres.lookX,
          lookY: pres.lookY,
          roamX,
          roamY,
          roamZ,
          roamRotY,
          emote: pres.emote ?? null,
        });
      }
    }
  }, [seatPresences, room.seats, topSeat, leftSeat, rightSeat, bottomSeat]);

  // Mark body attribute during 360° Freeroam so GameTable skips W/A/S/D/Escape gameplay shortcuts
  useEffect(() => {
    if (isFreeWalking && chaosMode) {
      document.body.dataset.mjFreeroam = '1';
      return () => {
        delete document.body.dataset.mjFreeroam;
      };
    }
    delete document.body.dataset.mjFreeroam;
    return undefined;
  }, [isFreeWalking, chaosMode]);

  // Synced Parlor Raid audio & 3D musical-chairs spin for ALL connected clients!
  useEffect(() => {
    const raid = room.activeRaid;
    if (!raid) {
      lastRaidIdRef.current = null;
      return;
    }
    if (lastRaidIdRef.current === raid.id) return;
    lastRaidIdRef.current = raid.id;
    if (raid.kind === 'police_raid') {
      soundEngine.playPoliceSiren();
    } else if (raid.kind === 'blackout') {
      soundEngine.playLightSwitch();
    } else if (raid.kind === 'musical_chairs') {
      soundEngine.playTableSlam();
      if (chaosSystemRef.current) {
        chaosSystemRef.current.triggerChairSpin('top');
        chaosSystemRef.current.triggerChairSpin('left');
        chaosSystemRef.current.triggerChairSpin('right');
      }
    } else if (raid.kind === 'hot_bomb') {
      soundEngine.playBombTick(0.2);
    }
  }, [room.activeRaid?.id, room.activeRaid?.kind]);

  // Sync floating 3D Gold Leader Crown above strict #1 opponent!
  useEffect(() => {
    const sys = chaosSystemRef.current;
    if (!sys) return;
    if (leaderSeat === null || leaderSeat === undefined || leaderSeat === bottomSeat) {
      sys.setLeaderSide(null);
      return;
    }
    const rel = seatToRelSide(leaderSeat);
    sys.setLeaderSide(rel === 'bottom' ? null : rel);
  }, [leaderSeat, bottomSeat, rightSeat, topSeat, leftSeat, chaosMode]);

  // Sync Fall Guys Hot Potato Bomb hovering above current holder + escalating sizzle tick SFX!
  useEffect(() => {
    const sys = chaosSystemRef.current;
    const raid = room.activeRaid;
    if (!raid || raid.kind !== 'hot_bomb' || raid.bombHolderSeat === null || raid.bombHolderSeat === undefined) {
      sys?.setBombHolderSide(null, 0);
      return;
    }
    const holderRel = seatToRelSide(raid.bombHolderSeat);
    const totalMs = Math.max(2500, raid.endsAt - raid.startedAt);
    const updateBomb = () => {
      const remaining = Math.max(0, raid.endsAt - Date.now());
      const urgency = Math.min(1, Math.max(0, 1 - remaining / totalMs));
      chaosSystemRef.current?.setBombHolderSide(holderRel, urgency);
      return urgency;
    };
    const initialUrgency = updateBomb();
    let timerId = 0;
    const scheduleTick = (u: number) => {
      const interval = Math.max(150, Math.round(620 - u * 440));
      timerId = window.setTimeout(() => {
        const nextU = updateBomb();
        soundEngine.playBombTick(nextU);
        scheduleTick(nextU);
      }, interval);
    };
    scheduleTick(initialUrgency);
    return () => {
      window.clearTimeout(timerId);
    };
  }, [
    room.activeRaid?.id,
    room.activeRaid?.kind,
    room.activeRaid?.bombHolderSeat,
    room.activeRaid?.endsAt,
    room.activeRaid?.startedAt,
    bottomSeat,
    rightSeat,
    topSeat,
    leftSeat,
  ]);

  // Sync Liar's Bar / Parlor Roulette hovering chrome revolver aiming at active seat!
  useEffect(() => {
    const sys = chaosSystemRef.current;
    if (!sys) return;
    if (!room.roulette) {
      sys.setRouletteAimSide(null);
      return;
    }
    sys.setRouletteAimSide(seatToRelSide(room.roulette.turnSeat));
  }, [room.roulette?.id, room.roulette?.turnSeat, bottomSeat, rightSeat, topSeat, leftSeat]);

  // Outside-click & Escape dismiss for Soundboard / Drip popovers & Mobile VR Drawer
  useEffect(() => {
    if (!soundboardOpen && !avatarPickerOpen && !mobileDockOpen) return;
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      const inPopover = Boolean(chaosPopoverRef.current?.contains(target));
      const inLeft = Boolean(leftColumnRef.current?.contains(target));
      const inMobileFab = Boolean(mobileFabRef.current?.contains(target));
      const inMobileDrawer = Boolean(mobileDrawerRef.current?.contains(target));
      if (!inPopover && !inLeft && !inMobileFab && !inMobileDrawer) {
        setSoundboardOpen(false);
        setAvatarPickerOpen(false);
        setMobileDockOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setSoundboardOpen(false);
        setAvatarPickerOpen(false);
        setMobileDockOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointer);
    window.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [soundboardOpen, avatarPickerOpen, mobileDockOpen]);

  // VR Chaos 4.0 Keyboard Controls: WASD + Arrows + Space Jump in 360° Freeroam, plus G (Shoot), Q (Scold), F (Walk/Sit)!
  useEffect(() => {
    if (!chaosMode) {
      keysHeldRef.current.clear();
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role="dialog"]:not([aria-hidden="true"]):not(.is-hidden-keep-audio)')) {
        return;
      }

      const code = e.code;
      const key = e.key.toLowerCase();

      if (isFreeWalkingRef.current) {
        if (code === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          keysHeldRef.current.clear();
          setIsFreeWalking(false);
          onSendPresenceRef.current?.({
            activity: activeEmoteRef.current ? 'emoting' : 'idle',
            emote: activeEmoteRef.current,
          });
          return;
        }
        if (
          code === 'KeyW' ||
          code === 'KeyA' ||
          code === 'KeyS' ||
          code === 'KeyD' ||
          code === 'KeyC' ||
          code === 'ShiftLeft' ||
          code === 'ShiftRight' ||
          code === 'ControlLeft' ||
          code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight'
        ) {
          keysHeldRef.current.add(code);
          return;
        }
        if (code === 'KeyE' && !e.repeat) {
          e.preventDefault();
          handleRoamInteractRef.current();
          return;
        }
        if (code === 'Space' && !parryWindowRef.current) {
          e.preventDefault();
          keysHeldRef.current.add('Space');
          return;
        }
      }

      if (key === 'f' && !e.repeat) {
        e.preventDefault();
        soundEngine.playSelect();
        setFreeroamSpot('seat');
        setIsFreeWalking((prev) => {
          const next = !prev;
          if (next) {
            roamRef.current = { x: 0, y: 0.22, z: 10.6, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: -0.14, crouchBlend: 0, lastStompAt: 0, onRoof: false, freefalling: false, coyoteTimer: 0, jumpBuffer: 0, landDip: 0, landDipVel: 0, strafeRoll: 0, climbingDir: 0 };
            onSendPresenceRef.current?.({
              activity: 'roaming',
              detail: 'Walking around room!',
              roamX: 0,
              roamY: 0.22,
              roamZ: 10.6,
              roamRotY: 0,
              emote: activeEmoteRef.current,
            });
          } else {
            keysHeldRef.current.clear();
            onSendPresenceRef.current?.({
              activity: activeEmoteRef.current ? 'emoting' : 'idle',
              emote: activeEmoteRef.current,
            });
          }
          return next;
        });
        return;
      }

      if (key === 'g' && !e.repeat) {
        e.preventDefault();
        setArmedWeapon('pop_gun');
        triggerLocalChaosRef.current('pop_gun', seatBySideRef.current[chaosTargetSideRef.current], null);
        return;
      }

      if (key === 'q' && !e.repeat) {
        e.preventDefault();
        const picked = SCOLD_RANTS[Math.floor(Math.random() * SCOLD_RANTS.length)]!;
        triggerLocalChaosRef.current('scold_rant', seatBySideRef.current[chaosTargetSideRef.current], null, {
          rantText: picked.text,
        });
        return;
      }

      // [K] Key: Make a REAL seated AI opponent stand up, walk to the ladder, climb to the roof, and skydive past the window!
      if (key === 'k' && !e.repeat) {
        e.preventDefault();
        const sides: ChaosSide[] = ['top', 'left', 'right'];
        const pickSide = sides[Math.floor(Math.random() * sides.length)]!;
        chaosSystemRef.current?.triggerAvatarRoofJump(pickSide);
        chaosSystemRef.current?.triggerRant(pickSide, 'AIGHT IMMA CLIMB TO THE ROOF!! 🪜🪂');
        soundEngine.playYeet();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysHeldRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysHeldRef.current.clear();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [chaosMode]);

  // Broadcast live presence + 4s keepalive while drawing on the shared back-wall whiteboard
  useEffect(() => {
    if (!whiteboardOpen) return undefined;
    const emit = () => {
      onSendPresenceRef.current?.({
        activity: 'drawing',
        detail: 'Drawing on board',
      });
    };
    emit();
    const keepalive = window.setInterval(emit, 4000);
    return () => {
      window.clearInterval(keepalive);
      onSendPresenceRef.current?.({ activity: 'idle' });
    };
  }, [whiteboardOpen]);

  // Keepalive presence while roaming/peeking around the parlor
  useEffect(() => {
    if (freeroamSpot === 'seat') return undefined;
    const detail = freeroamSpot === 'switch' ? 'At light switch' : 'Peeking around!';
    const keepalive = window.setInterval(() => {
      onSendPresenceRef.current?.({ activity: 'peeking', detail });
    }, 4000);
    return () => window.clearInterval(keepalive);
  }, [freeroamSpot]);

  // Clean up pending peek timer on unmount
  useEffect(() => {
    return () => {
      if (peekTimerRef.current) {
        window.clearTimeout(peekTimerRef.current);
        peekTimerRef.current = null;
      }
    };
  }, []);

  // 1. Initialize 3-Tier Adaptive WebGL Scene (High / Balanced / Potato-PC), Wood/Brass Table, Dice, Raycaster & Adaptive Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    if (typeof ResizeObserver === 'undefined') {
      setWebglError(true);
      return;
    }

    const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    const preTier = estimateGraphicsTier(effectiveQualityPref);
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

    const gpuProbe = resolveGraphicsTier(effectiveQualityPref, renderer.getContext());
    const activeTier: ResolvedGraphicsTier = gpuProbe.tier;
    const isPotato = activeTier === 'potato';
    const isHigh = activeTier === 'high';
    const isRich = !isPotato;
    graphicsTierRef.current = activeTier;
    applyDocumentGraphicsTier(activeTier);
    setIsSoftwareWebgl(gpuProbe.isSoftwareRenderer);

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
    rendererRef.current = renderer;

    // Keep the canvas mounted briefly so iOS/Android can auto-restore transient background context loss.
    let restoreGraceTimer: number | null = null;
    const clearRestoreGrace = () => {
      if (restoreGraceTimer !== null) {
        window.clearTimeout(restoreGraceTimer);
        restoreGraceTimer = null;
      }
    };
    const handleContextLoss = (e: Event) => {
      e.preventDefault();
      clearRestoreGrace();
      const triggerFallback = () => {
        if (renderer.getContext().isContextLost()) {
          setWebglError(true);
        }
      };
      if (document.hidden) {
        const onWakeCheck = () => {
          if (document.hidden) return;
          document.removeEventListener('visibilitychange', onWakeCheck);
          restoreGraceTimer = window.setTimeout(triggerFallback, 1500);
        };
        document.addEventListener('visibilitychange', onWakeCheck);
      } else {
        restoreGraceTimer = window.setTimeout(triggerFallback, 1500);
      }
    };
    const handleContextRestored = () => {
      clearRestoreGrace();
      setWebglError(false);
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLoss);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x160f0d);
    scene.fog = null;
    sceneRef.current = scene;

    // Cinema HDRI Golden-Hour Sky Dome + PMREM Reflections + Volumetric Shaders & Particles
    const baseEnvIntensity = isHigh ? 0.52 : 0.46;
    let hdriRig: ParlorHdriRig | null = null;
    let volumetricCone: VolumetricLightCone | null = null;
    let lanternHalos: LanternGlowHalos | null = null;
    let sunbeams: ClerestorySunbeams | null = null;
    let feltVelvetHandle: FeltVelvetShaderHandle | null = null;
    let dustMotes: ParlorDustMotes | null = null;
    let burstSystem: GameplayBurstSystem | null = null;

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 130);
    cameraRef.current = camera;

    // Shared Carved Porcelain Ivory & Tile Back Materials (ACESFilmic Calibrated Physical Clearcoat!)
    const initialBack = TILE_BACK_PRESETS[prefs.tileBack];
    const sharedMats: SharedMaterials = isRich
      ? {
          ivory: new THREE.MeshStandardMaterial({
            color: 0xefe6d5,
            roughnessMap: createIvoryRoughnessMap(),
            roughness: 0.32,
            metalness: 0.04,
            envMapIntensity: 0.8,
          }),
          ivoryDim: new THREE.MeshStandardMaterial({
            color: 0x9e9585,
            roughness: 0.48,
            metalness: 0.02,
            envMapIntensity: 0.42,
          }),
          back: new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: getCachedTileBackTexture(initialBack.backTop, initialBack.backBottom),
            roughness: 0.18,
            metalness: 0.08,
            envMapIntensity: 1.05,
          }),
        }
      : {
          ivory: new THREE.MeshStandardMaterial({
            color: 0xeee5d4,
            roughness: 0.3,
            metalness: 0.0,
          }),
          ivoryDim: new THREE.MeshStandardMaterial({
            color: 0x9e9585,
            roughness: 0.52,
            metalness: 0.0,
          }),
          back: new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: getCachedTileBackTexture(initialBack.backTop, initialBack.backBottom),
            roughness: 0.22,
            metalness: 0.05,
          }),
        };
    sharedMatsRef.current = sharedMats;

    // 5-Light Photometric Cinema Rig (ACESFilmic Calibrated: Warm Tungsten Key + Pendant Pool + Deep Floor Bounce + Cool Clerestory Rim + Soft Avatar Fill!)
    const baseKeyIntensity = isPotato ? 2.40 : isHigh ? 2.25 : 2.15;
    const baseSpotIntensity = isHigh ? 22 : 19;
    const baseHemiIntensity = isPotato ? 0.70 : isHigh ? 0.38 : 0.38;
    const baseRimIntensity = isPotato ? 0.55 : isHigh ? 0.62 : 0.50;
    const baseFillIntensity = isPotato ? 0.68 : isHigh ? 0.62 : 0.60;

    const keyDirLight = new THREE.DirectionalLight(0xfff0d8, baseKeyIntensity);
    keyDirLight.position.set(3.6, 12.2, 5.4);
    if (isRich) {
      keyDirLight.castShadow = true;
      keyDirLight.shadow.camera.left = -7.8;
      keyDirLight.shadow.camera.right = 7.8;
      keyDirLight.shadow.camera.top = 7.8;
      keyDirLight.shadow.camera.bottom = -7.8;
      keyDirLight.shadow.camera.near = 3.5;
      keyDirLight.shadow.camera.far = 26;
      const smSize = isHigh ? 1024 : 512;
      keyDirLight.shadow.mapSize.set(smSize, smSize);
      keyDirLight.shadow.bias = -0.00024;
      keyDirLight.shadow.normalBias = 0.018;
      keyDirLight.shadow.radius = 2.0;
      keyDirLight.shadow.intensity = 0.82;
    }
    scene.add(keyDirLight);

    const hemiLight = new THREE.HemisphereLight(0xf5e5cf, 0x3b2016, baseHemiIntensity);
    scene.add(hemiLight);

    let overheadSpot: THREE.SpotLight | null = null;
    if (isRich) {
      overheadSpot = new THREE.SpotLight(0xffc978, baseSpotIntensity, 28, Math.PI / 3.3, 0.82, 1.45);
      overheadSpot.position.set(0, 12.2, 0.35);
      overheadSpot.target.position.set(0, 0, 0.2);
      overheadSpot.castShadow = false;
      scene.add(overheadSpot, overheadSpot.target);
    }

    const rimLight = new THREE.DirectionalLight(0x72c8ea, baseRimIntensity);
    rimLight.position.set(-9.5, 7.2, -11.5);
    scene.add(rimLight);

    const avatarFillLight = new THREE.DirectionalLight(0xfff0dc, baseFillIntensity);
    avatarFillLight.position.set(-2.6, 5.8, 13.5);
    scene.add(avatarFillLight);

    lightsRef.current = {
      key: keyDirLight,
      hemi: hemiLight,
      spot: overheadSpot,
      rim: rimLight,
      fill: avatarFillLight,
    };

    // Track all static table frame geometries so cleanup disposes 100% of GPU buffers
    const staticGeos: THREE.BufferGeometry[] = [];
    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      staticGeos.push(g);
      return g;
    };

    // Table Felt Surface (High & Balanced: Physical Velvet Sheen + Roughness/AO maps + Custom Velvet Pool Shader!)
    const feltPreset = FELT_PRESETS[prefs.feltColor];
    const feltTex = createFeltTexture(feltPreset.centerHex, feltPreset.edgeHex, activeTier);
    const feltMat = isRich
      ? new THREE.MeshPhysicalMaterial({
          map: feltTex,
          roughnessMap: createFeltRoughnessMap(activeTier),
          roughness: 1.0,
          metalness: 0.01,
          aoMap: createFeltAoMap(activeTier),
          aoMapIntensity: 0.78,
          sheen: 0.38,
          sheenRoughness: 0.76,
          sheenColor: new THREE.Color(feltPreset.centerHex).lerp(new THREE.Color(0xd9b88c), 0.22),
          envMapIntensity: 0.65,
        })
      : new THREE.MeshStandardMaterial({
          map: feltTex,
          roughness: 0.84,
          metalness: 0.01,
        });
    feltMatRef.current = feltMat;

    const feltMesh = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(11.3, 0.32, 11.3)), feltMat);
    feltMesh.position.y = -0.16;
    feltMesh.receiveShadow = isRich;
    scene.add(feltMesh);

    // Lacquered Walnut / Rosewood Wood Grain Rails + Brushed Brass Trim & Corner Brackets
    const woodTex = createWoodTexture(feltPreset.woodHex, activeTier);
    const woodMat = isRich
      ? new THREE.MeshPhysicalMaterial({
          map: woodTex,
          roughnessMap: createWoodRoughnessMap(activeTier),
          roughness: 1.0,
          ...(isHigh ? { bumpMap: createWoodBumpMap('high'), bumpScale: 0.022 } : {}),
          metalness: 0.05,
          clearcoat: isHigh ? 0.84 : 0.56,
          clearcoatRoughness: 0.13,
          envMapIntensity: 1.05,
        })
      : new THREE.MeshStandardMaterial({
          map: woodTex,
          roughness: 0.36,
          metalness: 0.06,
        });
    woodMatRef.current = woodMat;

    const brassMat = isRich
      ? new THREE.MeshStandardMaterial({
          color: 0xd9ad52,
          roughnessMap: createBrushedBrassRoughnessMap(),
          roughness: 1.0,
          metalness: 0.90,
          envMapIntensity: 1.2,
        })
      : new THREE.MeshStandardMaterial({
          color: 0xd9ad52,
          roughness: 0.3,
          metalness: 0.84,
        });

    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x1c120d,
      roughness: 0.62,
      metalness: 0.06,
    });

    const plinth = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(12.5, 0.52, 12.5)), plinthMat);
    plinth.position.y = -0.34;
    plinth.receiveShadow = isRich;
    scene.add(plinth);

    const railThick = 0.56;
    const railHeight = 0.44;
    const railLen = 12.42;
    const railOffset = 5.93;
    const railLongGeo = trackGeo(new THREE.BoxGeometry(railLen, railHeight, railThick));
    const railShortGeo = trackGeo(new THREE.BoxGeometry(railThick, railHeight, railLen - railThick * 2));
    const railSpecs: [number, number, THREE.BoxGeometry][] = [
      [0, -railOffset, railLongGeo],
      [0, railOffset, railLongGeo],
      [-railOffset, 0, railShortGeo],
      [railOffset, 0, railShortGeo],
    ];
    for (const [rx, rz, geo] of railSpecs) {
      const railMesh = new THREE.Mesh(geo, woodMat);
      railMesh.position.set(rx, 0.05, rz);
      railMesh.castShadow = isRich;
      railMesh.receiveShadow = isRich;
      scene.add(railMesh);
    }

    // Thin brushed brass inner lip around the felt mat
    const trimOffset = 5.64;
    const trimLen = 11.32;
    const trimLongGeo = trackGeo(new THREE.BoxGeometry(trimLen, 0.08, 0.045));
    const trimShortGeo = trackGeo(new THREE.BoxGeometry(0.045, 0.08, trimLen - 0.09));
    const trimSpecs: [number, number, THREE.BoxGeometry][] = [
      [0, -trimOffset, trimLongGeo],
      [0, trimOffset, trimLongGeo],
      [-trimOffset, 0, trimShortGeo],
      [trimOffset, 0, trimShortGeo],
    ];
    for (const [tx, tz, geo] of trimSpecs) {
      const trim = new THREE.Mesh(geo, brassMat);
      trim.position.set(tx, 0.04, tz);
      scene.add(trim);
    }

    // 4 Brushed Brass Corner Plates sharing 1 geometry
    const cornerDist = 5.93;
    const cornerGeo = trackGeo(new THREE.BoxGeometry(0.62, 0.46, 0.62));
    const corners: [number, number][] = [
      [-cornerDist, -cornerDist],
      [cornerDist, -cornerDist],
      [-cornerDist, cornerDist],
      [cornerDist, cornerDist],
    ];
    for (const [cx, cz] of corners) {
      const cap = new THREE.Mesh(cornerGeo, brassMat);
      cap.position.set(cx, 0.055, cz);
      cap.castShadow = isRich;
      scene.add(cap);
    }

    // Static Warm Contact-AO Skirt directly under the Center Compass Block
    const compassAoGeo = trackGeo(new THREE.PlaneGeometry(2.42, 2.42));
    compassAoGeo.rotateX(-Math.PI / 2);
    const compassAoMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.68,
      depthWrite: false,
    });
    const compassAoMesh = new THREE.Mesh(compassAoGeo, compassAoMat);
    compassAoMesh.position.set(0, 0.004, 0);
    compassAoMesh.renderOrder = 1;
    scene.add(compassAoMesh);

    // 1-Draw-Call Instanced Contact-AO Crevice Shadow Quads under EVERY Discard, Meld & Bonus Tile on ALL Tiers!
    const contactAoGeo = trackGeo(new THREE.PlaneGeometry(TILE_W * 1.18, TILE_D * 1.18));
    contactAoGeo.rotateX(-Math.PI / 2);
    const contactAoMat = new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: isPotato ? 0.58 : 0.38,
      depthWrite: false,
    });
    const contactAoInst = new THREE.InstancedMesh(contactAoGeo, contactAoMat, 224);
    contactAoInst.frustumCulled = false;
    contactAoInst.count = 0;
    contactAoInst.renderOrder = 1;
    scene.add(contactAoInst);
    contactAoInstRef.current = contactAoInst;

    // Center Ebony Wind & Wall Compass Block with Brass Bezel
    const compassCanvas = document.createElement('canvas');
    compassCanvas.width = isHigh ? 512 : 256;
    compassCanvas.height = isHigh ? 512 : 256;
    compassCanvasRef.current = compassCanvas;
    const compassTex = new THREE.CanvasTexture(compassCanvas);
    compassTex.colorSpace = THREE.SRGBColorSpace;
    compassTex.anisotropy = Math.min(
      isPotato ? 2 : isHigh ? 16 : 4,
      renderer.capabilities.getMaxAnisotropy(),
    );
    compassTexRef.current = compassTex;

    const hubSideMat = isRich
      ? new THREE.MeshPhysicalMaterial({
          color: 0x1e1b18,
          roughness: 0.28,
          metalness: 0.18,
          clearcoat: 0.45,
        })
      : new THREE.MeshStandardMaterial({
          color: 0x1e1b18,
          roughness: 0.34,
          metalness: 0.16,
        });
    const hubTopMat = new THREE.MeshStandardMaterial({
      map: compassTex,
      roughness: 0.36,
      metalness: 0.06,
    });
    const compassBlock = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.04, 0.16, 2.04)), [
      hubSideMat,
      hubSideMat,
      hubTopMat,
      hubSideMat,
      hubSideMat,
      hubSideMat,
    ]);
    compassBlock.position.y = 0.08;
    compassBlock.castShadow = isRich;
    compassBlock.receiveShadow = isRich;
    compassBlock.userData.parlorAction = 'compass_diff';
    scene.add(compassBlock);
    compassBlockRef.current = compassBlock;

    // Subtle animated LED turn bar mounted flush against the outer compass bezel
    const turnLedMat = new THREE.MeshBasicMaterial({
      color: 0xf59d4d,
      transparent: true,
      opacity: 0.92,
    });
    const turnLed = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.18, 0.032, 0.05)), turnLedMat);
    turnLed.position.set(0, 0.145, 1.045);
    scene.add(turnLed);
    turnLedRef.current = turnLed;

    // 3 Physical 3D Carved Dice parked cleanly in the empty diagonal felt pocket
    const buildDieMaterials = (
      matId: DiceMaterialId,
    ): (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[] =>
      DIE_BOX_PIPS.map((pips) =>
        isRich
          ? new THREE.MeshPhysicalMaterial({
              map: createDieFaceTexture(pips, matId, activeTier),
              roughness: matId === 'gold' ? 0.22 : matId === 'jade' ? 0.16 : 0.2,
              metalness: matId === 'gold' ? 0.62 : 0.04,
              clearcoat: matId === 'jade' ? 0.9 : 0.75,
            })
          : new THREE.MeshStandardMaterial({
              map: createDieFaceTexture(pips, matId, activeTier),
              roughness: matId === 'gold' ? 0.24 : matId === 'jade' ? 0.22 : 0.26,
              metalness: matId === 'gold' ? 0.6 : 0.04,
            }),
      );
    const dieMaterialSets: Partial<
      Record<DiceMaterialId, (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[]>
    > & {
      ivory: (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[];
    } = {
      ivory: buildDieMaterials('ivory'),
    };
    const getOrBuildDieMaterialSet = (
      matId: DiceMaterialId,
    ): (THREE.MeshStandardMaterial | THREE.MeshLambertMaterial)[] => {
      let existing = dieMaterialSets[matId];
      if (!existing) {
        existing = buildDieMaterials(matId);
        dieMaterialSets[matId] = existing;
      }
      return existing;
    };
    const dieGeo = new THREE.BoxGeometry(0.19, 0.19, 0.19);
    const dieRestPositions: [number, number, number][] = [
      [1.76, 0.095, 1.84],
      [2.12, 0.095, 1.8],
      [1.94, 0.095, 2.16],
    ];
    const diceMeshes: THREE.Mesh[] = dieRestPositions.map(([dx, dy, dz], idx) => {
      const mesh = new THREE.Mesh(dieGeo, dieMaterialSets.ivory);
      mesh.rotation.order = 'YXZ';
      const [rx, ry, rz] = getDieRestEuler(idx === 0 ? 1 : idx === 1 ? 4 : 6, idx === 0 ? 0.38 : -0.28);
      mesh.rotation.set(rx, ry, rz);
      mesh.position.set(dx, dy, dz);
      mesh.castShadow = isRich;
      mesh.userData.parlorAction = 'dice_roll';
      if (idx === 2) mesh.visible = false;
      scene.add(mesh);
      return mesh;
    });

    const wallBreakRingGeo = new THREE.RingGeometry(0.14, 0.22, isPotato ? 12 : 24);
    wallBreakRingGeo.rotateX(-Math.PI / 2);
    const wallBreakRingMat = new THREE.MeshBasicMaterial({
      color: 0xf7d08a,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
    });
    const wallBreakRing = new THREE.Mesh(wallBreakRingGeo, wallBreakRingMat);
    wallBreakRing.position.set(0, 0.025, 1.18);
    wallBreakRing.visible = false;
    scene.add(wallBreakRing);

    diceRef.current = {
      meshes: diceMeshes,
      materialSets: dieMaterialSets,
      getOrBuildMaterialSet: getOrBuildDieMaterialSet,
      activeMaterial: 'ivory',
      activeCount: 2,
      animTime: 0,
      animDuration: 0.9,
      power: 0.65,
      style: 'flick',
      spin: 0.5,
      starts: dieRestPositions.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      targets: dieRestPositions.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      targetEulers: [
        [0, 0.38, 0],
        [0, -0.28, -Math.PI / 2],
        [Math.PI, 0.2, 0],
      ],
      spinAxes: [
        [15, 11, 8],
        [-13, 14, 12],
        [11, -16, 13],
      ],
      bounceSoundFired: true,
      wallBreakRing,
      wallBreakTimer: 0,
    };

    const riichiSharedGeos = {
      bar: new THREE.BoxGeometry(1.06, 0.055, 0.1),
      dot: new THREE.CylinderGeometry(0.038, 0.038, 0.062, isPotato ? 8 : 12),
    };
    riichiSharedGeosRef.current = riichiSharedGeos;

    const sharedChipAssets = {
      geo: new THREE.CylinderGeometry(0.16, 0.16, 0.042, isPotato ? 10 : 14),
      chipInstMat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, metalness: 0.28 }),
      riichiBarMat: new THREE.MeshStandardMaterial({ color: 0xe4dac6, roughness: 0.34 }),
      riichiDotMat: new THREE.MeshStandardMaterial({ color: 0x8f1814, roughness: 0.38 }),
    };
    sharedChipAssets.chipInstMat.userData.sharedCachedMaterial = true;
    sharedChipAssets.riichiBarMat.userData.sharedCachedMaterial = true;
    sharedChipAssets.riichiDotMat.userData.sharedCachedMaterial = true;
    sharedChipAssetsRef.current = sharedChipAssets;

    // Dynamic Scene Layers + Pre-Populated O(1) InstancedMesh Wall, Opponent Racks, Melds & Rail Chips!
    const wallGroup = new THREE.Group();
    const sharedTileGeos = getSharedTileGeometries(activeTier);
    const wallIvoryInst = new THREE.InstancedMesh(sharedTileGeos.flatIvory, sharedMats.ivory, WALL_SLOTS.length);
    const wallBackInst = new THREE.InstancedMesh(sharedTileGeos.flatBack, sharedMats.back, WALL_SLOTS.length);
    wallIvoryInst.frustumCulled = false;
    wallBackInst.frustumCulled = false;
    wallIvoryInst.castShadow = false;
    wallIvoryInst.receiveShadow = isRich;
    wallBackInst.castShadow = isRich;
    wallBackInst.receiveShadow = isRich;
    // Pre-populate ALL 112 wall tile matrices ONCE in reverse draw order so every turn is O(1) `.count = visibleWallCount`!
    {
      const wallDummy = new THREE.Object3D();
      const flatIvoryH = TILE_H * 0.62;
      const totalSlots = WALL_SLOTS.length;
      for (let i = 0; i < totalSlots; i += 1) {
        const slot = WALL_SLOTS[totalSlots - 1 - i]!;
        wallDummy.position.set(slot.pos.x, slot.pos.y, slot.pos.z);
        wallDummy.rotation.set(0, slot.rotY, 0);
        wallDummy.updateMatrix();
        wallIvoryInst.setMatrixAt(i, wallDummy.matrix);

        wallDummy.position.set(slot.pos.x, slot.pos.y + flatIvoryH - 0.018, slot.pos.z);
        wallDummy.updateMatrix();
        wallBackInst.setMatrixAt(i, wallDummy.matrix);
      }
      wallIvoryInst.instanceMatrix.needsUpdate = true;
      wallBackInst.instanceMatrix.needsUpdate = true;
    }
    wallIvoryInst.count = 0;
    wallBackInst.count = 0;
    const deadWallIndicatorsGroup = new THREE.Group();
    wallGroup.add(wallIvoryInst, wallBackInst, deadWallIndicatorsGroup);
    deadWallIndicatorsGroupRef.current = deadWallIndicatorsGroup;
    wallInstRef.current = { ivory: wallIvoryInst, back: wallBackInst };

    const oppRacksGroup = new THREE.Group();
    const oppIvoryInst = new THREE.InstancedMesh(sharedTileGeos.standIvory, sharedMats.ivory, 54);
    const oppBackInst = new THREE.InstancedMesh(sharedTileGeos.standBack, sharedMats.back, 54);
    oppIvoryInst.frustumCulled = false;
    oppBackInst.frustumCulled = false;
    oppIvoryInst.castShadow = isRich;
    oppIvoryInst.receiveShadow = isRich;
    oppBackInst.castShadow = isRich;
    oppBackInst.receiveShadow = isRich;
    oppIvoryInst.count = 0;
    oppBackInst.count = 0;
    oppRacksGroup.add(oppIvoryInst, oppBackInst);
    oppStandingInstRef.current = { ivory: oppIvoryInst, back: oppBackInst, layout: [] };

    const playerRackGroup = new THREE.Group();
    const discardsGroup = new THREE.Group();
    const discardIvoryInst = new THREE.InstancedMesh(sharedTileGeos.flatIvory, sharedMats.ivory, 144);
    const discardBackInst = new THREE.InstancedMesh(sharedTileGeos.flatBack, sharedMats.back, 144);
    discardIvoryInst.frustumCulled = false;
    discardBackInst.frustumCulled = false;
    discardIvoryInst.castShadow = isRich;
    discardIvoryInst.receiveShadow = isRich;
    discardBackInst.castShadow = isRich;
    discardBackInst.receiveShadow = isRich;
    discardIvoryInst.count = 0;
    discardBackInst.count = 0;
    discardsGroup.add(discardIvoryInst, discardBackInst);
    discardBodyInstRef.current = { ivory: discardIvoryInst, back: discardBackInst };

    const meldsGroup = new THREE.Group();
    const meldIvoryInst = new THREE.InstancedMesh(sharedTileGeos.flatIvory, sharedMats.ivory, 96);
    const meldBackInst = new THREE.InstancedMesh(sharedTileGeos.flatBack, sharedMats.back, 96);
    meldIvoryInst.frustumCulled = false;
    meldBackInst.frustumCulled = false;
    meldIvoryInst.castShadow = isRich;
    meldIvoryInst.receiveShadow = isRich;
    meldBackInst.castShadow = isRich;
    meldBackInst.receiveShadow = isRich;
    meldIvoryInst.count = 0;
    meldBackInst.count = 0;
    meldsGroup.add(meldIvoryInst, meldBackInst);
    meldBodyInstRef.current = { ivory: meldIvoryInst, back: meldBackInst };

    const riichiSticksGroup = new THREE.Group();
    const chipStacksGroup = new THREE.Group();
    const chipInst = new THREE.InstancedMesh(sharedChipAssets.geo, sharedChipAssets.chipInstMat, 28);
    chipInst.frustumCulled = false;
    chipInst.castShadow = isRich;
    chipInst.count = 0;
    chipStacksGroup.add(chipInst);
    chipInstRef.current = chipInst;

    const animLayer = new THREE.Group();
    const rippleLayer = new THREE.Group();

    scene.add(
      wallGroup,
      oppRacksGroup,
      playerRackGroup,
      discardsGroup,
      meldsGroup,
      riichiSticksGroup,
      chipStacksGroup,
      animLayer,
      rippleLayer,
    );

    // Mount Golden-Hour HDRI Sky Dome + PMREM Reflections + Full Kowloon Parlor Room + Volumetric Shaders on ALL tiers!
    let sceneDisposed = false;
    void loadHdriEnvironmentModule()
      .then((mod) => {
        if (sceneDisposed || sceneRef.current !== scene) return;
        hdriRig = mod.createParlorHdriEnvironment(renderer, activeTier);
        if (hdriRig.envTarget) {
          scene.environment = hdriRig.envTarget.texture;
          scene.environmentIntensity = baseEnvIntensity * (1 - blackoutAlpha * 0.85);
        }
        if (hdriRig.skyDome) {
          scene.add(hdriRig.skyDome);
        }
        scene.fog = hdriRig.fog;
        shadowDirtyRef.current = true;
      })
      .catch(() => {
        // Direct lights illuminate the table cleanly if HDRI chunk fails.
      });

    let parlorInitRaf = window.requestAnimationFrame(() => {
      parlorInitRaf = 0;
      if (sceneDisposed || sceneRef.current !== scene) return;

      void loadParlorWorldModule()
        .then((mod) => {
          if (sceneDisposed || sceneRef.current !== scene) return;
          const parlorWorld = mod.createParlorWorld({ quality: activeTier });
          scene.add(parlorWorld.group);
          parlorWorldRef.current = parlorWorld;
          parlorWorld.redrawWhiteboard(wbStrokesRef.current, liveWbStrokeRef.current);
          shadowDirtyRef.current = true;
        })
        .catch(() => {
          // Ignore transient chunk load error
        });

      void loadParlorShadersModule()
        .then((mod) => {
          if (sceneDisposed || sceneRef.current !== scene) return;
          const liveDpr = renderer.getPixelRatio();
          if (feltMat instanceof THREE.MeshPhysicalMaterial) {
            feltVelvetHandle = mod.enhanceFeltMaterialWithVelvetShader(feltMat);
          }
          lanternHalos = mod.createLanternGlowHalos(activeTier);
          scene.add(lanternHalos.group);
          if (isRich) {
            volumetricCone = mod.createVolumetricLightCone(activeTier);
            if (volumetricCone) scene.add(volumetricCone.mesh);
            sunbeams = mod.createClerestorySunbeams(activeTier);
            if (sunbeams) scene.add(sunbeams.mesh);
            dustMotes = mod.createParlorDustMotes(activeTier, liveDpr);
            if (dustMotes) scene.add(dustMotes.points);
          }
          burstSystem = mod.createGameplayBurstSystem(activeTier, liveDpr);
          scene.add(burstSystem.points);
          burstSystemRef.current = burstSystem;
        })
        .catch(() => {
          // Ignore transient chunk load error
        });

      if (chaosModeRef.current && !chaosSystemRef.current) {
        void loadVrChaosModule()
          .then((mod) => {
            if (sceneDisposed || sceneRef.current !== scene || chaosSystemRef.current || !chaosModeRef.current) {
              return;
            }
            const sys = mod.createVrChaosSystem({ quality: activeTier });
            sys.group.visible = true;
            scene.add(sys.group);
            chaosSystemRef.current = sys;
            const seats = roomSeatsRef.current;
            const sides = seatBySideRef.current;
            sys.applyAvatarStyle('top', seats[sides.top]?.avatarStyle);
            sys.applyAvatarStyle('left', seats[sides.left]?.avatarStyle);
            sys.applyAvatarStyle('right', seats[sides.right]?.avatarStyle);
            shadowDirtyRef.current = true;
          })
          .catch(() => {
            // Ignore transient chunk load error
          });
      }
    });

    wallGroupRef.current = wallGroup;
    oppRacksGroupRef.current = oppRacksGroup;
    playerRackGroupRef.current = playerRackGroup;
    discardsGroupRef.current = discardsGroup;
    meldsGroupRef.current = meldsGroup;
    riichiSticksGroupRef.current = riichiSticksGroup;
    chipStacksGroupRef.current = chipStacksGroup;
    animLayerRef.current = animLayer;
    rippleLayerRef.current = rippleLayer;

    // Tile-Proportioned Rounded-Rect Collar + Vertical Light Beacon on Latest Discarded Tile (active in Classic 3D & VR 3D!)
    const ringGeo = createTileCollarGeometry(TILE_W + 0.095, TILE_D + 0.095, 0.042, 0.065, true);
    ringGeoRef.current = ringGeo;
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf5c86b,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    const highlightMesh = new THREE.Mesh(ringGeo, ringMat);
    highlightMesh.rotation.order = 'YXZ';
    highlightMesh.visible = false;
    highlightMesh.position.y = 0.025;
    highlightMesh.renderOrder = 2;
    scene.add(highlightMesh);
    highlightMeshRef.current = highlightMesh;

    // 1-Draw-Call Instanced Gold Highlight Collars for Matching-Tile Dead-Copy Counting across Discards AND Melds!
    const matchRingMat = new THREE.MeshBasicMaterial({
      color: 0xf5c86b,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
    });
    const matchRingInst = new THREE.InstancedMesh(ringGeo, matchRingMat, 16);
    matchRingInst.frustumCulled = false;
    matchRingInst.count = 0;
    matchRingInst.renderOrder = 2;
    scene.add(matchRingInst);
    matchRingInstRef.current = matchRingInst;

    // Shared Golden Aura Rim for Protected ORAMA Joker Standing Tiles
    const jokerRimGeo = createTileCollarGeometry(0.56, 0.74, 0.032, 0.06, false);
    const jokerRimMat = new THREE.MeshBasicMaterial({
      color: 0xf5c86b,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    });
    jokerRimMat.userData.sharedCachedMaterial = true;
    jokerRimAssetsRef.current = { geo: jokerRimGeo, mat: jokerRimMat };

    const beaconGeo = new THREE.CylinderGeometry(0.05, 0.24, 0.95, 14, 1, true);
    const beaconMat = new THREE.MeshBasicMaterial({
      color: 0xf5c86b,
      transparent: true,
      opacity: 0.16,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const highlightBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    highlightBeacon.visible = false;
    scene.add(highlightBeacon);
    highlightBeaconRef.current = highlightBeacon;

    // Raycaster for direct 3D interaction with YOUR standing POV tiles!
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let cachedCanvasRect: DOMRect | null = null;

    const setNdc = (e: { clientX: number; clientY: number }) => {
      const rect = cachedCanvasRect ?? renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
    };

    const isObjectVisible = (obj: THREE.Object3D | null): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };

    const pickPlayerTileId = (e: { clientX: number; clientY: number }): number | null => {
      if (playerFaceMeshesRef.current.length === 0) return null;
      setNdc(e);
      const hits = raycaster.intersectObjects(playerFaceMeshesRef.current, false);
      for (const hit of hits) {
        if (!isObjectVisible(hit.object)) continue;
        const id = hit.object.userData.playerTileId;
        if (typeof id === 'number') return id;
      }
      return null;
    };

    const pickChaosAvatarSide = (e: { clientX: number; clientY: number }): ChaosSide | null => {
      if (!chaosModeRef.current || !chaosSystemRef.current) return null;
      setNdc(e);
      // Raycast 3 hit-sphere proxies instead of ~250 nested avatar meshes!
      const hits = raycaster.intersectObjects(chaosSystemRef.current.avatarHitProxies, false);
      for (const hit of hits) {
        if (!isObjectVisible(hit.object)) continue;
        const side = hit.object.userData.chaosSide as ChaosSide | undefined;
        if (side === 'top' || side === 'left' || side === 'right') return side;
      }
      return null;
    };

    /** Single depth-sorted raycast across foreground avatar proxies, grabbable props & parlor clickables! */
    const pickFrontSceneTarget = (
      e: { clientX: number; clientY: number },
      includeGrabbables = false,
    ):
      | { kind: 'prop'; id: string }
      | { kind: 'avatar'; side: ChaosSide }
      | { kind: 'parlor'; action: string }
      | null => {
      setNdc(e);
      const targets: THREE.Object3D[] = [];
      if (diceRef.current) targets.push(...diceRef.current.meshes);
      if (compassBlockRef.current) targets.push(compassBlockRef.current);
      if (parlorWorldRef.current) {
        targets.push(parlorWorldRef.current.clickablesGroup);
        if (includeGrabbables && chaosModeRef.current && !isPotato) {
          targets.push(parlorWorldRef.current.grabbablesGroup);
        }
      }
      if (chaosModeRef.current && chaosSystemRef.current) {
        targets.push(...chaosSystemRef.current.avatarHitProxies);
      }
      if (targets.length === 0) return null;
      const hits = raycaster.intersectObjects(targets, true);
      for (const hit of hits) {
        if (!isObjectVisible(hit.object)) continue;
        if (includeGrabbables && chaosModeRef.current) {
          const propId = hit.object.userData.grabbablePropId as string | undefined;
          if (propId) return { kind: 'prop', id: propId };
        }
        const side = hit.object.userData.chaosSide as ChaosSide | undefined;
        if (chaosModeRef.current && (side === 'top' || side === 'left' || side === 'right')) {
          return { kind: 'avatar', side };
        }
        const act = hit.object.userData.parlorAction as string | undefined;
        if (act) return { kind: 'parlor', action: act };
      }
      return null;
    };

    const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -2.45);
    const dragHitPoint = new THREE.Vector3();

    const resolveAimSideForGrab = (e: { clientX: number; clientY: number }): ChaosSide | null => {
      const direct = pickChaosAvatarSide(e);
      if (direct) return direct;
      setNdc(e);
      if (pointerNdc.y <= -0.32) return null;
      if (pointerNdc.x < -0.25) return 'left';
      if (pointerNdc.x > 0.25) return 'right';
      return 'top';
    };

    const handlePointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' && !e.isPrimary) return;
      if ((e.pointerType === 'mouse' && e.button !== 0) || !chaosModeRef.current || !parlorWorldRef.current) return;
      if (!isFreeWalkingRef.current && pickPlayerTileId(e) !== null) return;

      // Depth-sorted check: only grab a prop if it is actually in front of avatars!
      const frontHit = pickFrontSceneTarget(e, true);
      if (frontHit?.kind === 'prop') {
        const picked = parlorWorldRef.current.pickUpProp(frontHit.id);
        if (!picked) return;
        e.preventDefault();
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        grabRef.current = {
          id: picked.id,
          kind: picked.kind,
          emoji: picked.emoji,
          label: picked.label,
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          lastWorldPos: picked.mesh.position.clone(),
        };
        setGrabbingProp({
          id: picked.id,
          kind: picked.kind,
          emoji: picked.emoji,
          label: picked.label,
        });
        setHoveredWorldTip(null);
        parlorWorldRef.current.setWhiteboardHover(false);
        renderer.domElement.style.cursor = 'grabbing';
        soundEngine.playSelect();
        onSendPresenceRef.current?.({
          activity: 'grabbing_prop',
          detail: `Holding ${picked.emoji} ${picked.label}`,
          holdingProp: picked.kind,
          aimTargetSeat: null,
        });
        return;
      }

      // In 360° Freeroam mode, dragging anywhere on the canvas smoothly turns the camera 360°!
      if (isFreeWalkingRef.current) {
        try {
          renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // ignore
        }
        lookDragRef.current = {
          pointerId: e.pointerId,
          lastX: e.clientX,
          lastY: e.clientY,
          moved: false,
        };
        renderer.domElement.style.cursor = 'grabbing';
      }
    };

    const handleWindowPointerMove = (e: PointerEvent) => {
      if (lookDragRef.current && lookDragRef.current.pointerId === e.pointerId) {
        const dx = e.clientX - lookDragRef.current.lastX;
        const dy = e.clientY - lookDragRef.current.lastY;
        lookDragRef.current.lastX = e.clientX;
        lookDragRef.current.lastY = e.clientY;
        if (Math.hypot(dx, dy) > 2) lookDragRef.current.moved = true;
        roamRef.current.yaw -= dx * 0.0062;
        roamRef.current.pitch = THREE.MathUtils.clamp(
          roamRef.current.pitch - dy * 0.0046,
          -1.05,
          0.85,
        );
        return;
      }

      if (!grabRef.current || !parlorWorldRef.current) return;
      setNdc(e);
      pointerNdcRef.current = { x: pointerNdc.x, y: pointerNdc.y };
      chaosSystemRef.current?.setPointerAim(pointerNdc.x, pointerNdc.y);

      const grab = grabRef.current;
      if (raycaster.ray.intersectPlane(dragPlane, dragHitPoint)) {
        dragHitPoint.x = Math.max(-11.5, Math.min(11.5, dragHitPoint.x));
        dragHitPoint.z = Math.max(-11.0, Math.min(8.5, dragHitPoint.z));
        dragHitPoint.y = 2.45;
        parlorWorldRef.current.moveHeldProp(grab.id, dragHitPoint);
        grab.lastWorldPos.copy(dragHitPoint);
      }
      const aimSide = resolveAimSideForGrab(e);
      setGrabAimSide((prev) => (prev === aimSide ? prev : aimSide));
      renderer.domElement.style.cursor = 'grabbing';
      const nowMs = performance.now();
      if (nowMs - lastPresenceSendRef.current > 140) {
        lastPresenceSendRef.current = nowMs;
        const aimSeat = aimSide ? seatBySideRef.current[aimSide] : null;
        onSendPresenceRef.current?.({
          activity: 'grabbing_prop',
          detail: aimSide ? `Aiming ${grab.emoji}…` : `Holding ${grab.emoji} ${grab.label}`,
          holdingProp: grab.kind,
          aimTargetSeat: aimSeat,
          lookX: pointerNdc.x,
          lookY: pointerNdc.y,
        });
      }
    };

    const cancelActiveGrabOrLook = () => {
      if (lookDragRef.current) {
        try {
          if (renderer.domElement.hasPointerCapture(lookDragRef.current.pointerId)) {
            renderer.domElement.releasePointerCapture(lookDragRef.current.pointerId);
          }
        } catch {
          // ignore
        }
        lookDragRef.current = null;
        renderer.domElement.style.cursor = 'default';
      }
      const grab = grabRef.current;
      if (!grab) return;
      try {
        if (renderer.domElement.hasPointerCapture(grab.pointerId)) {
          renderer.domElement.releasePointerCapture(grab.pointerId);
        }
      } catch {
        // ignore
      }
      grabRef.current = null;
      setGrabbingProp(null);
      setGrabAimSide(null);
      renderer.domElement.style.cursor = 'default';
      parlorWorldRef.current?.releaseHeldProp(grab.id, false);
      onSendPresenceRef.current?.({
        activity: isFreeWalkingRef.current ? 'roaming' : activeEmoteRef.current ? 'emoting' : 'idle',
        emote: activeEmoteRef.current,
      });
    };

    const handleWindowPointerUp = (e: PointerEvent) => {
      if (lookDragRef.current && lookDragRef.current.pointerId === e.pointerId) {
        const moved = lookDragRef.current.moved;
        try {
          if (renderer.domElement.hasPointerCapture(e.pointerId)) {
            renderer.domElement.releasePointerCapture(e.pointerId);
          }
        } catch {
          // ignore
        }
        lookDragRef.current = null;
        renderer.domElement.style.cursor = 'default';
        if (moved) {
          suppressClickUntilRef.current = performance.now() + 200;
        }
        return;
      }

      const grab = grabRef.current;
      if (!grab) return;
      try {
        if (renderer.domElement.hasPointerCapture(grab.pointerId)) {
          renderer.domElement.releasePointerCapture(grab.pointerId);
        }
      } catch {
        // ignore
      }
      grabRef.current = null;
      setGrabbingProp(null);
      setGrabAimSide(null);
      renderer.domElement.style.cursor = 'default';
      suppressClickUntilRef.current = performance.now() + 260;

      const distPx = Math.hypot(e.clientX - grab.startX, e.clientY - grab.startY);
      const directAvatar = pickChaosAvatarSide(e);
      const aimSide =
        directAvatar ??
        (distPx <= 14 ? chaosTargetSideRef.current : resolveAimSideForGrab(e));

      if (aimSide) {
        parlorWorldRef.current?.releaseHeldProp(grab.id, true);
        setChaosTargetSide(aimSide);
        const targetSeat = seatBySideRef.current[aimSide];
        triggerLocalChaosRef.current(grab.kind, targetSeat, null, {
          customStartPos: grab.lastWorldPos.clone(),
        });
      } else {
        parlorWorldRef.current?.releaseHeldProp(grab.id, false);
      }
      onSendPresenceRef.current?.({
        activity: isFreeWalkingRef.current ? 'roaming' : activeEmoteRef.current ? 'emoting' : 'idle',
        emote: activeEmoteRef.current,
      });
    };

    // NOTE: Camera stays 100% LOCKED & STEADY in Normal Mode — throttle hover raycasts per GPU tier!
    let pendingHoverEv: { clientX: number; clientY: number } | null = null;
    let hoverRafId = 0;
    let lastHoverRaycastAt = 0;
    const hoverMinIntervalMs = isPotato ? 90 : isHigh ? 0 : 35;
    const processHoverMove = () => {
      hoverRafId = 0;
      const e = pendingHoverEv;
      pendingHoverEv = null;
      if (!e || grabRef.current || lookDragRef.current) return;
      const nowMs = performance.now();
      if (hoverMinIntervalMs > 0 && nowMs - lastHoverRaycastAt < hoverMinIntervalMs) {
        setNdc(e);
        pointerNdcRef.current = { x: pointerNdc.x, y: pointerNdc.y };
        return;
      }
      lastHoverRaycastAt = nowMs;
      setNdc(e);
      pointerNdcRef.current = { x: pointerNdc.x, y: pointerNdc.y };
      chaosSystemRef.current?.setPointerAim(pointerNdc.x, pointerNdc.y);

      const hitId = isFreeWalkingRef.current ? null : pickPlayerTileId(e);
      if (hitId !== hoveredTileIdRef.current) {
        hoveredTileIdRef.current = hitId;
        const hitEntry =
          hitId !== null ? playerTileEntriesRef.current.find((t) => t.tileId === hitId) : null;
        onHoverTileRef.current?.(hitEntry ? hitEntry.kind : null);
      }

      const frontHit = hitId === null ? pickFrontSceneTarget(e, chaosModeRef.current) : null;
      if (frontHit?.kind === 'prop') {
        parlorWorldRef.current?.setHoveredProp(frontHit.id);
        parlorWorldRef.current?.setWhiteboardHover(false);
        const propObj = parlorWorldRef.current?.getGrabbableProp(frontHit.id);
        setHoveredWorldTip((prev) =>
          propObj && prev?.label === propObj.label && prev.isProp
            ? prev
            : propObj
              ? { emoji: propObj.emoji, label: propObj.label, isProp: true }
              : null,
        );
        renderer.domElement.style.cursor = 'grab';
        return;
      }

      parlorWorldRef.current?.setHoveredProp(null);
      const hitToy = frontHit?.kind === 'parlor' ? frontHit.action : null;
      parlorWorldRef.current?.setWhiteboardHover(hitToy === 'whiteboard');
      if (hitToy && PARLOR_TOY_TIPS[hitToy]) {
        const tip = PARLOR_TOY_TIPS[hitToy]!;
        setHoveredWorldTip((prev) =>
          prev?.label === tip.label && !prev.isProp ? prev : { emoji: tip.emoji, label: tip.label },
        );
      } else {
        setHoveredWorldTip((prev) => (prev ? null : prev));
      }

      renderer.domElement.style.cursor =
        hitId !== null || frontHit !== null
          ? 'pointer'
          : isFreeWalkingRef.current
            ? 'grab'
            : 'default';
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        // Let single-finger touch aim the Parlor Blackout flashlight without triggering hover raycasts.
        if (blackoutActiveRef.current && e.isPrimary) {
          const rect = cachedCanvasRect ?? renderer.domElement.getBoundingClientRect();
          pointerNdcRef.current.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
          pointerNdcRef.current.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
        }
        return;
      }
      if (grabRef.current || lookDragRef.current) return;
      pendingHoverEv = { clientX: e.clientX, clientY: e.clientY };
      if (!hoverRafId) {
        hoverRafId = window.requestAnimationFrame(processHoverMove);
      }
    };

    const handlePointerLeave = () => {
      if (hoveredTileIdRef.current !== null) {
        hoveredTileIdRef.current = null;
        onHoverTileRef.current?.(null);
      }
      if (!grabRef.current && !lookDragRef.current) {
        parlorWorldRef.current?.setHoveredProp(null);
        parlorWorldRef.current?.setWhiteboardHover(false);
        setHoveredWorldTip(null);
        renderer.domElement.style.cursor = 'default';
      }
    };

    const handleCanvasClick = (e: MouseEvent) => {
      if (performance.now() < suppressClickUntilRef.current) return;
      const hitId = isFreeWalkingRef.current ? null : pickPlayerTileId(e);
      if (hitId !== null) {
        // Respect Riichi tenpai-only filter, post-Riichi locked draw & PB ORAMA protected Joker filter on 3D clicks!
        const allowedSet = riichiAllowedRef.current;
        if (allowedSet && !allowedSet.has(hitId)) return;
        const lockedId = lockedTileIdRef.current;
        if (lockedId !== null && hitId !== lockedId) return;
        const illegalSet = illegalDiscardRef.current;
        if (canDiscardRef.current && illegalSet && illegalSet.has(hitId)) return;

        if (selectedTileIdRef.current === hitId) {
          if (canDiscardRef.current) {
            soundEngine.haptic(10);
            onDiscardRef.current(hitId);
          } else {
            soundEngine.playSelect();
            onSelectRef.current(null);
          }
        } else {
          soundEngine.playSelect();
          onSelectRef.current(hitId);
        }
        return;
      }

      // Depth-sorted foreground target check: nearest visible 3D mesh wins (Avatars beat Whiteboard / Light Switch behind them!)
      const frontTarget = pickFrontSceneTarget(e, false);
      if (!frontTarget || frontTarget.kind === 'prop') return;

      if (frontTarget.kind === 'avatar') {
        const avatarSide = frontTarget.side;
        setChaosTargetSide(avatarSide);
        const targetSeat = seatBySideRef.current[avatarSide];
        // During Fall Guys Hot Potato Bomb, tapping any opponent while YOU hold the bomb passes it right to them!
        if (
          activeRaidRef.current?.kind === 'hot_bomb' &&
          viewerSeatRef.current !== null &&
          activeRaidRef.current.bombHolderSeat === viewerSeatRef.current &&
          onPassRaidBombRef.current
        ) {
          soundEngine.playYeet();
          onPassRaidBombRef.current(targetSeat);
          return;
        }
        // Clicking an avatar ALWAYS fires your armed VR Chaos weapon — never accidentally discards a Mahjong tile!
        triggerLocalChaosRef.current(armedWeaponRef.current, targetSeat, null);
        return;
      }

      const parlorAct = frontTarget.action;
      if (parlorAct === 'compass_diff') {
        soundEngine.playSelect();
        setShowCompassDiff((v) => !v);
        return;
      }
      if (parlorAct === 'boss_npc') {
        parlorWorldRef.current?.triggerBossSpill();
        soundEngine.playBobaSplash();
        soundEngine.playCensorScold();
        setChaosBanner({
          id: Date.now() + Math.random(),
          text: '🍲 BOSS AH FATT SPILLED HIS MILK TEA!!',
          sub: '“AIYOH!! MY SILK STOCKING TEH!!”',
          slappedMe: false,
        });
        return;
      }
      if (parlorAct === 'dice_roll') {
        if (onRequestDiceRollRef.current) {
          onRequestDiceRollRef.current();
          return;
        }
        if (diceRef.current) {
          diceRef.current.animDuration = 0.78;
          diceRef.current.animTime = 0.78;
          diceRef.current.bounceSoundFired = false;
        }
        soundEngine.playDiceRoll();
        onSendChaosRef.current?.('dice_roll', null, undefined);
        return;
      }
      if (parlorAct === 'lucky_cat') {
        parlorWorldRef.current?.triggerLuckyCat();
        soundEngine.playLuckyCatBell();
        setChaosBanner({
          id: Date.now() + Math.random(),
          text: '🐱 LUCKY CAT BLESSED YOU!!',
          sub: '招財貓 says Tsumo energy +100%!',
          slappedMe: false,
        });
        return;
      }
      if (parlorAct === 'dim_sum') {
        parlorWorldRef.current?.triggerDimSumSteam();
        soundEngine.playBobaSplash();
        setChaosBanner({
          id: Date.now() + Math.random(),
          text: '🥟 FRESH HAR GOW STEAM!!',
          sub: 'Hot dim sum straight from the Kowloon cart!',
          slappedMe: false,
        });
        return;
      }
      if (parlorAct === 'light_switch') {
        soundEngine.playLightSwitch();
        setLocalBlackout((b) => !b);
        onSendChaosRef.current?.('light_switch', null, undefined);
        return;
      }
      if (parlorAct === 'fan_crank') {
        soundEngine.playSelect();
        setFanCranked((f) => !f);
        onSendChaosRef.current?.('fan_crank', null, undefined);
        return;
      }
      if (parlorAct === 'whiteboard') {
        soundEngine.playSelect();
        setWhiteboardOpen(true);
      }
    };

    const handleCanvasWheel = (e: WheelEvent) => {
      if (isFreeWalkingRef.current) return;
      if (document.querySelector('[role="dialog"]:not([aria-hidden="true"]):not(.is-hidden-keep-audio)')) {
        return;
      }
      e.preventDefault();
      const step = e.deltaY < 0 ? 0.08 : -0.08;
      const next = clampTableZoom(tableZoomRef.current + step);
      if (next !== tableZoomRef.current) {
        tableZoomRef.current = next;
        updatePrefsRef.current({ tableZoom: next });
      }
    };

    let pinchStartDist: number | null = null;
    let pinchStartZoom = 1;
    let pinchIds: [number, number] | null = null;
    const anchorPinch = (a: Touch, b: Touch) => {
      pinchIds = [a.identifier, b.identifier];
      pinchStartDist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      pinchStartZoom = tableZoomRef.current;
    };
    const handleTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        cancelActiveGrabOrLook();
        anchorPinch(e.touches[0]!, e.touches[1]!);
      } else if (e.touches.length < 2) {
        pinchStartDist = null;
        pinchIds = null;
      }
    };
    const handleTouchMove = (e: TouchEvent) => {
      if (e.touches.length !== 2 || pinchStartDist === null) return;
      if (e.cancelable) e.preventDefault();
      const a = e.touches[0]!;
      const b = e.touches[1]!;
      if (!pinchIds || pinchIds[0] !== a.identifier || pinchIds[1] !== b.identifier) {
        anchorPinch(a, b);
        return;
      }
      const dist = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
      if (pinchStartDist > 12) {
        const next = clampTableZoom(pinchStartZoom * (dist / pinchStartDist));
        // The render loop reads this ref. Persist once, without rerendering the
        // entire game and writing localStorage on every touchmove.
        tableZoomRef.current = next;
      }
    };
    const handleTouchEnd = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartDist !== null) {
        anchorPinch(e.touches[0]!, e.touches[1]!);
        return;
      }
      if (e.touches.length >= 2 || pinchStartDist === null) return;
      pinchStartDist = null;
      pinchIds = null;
      suppressClickUntilRef.current = performance.now() + 260;
      if (pinchStartZoom !== tableZoomRef.current) {
        updatePrefsRef.current({ tableZoom: tableZoomRef.current });
      }
    };

    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('click', handleCanvasClick);
    renderer.domElement.addEventListener('wheel', handleCanvasWheel, { passive: false });
    renderer.domElement.addEventListener('touchstart', handleTouchStart, { passive: true });
    renderer.domElement.addEventListener('touchmove', handleTouchMove, { passive: false });
    renderer.domElement.addEventListener('touchend', handleTouchEnd, { passive: true });
    renderer.domElement.addEventListener('touchcancel', handleTouchEnd, { passive: true });
    window.addEventListener('pointermove', handleWindowPointerMove);
    window.addEventListener('pointerup', handleWindowPointerUp);
    window.addEventListener('pointercancel', cancelActiveGrabOrLook);
    window.addEventListener('blur', cancelActiveGrabOrLook);

    let appliedViewOffsetY = 0;
    let snapFraming = true;
    let cachedIsCompactMobile = window.innerWidth <= 820 || window.innerHeight <= 500;
    const updateSize = () => {
      cachedIsCompactMobile = window.innerWidth <= 820 || window.innerHeight <= 500;
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      if (cachedCanvasRect && canvasSizeRef.current.w === w && canvasSizeRef.current.h === h) {
        cachedCanvasRect = renderer.domElement.getBoundingClientRect();
        return;
      }
      snapFraming = true;
      canvasSizeRef.current = { w, h };
      renderer.setSize(w, h, false);
      const liveDpr = renderer.getPixelRatio();
      dustMotes?.setPixelRatio(liveDpr);
      burstSystem?.setPixelRatio(liveDpr);
      cachedCanvasRect = renderer.domElement.getBoundingClientRect();
      camera.aspect = w / h;
      if (appliedViewOffsetY !== 0) {
        camera.setViewOffset(w, h, 0, appliedViewOffsetY, w, h);
      } else {
        camera.updateProjectionMatrix();
      }
    };
    const invalidateCanvasRect = () => {
      cachedCanvasRect = null;
    };
    const handleViewportShift = () => {
      cachedCanvasRect = null;
      snapFraming = true;
      updateSize();
    };
    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);
    window.addEventListener('orientationchange', handleViewportShift, { passive: true });
    window.addEventListener('scroll', invalidateCanvasRect, { passive: true });
    window.visualViewport?.addEventListener('resize', handleViewportShift);

    const sharedRippleGeo = new THREE.RingGeometry(0.18, 0.24, 24);
    sharedRippleGeo.rotateX(-Math.PI / 2);
    const spawnLandingRipple = (pos: THREE.Vector3) => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf4b66a,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(sharedRippleGeo, mat);
      mesh.position.set(pos.x, 0.015, pos.z);
      rippleLayer.add(mesh);
      activeRipplesRef.current.push({
        mesh,
        startTime: performance.now(),
        duration: 420,
      });
      burstSystem?.spawnBurst(pos, 0xf6c478, 12, 'slam');
    };

    // Adaptive Render Loop (High 60/30fps, Balanced 60/15fps, Potato 30/6fps) + Auto-FPS Watchdog
    let rafId = 0;
    let lastNow = performance.now();
    const loopStartedAt = lastNow;
    let slowActiveFrames = 0;
    let slowWindowStart = lastNow;
    let watchdogFired = false;
    let lastShadowBakeAt = 0;
    let smoothPitch = targetPitchRef.current;
    let smoothLookY = chaosModeRef.current ? 1.35 : -0.1;
    let smoothLookZ = chaosModeRef.current ? -1.7 : 0.45;
    let smoothViewOffsetY = 0;
    let smoothZoom = tableZoomRef.current;
    let blackoutAlpha = 0;
    const keyNormalColor = new THREE.Color(0xfff0d8);
    const rimNormalColor = new THREE.Color(0x72c8ea);
    const rimFinalLapColor = new THREE.Color(0xff6b4a);
    const collarGoldColor = new THREE.Color(0xf5c86b);
    const collarUrgentColor = new THREE.Color(0xff4f3d);
    const policeRedColor = new THREE.Color(0xff3838);
    const policeBlueColor = new THREE.Color(0x3b82f6);
    const ledGoldColor = new THREE.Color(0xf59d4d);
    const ledAmberColor = new THREE.Color(0xf59e0b);
    const ledRedColor = new THREE.Color(0xef4444);
    const scratchAnimPos = new THREE.Vector3();

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden || renderer.getContext().isContextLost()) {
        lastNow = now;
        return;
      }
      const nowSec = (now - loopStartedAt) * 0.001;
      const isSceneBusy =
        activeAnimsRef.current.length > 0 ||
        activeRipplesRef.current.length > 0 ||
        Boolean(burstSystemRef.current?.hasActive(nowSec)) ||
        (diceRef.current?.animTime ?? 0) > 0 ||
        pinchStartDist !== null ||
        isFreeWalkingRef.current ||
        Boolean(grabRef.current || lookDragRef.current) ||
        directorZoomRef.current.timer > 0 ||
        policeRaidActiveRef.current ||
        blackoutActiveRef.current ||
        blackoutAlpha > 0.01 ||
        snapFraming ||
        shadowDirtyRef.current ||
        canViewerActClaimRef.current ||
        Math.abs(tableZoomRef.current - smoothZoom) > 0.005 ||
        Math.abs(targetPitchRef.current - smoothPitch) > 0.004;

      const elapsedMs = now - lastNow;
      // Keep native 60-144Hz frame pacing on High & Balanced so live city traffic, hover lift, and physics stay buttery smooth
      const minIntervalMs = isPotato ? (isSceneBusy ? 32 : 68) : 0;
      if (minIntervalMs > 0 && elapsedMs < minIntervalMs) return;

      // Safe 1-Step FPS Watchdog: waits 6s for lazy shader compilation, ignores >400ms OS stalls,
      // and steps ONLY High -> Balanced (keeping FULL parlor room, HDRI sky, soft shadows, shaders & particles!).
      if (
        !watchdogFired &&
        !watchdogSteppedDownRef.current &&
        prefs.graphicsQuality === 'auto' &&
        isHigh &&
        isSceneBusy &&
        now - loopStartedAt > 6000
      ) {
        if (elapsedMs > 46 && elapsedMs < 450) {
          if (now - slowWindowStart > 3500) {
            slowWindowStart = now;
            slowActiveFrames = 0;
          }
          slowActiveFrames += 1;
          if (slowActiveFrames >= 14) {
            watchdogFired = true;
            watchdogSteppedDownRef.current = true;
            setRuntimeTierOverride('balanced');
            return;
          }
        }
      }

      const dtSec = Math.min(0.05, Math.max(0.001, elapsedMs / 1000));
      lastNow = now;
      const damp = (rate: number) => 1 - Math.exp(-rate * dtSec);

      const inChaos = chaosModeRef.current;
      const aspect = camera.aspect;
      const isCompactMobile = cachedIsCompactMobile;
      const isPortrait = aspect < 0.96;
      const snapMobile = snapFraming && isCompactMobile;
      snapFraming = false;
      const walkingNow = inChaos && isFreeWalkingRef.current;
      const focusNow = inChaos && vrTableFocusRef.current;
      // Tighter VR FOV (40° desktop / 49° portrait, 35° in Table Focus) boosts discard pixel area ~2.3x!
      const desiredFov = walkingNow
        ? isPortrait
          ? 70
          : 54
        : focusNow
          ? isPortrait
            ? 44
            : 35
          : isPortrait
            ? inChaos
              ? 49
              : 46
            : inChaos
              ? 40
              : 34;
      let projDirty = false;
      if (Math.abs(camera.fov - desiredFov) > 0.12) {
        camera.fov += (desiredFov - camera.fov) * (snapMobile ? 1 : damp(8));
        projDirty = true;
      }

      // Shift projection center upward on BOTH desktop & mobile so Bottom HUD NEVER clips near discards!
      const spotNow = freeroamSpotRef.current;
      const portraitShift = THREE.MathUtils.smoothstep(aspect, 0.45, 0.75) * 0.16 + 0.3;
      const targetOffsetY =
        !walkingNow && spotNow === 'seat' && bottomHudHeightRef.current > 0
          ? Math.round(
              bottomHudHeightRef.current *
                (isCompactMobile ? (isPortrait ? portraitShift : 0.44) : inChaos ? 0.28 : 0.18),
            )
          : 0;
      smoothViewOffsetY += (targetOffsetY - smoothViewOffsetY) * (snapMobile ? 1 : damp(11));
      const nextOffsetY = Math.abs(smoothViewOffsetY) > 1 ? Math.round(smoothViewOffsetY) : 0;
      if (nextOffsetY !== appliedViewOffsetY || (projDirty && nextOffsetY !== 0)) {
        appliedViewOffsetY = nextOffsetY;
        const { w: cw, h: ch } = canvasSizeRef.current;
        if (nextOffsetY !== 0) {
          camera.setViewOffset(cw, ch, 0, nextOffsetY, cw, ch);
        } else {
          camera.clearViewOffset();
        }
        projDirty = false;
      } else if (projDirty) {
        camera.updateProjectionMatrix();
      }

      // Update Lighting, HDRI Sky, Volumetric Haze, Particles & Kowloon Parlor World (0 dynamic light add/remove!)
      const isBlackout = blackoutActiveRef.current;
      const isPoliceRaid = policeRaidActiveRef.current;
      blackoutAlpha += ((isBlackout ? 1 : 0) - blackoutAlpha) * damp(8);
      if (blackoutAlpha < 0.002 && !isBlackout) blackoutAlpha = 0;

      if (lightsRef.current) {
        const finalLapNow = isFinalLapRef.current && !isBlackout;
        const lightLerp = damp(9);
        lightsRef.current.key.intensity = THREE.MathUtils.lerp(
          baseKeyIntensity,
          0.1,
          blackoutAlpha,
        );
        lightsRef.current.hemi.intensity = THREE.MathUtils.lerp(
          baseHemiIntensity,
          0.12,
          blackoutAlpha,
        );
        lightsRef.current.fill.intensity = THREE.MathUtils.lerp(
          baseFillIntensity,
          0.06,
          blackoutAlpha,
        );

        const spot = lightsRef.current.spot;
        if (spot) {
          spot.intensity = THREE.MathUtils.lerp(baseSpotIntensity, 16, blackoutAlpha);
          spot.angle = THREE.MathUtils.lerp(Math.PI / 3.3, 0.34, blackoutAlpha);
          let tx = 0;
          let tz = 0.2;
          if (isBlackout) {
            tx = pointerNdcRef.current.x * 5.2;
            tz = -pointerNdcRef.current.y * 5.2;
          } else {
            const actSide = activeSideRef.current;
            if (actSide === 'left') tx = -0.45;
            else if (actSide === 'right') tx = 0.45;
            else if (actSide === 'top') tz = 0.2 - 0.45;
            else if (actSide === 'bottom') tz = 0.2 + 0.45;
          }
          const spotDamp = damp(isBlackout ? 14 : 4.5);
          spot.target.position.x += (tx - spot.target.position.x) * spotDamp;
          spot.target.position.z += (tz - spot.target.position.z) * spotDamp;
        }

        const rim = lightsRef.current.rim;
        const nonBlackoutRim = isPoliceRaid
          ? 1.15
          : finalLapNow
            ? Math.max(baseRimIntensity, 0.78)
            : baseRimIntensity;
        const targetRim = THREE.MathUtils.lerp(nonBlackoutRim, 0.08, blackoutAlpha);
        rim.intensity += (targetRim - rim.intensity) * lightLerp;
        if (isPoliceRaid) {
          const strobeRed = Math.floor(now / 180) % 2 === 0;
          rim.color.lerp(strobeRed ? policeRedColor : policeBlueColor, damp(18));
        } else {
          rim.color.lerp(finalLapNow ? rimFinalLapColor : rimNormalColor, damp(5));
        }
        lightsRef.current.key.color.lerp(keyNormalColor, damp(6));
      }
      if (isRich && hdriRig?.envTarget) {
        scene.environmentIntensity = baseEnvIntensity * (1 - blackoutAlpha * 0.85);
      }
      hdriRig?.update(nowSec, blackoutAlpha);
      volumetricCone?.update(nowSec, blackoutAlpha);
      lanternHalos?.update(nowSec, blackoutAlpha);
      sunbeams?.update(nowSec, blackoutAlpha);
      feltVelvetHandle?.update(blackoutAlpha);
      dustMotes?.update(nowSec, blackoutAlpha);
      burstSystem?.update(nowSec);
      parlorWorldRef.current?.update(now, dtSec, {
        chaosMode: inChaos,
        blackoutActive: isBlackout,
        policeRaidActive: isPoliceRaid,
        fanCranked: fanCrankedRef.current,
        brokeSides: brokeSidesRef.current,
        chipLevels: chipLevelsRef.current,
        pointerNdcX: pointerNdcRef.current.x,
        pointerNdcY: pointerNdcRef.current.y,
        isFreeWalking: inChaos && isFreeWalkingRef.current,
      });

      // Animate 2 or 3 Interactive 3D Dice with parabolic throw, bounces, spin & exact pip settle!
      const dState = diceRef.current;
      if (dState) {
        if (dState.animTime > 0) {
          dState.animTime = Math.max(0, dState.animTime - dtSec);
          const u = 1 - dState.animTime / Math.max(0.001, dState.animDuration);
          const peakH =
            dState.style === 'lob'
              ? 1.35 + dState.power * 0.75
              : dState.style === 'slam'
                ? 0.55 + dState.power * 0.35
                : 0.75 + dState.power * 0.55;
          const easePos = 1 - Math.pow(1 - Math.min(1, u / 0.85), 2.2);

          if (u >= 0.56 && !dState.bounceSoundFired) {
            dState.bounceSoundFired = true;
            soundEngine.playSelect();
          }

          for (let di = 0; di < dState.activeCount; di += 1) {
            const mesh = dState.meshes[di]!;
            const st = dState.starts[di]!;
            const tg = dState.targets[di]!;
            const [sx, sy, sz] = dState.spinAxes[di]!;
            const [ex, ey, ez] = dState.targetEulers[di]!;

            // Multi-bounce damped parabola: main arc (0..0.58) -> 1st bounce (0.58..0.82) -> settle rattle (0.82..1)
            let hopY = 0;
            if (u < 0.58) {
              hopY = Math.sin((u / 0.58) * Math.PI) * peakH;
            } else if (u < 0.84) {
              hopY = Math.sin(((u - 0.58) / 0.26) * Math.PI) * peakH * (dState.style === 'slam' ? 0.2 : 0.34);
            } else {
              hopY = Math.sin(((u - 0.84) / 0.16) * Math.PI) * peakH * 0.11;
            }

            mesh.position.set(
              THREE.MathUtils.lerp(st.x, tg.x, easePos),
              0.095 + hopY,
              THREE.MathUtils.lerp(st.z, tg.z, easePos),
            );

            if (u < 0.86) {
              const spinBoost = (1 - u * 0.55) * (0.7 + dState.spin * 0.85);
              mesh.rotation.x += dtSec * sx * spinBoost;
              mesh.rotation.y += dtSec * sy * spinBoost;
              mesh.rotation.z += dtSec * sz * spinBoost;
            } else {
              // Normalize accumulated spin radians mod 2π so dice settle smoothly without reverse snap-spin!
              const wrapAngle = (a: number, target: number) => {
                const diff = ((a - target + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
                return target + diff;
              };
              const settleT = Math.min(1, (u - 0.86) / 0.14);
              mesh.rotation.x = THREE.MathUtils.lerp(wrapAngle(mesh.rotation.x, ex), ex, settleT);
              mesh.rotation.y = THREE.MathUtils.lerp(wrapAngle(mesh.rotation.y, ey), ey, settleT);
              mesh.rotation.z = THREE.MathUtils.lerp(wrapAngle(mesh.rotation.z, ez), ez, settleT);
            }
          }

          if (dState.animTime === 0) {
            for (let di = 0; di < dState.activeCount; di += 1) {
              const mesh = dState.meshes[di]!;
              const tg = dState.targets[di]!;
              const [ex, ey, ez] = dState.targetEulers[di]!;
              mesh.position.set(tg.x, 0.095, tg.z);
              mesh.rotation.set(ex, ey, ez);
            }
          }
        }

        if (dState.wallBreakTimer > 0) {
          dState.wallBreakTimer = Math.max(0, dState.wallBreakTimer - dtSec);
          const ringMat = dState.wallBreakRing.material as THREE.MeshBasicMaterial;
          const fade = Math.min(1, dState.wallBreakTimer / 0.6);
          ringMat.opacity = fade * (0.55 + Math.sin(now * 0.012) * 0.35);
          const s = 1 + Math.sin(now * 0.008) * 0.16;
          dState.wallBreakRing.scale.set(s, 1, s);
          if (dState.wallBreakTimer === 0) {
            dState.wallBreakRing.visible = false;
          }
        }
      }

      smoothPitch += (targetPitchRef.current - smoothPitch) * (snapMobile ? 1 : damp(6.5));
      smoothZoom += (tableZoomRef.current - smoothZoom) * (snapMobile ? 1 : damp(9.5));
      const zoomLookShift = Math.max(0, smoothZoom - 1) * 0.85;
      const desiredLookY = focusNow
        ? -0.05
        : inChaos
          ? (isPortrait ? 0.2 : 0.68) - zoomLookShift
          : -0.08;
      const desiredLookZ = focusNow
        ? 0.2
        : inChaos
          ? (isPortrait ? -0.15 : -0.75) + zoomLookShift * 1.1
          : isPortrait
            ? 0.15
            : 0.42;
      smoothLookY += (desiredLookY - smoothLookY) * (snapMobile ? 1 : damp(6.5));
      smoothLookZ += (desiredLookZ - smoothLookZ) * (snapMobile ? 1 : damp(6.5));

      const desktopBaseDist = focusNow ? 15.2 : inChaos ? 17.0 : 16.4;
      const tanHalfV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      const safeAspect = Math.max(0.42, aspect);
      // On portrait phones, frame playable walls/rivers/melds (±5.1–5.65) instead of empty outer wooden rails (±7.2)
      // so 3D discards render ~25% larger and crisper!
      const requiredHalfW =
        isPortrait && isCompactMobile
          ? focusNow
            ? 5.0
            : inChaos
              ? 5.65
              : 5.35
          : focusNow
            ? 6.2
            : inChaos
              ? 7.2
              : 6.55;
      const minHorizDist = requiredHalfW / (tanHalfV * safeAspect);
      const rawBaseDist = isPortrait
        ? Math.max(desktopBaseDist, minHorizDist)
        : isCompactMobile
          ? desktopBaseDist * (inChaos ? 1.02 : 0.98)
          : aspect < 1.08
            ? desktopBaseDist * (1 + (1.08 - Math.max(0.58, aspect)) * 0.65)
            : desktopBaseDist;
      const baseDist = rawBaseDist / Math.max(0.75, smoothZoom);
      let camX = 0;
      let camY = Math.sin(smoothPitch) * baseDist;
      let camZ =
        Math.cos(smoothPitch) * baseDist +
        (focusNow
          ? 0.45
          : inChaos
            ? isPortrait
              ? 0.7
              : 1.15
            : isPortrait
              ? 0.15
              : 0.88);
      let lookX = 0;
      let lookY = smoothLookY;
      let lookZ = smoothLookZ;

      // True 360° WASD + Space Jump + Drag-to-Look Parlor Freeroam!
      const spot = spotNow;
      if (walkingNow) {
        const r = roamRef.current;
        const held = keysHeldRef.current;
        const fwdInput =
          (held.has('KeyW') || held.has('ArrowUp') ? 1 : 0) -
          (held.has('KeyS') || held.has('ArrowDown') ? 1 : 0);
        const strafeInput =
          (held.has('KeyD') || held.has('ArrowRight') ? 1 : 0) -
          (held.has('KeyA') || held.has('ArrowLeft') ? 1 : 0);
        const isSprinting = (held.has('ShiftLeft') || held.has('ShiftRight')) && fwdInput > 0;
        const isCrouching = held.has('KeyC') || held.has('ControlLeft');

        // Smooth animated ladder climb glide (no instant jarring teleport!)
        let overTable = false;
        let horizSpeed = 0;
        if (r.climbingDir !== 0) {
          r.vx = 0;
          r.vz = 0;
          r.vy = 0;
          const climbDamp = 1 - Math.exp(-14 * dtSec);
          r.x += (-6.8 - r.x) * climbDamp;
          const targetZ = r.climbingDir > 0 ? -12.0 : -11.5;
          r.z += (targetZ - r.z) * climbDamp;
          r.y += r.climbingDir * 9.8 * dtSec;
          if (now - lastStepSoundRef.current > 195) {
            lastStepSoundRef.current = now;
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
          // Frame-rate-independent exponential FPS acceleration, crisp ground friction & air-control
          const maxSpeed = isCrouching ? 5.8 : isSprinting ? 16.4 : 10.8;
          let desiredVx = 0;
          let desiredVz = 0;
          if (fwdInput !== 0 || strafeInput !== 0) {
            const sinY = Math.sin(r.yaw);
            const cosY = Math.cos(r.yaw);
            const mx = -sinY * fwdInput + cosY * strafeInput;
            const mz = -cosY * fwdInput - sinY * strafeInput;
            const mLen = Math.hypot(mx, mz) || 1;
            desiredVx = (mx / mLen) * maxSpeed;
            desiredVz = (mz / mLen) * maxSpeed;
          }
          const isGroundedPre = !r.freefalling && r.vy === 0;
          const accelRate = isGroundedPre ? (fwdInput !== 0 || strafeInput !== 0 ? 17.5 : 15.0) : 5.5;
          const blend = 1 - Math.exp(-accelRate * dtSec);
          r.vx += (desiredVx - r.vx) * blend;
          r.vz += (desiredVz - r.vz) * blend;
          if (r.onRoof) {
            r.x = THREE.MathUtils.clamp(r.x + r.vx * dtSec, -24.5, 24.5);
            r.z = THREE.MathUtils.clamp(r.z + r.vz * dtSec, -23.5, 24.5);
          } else {
            r.x = THREE.MathUtils.clamp(r.x + r.vx * dtSec, -16.4, 16.4);
            r.z = THREE.MathUtils.clamp(r.z + r.vz * dtSec, -14.0, 16.4);
          }

          horizSpeed = Math.hypot(r.vx, r.vz);
          const stepInterval = isSprinting ? 195 : isCrouching ? 380 : 275;
          if (horizSpeed > 1.2 && now - lastStepSoundRef.current > stepInterval && r.vy === 0 && !r.freefalling) {
            lastStepSoundRef.current = now;
            soundEngine.playFootstep();
          }

          // Rooftop Skydeck + Freefall Parachute Skydive & Desk Respawn!
          const overRoofDeck = r.onRoof && Math.abs(r.x) <= 18.2 && r.z >= -15.3 && r.z <= 17.8;
          if (r.onRoof && !overRoofDeck && !r.freefalling) {
            r.freefalling = true;
            soundEngine.playYeet();
            soundEngine.playCartoonFallWhistle(true);
          }
          overTable = !r.onRoof && Math.abs(r.x) < 6.25 && Math.abs(r.z) < 6.25;
          const floorY = r.freefalling ? -12.0 : r.onRoof ? 13.85 : overTable ? 1.85 : 0.22;
          const prevVy = r.vy;

          // Coyote time (110ms) + Jump buffer (120ms) for razor-snappy AAA jump feel
          if (!r.freefalling && r.y <= floorY + 0.1) {
            r.coyoteTimer = 0.11;
          } else {
            r.coyoteTimer = Math.max(0, r.coyoteTimer - dtSec);
          }
          if (held.has('Space')) {
            r.jumpBuffer = 0.12;
          } else {
            r.jumpBuffer = Math.max(0, r.jumpBuffer - dtSec);
          }
          if (r.jumpBuffer > 0 && r.coyoteTimer > 0 && !r.freefalling) {
            r.vy = isSprinting ? 10.8 : 9.6;
            r.coyoteTimer = 0;
            r.jumpBuffer = 0;
            r.landDipVel = 1.6;
            soundEngine.playYeet();
          }

          r.vy = Math.max(-24.0, r.vy - (r.freefalling ? 17.5 : 26.5) * dtSec);
          r.y += r.vy * dtSec;

          if (r.freefalling && r.y <= -8.2) {
            // Parachute pops above the avenue & respawns you cleanly back at your Mahjong desk!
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
            keysHeldRef.current.clear();
            soundEngine.playSelect();
            chaosSystemRef.current?.triggerRant('top', 'LANDED ON A KOWLOON TAXI! BACK AT THE DESK 🪂');
            setIsFreeWalking(false);
          } else if (r.y <= floorY) {
            if (prevVy < -3.0) {
              r.landDipVel = Math.max(-6.5, prevVy * 0.45);
              if (overTable && prevVy < -4.2 && now - r.lastStompAt > 1200) {
                r.lastStompAt = now;
                chaosSystemRef.current?.triggerTableSlam();
                chaosSystemRef.current?.triggerRant('top', 'OI GET OFF THE TABLE!!');
                soundEngine.playBonk(1.25);
              } else if (prevVy < -5.5) {
                soundEngine.playFootstep();
              }
            }
            r.y = floorY;
            r.vy = 0;
          }
        }

        // Damped harmonic spring for tactile landing compression
        r.landDipVel += (-120 * r.landDip - 16 * r.landDipVel) * dtSec;
        r.landDip = THREE.MathUtils.clamp(r.landDip + r.landDipVel * dtSec, -0.45, 0.22);

        // Frame-rate-independent crouch, strafe-bank & dynamic sprint/freefall FOV kick
        r.crouchBlend += ((isCrouching ? 1 : 0) - r.crouchBlend) * (1 - Math.exp(-14 * dtSec));
        const targetStrafeRoll = r.climbingDir === 0 ? -strafeInput * 0.024 : 0;
        r.strafeRoll += (targetStrafeRoll - r.strafeRoll) * (1 - Math.exp(-12 * dtSec));
        const targetRoamFov = r.freefalling ? desiredFov + 12.5 : isSprinting && horizSpeed > 8 ? desiredFov + 6.0 : desiredFov;
        if (Math.abs(camera.fov - targetRoamFov) > 0.12) {
          camera.fov += (targetRoamFov - camera.fov) * (1 - Math.exp(-11 * dtSec));
          camera.updateProjectionMatrix();
        }

        const bobFreq = isSprinting ? 0.021 : isCrouching ? 0.01 : 0.015;
        const bobAmp = isSprinting ? 0.17 : isCrouching ? 0.055 : 0.11;
        const climbBob = r.climbingDir !== 0 ? Math.sin(r.y * 2.8) * 0.08 : 0;
        const walkBob = r.climbingDir === 0 && horizSpeed > 1.0 && r.vy === 0 && !r.freefalling ? Math.sin(now * bobFreq) * bobAmp * Math.min(1, horizSpeed / 8) : 0;
        const eyeOffset = THREE.MathUtils.lerp(3.25, 1.72, r.crouchBlend);
        camX = r.x + (r.climbingDir !== 0 ? Math.cos(r.y * 2.8) * 0.04 : 0);
        camY = r.y + eyeOffset + walkBob + climbBob + r.landDip;
        camZ = r.z;
        const cosP = Math.cos(r.pitch);
        lookX = camX - Math.sin(r.yaw) * cosP * 8;
        lookY = camY + Math.sin(r.pitch) * 8;
        lookZ = camZ - Math.cos(r.yaw) * cosP * 8;

        // Contextual [E] Proximity Interact & smooth multiplayer sync (~18Hz when climbing/falling, ~10Hz walking)
        const roamSyncInterval = r.freefalling || r.climbingDir !== 0 || r.onRoof ? 55 : 100;
        if (now - lastRoamSyncRef.current > roamSyncInterval) {
          lastRoamSyncRef.current = now;
          let nextPrompt: { label: string; kind: 'whiteboard' | 'switch' | 'table' | 'window' | 'left' | 'top' | 'right' | 'ladder' | 'roof_down' } | null = null;
          if (r.freefalling) {
            nextPrompt = null;
          } else if (r.onRoof) {
            if (Math.hypot(r.x - (-6.8), r.z - (-13.2)) < 4.5) {
              nextPrompt = { label: '[E] Climb Ladder Back Down to Parlor', kind: 'roof_down' };
            } else {
              nextPrompt = { label: '🪜 ROOFTOP SKYDECK · Walk off edge to Skydive & Respawn!', kind: 'window' };
            }
          } else if (Math.hypot(r.x - (-6.8), r.z - (-13.8)) < 4.5) {
            nextPrompt = { label: '[E] Climb Ladder to Rooftop Skydeck! 🪜', kind: 'ladder' };
          } else if (overTable) {
            nextPrompt = { label: '[E] Flip the Mahjong Table!!', kind: 'table' };
          } else if (Math.hypot(r.x - 0, r.z - (-8.6)) < 4.2) {
            nextPrompt = { label: '[E] Slap / Peek Top Player', kind: 'top' };
          } else if (Math.hypot(r.x - (-8.6), r.z - 0) < 4.2) {
            nextPrompt = { label: '[E] Slap / Peek Left Player', kind: 'left' };
          } else if (Math.hypot(r.x - 8.6, r.z - 0) < 4.2) {
            nextPrompt = { label: '[E] Slap / Peek Right Player', kind: 'right' };
          } else if (Math.abs(r.x) < 5.6 && r.z < -10.8) {
            nextPrompt = { label: '[E] Draw on Parlor Whiteboard', kind: 'whiteboard' };
          } else if (r.x > 4.8 && r.z < -10.5) {
            nextPrompt = { label: '[E] Flick Parlor Lights (Blackout!)', kind: 'switch' };
          } else if (r.z < -11.5 || Math.abs(r.x) > 13.5) {
            nextPrompt = { label: '[E] Enjoy Skyline & Press [K] to Sky-Drop a Bot!', kind: 'window' };
          }
          if (nextPrompt?.kind !== roamPromptRef.current?.kind) {
            setRoamPrompt(nextPrompt);
          }

          onSendPresenceRef.current?.({
            activity: 'roaming',
            detail: overTable ? 'Stomping on table!!' : isCrouching ? 'Sneaking around!' : isSprinting ? 'Sprinting!' : 'Roaming room!',
            roamX: Number(r.x.toFixed(2)),
            roamY: Number(r.y.toFixed(2)),
            roamZ: Number(r.z.toFixed(2)),
            roamRotY: Number(r.yaw.toFixed(2)),
            emote: activeEmoteRef.current,
          });
        }
      } else if (inChaos && spot !== 'seat') {
        if (spot === 'switch') {
          camX = 7.2;
          camY = 4.6;
          camZ = -8.5;
          lookX = 9.8;
          lookY = 3.2;
          lookZ = -15.0;
        } else if (spot === 'peek_left') {
          camX = -10.8;
          camY = 3.8;
          camZ = 2.6;
          lookX = -4.2;
          lookY = 0.6;
          lookZ = 0;
        } else if (spot === 'peek_top') {
          camX = 2.4;
          camY = 3.9;
          camZ = -10.9;
          lookX = 0;
          lookY = 0.6;
          lookZ = -4.5;
        } else if (spot === 'peek_right') {
          camX = 10.8;
          camY = 3.8;
          camZ = 2.6;
          lookX = 4.2;
          lookY = 0.6;
          lookZ = 0;
        }
      } else if (inChaos && directorZoomRef.current.timer > 0) {
        // Office-Style Director Cam punch-in on slaps/launches/limit hands!
        directorZoomRef.current.timer = Math.max(0, directorZoomRef.current.timer - dtSec);
        const zp = Math.sin((directorZoomRef.current.timer / 0.85) * Math.PI) * 0.34;
        camX = THREE.MathUtils.lerp(camX, directorZoomRef.current.targetX * 0.55, zp);
        camY = THREE.MathUtils.lerp(camY, 4.2, zp);
        camZ = THREE.MathUtils.lerp(camZ, directorZoomRef.current.targetZ + 7.5, zp);
        lookX = THREE.MathUtils.lerp(lookX, directorZoomRef.current.targetX, zp);
        lookY = THREE.MathUtils.lerp(lookY, directorZoomRef.current.targetY, zp);
      }

      let shakeX = 0;
      let shakeY = 0;
      let povLaunchY = 0;
      let povRollZ = 0;
      let tableHopY = 0;
      if (inChaos && chaosSystemRef.current) {
        const fx = chaosSystemRef.current.update(
          now,
          dtSec,
          activeSideRef.current,
          speakingSidesRef.current,
          walkingNow,
        );
        shakeX = fx.shakeX;
        shakeY = fx.shakeY;
        povLaunchY = fx.povLaunchY;
        povRollZ = fx.povRollZ;
        tableHopY = fx.tableHopY;
      }

      // Physical table slam hop on discard tiles, melds, opponent racks & walls!
      if (discardsGroupRef.current) discardsGroupRef.current.position.y = tableHopY;
      if (meldsGroupRef.current) meldsGroupRef.current.position.y = tableHopY * 0.8;
      if (wallGroupRef.current) wallGroupRef.current.position.y = tableHopY * 0.65;
      if (oppRacksGroupRef.current) oppRacksGroupRef.current.position.y = tableHopY * 0.55;

      // Rock-solid fixed camera in normal mode (zero cursor drift!) — dynamic in VR Freeroam / Director Cam / PENG Launch!
      camera.position.set(camX + shakeX, camY + shakeY + povLaunchY, camZ);
      camera.lookAt(lookX, lookY + povLaunchY * 0.35, lookZ);
      if (Math.abs(povRollZ) > 0.001) {
        camera.rotation.z += povRollZ;
      }

      // Tile-proportioned Last-Discard Collar + Claim Urgency Pulse (active in BOTH Classic 3D & VR 3D!)
      if (highlightMesh.visible && latestDiscardInfoRef.current) {
        const info = latestDiscardInfoRef.current;
        const isClaimUrgent = canViewerActClaimRef.current;
        const pulseSpeed = isClaimUrgent ? 0.014 : 0.0065;
        const pulseWave = Math.sin(now * pulseSpeed);
        const pulseScale = (1 + pulseWave * (isClaimUrgent ? 0.075 : 0.045)) * info.scale;
        const liftY = latestDiscardLiftRef.current;
        highlightMesh.scale.set(pulseScale, 1, pulseScale);
        highlightMesh.rotation.set(info.rotX, info.rotY, 0);
        highlightMesh.position.set(info.x, info.baseY + liftY + 0.028 + tableHopY, info.z);
        if (isClaimUrgent) {
          const urgentMix = 0.5 + 0.5 * pulseWave;
          ringMat.color.copy(collarUrgentColor).lerp(collarGoldColor, urgentMix * 0.28);
          ringMat.opacity = 0.88 + 0.12 * urgentMix;
        } else {
          ringMat.color.copy(collarGoldColor);
          ringMat.opacity = 0.82 + 0.12 * (0.5 + 0.5 * pulseWave);
        }
        if (highlightBeaconRef.current) {
          highlightBeaconRef.current.visible = true;
          highlightBeaconRef.current.position.set(
            info.x,
            info.baseY + liftY + TILE_H + 0.48 + tableHopY,
            info.z,
          );
          const bMat = highlightBeaconRef.current.material as THREE.MeshBasicMaterial;
          if (isClaimUrgent) {
            bMat.color.copy(collarUrgentColor);
            bMat.opacity = 0.2 + 0.1 * (0.5 + 0.5 * pulseWave);
          } else {
            bMat.color.copy(collarGoldColor);
            bMat.opacity = (inChaos ? 0.13 : 0.08) + 0.05 * (0.5 + 0.5 * pulseWave);
          }
        }
      } else if (highlightBeaconRef.current) {
        highlightBeaconRef.current.visible = false;
      }

      // Subtle gold pulse on matching-tile dead-copy highlight rings across discards & melds
      if (matchRingInst.count > 0) {
        matchRingInst.position.y = tableHopY;
        matchRingMat.opacity = 0.62 + 0.26 * (0.5 + 0.5 * Math.sin(now * 0.009));
      }
      if (turnLedRef.current && turnLedRef.current.visible) {
        const mat = turnLedRef.current.material as THREE.MeshBasicMaterial;
        const tc = turnClockRef.current;
        if (tc.deadlineAt && tc.durationMs > 0) {
          const remainingMs = Math.max(0, tc.deadlineAt - (Date.now() + tc.offsetMs));
          const ratio = Math.max(0.03, Math.min(1, remainingMs / tc.durationMs));
          turnLedRef.current.scale.x = ratio;
          if (remainingMs <= 5000) {
            mat.color.copy(ledRedColor);
            mat.opacity = 0.55 + Math.sin(now * 0.022) * 0.45;
          } else if (ratio < 0.4) {
            mat.color.copy(ledAmberColor);
            mat.opacity = 0.82 + Math.sin(now * 0.01) * 0.16;
          } else {
            mat.color.copy(ledGoldColor);
            mat.opacity = 0.78 + Math.sin(now * 0.006) * 0.18;
          }
        } else {
          turnLedRef.current.scale.x = 1;
          mat.color.copy(ledGoldColor);
          mat.opacity = 0.65 + Math.sin(now * 0.006) * 0.28;
        }
      }

      // Snappy frame-rate-independent exponential spring lift on YOUR standing 3D POV tiles!
      const selId = selectedTileIdRef.current;
      const hovId = hoveredTileIdRef.current;
      const tileHoverDamp = 1 - Math.exp(-20 * dtSec);
      for (const entry of playerTileEntriesRef.current) {
        const isSel = entry.tileId === selId;
        const isHov = entry.tileId === hovId;
        const targetY = entry.baseY + (isSel ? 0.3 : isHov ? 0.14 : 0);
        const targetZ = entry.baseZ + (isSel ? 0.09 : isHov ? 0.035 : 0);
        const targetRotX = entry.baseRotX + (isSel ? 0.17 : isHov ? 0.085 : 0);

        entry.group.position.y += (targetY - entry.group.position.y) * tileHoverDamp;
        entry.group.position.z += (targetZ - entry.group.position.z) * tileHoverDamp;
        entry.group.rotation.x += (targetRotX - entry.group.rotation.x) * tileHoverDamp;
      }

      // Advance active 3D Draw & Throw Tile Flight Animations
      const anims = activeAnimsRef.current;
      for (let i = anims.length - 1; i >= 0; i -= 1) {
        const anim = anims[i]!;
        if (now < anim.startTime) {
          anim.group.visible = false;
          continue;
        }
        anim.group.visible = true;
        const rawT = (now - anim.startTime) / anim.duration;
        if (rawT >= 1) {
          if (anim.onRevealLand) {
            anim.onRevealLand();
          } else if (anim.revealOnLand) {
            anim.revealOnLand.visible = true;
          }
          if (anim.spawnRippleOnLand && !anim.impactFired) {
            spawnLandingRipple(anim.endPos);
          }
          animLayer.remove(anim.group);
          anim.group.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              const mat = child.material;
              const isShared =
                mat === sharedMats.ivory ||
                mat === sharedMats.ivoryDim ||
                mat === sharedMats.back ||
                Boolean(!Array.isArray(mat) && mat.userData?.sharedCachedMaterial);
              if (!isShared && !Array.isArray(mat)) {
                mat.dispose();
              }
            }
          });
          anims.splice(i, 1);
          continue;
        }

        // Snappy ballistic gravity + wrist-flick pitch-dip curve with exact impact-frame audio sync at rawT = 0.80!
        const impactFrame = 0.8;
        if (rawT >= impactFrame && !anim.impactFired) {
          anim.impactFired = true;
          if (anim.impactSound) {
            soundEngine.playDiscardAtSeat(anim.impactSound.side, {
              isRiichi: anim.impactSound.isRiichi,
              hasNeighbor: anim.impactSound.hasNeighbor,
              skipHaptic: true,
            });
          }
          if (anim.spawnRippleOnLand) {
            spawnLandingRipple(anim.endPos);
          }
        }

        const flightT = Math.min(1, rawT / impactFrame);
        const easedXZ = 1 - Math.pow(1 - flightT, 2.75);
        scratchAnimPos.lerpVectors(anim.startPos, anim.endPos, easedXZ);
        // Crisp asymmetric gravity parabola: fast launch -> snappy dive onto baize
        const gravityArc =
          flightT < 1
            ? Math.sin(Math.pow(flightT, 0.74) * Math.PI) * anim.arcHeight
            : 0;
        const settleP = rawT > impactFrame ? (rawT - impactFrame) / (1 - impactFrame) : 0;
        const settleBounce =
          rawT > impactFrame
            ? Math.abs(Math.sin(settleP * Math.PI * 1.5)) * 0.062 * (1 - settleP)
            : 0;
        scratchAnimPos.y += gravityArc + settleBounce;
        anim.group.position.copy(scratchAnimPos);

        // Nose-first wrist flick dip + subtle landing micro-clack tilt
        const pitchDip =
          flightT < 1
            ? Math.sin(flightT * Math.PI) * -0.26
            : Math.sin(settleP * Math.PI) * 0.05 * (1 - settleP);
        anim.group.rotation.set(
          THREE.MathUtils.lerp(anim.startRot.x, anim.endRot.x, easedXZ) + pitchDip,
          THREE.MathUtils.lerp(anim.startRot.y, anim.endRot.y, easedXZ),
          THREE.MathUtils.lerp(anim.startRot.z, anim.endRot.z, easedXZ),
        );
      }

      // Advance landing impact ripples
      const ripples = activeRipplesRef.current;
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rip = ripples[i]!;
        const rt = (now - rip.startTime) / rip.duration;
        if (rt >= 1) {
          rippleLayer.remove(rip.mesh);
          (rip.mesh.material as THREE.Material).dispose();
          ripples.splice(i, 1);
          continue;
        }
        const scale = 1 + rt * 2.4;
        rip.mesh.scale.set(scale, 1, scale);
        (rip.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - rt) * 0.65;
      }

      if (isRich) {
        // Only re-bake shadow map on board layout changes or throttled every 220ms during tile throws (never 30x/sec during slaps/roam!)
        if (shadowDirtyRef.current || (activeAnimsRef.current.length > 0 && now - lastShadowBakeAt >= 220)) {
          renderer.shadowMap.needsUpdate = true;
          shadowDirtyRef.current = false;
          lastShadowBakeAt = now;
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);
    setSceneEpoch((e) => e + 1);

    return () => {
      sceneDisposed = true;
      clearRestoreGrace();
      if (parlorInitRaf) window.cancelAnimationFrame(parlorInitRaf);
      if (hoverRafId) window.cancelAnimationFrame(hoverRafId);
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      window.removeEventListener('orientationchange', handleViewportShift);
      window.removeEventListener('scroll', invalidateCanvasRect);
      window.visualViewport?.removeEventListener('resize', handleViewportShift);
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('click', handleCanvasClick);
      renderer.domElement.removeEventListener('wheel', handleCanvasWheel);
      renderer.domElement.removeEventListener('touchstart', handleTouchStart);
      renderer.domElement.removeEventListener('touchmove', handleTouchMove);
      renderer.domElement.removeEventListener('touchend', handleTouchEnd);
      renderer.domElement.removeEventListener('touchcancel', handleTouchEnd);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLoss);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
      window.removeEventListener('pointermove', handleWindowPointerMove);
      window.removeEventListener('pointerup', handleWindowPointerUp);
      window.removeEventListener('pointercancel', cancelActiveGrabOrLook);
      window.removeEventListener('blur', cancelActiveGrabOrLook);
      activeAnimsRef.current = [];
      for (const rip of activeRipplesRef.current) {
        rippleLayer.remove(rip.mesh);
        (rip.mesh.material as THREE.Material).dispose();
      }
      activeRipplesRef.current = [];
      sharedRippleGeo.dispose();
      disposeDynamicGroup(deadWallIndicatorsGroup, sharedMats);
      deadWallIndicatorsGroupRef.current = null;
      disposeDynamicGroup(oppRacksGroup, sharedMats);
      disposeDynamicGroup(playerRackGroup, sharedMats);
      playerFaceMeshesRef.current = [];
      disposeDynamicGroup(discardsGroup, sharedMats);
      disposeDynamicGroup(meldsGroup, sharedMats);
      disposeDynamicGroup(riichiSticksGroup, sharedMats);
      disposeDynamicGroup(animLayer, sharedMats);
      wallIvoryInst.dispose();
      wallBackInst.dispose();
      wallInstRef.current = null;
      oppIvoryInst.dispose();
      oppBackInst.dispose();
      oppStandingInstRef.current = null;
      discardIvoryInst.dispose();
      discardBackInst.dispose();
      discardBodyInstRef.current = null;
      meldIvoryInst.dispose();
      meldBackInst.dispose();
      meldBodyInstRef.current = null;
      chipInst.dispose();
      chipInstRef.current = null;
      chaosSystemRef.current?.dispose();
      chaosSystemRef.current = null;
      parlorWorldRef.current?.dispose();
      parlorWorldRef.current = null;
      riichiSharedGeos.bar.dispose();
      riichiSharedGeos.dot.dispose();
      riichiSharedGeosRef.current = null;
      sharedChipAssets.geo.dispose();
      sharedChipAssets.chipInstMat.dispose();
      sharedChipAssets.riichiBarMat.dispose();
      sharedChipAssets.riichiDotMat.dispose();
      sharedChipAssetsRef.current = null;
      dieGeo.dispose();
      wallBreakRingGeo.dispose();
      wallBreakRingMat.dispose();
      Object.values(dieMaterialSets).forEach((arr) => arr?.forEach((m) => m.dispose()));
      ringGeo.dispose();
      ringGeoRef.current = null;
      ringMat.dispose();
      matchRingInst.dispose();
      matchRingMat.dispose();
      matchRingInstRef.current = null;
      jokerRimGeo.dispose();
      jokerRimMat.dispose();
      jokerRimAssetsRef.current = null;
      beaconGeo.dispose();
      beaconMat.dispose();
      feltMat.dispose();
      woodMat.dispose();
      brassMat.dispose();
      plinthMat.dispose();
      hubSideMat.dispose();
      hubTopMat.dispose();
      turnLedMat.dispose();
      compassAoMat.dispose();
      contactAoInst.dispose();
      contactAoMat.dispose();
      contactAoInstRef.current = null;
      volumetricCone?.dispose();
      lanternHalos?.dispose();
      sunbeams?.dispose();
      dustMotes?.dispose();
      burstSystem?.dispose();
      burstSystemRef.current = null;
      hdriRig?.dispose();
      for (const g of staticGeos) g.dispose();
      sharedMats.ivory.dispose();
      sharedMats.ivoryDim.dispose();
      sharedMats.back.dispose();
      compassTex.dispose();
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
    };
  }, [effectiveQualityPref]);

  // 2. Live-Update Felt, Wood Grain, and Tile Back Acrylic Material ONLY when Settings actually change (no mount double-work!)
  useEffect(() => {
    if (prevFeltRef.current === prefs.feltColor) return;
    prevFeltRef.current = prefs.feltColor;
    const feltPreset = FELT_PRESETS[prefs.feltColor];
    const quality = graphicsTierRef.current;
    if (feltMatRef.current) {
      feltMatRef.current.map = createFeltTexture(feltPreset.centerHex, feltPreset.edgeHex, quality);
      if (feltMatRef.current instanceof THREE.MeshPhysicalMaterial) {
        feltMatRef.current.sheenColor.set(feltPreset.centerHex).lerp(new THREE.Color(0xd9b88c), 0.22);
      }
      feltMatRef.current.needsUpdate = true;
    }
    if (woodMatRef.current) {
      woodMatRef.current.map = createWoodTexture(feltPreset.woodHex, quality);
      woodMatRef.current.needsUpdate = true;
    }
  }, [prefs.feltColor]);

  useEffect(() => {
    const backPreset = TILE_BACK_PRESETS[prefs.tileBack];
    if (sharedMatsRef.current) {
      sharedMatsRef.current.back.color.set(0xffffff);
      sharedMatsRef.current.back.map = getCachedTileBackTexture(backPreset.backTop, backPreset.backBottom);
      sharedMatsRef.current.back.needsUpdate = true;
    }
  }, [prefs.tileBack]);

  // 2B. Animate Server-Authoritative Interactive 3D Dice Throw (2 or 3 dice, Ivory / Jade / Gold, Flick / Lob / Slam, exact pips!)
  useEffect(() => {
    const dState = diceRef.current;
    if (!dState || !liveDiceRoll) return;
    if (lastAnimatedDiceIdRef.current === liveDiceRoll.id) return;
    lastAnimatedDiceIdRef.current = liveDiceRoll.id;

    const matId: DiceMaterialId = liveDiceRoll.material ?? 'ivory';
    const mats = dState.getOrBuildMaterialSet(matId);
    if (dState.activeMaterial !== matId) {
      dState.activeMaterial = matId;
      dState.meshes.forEach((m) => {
        m.material = mats;
      });
    }

    const count = Math.max(2, Math.min(3, liveDiceRoll.dice.length));
    dState.activeCount = count;
    dState.meshes.forEach((m, idx) => {
      m.visible = idx < count;
    });

    const throwSide: RelSide =
      liveDiceRoll.seat !== null ? seatToRelSide(liveDiceRoll.seat) : 'bottom';
    const originMap: Record<RelSide, [number, number]> = {
      bottom: [0, 2.35],
      top: [0, -2.35],
      right: [2.35, 0],
      left: [-2.35, 0],
    };
    const [ox, oz] = originMap[throwSide];
    const power = Math.max(0.15, Math.min(1, liveDiceRoll.power ?? 0.65));
    const angleRad = ((liveDiceRoll.angle ?? 0) * Math.PI) / 180;
    const spread = 0.24 + power * 0.24;
    const centerShiftX = Math.sin(angleRad) * (0.28 + power * 0.34);
    const centerShiftZ = Math.cos(angleRad) * (0.14 + power * 0.2);

    // Land all 2 or 3 dice cleanly inside the open diagonal felt pocket (NEVER over center compass scores!)
    const restSlots: [number, number][] =
      count === 3
        ? [
            [1.72 + centerShiftX * 0.25, 1.82 + centerShiftZ * 0.2],
            [2.12 + centerShiftX * 0.25, 1.78 + centerShiftZ * 0.2],
            [1.92 + centerShiftX * 0.25, 2.18 + centerShiftZ * 0.2],
          ]
        : [
            [1.76 + centerShiftX * 0.25, 1.88 + centerShiftZ * 0.2],
            [2.14 + centerShiftX * 0.25, 1.98 + centerShiftZ * 0.2],
            [1.94, 2.22],
          ];

    for (let i = 0; i < count; i += 1) {
      const pip = liveDiceRoll.dice[i] ?? 1;
      const sx = ox + (i - (count - 1) / 2) * spread;
      const sz = oz + (i % 2 === 0 ? 0.08 : -0.08);
      dState.starts[i]!.set(sx, 0.45, sz);
      const tx = THREE.MathUtils.clamp(restSlots[i]![0], 1.55, 2.45);
      const tz = THREE.MathUtils.clamp(restSlots[i]![1], 1.62, 2.45);
      dState.targets[i]!.set(tx, 0.095, tz);
      const idSeed = liveDiceRoll.timestamp || Date.now();
      const yaw = ((idSeed * 17 + i * 53) % 100) * 0.015 - 0.75;
      dState.targetEulers[i] = getDieRestEuler(pip, yaw);
      const dir = i % 2 === 0 ? 1 : -1;
      dState.spinAxes[i] = [dir * (14 + i * 3), (12 + i * 4) * -dir, 10 + i * 2];
    }

    dState.style = liveDiceRoll.style ?? 'flick';
    dState.power = power;
    dState.spin = Math.max(0, Math.min(1, liveDiceRoll.spin ?? 0.5));
    dState.animDuration = dState.style === 'lob' ? 1.08 : dState.style === 'slam' ? 0.68 : 0.86;
    dState.animTime = dState.animDuration;
    dState.bounceSoundFired = false;

    // Highlight Wall-Break edge outside the compass bezel (never blocks LCD scores!)
    const breakSide = seatToRelSide(liveDiceRoll.breakSeat);
    const ringPos: Record<RelSide, [number, number]> = {
      bottom: [0, 1.18],
      top: [0, -1.18],
      right: [1.18, 0],
      left: [-1.18, 0],
    };
    const [rx, rz] = ringPos[breakSide];
    dState.wallBreakRing.position.set(rx, 0.025, rz);
    dState.wallBreakRing.visible = true;
    dState.wallBreakTimer = 2.8;

    soundEngine.playDiceRoll();
  }, [liveDiceRoll?.id, bottomSeat, rightSeat, topSeat, leftSeat]);

  // 2C. Dedicated Compass Canvas Redraw (primitive deps so non-tile updates never rebuild 3D meshes!)
  const score0 = room.seats[0].score;
  const score1 = room.seats[1].score;
  const score2 = room.seats[2].score;
  const score3 = room.seats[3].score;
  const compassWallRemaining = hand?.wallRemaining ?? 0;
  const compassPrevalentWind = hand?.prevalentWind ?? 'E';
  const compassActiveSeat = hand?.activeSeat ?? 0;
  const compassPhase = hand?.phase ?? 'finished';
  const compassHonba = hand?.honbaCount ?? 0;
  const compassRiichiSticks = hand?.riichiSticksOnTable ?? 0;
  useEffect(() => {
    if (!hand || !compassCanvasRef.current || !compassTexRef.current) return;
    drawCenterCompassCanvas(compassCanvasRef.current, {
      wallRemaining: compassWallRemaining,
      prevalentWind: compassPrevalentWind,
      bottomSeat,
      activeSeat: compassActiveSeat,
      phase: compassPhase,
      seatScores: { 0: score0, 1: score1, 2: score2, 3: score3 },
      showRelativeDiff: showCompassDiff,
      honbaCount: compassHonba,
      riichiSticks: compassRiichiSticks,
    });
    compassTexRef.current.needsUpdate = true;
  }, [
    Boolean(hand),
    compassWallRemaining,
    compassPrevalentWind,
    bottomSeat,
    compassActiveSeat,
    compassPhase,
    score0,
    score1,
    score2,
    score3,
    showCompassDiff,
    compassHonba,
    compassRiichiSticks,
    sceneEpoch,
  ]);

  // 2D. Dedicated Instanced Rail Chip Stacks (1 draw call for all 28 chips!)
  const bal0 = room.seats[0].seatWallet?.balance ?? Math.max(500, score0);
  const bal1 = room.seats[1].seatWallet?.balance ?? Math.max(500, score1);
  const bal2 = room.seats[2].seatWallet?.balance ?? Math.max(500, score2);
  const bal3 = room.seats[3].seatWallet?.balance ?? Math.max(500, score3);
  const viewerHasGoldStack = Boolean(
    room.viewerWallet?.unlockedCosmetics?.includes('stack_gold'),
  );
  const dealerSeatForChips = hand?.dealerSeat ?? 0;
  useEffect(() => {
    const chipInst = chipInstRef.current;
    if (!chipInst) return;
    const bals: Record<SeatIndex, number> = { 0: bal0, 1: bal1, 2: bal2, 3: bal3 };
    const seatsList: { seat: SeatIndex; side: RelSide; x: number; z: number }[] = [
      { seat: bottomSeat, side: 'bottom', x: -4.35, z: 5.93 },
      { seat: rightSeat, side: 'right', x: 5.93, z: 4.15 },
      { seat: topSeat, side: 'top', x: 4.35, z: -5.93 },
      { seat: leftSeat, side: 'left', x: -5.93, z: -4.35 },
    ];
    const goldColor = new THREE.Color(0xe5be67);
    const dealerColor = new THREE.Color(0xb53024);
    const seatColor = new THREE.Color(0x1e6b4f);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const { seat, x, z } of seatsList) {
      const chipsCount = Math.max(2, Math.min(7, Math.round(Math.log10(Math.max(100, bals[seat])) * 1.8)));
      const color =
        seat === bottomSeat && viewerHasGoldStack
          ? goldColor
          : seat === dealerSeatForChips
            ? dealerColor
            : seatColor;
      for (let c = 0; c < chipsCount && idx < 28; c += 1) {
        dummy.position.set(x, 0.27 + 0.021 + c * 0.044, z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        chipInst.setMatrixAt(idx, dummy.matrix);
        chipInst.setColorAt(idx, color);
        idx += 1;
      }
    }
    chipInst.count = idx;
    chipInst.instanceMatrix.needsUpdate = true;
    if (chipInst.instanceColor) chipInst.instanceColor.needsUpdate = true;
    shadowDirtyRef.current = true;
  }, [bal0, bal1, bal2, bal3, viewerHasGoldStack, dealerSeatForChips, bottomSeat, rightSeat, topSeat, leftSeat, sceneEpoch]);

  // 2E. O(3) Lightweight Opponent Hover-Lift Effect (guarded so unrelated presence updates do zero work!)
  useEffect(() => {
    const oppInst = oppStandingInstRef.current;
    if (!oppInst || oppInst.layout.length === 0) return;
    const hoverBySeat = new Map<SeatIndex, number | null>();
    const parts: string[] = [];
    for (const seat of [topSeat, leftSeat, rightSeat]) {
      const gid = room.seats[seat]?.guestId;
      const pres = gid ? seatPresences?.[gid] : undefined;
      const slot = typeof pres?.hoverSlot === 'number' ? pres.hoverSlot : null;
      hoverBySeat.set(seat, slot);
      parts.push(`${seat}:${slot ?? ''}`);
    }
    const hoverKey = parts.join('|');
    if (prevOppHoverKeyRef.current === hoverKey) return;
    prevOppHoverKeyRef.current = hoverKey;
    const dummy = new THREE.Object3D();
    dummy.rotation.order = 'YXZ';
    const ivoryT = STAND_D * 0.58;
    for (let idx = 0; idx < oppInst.layout.length; idx += 1) {
      const item = oppInst.layout[idx]!;
      const hov = hoverBySeat.get(item.seat);
      const isHovered = hov !== null && hov !== undefined && hov === item.slotIdx;
      const liftY = item.y + (isHovered ? 0.11 : 0);
      const rx = isHovered ? 0.14 : 0;

      dummy.position.set(item.x, liftY, item.z);
      dummy.rotation.set(rx, item.rotY, 0);
      dummy.translateZ(-ivoryT + 0.01);
      dummy.updateMatrix();
      oppInst.ivory.setMatrixAt(idx, dummy.matrix);

      dummy.position.set(item.x, liftY, item.z);
      dummy.rotation.set(rx, item.rotY, 0);
      dummy.translateZ(-0.01);
      dummy.updateMatrix();
      oppInst.back.setMatrixAt(idx, dummy.matrix);
    }
    oppInst.ivory.instanceMatrix.needsUpdate = true;
    oppInst.back.instanceMatrix.needsUpdate = true;
  }, [seatPresences, topSeat, leftSeat, rightSeat, sceneEpoch]);

  // 3. Synchronize 3D Walls, Opponent Racks, YOUR Standing 3D POV Hand, Discards, Melds & Animations
  useEffect(() => {
    if (!hand || !rendererRef.current || !sharedMatsRef.current) return;
    const wallGroup = wallGroupRef.current;
    const oppRacksGroup = oppRacksGroupRef.current;
    const playerRackGroup = playerRackGroupRef.current;
    const discardsGroup = discardsGroupRef.current;
    const meldsGroup = meldsGroupRef.current;
    const animLayer = animLayerRef.current;
    const highlightMesh = highlightMeshRef.current;
    const sharedMats = sharedMatsRef.current;
    if (
      !wallGroup ||
      !oppRacksGroup ||
      !playerRackGroup ||
      !discardsGroup ||
      !meldsGroup ||
      !animLayer
    ) {
      return;
    }

    const activeQuality = graphicsTierRef.current;
    const maxAniso = Math.min(
      activeQuality === 'potato' ? 2 : activeQuality === 'high' ? 16 : 8,
      rendererRef.current.capabilities.getMaxAnisotropy(),
    );
    shadowDirtyRef.current = true;

    // A. Ambient audio tension check
    const anySeatRiichi = ([0, 1, 2, 3] as SeatIndex[]).some((s) => hand.players[s].isRiichi);
    ambientRadio.setTension(Boolean(anySeatRiichi || isFinalLap));

    if (turnLedRef.current) {
      if (hand.phase === 'finished') {
        turnLedRef.current.visible = false;
      } else {
        turnLedRef.current.visible = true;
        const activeSide = seatToRelSide(hand.activeSeat);
        if (activeSide === 'bottom') {
          turnLedRef.current.position.set(0, 0.145, 1.045);
          turnLedRef.current.rotation.y = 0;
        } else if (activeSide === 'top') {
          turnLedRef.current.position.set(0, 0.145, -1.045);
          turnLedRef.current.rotation.y = 0;
        } else if (activeSide === 'right') {
          turnLedRef.current.position.set(1.045, 0.145, 0);
          turnLedRef.current.rotation.y = Math.PI / 2;
        } else {
          turnLedRef.current.position.set(-1.045, 0.145, 0);
          turnLedRef.current.rotation.y = Math.PI / 2;
        }
      }
    }

    // B. O(1) Update of Pre-Populated InstancedMesh Tile Walls + Dead-Wall Face-Up Dora / Penanda Indicators!
    const wallInst = wallInstRef.current;
    const deadWallGroup = deadWallIndicatorsGroupRef.current;
    const deadWallIndicators: TileKind[] =
      hand.doraIndicators && hand.doraIndicators.length > 0
        ? hand.doraIndicators.slice(0, 5)
        : hand.jokerIndicator
          ? [hand.jokerIndicator]
          : [];
    const totalSlots = WALL_SLOTS.length;
    const maxWallByRuleset =
      room.rulesetId === 'tw-16'
        ? 55
        : room.rulesetId === 'riichi'
          ? 70
          : room.rulesetId === 'orama-18'
            ? 82
            : 83;
    const wallRatio = Math.max(0, Math.min(1, hand.wallRemaining / maxWallByRuleset));
    const minDeadWallTiles = deadWallIndicators.length > 0 ? 14 : 0;
    const visibleWallCount =
      hand.wallRemaining <= 0
        ? minDeadWallTiles
        : Math.max(minDeadWallTiles || 2, Math.round(wallRatio * totalSlots));
    if (wallInst) {
      wallInst.ivory.count = visibleWallCount;
      wallInst.back.count = visibleWallCount;
    }
    if (deadWallGroup) {
      disposeDynamicGroup(deadWallGroup, sharedMats);
      if (deadWallIndicators.length > 0) {
        const upperTileY = TILE_H * 0.62 - 0.018 + TILE_H * 0.42;
        const perchY = upperTileY * 2 + 0.004;
        deadWallIndicators.forEach((indKind, idx) => {
          // Dead wall sits at WALL_SLOTS[98..111] (indices 0..13 of wallInst, always present!).
          // Authentic Riichi starts at the 3rd stack from the tail (WALL_SLOTS[106]), stepping inward per Kan Dora.
          const slotIdx = Math.max(98, 106 - idx * 2);
          const slot = WALL_SLOTS[slotIdx];
          if (!slot) return;
          const indTile = createBeveledTileGroup({
            kind: indKind,
            faceUp: true,
            mats: sharedMats,
            showIndex: prefs.showTileIndices,
            maxAnisotropy: maxAniso,
            quality: activeQuality,
          });
          indTile.position.set(slot.pos.x, perchY, slot.pos.z);
          indTile.rotation.y = slot.rotY;
          indTile.scale.setScalar(1.04);
          deadWallGroup.add(indTile);
          if (ringGeoRef.current && jokerRimAssetsRef.current) {
            const indCollar = new THREE.Mesh(ringGeoRef.current, jokerRimAssetsRef.current.mat);
            indCollar.position.set(slot.pos.x, perchY + 0.012, slot.pos.z);
            indCollar.rotation.y = slot.rotY;
            indCollar.scale.setScalar(1.04);
            indCollar.renderOrder = 2;
            deadWallGroup.add(indCollar);
          }
        });
      }
    }

    // C. Update Batched Opponent Standing Racks (2 draw calls total!) + Winner Taopai Reveal
    disposeDynamicGroup(oppRacksGroup, sharedMats);
    const oppDefs: { seat: SeatIndex; side: RelSide }[] = [
      { seat: topSeat, side: 'top' },
      { seat: leftSeat, side: 'left' },
      { seat: rightSeat, side: 'right' },
    ];

    const standStep = STAND_W + 0.022;
    const rackRadius = 5.08;
    const oppInst = oppStandingInstRef.current;
    if (oppInst && oppInst.ivory.parent !== oppRacksGroup) {
      oppRacksGroup.add(oppInst.ivory, oppInst.back);
    }
    const oppLayout: Array<{
      side: RelSide;
      seat: SeatIndex;
      slotIdx: number;
      x: number;
      y: number;
      z: number;
      rotY: number;
    }> = [];
    const oppDummy = new THREE.Object3D();
    oppDummy.rotation.order = 'YXZ';
    const standIvoryT = STAND_D * 0.58;

    const curPresences = seatPresencesRef.current;
    const hoverBySeat = new Map<SeatIndex, number | null>();
    for (const def of oppDefs) {
      const gid = room.seats[def.seat]?.guestId;
      const pres = gid ? curPresences?.[gid] : undefined;
      hoverBySeat.set(def.seat, typeof pres?.hoverSlot === 'number' ? pres.hoverSlot : null);
    }

    for (const def of oppDefs) {
      const isWinRevealed =
        hand.phase === 'finished' &&
        hand.result?.type === 'win' &&
        hand.result.winner === def.seat;

      // 3D Taopai (倒牌) Winning Hand Flip-Down Reveal on opponent's rail (excludes Kongs already rendered in meldsGroup!)
      if (isWinRevealed && hand.result?.type === 'win') {
        const revealedKinds: TileKind[] = [];
        for (const m of hand.result.melds) {
          if (!m.exposed && m.type !== 'kong') {
            for (const k of m.kinds) revealedKinds.push(k);
          }
        }
        const spanRev = (Math.max(1, revealedKinds.length) - 1) * (TILE_W + 0.018);
        revealedKinds.forEach((kind, i) => {
          const tile = createBeveledTileGroup({
            kind,
            faceUp: true,
            mats: sharedMats,
            showIndex: prefs.showTileIndices,
            maxAnisotropy: maxAniso,
            quality: activeQuality,
          });
          const offset = -spanRev / 2 + i * (TILE_W + 0.018);
          if (def.side === 'top') {
            tile.position.set(offset, 0, -rackRadius);
            tile.rotation.y = Math.PI;
          } else if (def.side === 'left') {
            tile.position.set(-rackRadius, 0, offset);
            tile.rotation.y = -Math.PI / 2;
          } else {
            tile.position.set(rackRadius, 0, -offset);
            tile.rotation.y = Math.PI / 2;
          }
          oppRacksGroup.add(tile);
        });
        continue;
      }

      const count = Math.min(17, hand.players[def.seat].concealedCount);
      const isActive = hand.phase === 'discard' && hand.activeSeat === def.seat;
      const drawnGap = isActive && count > 1 ? 0.14 : 0;
      const span = (Math.max(1, count) - 1) * standStep + drawnGap;
      const hov = hoverBySeat.get(def.seat);

      for (let i = 0; i < count; i += 1) {
        const offset = -span / 2 + i * standStep + (isActive && i === count - 1 ? drawnGap : 0);
        const baseY = STAND_H / 2;
        let x = 0;
        let z = 0;
        let rotY = 0;
        if (def.side === 'top') {
          x = offset;
          z = -rackRadius;
          rotY = 0;
        } else if (def.side === 'left') {
          x = -rackRadius;
          z = offset;
          rotY = Math.PI / 2;
        } else {
          x = rackRadius;
          z = -offset;
          rotY = -Math.PI / 2;
        }
        const idx = oppLayout.length;
        oppLayout.push({ side: def.side, seat: def.seat, slotIdx: i, x, y: baseY, z, rotY });
        if (oppInst && idx < 54) {
          const isHovered = hov !== null && hov !== undefined && hov === i;
          const liftY = baseY + (isHovered ? 0.11 : 0);
          const rx = isHovered ? 0.14 : 0;
          oppDummy.position.set(x, liftY, z);
          oppDummy.rotation.set(rx, rotY, 0);
          oppDummy.translateZ(-standIvoryT + 0.01);
          oppDummy.updateMatrix();
          oppInst.ivory.setMatrixAt(idx, oppDummy.matrix);

          oppDummy.position.set(x, liftY, z);
          oppDummy.rotation.set(rx, rotY, 0);
          oppDummy.translateZ(-0.01);
          oppDummy.updateMatrix();
          oppInst.back.setMatrixAt(idx, oppDummy.matrix);
        }
      }
    }
    if (oppInst) {
      oppInst.layout = oppLayout;
      const used = Math.min(54, oppLayout.length);
      oppInst.ivory.count = used;
      oppInst.back.count = used;
      oppInst.ivory.instanceMatrix.needsUpdate = true;
      oppInst.back.instanceMatrix.needsUpdate = true;
    }

    // D. Rebuild YOUR OWN Standing 3D POV Hand along the Bottom Rail
    // (Skip redundant 3D bottom hand on mobile & balanced/potato tiers since players use the crisp 2D bottom rack — saves 42 meshes & 14 bump uploads!)
    const prevPlayerPositions = new Map(playerTilePositionsRef.current);
    disposeDynamicGroup(playerRackGroup, sharedMats);
    playerTileEntriesRef.current = [];
    playerFaceMeshesRef.current = [];
    playerTilePositionsRef.current.clear();

    const myHandView = hand.players[bottomSeat];
    const myConcealed = myHandView.concealed ?? [];
    if (myConcealed.length > 0 && !isMobileViewport && activeQuality === 'high') {
      const drawnTile =
        myHandView.drawnTileId !== null
          ? myConcealed.find((t) => t.id === myHandView.drawnTileId) ?? null
          : null;
      const mainTiles: TileInstance[] = drawnTile
        ? myConcealed.filter((t) => t.id !== drawnTile.id)
        : myConcealed;

      const pStep = 0.525;
      const drawnGap = drawnTile ? 0.28 : 0;
      const totalWidth =
        (mainTiles.length - 1) * pStep + (drawnTile ? pStep + drawnGap : 0);
      const startX = -totalWidth / 2 - (myHandView.melds.length > 0 ? 0.55 : 0);
      const baseZ = 5.08;
      const baseY = 0.365;
      const baseRotX = -0.34;

      const placePlayerTile = (tile: TileInstance, xPos: number, isDrawn: boolean) => {
        const isJokerTile = Boolean(hand.jokerTileKind && tile.kind === hand.jokerTileKind);
        const isIllegalNonJoker = Boolean(
          canDiscard && illegalDiscardTileIds && illegalDiscardTileIds.has(tile.id) && !isJokerTile,
        );
        const isDimmedByRestriction = Boolean(
          (riichiAllowedTileIds && !riichiAllowedTileIds.has(tile.id)) ||
            (lockedTileId !== null && tile.id !== lockedTileId) ||
            isIllegalNonJoker,
        );
        const group = createBeveledTileGroup({
          kind: tile.kind,
          faceUp: true,
          standing: 'player',
          mats: sharedMats,
          showIndex: prefs.showTileIndices,
          dimmed: isDimmedByRestriction,
          maxAnisotropy: maxAniso,
          quality: activeQuality,
          tileId: tile.id,
          jokerRim: isJokerTile ? jokerRimAssetsRef.current : null,
        });
        const isSel = tile.id === selectedTileIdRef.current;
        group.position.set(xPos, baseY + (isSel ? 0.28 : 0), baseZ + (isSel ? 0.08 : 0));
        group.rotation.x = baseRotX + (isSel ? 0.16 : 0);
        playerRackGroup.add(group);
        if (group.userData.faceMesh) {
          playerFaceMeshesRef.current.push(group.userData.faceMesh as THREE.Object3D);
        }

        playerTileEntriesRef.current.push({
          tileId: tile.id,
          kind: tile.kind,
          isDrawn,
          group,
          baseY,
          baseZ,
          baseRotX,
        });
        playerTilePositionsRef.current.set(tile.id, new THREE.Vector3(xPos, baseY + 0.15, baseZ));
      };

      mainTiles.forEach((tile, idx) => {
        placePlayerTile(tile, startX + idx * pStep, false);
      });

      if (drawnTile) {
        const drawnX = startX + mainTiles.length * pStep + drawnGap;
        placePlayerTile(drawnTile, drawnX, true);
      }
    }
    if (
      hoveredTileIdRef.current !== null &&
      !playerTileEntriesRef.current.some((e) => e.tileId === hoveredTileIdRef.current)
    ) {
      hoveredTileIdRef.current = null;
      onHoverTileRef.current?.(null);
    }

    // E. Rebuild 4 Perpendicular Face-Up Discard Rivers with Instanced Tile Bodies (0 per-turn body allocs!)
    // CRITICAL FIX: Skip entry.claimedBy !== null (and Ron winning tile on reveal) so claimed tiles NEVER duplicate across river + meld!
    disposeDynamicGroup(discardsGroup, sharedMats);
    const discardInst = discardBodyInstRef.current;
    if (discardInst && discardInst.ivory.parent !== discardsGroup) {
      discardsGroup.add(discardInst.ivory, discardInst.back);
    }
    const discardGeos = getSharedTileGeometries(activeQuality);
    const isPotatoDiscard = activeQuality === 'potato';
    let discardIvoryCount = 0;
    let discardBackCount = 0;
    discardMeshMapRef.current.clear();
    discardMetaRef.current = [];

    const allSeats: { seat: SeatIndex; side: RelSide }[] = [
      { seat: bottomSeat, side: 'bottom' },
      { seat: rightSeat, side: 'right' },
      { seat: topSeat, side: 'top' },
      { seat: leftSeat, side: 'left' },
    ];

    const discScale = chaosModeRef.current ? 1.07 : 1.0;
    const contactAoInst = contactAoInstRef.current;
    const contactAoDummy = contactAoInst ? new THREE.Object3D() : null;
    let contactAoCount = 0;
    const stampContactAo = (x: number, z: number, rotY: number, scale: number) => {
      if (!contactAoInst || !contactAoDummy || contactAoCount >= 224) return;
      contactAoDummy.position.set(x, 0.003, z);
      contactAoDummy.rotation.set(0, rotY, 0);
      contactAoDummy.scale.set(scale, 1, scale);
      contactAoDummy.updateMatrix();
      contactAoInst.setMatrixAt(contactAoCount++, contactAoDummy.matrix);
    };
    const setDiscardHidden = (meta: DiscardTileMeta, hidden: boolean) => {
      meta.hidden = hidden;
      writeDiscardTileTransform(discardInst, meta, isPotatoDiscard, 0);
      if (discardInst) {
        discardInst.ivory.instanceMatrix.needsUpdate = true;
        if (!isPotatoDiscard) discardInst.back.instanceMatrix.needsUpdate = true;
      }
      if (!hidden) shadowDirtyRef.current = true;
    };
    let latestDiscardWorldPos: THREE.Vector3 | null = null;
    let latestDiscardRotX = 0;
    let latestDiscardRotY = 0;
    let latestDiscardScale = discScale;
    let latestDiscardKind: TileKind | null = null;
    let latestDiscardBaseY = 0;
    const latestDiscardTileId: number | null = hand.lastDiscard?.tile.id ?? null;

    for (const { seat, side } of allSeats) {
      const discards = hand.players[seat].discards;
      let extraShiftInRow = 0;
      let prevRow = 0;
      let visibleIdx = 0;
      let pendingRiichiSideways = false;

      for (let rawIdx = 0; rawIdx < discards.length; rawIdx += 1) {
        const entry = discards[rawIdx]!;
        if (entry.isRiichiDeclaration) pendingRiichiSideways = true;
        if (entry.claimedBy !== null) continue;
        if (
          hand.result?.type === 'win' &&
          hand.result.winMethod === 'ron' &&
          entry.tile.id === hand.result.winningTile.id
        ) {
          continue;
        }

        const isSidewaysRiichi = pendingRiichiSideways;
        pendingRiichiSideways = false;

        const row = visibleIdx >= 18 ? 2 : Math.floor(visibleIdx / 6);
        if (row !== prevRow) {
          extraShiftInRow = 0;
          prevRow = row;
        }
        const tf = getDiscardSlotTransform(side, visibleIdx, discScale);
        visibleIdx += 1;

        const sidewaysExtra = (TILE_D - TILE_W) * 0.52 * discScale;
        const shiftAmt = extraShiftInRow + (isSidewaysRiichi ? sidewaysExtra * 0.5 : 0);
        if (shiftAmt > 0.001) {
          if (side === 'bottom') tf.pos.x += shiftAmt;
          else if (side === 'top') tf.pos.x -= shiftAmt;
          else if (side === 'right') tf.pos.z -= shiftAmt;
          else tf.pos.z += shiftAmt;
        }
        if (isSidewaysRiichi) {
          extraShiftInRow += sidewaysExtra;
        }
        // Deterministic organic per-tile hand-placed imperfections (±1.2° yaw & ±0.006 felt jitter!)
        const h1 = ((entry.tile.id * 2654435761) >>> 0) % 1000;
        const h2 = ((entry.tile.id * 1597334677) >>> 0) % 1000;
        const yawJitter = ((h1 / 1000) - 0.5) * 0.042;
        const posJitterX = ((h2 / 1000) - 0.5) * 0.014;
        const posJitterZ = (((h1 ^ h2) % 1000) / 1000 - 0.5) * 0.014;

        const isLatest = entry.tile.id === latestDiscardTileId && hand.phase !== 'finished';
        const tileRotY = (isSidewaysRiichi ? tf.rotY + Math.PI / 2 : tf.rotY) + yawJitter;
        const tileRotX = isLatest ? (chaosModeRef.current ? -0.14 : -0.07) : 0;
        const tileScale = isLatest
          ? discScale * (chaosModeRef.current ? 1.07 : 1.04)
          : discScale;
        const baseY = tf.pos.y + (isLatest ? (chaosModeRef.current ? 0.045 : 0.024) : 0);
        const worldX = tf.pos.x + posJitterX;
        const worldZ = tf.pos.z + posJitterZ;

        const faceMat = getCachedTileFaceMaterial({
          kind: entry.tile.kind,
          showIndex: prefs.showTileIndices,
          standing: false,
          tsumogiriTint: Boolean(entry.isTsumogiri),
          maxAnisotropy: maxAniso,
          quality: activeQuality,
        });
        const faceMesh = new THREE.Mesh(discardGeos.flatFacePlate, faceMat);
        discardsGroup.add(faceMesh);

        const ivoryIdx = discardInst && discardIvoryCount < 144 ? discardIvoryCount++ : -1;
        const backIdx =
          discardInst && !isPotatoDiscard && discardBackCount < 144 ? discardBackCount++ : -1;

        const meta: DiscardTileMeta = {
          tileId: entry.tile.id,
          faceMesh,
          ivoryIdx,
          backIdx,
          x: worldX,
          baseY,
          z: worldZ,
          rotX: tileRotX,
          rotY: tileRotY,
          scale: tileScale,
          kind: entry.tile.kind,
          hidden: false,
        };
        writeDiscardTileTransform(discardInst, meta, isPotatoDiscard, 0);
        stampContactAo(worldX, worldZ, tileRotY, discScale);
        discardMeshMapRef.current.set(entry.tile.id, meta);
        discardMetaRef.current.push(meta);

        if (isLatest) {
          latestDiscardWorldPos = new THREE.Vector3(worldX, baseY, worldZ);
          latestDiscardRotX = tileRotX;
          latestDiscardRotY = tileRotY;
          latestDiscardScale = tileScale;
          latestDiscardKind = entry.tile.kind;
          latestDiscardBaseY = baseY;
        }
      }
    }
    if (discardInst) {
      discardInst.ivory.count = discardIvoryCount;
      discardInst.back.count = discardBackCount;
      discardInst.ivory.instanceMatrix.needsUpdate = true;
      discardInst.back.instanceMatrix.needsUpdate = true;
    }

    // Re-bind any in-flight discard animations across rebuilds (and cancel flights whose tile was already claimed!)
    const activeAnimsNow = activeAnimsRef.current;
    for (let i = activeAnimsNow.length - 1; i >= 0; i -= 1) {
      const anim = activeAnimsNow[i]!;
      if (anim.tileId === undefined) continue;
      const freshMeta = discardMeshMapRef.current.get(anim.tileId);
      if (freshMeta) {
        setDiscardHidden(freshMeta, true);
        anim.revealOnLand = null;
        anim.onRevealLand = () => setDiscardHidden(freshMeta, false);
        anim.endPos.set(freshMeta.x, freshMeta.baseY, freshMeta.z);
        anim.endRot.set(freshMeta.rotX, freshMeta.rotY, 0);
      } else if (anim.spawnRippleOnLand && anim.tileId !== optimisticFlightTileIdRef.current) {
        // Tile was claimed mid-flight — remove ghost flying tile and dispose non-shared materials immediately!
        animLayer.remove(anim.group);
        anim.group.traverse((child) => {
          if (child instanceof THREE.Mesh && !Array.isArray(child.material)) {
            const mat = child.material;
            const isShared =
              !sharedMats ||
              mat === sharedMats.ivory ||
              mat === sharedMats.ivoryDim ||
              mat === sharedMats.back ||
              Boolean(mat.userData?.sharedCachedMaterial);
            if (!isShared) mat.dispose();
          }
        });
        activeAnimsNow.splice(i, 1);
      }
    }

    // E2. Render 3D 1,000-pt Riichi Sticks snugly against the center compass bezel (reusing shared geos & mats!)
    const riichiGroup = riichiSticksGroupRef.current;
    const chipAssets = sharedChipAssetsRef.current;
    if (riichiGroup && riichiSharedGeosRef.current && chipAssets) {
      disposeDynamicGroup(riichiGroup, sharedMats);
      for (const { seat, side } of allSeats) {
        if (!hand.players[seat].isRiichi) continue;
        const stickGroup = new THREE.Group();
        const bar = new THREE.Mesh(riichiSharedGeosRef.current.bar, chipAssets.riichiBarMat);
        const dot = new THREE.Mesh(riichiSharedGeosRef.current.dot, chipAssets.riichiDotMat);
        stickGroup.add(bar, dot);
        if (side === 'bottom') {
          stickGroup.position.set(0, 0.03, 1.09);
        } else if (side === 'top') {
          stickGroup.position.set(0, 0.03, -1.09);
        } else if (side === 'right') {
          stickGroup.position.set(1.09, 0.03, 0);
          stickGroup.rotation.y = Math.PI / 2;
        } else {
          stickGroup.position.set(-1.09, 0.03, 0);
          stickGroup.rotation.y = Math.PI / 2;
        }
        riichiGroup.add(stickGroup);
      }
    }

    if (highlightMesh) {
      if (latestDiscardWorldPos && latestDiscardKind && hand.phase !== 'finished') {
        highlightMesh.visible = true;
        highlightMesh.rotation.set(latestDiscardRotX, latestDiscardRotY, 0);
        highlightMesh.position.set(
          latestDiscardWorldPos.x,
          latestDiscardBaseY + 0.028,
          latestDiscardWorldPos.z,
        );
        latestDiscardInfoRef.current = {
          x: latestDiscardWorldPos.x,
          z: latestDiscardWorldPos.z,
          rotX: latestDiscardRotX,
          rotY: latestDiscardRotY,
          scale: latestDiscardScale,
          kind: latestDiscardKind,
          baseY: latestDiscardBaseY,
        };
      } else {
        highlightMesh.visible = false;
        latestDiscardInfoRef.current = null;
      }
    }

    // F. Rebuild 3D Exposed Melds with Instanced Bodies + 90°-Rotated Claimed Tile based on meld.fromSeat!
    disposeDynamicGroup(meldsGroup, sharedMats);
    meldMetaRef.current = [];
    const meldInst = meldBodyInstRef.current;
    if (meldInst && meldInst.ivory.parent !== meldsGroup) {
      meldsGroup.add(meldInst.ivory, meldInst.back);
    }
    const meldGeos = getSharedTileGeometries(activeQuality);
    const meldDummy = new THREE.Object3D();
    const flatIvoryH = TILE_H * 0.62;
    const flatBackH = TILE_H * 0.42;
    const isPotatoMeld = activeQuality === 'potato';
    let meldIvoryCount = 0;
    let meldBackCount = 0;

    const placeMeldsForSide = (melds: Meld[], ownerSeat: SeatIndex, side: RelSide) => {
      let cursor = 0;
      const compactScale = melds.length >= 4 ? 0.9 : 1.0;
      const step = (TILE_W + 0.022) * compactScale;
      const railDist = 4.45;

      for (const meld of melds) {
        let sidewaysIdx = -1;
        if (meld.type !== 'kong_concealed' && meld.fromSeat !== null && meld.fromSeat !== ownerSeat) {
          const relDiff = (meld.fromSeat - ownerSeat + 4) % 4;
          if (relDiff === 3) sidewaysIdx = meld.tiles.length - 1;
          else if (relDiff === 2) sidewaysIdx = Math.floor(meld.tiles.length / 2);
          else sidewaysIdx = 0;
        }

        const displayTiles = [...meld.tiles];
        if (sidewaysIdx >= 0 && meld.claimedTileId !== undefined) {
          const claimedPos = displayTiles.findIndex((t) => t.id === meld.claimedTileId);
          if (claimedPos >= 0 && claimedPos !== sidewaysIdx) {
            const [claimedTile] = displayTiles.splice(claimedPos, 1);
            displayTiles.splice(sidewaysIdx, 0, claimedTile!);
          }
        }

        displayTiles.forEach((tileInst, ti) => {
          const isFaceDown =
            meld.type === 'kong_concealed' && (ti === 0 || ti === 3);
          const isSideways = ti === sidewaysIdx;
          const extraHalf = isSideways ? (TILE_D - TILE_W) * 0.5 * compactScale : 0;
          const distFromCorner = 4.55 - (cursor * step + extraHalf);
          const rotOffset = isSideways ? Math.PI / 2 : 0;
          const nudgeOut = isSideways ? (TILE_D - TILE_W) * 0.42 * compactScale : 0;

          let px = 0;
          let pz = 0;
          let ry = 0;
          if (side === 'bottom') {
            px = distFromCorner;
            pz = railDist + nudgeOut;
            ry = rotOffset;
          } else if (side === 'top') {
            px = -distFromCorner;
            pz = -railDist - nudgeOut;
            ry = Math.PI + rotOffset;
          } else if (side === 'right') {
            px = railDist + nudgeOut;
            pz = -distFromCorner;
            ry = Math.PI / 2 + rotOffset;
          } else {
            px = -railDist - nudgeOut;
            pz = distFromCorner;
            ry = -Math.PI / 2 + rotOffset;
          }

          if (meldInst && meldIvoryCount < 96 && meldBackCount < 96) {
            if (!isFaceDown) {
              let meldBackIdx = -1;
              let meldIvoryIdx = -1;
              if (!isPotatoMeld) {
                meldBackIdx = meldBackCount++;
                meldDummy.position.set(px, 0, pz);
                meldDummy.rotation.set(0, ry, 0);
                meldDummy.scale.setScalar(compactScale);
                meldDummy.updateMatrix();
                meldInst.back.setMatrixAt(meldBackIdx, meldDummy.matrix);

                meldIvoryIdx = meldIvoryCount++;
                meldDummy.position.set(px, (flatBackH - 0.018) * compactScale, pz);
                meldDummy.rotation.set(0, ry, 0);
                meldDummy.scale.setScalar(compactScale);
                meldDummy.updateMatrix();
                meldInst.ivory.setMatrixAt(meldIvoryIdx, meldDummy.matrix);
              } else {
                meldIvoryIdx = meldIvoryCount++;
                meldDummy.position.set(px, 0, pz);
                meldDummy.rotation.set(0, ry, 0);
                meldDummy.scale.set(compactScale, compactScale * (TILE_H / flatIvoryH), compactScale);
                meldDummy.updateMatrix();
                meldInst.ivory.setMatrixAt(meldIvoryIdx, meldDummy.matrix);
              }

              const faceMat = getCachedTileFaceMaterial({
                kind: tileInst.kind,
                showIndex: prefs.showTileIndices,
                standing: false,
                maxAnisotropy: maxAniso,
                quality: activeQuality,
              });
              const faceMesh = new THREE.Mesh(meldGeos.flatFacePlate, faceMat);
              faceMesh.position.set(
                px,
                (isPotatoMeld ? TILE_H + 0.004 : flatBackH + flatIvoryH - 0.015) * compactScale,
                pz,
              );
              faceMesh.rotation.y = ry;
              if (compactScale !== 1) faceMesh.scale.setScalar(compactScale);
              meldsGroup.add(faceMesh);
              meldMetaRef.current.push({
                tileId: tileInst.id,
                faceMesh,
                ivoryIdx: meldIvoryIdx,
                backIdx: meldBackIdx,
                x: px,
                baseY: 0,
                z: pz,
                rotX: 0,
                rotY: ry,
                scale: compactScale,
                kind: tileInst.kind,
                hidden: false,
              });
            } else {
              meldDummy.position.set(px, 0, pz);
              meldDummy.rotation.set(0, ry, 0);
              meldDummy.scale.setScalar(compactScale);
              meldDummy.updateMatrix();
              meldInst.ivory.setMatrixAt(meldIvoryCount++, meldDummy.matrix);

              meldDummy.position.set(px, (flatIvoryH - 0.018) * compactScale, pz);
              meldDummy.rotation.set(0, ry, 0);
              meldDummy.scale.setScalar(compactScale);
              meldDummy.updateMatrix();
              meldInst.back.setMatrixAt(meldBackCount++, meldDummy.matrix);
            }
          } else {
            const mesh = createBeveledTileGroup({
              kind: tileInst.kind,
              faceUp: !isFaceDown,
              mats: sharedMats,
              showIndex: prefs.showTileIndices,
              maxAnisotropy: maxAniso,
              quality: activeQuality,
            });
            if (compactScale !== 1) mesh.scale.setScalar(compactScale);
            mesh.position.set(px, 0, pz);
            mesh.rotation.y = ry;
            meldsGroup.add(mesh);
          }
          stampContactAo(px, pz, ry, compactScale);
          cursor += isSideways ? (TILE_D * compactScale) / step + 0.08 : 1;
        });
        cursor += melds.length >= 4 ? 0.22 : 0.34;
      }
    };

    const placeBonusesForSide = (
      animals: readonly AnimalKind[] | undefined,
      flowers: readonly OramaFlowerKind[] | undefined,
      ownerSeat: SeatIndex,
      side: RelSide,
    ) => {
      const combined: (AnimalKind | OramaFlowerKind)[] = [
        ...(animals ?? []),
        ...(flowers ?? []),
      ];
      if (combined.length === 0) return;

      const bonusScale = combined.length > 6 ? 0.8 : 0.9;
      const bStep = (TILE_W + 0.024) * bonusScale;
      const railDist = 4.45;
      const startFromLeftCorner = 3.78;

      combined.forEach((bonusKind, idx) => {
        const dist = startFromLeftCorner - idx * bStep;
        let px = 0;
        let pz = 0;
        let ry = 0;
        if (side === 'bottom') {
          px = -dist;
          pz = railDist;
          ry = 0;
        } else if (side === 'top') {
          px = dist;
          pz = -railDist;
          ry = Math.PI;
        } else if (side === 'right') {
          px = railDist;
          pz = dist;
          ry = Math.PI / 2;
        } else {
          px = -railDist;
          pz = -dist;
          ry = -Math.PI / 2;
        }

        if (meldInst && meldIvoryCount < 96 && meldBackCount < 96) {
          if (!isPotatoMeld) {
            meldDummy.position.set(px, 0, pz);
            meldDummy.rotation.set(0, ry, 0);
            meldDummy.scale.setScalar(bonusScale);
            meldDummy.updateMatrix();
            meldInst.back.setMatrixAt(meldBackCount++, meldDummy.matrix);

            meldDummy.position.set(px, (flatBackH - 0.018) * bonusScale, pz);
            meldDummy.rotation.set(0, ry, 0);
            meldDummy.scale.setScalar(bonusScale);
            meldDummy.updateMatrix();
            meldInst.ivory.setMatrixAt(meldIvoryCount++, meldDummy.matrix);
          } else {
            meldDummy.position.set(px, 0, pz);
            meldDummy.rotation.set(0, ry, 0);
            meldDummy.scale.set(bonusScale, bonusScale * (TILE_H / flatIvoryH), bonusScale);
            meldDummy.updateMatrix();
            meldInst.ivory.setMatrixAt(meldIvoryCount++, meldDummy.matrix);
          }
        }

        const isAnimalBonus =
          bonusKind === 'cat' ||
          bonusKind === 'mouse' ||
          bonusKind === 'rooster' ||
          bonusKind === 'centipede';
        const isSeatMatch =
          !isAnimalBonus && isSeatMatchingFlower(bonusKind, SEAT_WINDS[ownerSeat]);
        const faceMat = getCachedBonusTileFaceMaterial({
          bonusKind,
          maxAnisotropy: maxAniso,
          quality: activeQuality,
          isSeatMatch,
        });
        const faceMesh = new THREE.Mesh(meldGeos.flatFacePlate, faceMat);
        faceMesh.position.set(
          px,
          (isPotatoMeld ? TILE_H + 0.004 : flatBackH + flatIvoryH - 0.015) * bonusScale,
          pz,
        );
        faceMesh.rotation.y = ry;
        faceMesh.scale.setScalar(bonusScale);
        meldsGroup.add(faceMesh);
        stampContactAo(px, pz, ry, bonusScale);
      });
    };

    for (const { seat, side } of allSeats) {
      placeMeldsForSide(hand.players[seat].melds, seat, side);
      placeBonusesForSide(hand.players[seat].bonusTiles, hand.players[seat].flowers, seat, side);
    }
    if (meldInst) {
      meldInst.ivory.count = meldIvoryCount;
      meldInst.back.count = meldBackCount;
      meldInst.ivory.instanceMatrix.needsUpdate = true;
      meldInst.back.instanceMatrix.needsUpdate = true;
    }
    if (contactAoInst) {
      contactAoInst.count = contactAoCount;
      contactAoInst.instanceMatrix.needsUpdate = true;
    }

    // G. Trigger Real-Life 3D Throw & Draw Flight Animations (clear stale flights on new hand!)
    if (prevHandNumRef.current !== hand.handNumber) {
      prevHandNumRef.current = hand.handNumber;
      prevHistoryIdRef.current = 0;
      activeAnimsRef.current = [];
      disposeDynamicGroup(animLayer, sharedMats);
      optimisticFlightTileIdRef.current = null;
    }
    const prevId = prevHistoryIdRef.current;
    const prevWall = prevWallCountRef.current;
    prevWallCountRef.current = hand.wallRemaining;

    const latestEntry = hand.history[hand.history.length - 1];
    if (latestEntry && latestEntry.id !== prevId) {
      const newEvents = prevId === 0 ? [] : hand.history.filter((ev) => ev.id > prevId);
      prevHistoryIdRef.current = latestEntry.id;

      let hadDiscard = false;
      const nowMs = performance.now();
      // Only spawn one discard flight matching hand.lastDiscard (prevents duplicate flights during batched turbo updates!)
      let lastMatchingDiscardEvId: number | null = null;
      if (hand.lastDiscard) {
        for (const ev of newEvents) {
          if ((ev.kind === 'discard' || ev.kind === 'riichi') && ev.seat === hand.lastDiscard.seat) {
            lastMatchingDiscardEvId = ev.id;
          }
        }
      }

      for (const ev of newEvents) {
        if (ev.seat === null) continue;
        const actorSide = seatToRelSide(ev.seat);

        // 1. Real 3D Throw / Discard Arc (launches straight from exact player 3D tile slot when YOU discard!)
        if (
          ev.id === lastMatchingDiscardEvId &&
          hand.lastDiscard &&
          hand.lastDiscard.seat === ev.seat
        ) {
          const disc = hand.lastDiscard;
          const targetMeta = discardMeshMapRef.current.get(disc.tile.id) ?? null;
          // Skip duplicate flight if we already launched this exact tile optimistically on frame-0!
          const alreadyOptimistic = optimisticFlightTileIdRef.current === disc.tile.id;
          if (alreadyOptimistic) {
            optimisticFlightTileIdRef.current = null;
            const liveOpt = activeAnimsRef.current.find((a) => a.tileId === disc.tile.id);
            if (liveOpt && targetMeta) {
              setDiscardHidden(targetMeta, true);
              liveOpt.revealOnLand = null;
              liveOpt.onRevealLand = () => setDiscardHidden(targetMeta, false);
              liveOpt.endPos.set(targetMeta.x, targetMeta.baseY, targetMeta.z);
              liveOpt.endRot.set(targetMeta.rotX, targetMeta.rotY, 0);
            }
          } else if (targetMeta) {
            hadDiscard = true;
            setDiscardHidden(targetMeta, true);
            const origin = getSideHandOrigin(actorSide);
            const exactStart =
              actorSide === 'bottom'
                ? prevPlayerPositions.get(disc.tile.id) ?? origin.pos
                : origin.pos;

            const flyingTile = createBeveledTileGroup({
              kind: disc.tile.kind,
              faceUp: true,
              mats: sharedMats,
              showIndex: prefs.showTileIndices,
              maxAnisotropy: maxAniso,
              quality: activeQuality,
            });
            animLayer.add(flyingTile);
            activeAnimsRef.current.push({
              group: flyingTile,
              tileId: disc.tile.id,
              startPos: exactStart.clone(),
              endPos: new THREE.Vector3(targetMeta.x, targetMeta.baseY, targetMeta.z),
              startRot: new THREE.Euler(0.62, origin.rotY + 0.18, 0.12),
              endRot: new THREE.Euler(targetMeta.rotX, targetMeta.rotY, 0),
              arcHeight: 1.32,
              startTime: nowMs,
              duration: chaosModeRef.current ? 360 : 310,
              revealOnLand: null,
              onRevealLand: () => setDiscardHidden(targetMeta, false),
              spawnRippleOnLand: true,
              impactSound: {
                side: actorSide,
                isRiichi: ev.kind === 'riichi',
                hasNeighbor: hand.players[ev.seat].discards.length > 1,
              },
            });
          }
        }

        // 2. Real 3D Draw Flight from live end of stacked wall to drawing seat
        if (ev.kind === 'draw' && prevWall > hand.wallRemaining) {
          const takenSlotIdx = Math.max(
            0,
            Math.min(WALL_SLOTS.length - 1, WALL_SLOTS.length - prevWall),
          );
          const wallSlot = WALL_SLOTS[takenSlotIdx]!;
          const drawnEntry =
            actorSide === 'bottom' && myHandView.drawnTileId !== null
              ? playerTileEntriesRef.current.find((e) => e.tileId === myHandView.drawnTileId) ?? null
              : null;
          if (drawnEntry) {
            drawnEntry.group.visible = false;
          }
          const dest = drawnEntry
            ? drawnEntry.group.position.clone()
            : getSideHandOrigin(actorSide).pos;
          const destRotY = getSideHandOrigin(actorSide).rotY;

          const flyingDraw = createBeveledTileGroup({
            faceUp: false,
            mats: sharedMats,
            showIndex: false,
            maxAnisotropy: maxAniso,
            quality: activeQuality,
          });
          flyingDraw.visible = false;
          animLayer.add(flyingDraw);
          activeAnimsRef.current.push({
            group: flyingDraw,
            startPos: wallSlot.pos.clone(),
            endPos: dest.clone(),
            startRot: new THREE.Euler(0, wallSlot.rotY, 0),
            endRot: new THREE.Euler(-0.75, destRotY, 0),
            arcHeight: 1.55,
            startTime: nowMs + (hadDiscard ? 165 : 0),
            duration: 360,
            revealOnLand: drawnEntry?.group ?? null,
          });
        }

        // 2B. Gameplay Particle Bursts on Calls, Riichi & Flower/Animal Bonus Reveals (All 3D modes!)
        const burstSys = burstSystemRef.current;
        if (burstSys) {
          const seatBurstAnchor =
            actorSide === 'bottom'
              ? new THREE.Vector3(0, 0.2, 3.6)
              : actorSide === 'top'
                ? new THREE.Vector3(0, 0.2, -3.6)
                : actorSide === 'left'
                  ? new THREE.Vector3(-3.6, 0.2, 0)
                  : new THREE.Vector3(3.6, 0.2, 0);
          if (ev.kind === 'chow') {
            burstSys.spawnBurst(seatBurstAnchor, 0x3ce0a0, 26, 'call');
          } else if (ev.kind === 'pong') {
            burstSys.spawnBurst(seatBurstAnchor, 0xffd166, 32, 'call');
          } else if (ev.kind === 'kong') {
            burstSys.spawnBurst(seatBurstAnchor, 0xff5a3c, 42, 'call');
          } else if (ev.kind === 'riichi') {
            burstSys.spawnBurst(seatBurstAnchor, 0xffbe3b, 26, 'call');
            burstSys.spawnBurst(seatBurstAnchor, 0xff4b36, 18, 'call');
          } else if (ev.kind === 'bonus') {
            const bonusAnchor =
              actorSide === 'bottom'
                ? new THREE.Vector3(-2.6, 0.2, 4.45)
                : actorSide === 'top'
                  ? new THREE.Vector3(2.6, 0.2, -4.45)
                  : actorSide === 'right'
                    ? new THREE.Vector3(4.45, 0.2, 2.6)
                    : new THREE.Vector3(-4.45, 0.2, -2.6);
            burstSys.spawnBurst(bonusAnchor, ev.animalKind ? 0x5de2a5 : 0xff9bb3, 28, 'bonus');
          }
        }

        // 3. VR CHAOS SIGNATURE GAMEPLAY VIOLENCE!!
        //    - CHI / CHOW someone -> Giant 3D Boxing Glove UPPERCUT right in their jaw!
        //    - PENG / PONG someone -> ROCKET-LAUNCH them sky-high spinning out of their chair!
        //    - KONG someone -> ORBITAL MEGA-LAUNCH + table quake!
        //    - WIN -> Victory 3D Rainbow Confetti Fountain + Ron Deal-In Sky-Meltdown!
        if (chaosModeRef.current && chaosSystemRef.current) {
          const sys = chaosSystemRef.current;
          const callerName = room.seats[ev.seat]?.name ?? 'Player';
          const victimSeat = ev.fromSeat ?? null;
          const victimSide = victimSeat !== null ? seatToRelSide(victimSeat) : null;
          const victimName = victimSeat !== null ? room.seats[victimSeat]?.name ?? 'Player' : '';

          if (ev.kind === 'riichi') {
            parlorWorldRef.current?.triggerRiichiExcalibur(actorSide);
            if (actorSide === 'bottom') {
              onVoiceEffect?.('demon', 6000);
            }
          }

          if (ev.kind === 'chow' && victimSide && victimSide !== actorSide) {
            soundEngine.playYeet();
            if (victimSide !== 'bottom') {
              directorZoomRef.current = {
                timer: 0.85,
                targetX: victimSide === 'left' ? -5.8 : victimSide === 'right' ? 5.8 : 0,
                targetY: 2.2,
                targetZ: victimSide === 'top' ? -5.8 : 0,
              };
            }
            sys.launchBoxingPunch(actorSide, victimSide, () => {
              soundEngine.playBoxingPunch();
              if (victimSide === 'bottom' && !isSpectator) {
                sys.triggerPovRecoil(0.32);
                setPovSplat({ id: Date.now() + Math.random(), kind: 'boxing_punch', wipeHits: 0 });
              }
            });
            setChaosBanner({
              id: Date.now() + Math.random(),
              text: victimSide === 'bottom' ? '🥊 YOU GOT CHI-PUNCHED!!' : '🥊 CHI UPPERCUT!!',
              sub: `${callerName} punched ${victimName} for that tile!`,
              slappedMe: victimSide === 'bottom',
            });
          } else if (ev.kind === 'pong' && victimSide && victimSide !== actorSide) {
            soundEngine.playSkyLaunch(false);
            if (victimSide === 'bottom' && !isSpectator) {
              sys.triggerPovLaunch(1.0);
            } else if (victimSide !== 'bottom') {
              directorZoomRef.current = {
                timer: 0.85,
                targetX: victimSide === 'left' ? -5.8 : victimSide === 'right' ? 5.8 : 0,
                targetY: 3.4,
                targetZ: victimSide === 'top' ? -5.8 : 0,
              };
              sys.triggerSkyLaunch(victimSide, 1.0);
            }
            setChaosBanner({
              id: Date.now() + Math.random(),
              text: victimSide === 'bottom' ? '🚀 PENG!! YOU GOT LAUNCHED!!' : '🚀 PENG!! TO THE MOON!!',
              sub: `${callerName} sent ${victimName} flying out of their chair!`,
              slappedMe: victimSide === 'bottom',
            });
          } else if (ev.kind === 'kong') {
            soundEngine.playSkyLaunch(true);
            if (victimSide && victimSide !== actorSide) {
              if (victimSide === 'bottom') sys.triggerPovLaunch(1.28);
              else sys.triggerSkyLaunch(victimSide, 1.28);
              setChaosBanner({
                id: Date.now() + Math.random(),
                text: '☄️ KONG!! ORBITAL STRIKE!!',
                sub: `${callerName} blasted ${victimName} into low Earth orbit!`,
                slappedMe: victimSide === 'bottom',
              });
            } else {
              sys.triggerTableSlam();
              setChaosBanner({
                id: Date.now() + Math.random(),
                text: '☄️ CONCEALED KONG QUAKE!!',
                sub: `${callerName} shook the whole parlor!`,
                slappedMe: false,
              });
            }
          } else if (ev.kind === 'win') {
            sys.triggerVictoryConfetti(actorSide);
            if (victimSide && victimSide !== actorSide) {
              soundEngine.playSkyLaunch(true);
              sys.triggerDealInMeltdown(victimSide);
              setChaosBanner({
                id: Date.now() + Math.random(),
                text: victimSide === 'bottom' ? '放銃 · DEALT IN' : '榮和 · RON SETTLED',
                sub: `${callerName} caught ${victimName} on the discard`,
                slappedMe: victimSide === 'bottom',
              });
            } else {
              setChaosBanner({
                id: Date.now() + Math.random(),
                text: '自摸 · SELF-DRAW VICTORY',
                sub: `${callerName} closed the hand straight off the wall`,
                slappedMe: false,
              });
            }
          }
        }
      }
    }
  }, [
    hand,
    bottomSeat,
    rightSeat,
    topSeat,
    leftSeat,
    isMobileViewport,
    riichiAllowedTileIds,
    lockedTileId,
    illegalDiscardTileIds,
    canDiscard,
    chaosMode,
    prefs.showTileIndices,
    isFinalLap,
    room.rulesetId,
    sceneEpoch,
  ]);

  // Frame-0 Optimistic Local Discard Flight: launches physical 3D tile immediately on click/flick!
  useEffect(() => {
    if (!optimisticDiscard) {
      // If an optimistic discard cleared (e.g. rejected by server), restore hidden standing tiles & unlock flight ID!
      const prevId = optimisticFlightTileIdRef.current;
      if (prevId !== null) {
        const hasLive = activeAnimsRef.current.some((a) => a.tileId === prevId);
        if (!hasLive) optimisticFlightTileIdRef.current = null;
      }
      for (const entry of playerTileEntriesRef.current) {
        entry.group.visible = true;
      }
      return;
    }
    if (!hand || !rendererRef.current || !sharedMatsRef.current || !animLayerRef.current) {
      return;
    }
    if (optimisticFlightTileIdRef.current === optimisticDiscard.tileId) return;
    optimisticFlightTileIdRef.current = optimisticDiscard.tileId;

    const myUnclaimedLen = hand.players[bottomSeat].discards.filter((d) => d.claimedBy === null).length;
    const tf = getDiscardSlotTransform('bottom', myUnclaimedLen, chaosModeRef.current ? 1.07 : 1.0);
    const origin = getSideHandOrigin('bottom');
    const exactStart =
      playerTilePositionsRef.current.get(optimisticDiscard.tileId) ?? origin.pos;

    // Hide the player's standing 3D tile immediately on frame 0
    const standingEntry = playerTileEntriesRef.current.find(
      (e) => e.tileId === optimisticDiscard.tileId,
    );
    if (standingEntry) standingEntry.group.visible = false;

    const optQuality = graphicsTierRef.current;
    const maxAniso = Math.min(
      optQuality === 'potato' ? 2 : optQuality === 'high' ? 16 : 8,
      rendererRef.current.capabilities.getMaxAnisotropy(),
    );
    shadowDirtyRef.current = true;
    const flyingTile = createBeveledTileGroup({
      kind: optimisticDiscard.kind,
      faceUp: true,
      mats: sharedMatsRef.current,
      showIndex: prefs.showTileIndices,
      maxAnisotropy: maxAniso,
      quality: optQuality,
    });
    animLayerRef.current.add(flyingTile);
    activeAnimsRef.current.push({
      group: flyingTile,
      tileId: optimisticDiscard.tileId,
      startPos: exactStart.clone(),
      endPos: tf.pos.clone(),
      startRot: new THREE.Euler(0.62, origin.rotY + 0.18, 0.12),
      endRot: new THREE.Euler(0, tf.rotY, 0),
      arcHeight: 1.32,
      startTime: performance.now(),
      duration: chaosModeRef.current ? 350 : 300,
      revealOnLand: null,
      spawnRippleOnLand: true,
      impactSound: {
        side: 'bottom',
        hasNeighbor: myUnclaimedLen > 0,
      },
    });
  }, [optimisticDiscard, hand, bottomSeat, prefs.showTileIndices]);

  // Lightweight hover/wait dead-tile elevation + gold collar highlights across BOTH Discards AND Exposed Melds!
  useEffect(() => {
    const discInst = discardBodyInstRef.current;
    const meldInst = meldBodyInstRef.current;
    const matchRingInst = matchRingInstRef.current;
    const isPotatoTier = graphicsTierRef.current === 'potato';
    const ringDummy = matchRingInst ? new THREE.Object3D() : null;
    if (ringDummy) ringDummy.rotation.order = 'YXZ';
    let matchCount = 0;

    for (const meta of discardMetaRef.current) {
      if (meta.hidden) continue;
      const lifted = highlightedTileKind !== null && meta.kind === highlightedTileKind;
      const liftAmt = lifted ? 0.14 : 0;
      writeDiscardTileTransform(discInst, meta, isPotatoTier, liftAmt);
      if (lifted && matchRingInst && ringDummy && matchCount < 16) {
        ringDummy.position.set(meta.x, meta.baseY + liftAmt + 0.024, meta.z);
        ringDummy.rotation.set(meta.rotX, meta.rotY, 0);
        ringDummy.scale.setScalar(meta.scale);
        ringDummy.updateMatrix();
        matchRingInst.setMatrixAt(matchCount++, ringDummy.matrix);
      }
    }
    if (discInst && discardMetaRef.current.length > 0) {
      discInst.ivory.instanceMatrix.needsUpdate = true;
      if (!isPotatoTier) discInst.back.instanceMatrix.needsUpdate = true;
    }

    for (const meta of meldMetaRef.current) {
      if (meta.hidden) continue;
      const lifted = highlightedTileKind !== null && meta.kind === highlightedTileKind;
      const liftAmt = lifted ? 0.14 : 0;
      writeDiscardTileTransform(meldInst, meta, isPotatoTier, liftAmt);
      if (lifted && matchRingInst && ringDummy && matchCount < 16) {
        ringDummy.position.set(meta.x, meta.baseY + liftAmt + 0.024, meta.z);
        ringDummy.rotation.set(meta.rotX, meta.rotY, 0);
        ringDummy.scale.setScalar(meta.scale);
        ringDummy.updateMatrix();
        matchRingInst.setMatrixAt(matchCount++, ringDummy.matrix);
      }
    }
    if (meldInst && meldMetaRef.current.length > 0) {
      meldInst.ivory.instanceMatrix.needsUpdate = true;
      if (!isPotatoTier) meldInst.back.instanceMatrix.needsUpdate = true;
    }

    if (matchRingInst) {
      matchRingInst.count = matchCount;
      if (matchCount > 0) {
        matchRingInst.instanceMatrix.needsUpdate = true;
      }
    }

    if (latestDiscardInfoRef.current) {
      const lifted =
        highlightedTileKind !== null && latestDiscardInfoRef.current.kind === highlightedTileKind;
      latestDiscardLiftRef.current = lifted ? 0.14 : 0;
      if (highlightMeshRef.current) {
        highlightMeshRef.current.position.y =
          latestDiscardInfoRef.current.baseY + latestDiscardLiftRef.current + 0.028;
      }
    } else {
      latestDiscardLiftRef.current = 0;
    }
  }, [highlightedTileKind, hand, sceneEpoch]);

  // 3b. Sync custom VR Avatar Drip (Hat / Face / Shirt) from every seated player/bot into the 3D scene!
  useEffect(() => {
    const sys = chaosSystemRef.current;
    if (!sys) return;
    sys.applyAvatarStyle('top', room.seats[topSeat]?.avatarStyle);
    sys.applyAvatarStyle('left', room.seats[leftSeat]?.avatarStyle);
    sys.applyAvatarStyle('right', room.seats[rightSeat]?.avatarStyle);
  }, [room.seats, topSeat, leftSeat, rightSeat, sceneEpoch]);

  // 4. Unified Instant Local + Synced Remote VR Chaos Execution + Parry + Soundboard + Bot Retaliation!
  const handleParryAttempt = () => {
    const sys = chaosSystemRef.current;
    if (!sys || !chaosModeRef.current) return;
    const res = sys.parryIncomingProjectile(performance.now(), (counterSide, counterKind) => {
      playChaosImpactSound(counterKind, 3);
      soundEngine.playSkyLaunch(false);
      const counterSeat = seatBySideRef.current[counterSide];
      setChaosBanner({
        id: Date.now() + Math.random(),
        text: '⚡ PARRY COUNTER!!',
        sub: `Swatted straight back into ${room.seats[counterSeat]?.name ?? 'them'}!`,
        slappedMe: false,
        comboLabel: 'PARRY GOD ⚡',
      });
    });
    if (res.ok && res.fromSide) {
      soundEngine.playParryCrack();
      const nextRally = parryRally + 1;
      setParryRally(nextRally);
      if (!res.hasMoreIncoming) {
        setParryWindow(null);
      }
      const targetSeat = seatBySideRef.current[res.fromSide];
      onSendChaosRef.current?.('parry', targetSeat, undefined, { comboCount: nextRally });
    }
  };
  handleParryAttemptRef.current = handleParryAttempt;

  // Capture-phase Spacebar shortcut for clutch Mid-Air Parry (beats focused buttons & freeroam jump!)
  useEffect(() => {
    if (!parryWindow) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        e.stopPropagation();
        handleParryAttemptRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [parryWindow]);

  const executeChaosAnimation = (
    event: {
      id: number;
      fromName: string;
      fromSeat: SeatIndex | null;
      targetSeat: SeatIndex | null;
      kind: ChaosEventKind;
      tileKind: TileKind | null;
      stingerId?: string | null;
      comboCount?: number;
      rantText?: string | null;
      customStartPos?: THREE.Vector3 | null;
    },
    comboLabel: string | null = null,
  ) => {
    const sys = chaosSystemRef.current;
    const fromSide: RelSide =
      event.fromSeat !== null ? seatToRelSide(event.fromSeat) : 'bottom';
    const targetRel: RelSide | null =
      event.targetSeat !== null ? seatToRelSide(event.targetSeat) : null;
    const targetName =
      event.targetSeat !== null ? room.seats[event.targetSeat].name : 'the table';
    const comboCount = event.comboCount ?? 1;

    // 1. Soundboard stingers (synced across whole room!)
    if (event.kind === 'stinger') {
      const sid = (event.stingerId as 'airhorn' | 'trombone' | 'crickets' | 'gong') || 'airhorn';
      soundEngine.playStinger(sid);
      const stingerMeta = SOUNDBOARD_STINGERS.find((s) => s.id === sid);
      setChaosBanner({
        id: event.id,
        text: `${stingerMeta?.emoji ?? '📢'} ${stingerMeta?.label.toUpperCase() ?? 'AIRHORN'}!!`,
        sub: `${event.fromName} hit the soundboard!`,
        slappedMe: false,
      });
      return;
    }

    // 2. Table Slam & Hold-to-FLIP THE TABLE!
    if (event.kind === 'table_slam') {
      soundEngine.playTableSlam();
      sys?.triggerTableSlam();
      setChaosBanner({
        id: event.id,
        text: '💥 TABLE SLAM!!',
        sub: `${event.fromName} shook the whole parlor!`,
        slappedMe: false,
      });
      return;
    }

    if (event.kind === 'table_flip') {
      const doZeroG = !firstFlipDoneRef.current;
      firstFlipDoneRef.current = true;
      soundEngine.playTableFlipCrash();
      if (doZeroG) {
        window.setTimeout(() => soundEngine.playVhsRewind(), 1450);
      }
      sys?.triggerTableFlip(doZeroG);
      setChaosBanner({
        id: event.id,
        text: doZeroG ? '⏪ ZERO-G TABLE FLIP!! 掀桌!!' : '🤸‍♂️ FLIPPED THE TABLE!! 掀桌!!',
        sub: doZeroG
          ? `${event.fromName} broke gravity — VHS rewinding tiles back!`
          : `${event.fromName} lost their mind! (tiles reset cleanly)`,
        slappedMe: false,
      });
      return;
    }

    if (event.kind === 'chair_spin') {
      if (targetRel && targetRel !== 'bottom') {
        sys?.triggerChairSpin(targetRel);
      }
      setChaosBanner({
        id: event.id,
        text: '🪑 180° FENG SHUI CHAIR SPIN!!',
        sub: `${event.fromName} spun their chair around to reset their luck!`,
        slappedMe: false,
      });
      return;
    }

    if (event.kind === 'dice_roll') {
      if (diceRef.current) {
        diceRef.current.animDuration = 0.78;
        diceRef.current.animTime = 0.78;
        diceRef.current.bounceSoundFired = false;
      }
      soundEngine.playDiceRoll();
      return;
    }

    if (event.kind === 'light_switch') {
      soundEngine.playLightSwitch();
      setLocalBlackout((b) => !b);
      return;
    }

    if (event.kind === 'fan_crank') {
      setFanCranked((f) => !f);
      return;
    }

    if (event.kind === 'peek_caught') {
      soundEngine.playPoliceSiren();
      soundEngine.playSlap(1.25);
      if (fromSide === 'bottom') {
        sys?.triggerPovLaunch(1.1);
      } else {
        sys?.triggerSkyLaunch(fromSide, 1.0);
      }
      const penaltyLabel = room.rulesetId === 'riichi' ? '-1000 pts' : '-300 pts';
      setChaosBanner({
        id: event.id,
        text: '🚨 CHEATER CAUGHT PEEKING!!',
        sub: `${event.fromName} got slapped ${penaltyLabel} for spying on tiles!`,
        slappedMe: fromSide === 'bottom',
      });
      return;
    }

    // VR Parlor 4.0: Bleeped Cantonese/Singlish Megaphone Vulgarity Rant!
    if (event.kind === 'scold_rant') {
      soundEngine.playCensorScold();
      const rantLine =
        event.rantText ||
        SCOLD_RANTS[Math.floor(event.id) % SCOLD_RANTS.length]!.text;
      if (fromSide !== 'bottom') {
        sys?.triggerRant(fromSide, rantLine);
      } else if (targetRel && targetRel !== 'bottom') {
        sys?.triggerHit(targetRel, 1, 'slap');
      }
      setChaosBanner({
        id: event.id,
        text: rantLine,
        sub:
          targetRel && event.targetSeat !== null
            ? `${event.fromName} scolded ${targetName}!!`
            : `${event.fromName} is losing it at the table!!`,
        slappedMe: targetRel === 'bottom' && fromSide !== 'bottom',
      });
      return;
    }

    // VR Parlor 4.0: Pixelated 3D Mosaic Censor Hand!
    if (event.kind === 'rude_finger') {
      soundEngine.playCensorScold();
      if (fromSide !== 'bottom') {
        sys?.triggerRudeFinger(fromSide);
      }
      if (targetRel === 'bottom' && !isSpectator && fromSide !== 'bottom') {
        sys?.triggerPovRecoil(0.18);
        setPovSplat({ id: event.id, kind: 'rude_finger', wipeHits: 0 });
      }
      setChaosBanner({
        id: event.id,
        text: '🖕 [CENSORED BY HK BROADCASTING!!]',
        sub: `${event.fromName} flashed a pixelated hand at ${targetName}!`,
        slappedMe: targetRel === 'bottom' && fromSide !== 'bottom',
      });
      return;
    }

    // VR Parlor 4.0: Cartoon Chrome Parlor Revolver BANG!!
    if (event.kind === 'pop_gun') {
      soundEngine.playCartoonGunshot();
      if (fromSide === 'bottom') {
        sys?.triggerPovGunShot(targetRel ?? 'top');
      }
      if (targetRel === 'bottom' && !isSpectator && fromSide !== 'bottom') {
        sys?.triggerPovRecoil(0.42);
        setPovSplat({ id: event.id, kind: 'pop_gun', wipeHits: 0 });
        setChaosBanner({
          id: event.id,
          text: '💀 WASTED!! BANG!!',
          sub: `${event.fromName} pulled the parlor piece on you!`,
          slappedMe: true,
          comboLabel: comboLabel ?? (comboCount >= 2 ? getComboLabel(comboCount) : null),
        });
        return;
      }
      if (targetRel && targetRel !== 'bottom' && sys) {
        const originVec =
          fromSide === 'bottom'
            ? isFreeWalkingRef.current
              ? new THREE.Vector3(roamRef.current.x, roamRef.current.y + 2.5, roamRef.current.z)
              : new THREE.Vector3(0, 2.5, 6.2)
            : sys.getAvatarWorldPos(fromSide);
        sys.triggerGunBlast(targetRel, originVec);
        setChaosBanner({
          id: event.id,
          text: '🔫 BANG!! PARLOR SHOOTOUT!!',
          sub: `${event.fromName} blasted ${targetName} straight out of their chair!!`,
          slappedMe: false,
          comboLabel: comboLabel ?? (comboCount >= 2 ? getComboLabel(comboCount) : null),
        });
      }
      return;
    }

    // 3. Remote friend's Parry broadcast -> real PARRY TENNIS (re-parryable volley!)
    if (event.kind === 'parry') {
      soundEngine.playParryCrack();
      const rally = Math.max(1, event.comboCount ?? 1);
      if (targetRel && targetRel !== 'bottom' && sys) {
        sys.launchSlap(fromSide, targetRel, () => {
          soundEngine.playSkyLaunch(false);
          sys.triggerSkyLaunch(targetRel, 0.95);
        });
      } else if (targetRel === 'bottom' && !isSpectator && sys && fromSide !== 'bottom') {
        setParryWindow({ id: event.id, fromName: event.fromName, emoji: '⚡' });
        window.setTimeout(() => {
          setParryWindow((cur) => (cur?.id === event.id ? null : cur));
        }, 540);
        sys.launchSlap(fromSide, 'bottom', () => {
          setParryWindow(null);
          setParryRally(0);
          soundEngine.playSkyLaunch(false);
          sys.triggerPovLaunch(0.95);
        });
      }
      setChaosBanner({
        id: event.id,
        text: rally >= 2 ? `⚡ PARRY RALLY ×${rally}!!` : '⚡ SWATTED BACK!!',
        sub: `${event.fromName} parried ${targetName} in mid-air!`,
        slappedMe: targetRel === 'bottom',
      });
      return;
    }

    // 4. Mario Kart ? Mystery Items, Fall Guys Hot Potato Bomb, Parlor Roulette & Bluff Check!
    if (event.kind === 'rainbow_star') {
      soundEngine.playStarPower();
      if (fromSide === 'bottom') {
        starShieldUntilRef.current = Date.now() + 10_000;
        setStarShieldActive(true);
        if (starShieldTimerRef.current) window.clearTimeout(starShieldTimerRef.current);
        starShieldTimerRef.current = window.setTimeout(() => {
          setStarShieldActive(false);
        }, 10_000);
        sys?.triggerVictoryConfetti('bottom');
      } else {
        sys?.triggerStarShield(fromSide, 10);
      }
      setChaosBanner({
        id: event.id,
        text: '⭐ RAINBOW STAR SHIELD!!',
        sub: `${event.fromName} is invincible for 10 seconds!`,
        slappedMe: false,
      });
      return;
    }

    if (event.kind === 'lightning_shrink') {
      soundEngine.playLightningShrink();
      const victimSides = (['top', 'left', 'right'] as ChaosSide[]).filter((s) => s !== fromSide);
      sys?.triggerChibiShrink(victimSides, 9.0);
      if (fromSide !== 'bottom' && !isSpectator && Date.now() >= starShieldUntilRef.current) {
        onVoiceEffect?.('helium', 9000);
        sys?.triggerPovRecoil(0.28);
      }
      setChaosBanner({
        id: event.id,
        text: '⚡ LIGHTNING CHIBI-SHRINK!!',
        sub: `${event.fromName} zapped everyone into squeaky chibis!`,
        slappedMe: fromSide !== 'bottom',
      });
      return;
    }

    if (event.kind === 'golden_cat') {
      soundEngine.playCashCannon();
      soundEngine.playLuckyCatBell();
      parlorWorldRef.current?.triggerLuckyCat();
      sys?.triggerVictoryConfetti(fromSide);
      const bounty = room.rulesetId === 'riichi' ? '+400 pts' : '+40 pts';
      setChaosBanner({
        id: event.id,
        text: `🐱 GOLDEN LUCKY CAT (${bounty})!!`,
        sub: `${event.fromName} hit the Mario Kart coin jackpot!`,
        slappedMe: false,
      });
      return;
    }

    if (event.kind === 'hot_bomb_toss') {
      soundEngine.playYeet();
      if (targetRel && sys) {
        sys.launchProp('hot_bomb_toss', fromSide, targetRel, null, () => {
          soundEngine.playBombTick(0.65);
        });
      }
      setChaosBanner({
        id: event.id,
        text: '💣 HOT POTATO PASSED!!',
        sub: `${event.fromName} chucked the sizzling bomb to ${targetName}!`,
        slappedMe: targetRel === 'bottom',
      });
      return;
    }

    if (event.kind === 'hot_bomb_boom') {
      soundEngine.playBombExplosion();
      sys?.triggerBombExplosion(targetRel ?? 'top');
      setChaosBanner({
        id: event.id,
        text: '💥 HOT POTATO KABOOM!!',
        sub: `${targetName} held the bomb too long!! Survivors split the bounty!`,
        slappedMe: targetRel === 'bottom',
      });
      return;
    }

    if (event.kind === 'roulette_click') {
      soundEngine.playDryClick();
      soundEngine.playCylinderSpin();
      setChaosBanner({
        id: event.id,
        text: '🔫 *CLICK!* BLANK CHAMBER!!',
        sub: event.rantText || `${event.fromName} survived Parlor Roulette!`,
        slappedMe: false,
      });
      return;
    }

    if (event.kind === 'roulette_boom') {
      soundEngine.playBombExplosion();
      if (targetRel && targetRel !== 'bottom') {
        sys?.triggerGunBlast(targetRel, new THREE.Vector3(0, 3.0, 0));
      } else if (targetRel === 'bottom') {
        sys?.triggerPovLaunch(1.3);
        setPovSplat({ id: event.id, kind: 'pop_gun', wipeHits: 0 });
      }
      setChaosBanner({
        id: event.id,
        text: '💥 LIVE CHAMBER!! PARLOR ROULETTE!!',
        sub: event.rantText || `${targetName} caught the live shell!!`,
        slappedMe: targetRel === 'bottom',
      });
      return;
    }

    if (event.kind === 'bluff_call') {
      const isCaught = Boolean(event.rantText?.includes('CAUGHT'));
      soundEngine.playRankChange(isCaught ? 'up' : 'down', isCaught ? 1 : 4);
      if (targetRel && targetRel !== 'bottom' && sys) {
        const pos = sys.getAvatarWorldPos(targetRel);
        directorZoomRef.current = { timer: 0.85, targetX: pos.x, targetY: pos.y + 1.1, targetZ: pos.z };
        if (isCaught) sys.triggerHit(targetRel, 1, 'slap');
      }
      setChaosBanner({
        id: event.id,
        text: isCaught ? '🔍 TENPAI BLUFF CAUGHT!!' : '🤡 WRONG READ!!',
        sub: event.rantText || `${event.fromName} called out ${targetName}!`,
        slappedMe: targetRel === 'bottom' && isCaught,
      });
      return;
    }

    // Auto-parry any targeted incoming hit when viewer has Rainbow Star Shield active!
    if (
      targetRel === 'bottom' &&
      !isSpectator &&
      fromSide !== 'bottom' &&
      Date.now() < starShieldUntilRef.current
    ) {
      soundEngine.playParryCrack();
      if (sys) {
        sys.launchProp('blue_shell', 'bottom', fromSide, null, () => {
          soundEngine.playBonk(1.2);
        });
      }
      setChaosBanner({
        id: event.id,
        text: '⭐ STAR SHIELD AUTO-PARRIED!!',
        sub: `Bounced ${event.fromName}'s attack straight back!`,
        slappedMe: false,
      });
      return;
    }

    const funnyLines: Record<
      Exclude<
        ChaosEventKind,
        | 'table_slam'
        | 'table_flip'
        | 'parry'
        | 'stinger'
        | 'chair_spin'
        | 'peek_caught'
        | 'dice_roll'
        | 'light_switch'
        | 'fan_crank'
        | 'pop_gun'
        | 'scold_rant'
        | 'rude_finger'
        | 'lightning_shrink'
        | 'rainbow_star'
        | 'golden_cat'
        | 'hot_bomb_toss'
        | 'hot_bomb_boom'
        | 'roulette_click'
        | 'roulette_boom'
        | 'bluff_call'
      >,
      string[]
    > = {
      slap: ['Backhanded across the table', 'Parlor reprimand', 'Hands off the wall'],
      throw_out_window: ['Defenestrated from the 48th floor', 'Straight through the Kowloon glass', 'Express checkout via window'],
      chair_throw: ['Folding stool incoming', 'Backroom furniture flying', 'Watch the teak'],
      bottle_smash: ['Glass bottle shattered', 'Backroom tavern brawl', 'Kowloon glassware down'],
      slipper: ['Flying house slipper', 'Direct slipper strike', 'Backroom footwear'],
      pie: ['Custard tart to the face', 'Bakery special delivery', 'Creamed at the table'],
      tomato: ['Market tomato splash', 'Wet-market produce', 'Booed off the felt'],
      coffee: ['Scalding Yuan Yang splash', 'Hot kopi across the table', 'Wake up at the wall'],
      duck: ['Rubber duck headshot', 'Squeaky parlor bonk'],
      ricochet_duck: ['Ricochet frame-job', 'Banked off the neighbor'],
      boba: ['Pearl milk tea splash', 'Extra tapioca pearls'],
      plunger: ['Suction cup on the brow', 'Backroom plumbing strike'],
      cash: ['House bankroll shower', 'Settled in banknotes', 'Kowloon high roller'],
      chicken: ['Rubber chicken strike', 'Parlor barnyard call'],
      firecracker: ['Kowloon firecrackers lit', 'Smoke across the felt'],
      incense: ['Temple incense hex', 'Bad-luck joss smoke'],
      tile_bonk: ['Tile tossed across the baize', 'Direct tile strike', 'Keep your discards down'],
      blue_shell: ['Debt Collector Envelope · Leader Taxed', 'Table leader audited', 'Kowloon Debt Collector'],
      banana_slip: ['Spilled Milk Tea · Chair Spinout', 'Slick floor at the table'],
      blooper_ink: ['Hot Chili Oil Splash · Screen Blotted', 'Chili oil across the lens'],
    };

    const triggerMeHitOverlay = () => {
      setParryWindow(null);
      setParryRally(0);
      playChaosImpactSound(event.kind, comboCount);
      if (event.kind === 'duck' || event.kind === 'chicken' || event.kind === 'ricochet_duck') {
        onVoiceEffect?.('helium', 8000);
      }
      if (event.kind === 'blue_shell') {
        sys?.triggerPovLaunch(1.35);
      } else if (event.kind === 'banana_slip') {
        sys?.triggerPovLaunch(0.72);
      } else {
        sys?.triggerPovRecoil(0.26);
      }
      setPovSplat({ id: event.id, kind: event.kind, wipeHits: 0 });
    };

    if (targetRel === 'bottom' && !isSpectator) {
      // Someone (friend or angry bot!) slapped or threw a prop straight at YOUR face!
      if (sys && fromSide !== 'bottom') {
        soundEngine.playYeet();
        const emoji = WEAPON_EMOJI[event.kind as ArmedChaosWeapon] ?? '🀄';
        setParryWindow({ id: event.id, fromName: event.fromName, emoji });
        window.setTimeout(() => {
          setParryWindow((cur) => (cur?.id === event.id ? null : cur));
        }, 580);

        if (event.kind === 'slap') {
          sys.launchSlap(fromSide, 'bottom', triggerMeHitOverlay);
        } else {
          sys.launchProp(
            event.kind as VrChaosPropKind,
            fromSide,
            'bottom',
            event.tileKind,
            triggerMeHitOverlay,
          );
        }
      } else {
        triggerMeHitOverlay();
      }
      const meHitLabel =
        event.kind === 'slap'
          ? 'Backhanded across the baize'
          : event.kind === 'slipper'
            ? 'Flying slipper hit'
            : event.kind === 'pie'
              ? 'Custard tart to the face'
              : event.kind === 'tomato'
                ? 'Market tomato splash'
                : event.kind === 'coffee'
                  ? 'Hot kopi splash'
                  : event.kind === 'duck' || event.kind === 'ricochet_duck'
                    ? 'Helium duck strike'
                    : event.kind === 'boba'
                      ? 'Milk tea splash'
                      : event.kind === 'plunger'
                        ? 'Suction plunger hit'
                        : event.kind === 'cash'
                          ? 'Showered in parlor bills'
                          : event.kind === 'chicken'
                            ? 'Helium chicken strike'
                            : event.kind === 'firecracker'
                              ? 'Firecracker smoke screen'
                              : event.kind === 'incense'
                                ? 'Temple incense hex'
                                : event.kind === 'chair_throw'
                                  ? 'Folding stool impact'
                                  : event.kind === 'bottle_smash'
                                    ? 'Glass bottle shatter'
                                    : event.kind === 'blue_shell'
                                      ? 'Debt Collector Envelope · Leader Audited'
                                      : event.kind === 'banana_slip'
                                        ? 'Spilled Milk Tea · Chair Spinout'
                                        : event.kind === 'blooper_ink'
                                          ? 'Hot Chili Oil Splash · Wipe the glass'
                                          : 'Struck by a loose tile';
      setChaosBanner({
        id: event.id,
        text: meHitLabel,
        sub: `${event.fromName} caught you off guard.`,
        slappedMe: true,
      });
      return;
    }

    if (targetRel && targetRel !== 'bottom' && sys) {
      soundEngine.playYeet();
      const pool = funnyLines[event.kind as keyof typeof funnyLines];
      if (event.kind === 'ricochet_duck') {
        const others = (['top', 'left', 'right'] as ChaosSide[]).filter((s) => s !== targetRel);
        const framedVictim = others[Math.floor(event.id) % others.length]!;
        sys.launchProp('ricochet_duck', fromSide, targetRel, null, () => {
          soundEngine.playDuckSqueak();
          sys.launchProp('duck', targetRel, framedVictim, null, () => {
            soundEngine.playDuckSqueak();
          });
        });
        setChaosBanner({
          id: event.id,
          text: 'Frame-Job Ricochet',
          sub: `${event.fromName} banked a throw off ${targetName} into ${room.seats[seatBySideRef.current[framedVictim]].name}.`,
          slappedMe: false,
        });
        return;
      }
      const line = pool[Math.floor(event.id) % pool.length]!;
      const resolvedCombo = comboLabel ?? (comboCount >= 2 ? getComboLabel(comboCount) : null);
      const customOrigin =
        event.customStartPos ??
        (fromSide === 'bottom' && isFreeWalkingRef.current
          ? new THREE.Vector3(roamRef.current.x, roamRef.current.y + 2.4, roamRef.current.z)
          : null);
      if (event.kind === 'throw_out_window') {
        soundEngine.playYeet();
        sys.triggerWindowYeet(targetRel, (wx, wy, wz) => {
          parlorWorldRef.current?.shatterWindowAt(wx, wy, wz);
          soundEngine.playWindowShatterYeet();
        });
        setChaosBanner({
          id: event.id,
          text: '🪟 DEFENESTRATED!!',
          sub: `${event.fromName} threw ${targetName} straight through the 48th-floor window!!`,
          slappedMe: false,
          comboLabel: resolvedCombo,
        });
      } else if (event.kind === 'slap') {
        sys.launchSlap(
          fromSide,
          targetRel,
          () => playChaosImpactSound('slap', comboCount),
          customOrigin,
        );
        setChaosBanner({
          id: event.id,
          text: line,
          sub: `${event.fromName} slapped ${targetName}`,
          slappedMe: false,
          comboLabel: resolvedCombo,
        });
      } else {
        const deterministicIgnite = event.kind === 'incense' && Math.floor(event.id) % 2 === 0;
        sys.launchProp(
          event.kind as VrChaosPropKind,
          fromSide,
          targetRel,
          event.tileKind,
          () => {
            playChaosImpactSound(event.kind, comboCount);
            if (deterministicIgnite) sys.triggerHatFire(targetRel);
            if (event.kind === 'blue_shell') sys.triggerSkyLaunch(targetRel, 1.45);
            if (event.kind === 'banana_slip') sys.triggerChairSpin(targetRel);
          },
          customOrigin,
        );
        const verb =
          event.kind === 'pie'
            ? 'pied'
            : event.kind === 'tomato'
              ? 'splatted'
              : event.kind === 'coffee'
                ? 'coffee-splashed'
                : event.kind === 'slipper'
                  ? 'chancla’d'
                  : event.kind === 'plunger'
                    ? 'plungered'
                    : event.kind === 'cash'
                      ? 'made it rain on'
                      : event.kind === 'chicken'
                        ? 'rubber-chickened'
                        : event.kind === 'chair_throw'
                          ? 'folding-chaired'
                          : event.kind === 'bottle_smash'
                            ? 'bottle-smashed'
                            : 'nailed';
        setChaosBanner({
          id: event.id,
          text: line,
          sub: `${event.fromName} ${verb} ${targetName}`,
          slappedMe: false,
          comboLabel: resolvedCombo,
        });
      }
    }
  };

  const getChaosCooldownLeftSec = (kind: ChaosEventKind): number => {
    const now = Date.now();
    const until = chaosCooldownUntilRef.current.get(kind) ?? 0;
    if (now < until) return Math.ceil((until - now) / 1000);
    const recent = chaosBurstTimestampsRef.current.filter((ts) => now - ts < 12_000);
    if (recent.length >= 3) {
      const oldest = recent[0]!;
      return Math.max(1, Math.ceil((oldest + 12_000 - now) / 1000));
    }
    return 0;
  };

  useEffect(() => {
    if (!chaosMode) return undefined;
    if (isMobileViewport && !mobileDockOpen) return undefined;
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const now = Date.now();
      let anyActive = false;
      for (const until of chaosCooldownUntilRef.current.values()) {
        if (until > now) {
          anyActive = true;
          break;
        }
      }
      if (!anyActive) {
        anyActive = chaosBurstTimestampsRef.current.some((ts) => now - ts < 12_000);
      }
      if (anyActive) {
        setCooldownTick((v) => v + 1);
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [chaosMode, isMobileViewport, mobileDockOpen]);

  useEffect(() => {
    if (!cooldownNotice) return undefined;
    const id = window.setTimeout(() => setCooldownNotice(null), 1600);
    return () => window.clearTimeout(id);
  }, [cooldownNotice]);

  const triggerLocalChaos = (
    kind: ChaosEventKind,
    targetSeat: SeatIndex | null,
    tileKind: TileKind | null = null,
    extra?: {
      stingerId?: string;
      customStartPos?: THREE.Vector3 | null;
      rantText?: string;
    },
  ) => {
    // Client-side anti-spam cooldown (matches server-side limits so buttons give immediate clear feedback!)
    const exempt =
      kind === 'parry' ||
      kind === 'peek_caught' ||
      kind === 'hot_bomb_toss' ||
      kind === 'hot_bomb_boom' ||
      kind === 'roulette_click' ||
      kind === 'roulette_boom' ||
      kind === 'bluff_call' ||
      kind === 'dice_roll';
    if (!exempt) {
      const now = Date.now();
      const cooldownByKind: Partial<Record<ChaosEventKind, number>> = {
        table_flip: 20_000,
        blue_shell: 14_000,
        lightning_shrink: 14_000,
        blooper_ink: 14_000,
        rainbow_star: 14_000,
        golden_cat: 14_000,
        table_slam: 12_000,
        light_switch: 12_000,
        fan_crank: 12_000,
        throw_out_window: 10_000,
        chair_throw: 10_000,
        bottle_smash: 10_000,
        banana_slip: 10_000,
        firecracker: 10_000,
      };
      const perPropMs = cooldownByKind[kind] ?? 6_000;
      const lockedUntil = chaosCooldownUntilRef.current.get(kind) ?? 0;
      if (now < lockedUntil) {
        const sec = Math.ceil((lockedUntil - now) / 1000);
        setCooldownNotice(`Cooldown · Wait ${sec}s`);
        return;
      }
      const recent = chaosBurstTimestampsRef.current.filter((ts) => now - ts < 12_000);
      if (recent.length >= 3) {
        const sec = Math.max(1, Math.ceil((recent[0]! + 12_000 - now) / 1000));
        setCooldownNotice(`Slow down · Prop cooldown (${sec}s)`);
        return;
      }
      recent.push(now);
      chaosBurstTimestampsRef.current = recent;
      chaosCooldownUntilRef.current.set(kind, now + perPropMs);
      setCooldownTick((v) => v + 1);
    }

    let comboLabel: string | null = null;
    let comboCount = 1;
    if (
      targetSeat !== null &&
      kind !== 'table_slam' &&
      kind !== 'table_flip' &&
      kind !== 'stinger' &&
      kind !== 'parry' &&
      kind !== 'scold_rant'
    ) {
      const now = Date.now();
      if (now - comboRef.current.lastAt <= 3200) {
        comboRef.current.count += 1;
      } else {
        comboRef.current.count = 1;
      }
      comboRef.current.lastAt = now;
      comboCount = comboRef.current.count;
      if (comboCount >= 2) {
        comboLabel = getComboLabel(comboCount);
      }
    }

    // 1. Play INSTANTLY locally (0ms lag — works even if WS is reconnecting or in Solo!)
    executeChaosAnimation(
      {
        id: Date.now() + Math.random(),
        fromName: room.viewerName || 'You',
        fromSeat: room.viewerSeat,
        targetSeat,
        kind,
        tileKind,
        stingerId: extra?.stingerId,
        comboCount,
        rantText: extra?.rantText ?? null,
        customStartPos: extra?.customStartPos ?? null,
      },
      comboLabel,
    );

    // 2. Broadcast over WebSocket so all friends at the table see it live!
    const originPos: [number, number, number] | undefined = extra?.customStartPos
      ? [
          Number(extra.customStartPos.x.toFixed(2)),
          Number(extra.customStartPos.y.toFixed(2)),
          Number(extra.customStartPos.z.toFixed(2)),
        ]
      : undefined;
    onSendChaosRef.current?.(kind, targetSeat, tileKind ?? undefined, {
      stingerId: extra?.stingerId,
      comboCount,
      rantText: extra?.rantText,
      originPos,
    });

    // 3. Funny Bot Retaliation! Bully a Bot and they shoot back, scold you, or chuck chairs & slippers!
    const retalChance = comboCount >= 3 || kind === 'pop_gun' ? 0.78 : 0.54;
    if (
      targetSeat !== null &&
      !isSpectator &&
      kind !== 'table_slam' &&
      kind !== 'table_flip' &&
      kind !== 'stinger' &&
      kind !== 'parry' &&
      kind !== 'rainbow_star' &&
      kind !== 'golden_cat' &&
      kind !== 'hot_bomb_toss' &&
      kind !== 'hot_bomb_boom' &&
      kind !== 'roulette_click' &&
      kind !== 'roulette_boom' &&
      kind !== 'bluff_call' &&
      room.seats[targetSeat].kind === 'bot' &&
      Math.random() < retalChance
    ) {
      const botName = room.seats[targetSeat].name;
      const retalKinds: ChaosEventKind[] =
        kind === 'pop_gun'
          ? ['pop_gun', 'scold_rant', 'chair_throw', 'bottle_smash', 'slipper']
          : kind === 'scold_rant'
            ? ['scold_rant', 'rude_finger', 'slipper', 'pie', 'tomato']
            : [
                'slap',
                'slipper',
                'pie',
                'tomato',
                'coffee',
                'duck',
                'boba',
                'plunger',
                'cash',
                'chicken',
                'chair_throw',
                'bottle_smash',
                'scold_rant',
              ];
      const retalKind = retalKinds[Math.floor(Math.random() * retalKinds.length)]!;
      const botRant =
        retalKind === 'scold_rant'
          ? SCOLD_RANTS[Math.floor(Math.random() * SCOLD_RANTS.length)]!.text
          : null;
      if (botRetaliateTimerRef.current) {
        window.clearTimeout(botRetaliateTimerRef.current);
      }
      botRetaliateTimerRef.current = window.setTimeout(() => {
        if (!chaosModeRef.current) return;
        executeChaosAnimation({
          id: Date.now() + Math.random(),
          fromName: `${botName} (revenge!)`,
          fromSeat: targetSeat,
          targetSeat: bottomSeat,
          kind: retalKind,
          tileKind: null,
          rantText: botRant,
        });
      }, 980);
    }
  };
  triggerLocalChaosRef.current = triggerLocalChaos;
  if (externalChaosActionRef) {
    externalChaosActionRef.current = (kind, targetSeat) => {
      triggerLocalChaosRef.current(kind, targetSeat, null);
    };
  }

  // Hold-to-FLIP THE TABLE (quick tap = Slam, hold 650ms = Full Table Flip!)
  const clearFlipTimers = () => {
    if (flipHoldTimerRef.current) {
      window.clearTimeout(flipHoldTimerRef.current);
      flipHoldTimerRef.current = null;
    }
    if (flipHoldIntervalRef.current) {
      window.clearInterval(flipHoldIntervalRef.current);
      flipHoldIntervalRef.current = null;
    }
    setFlipHoldProgress(0);
  };

  const handleSlamPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    pointerDownOnFlipRef.current = true;
    clearFlipTimers();
    flipTriggeredRef.current = false;
    const started = Date.now();
    flipHoldIntervalRef.current = window.setInterval(() => {
      setFlipHoldProgress(Math.min(100, ((Date.now() - started) / 650) * 100));
    }, 35);
    flipHoldTimerRef.current = window.setTimeout(() => {
      flipTriggeredRef.current = true;
      pointerDownOnFlipRef.current = false;
      clearFlipTimers();
      triggerLocalChaos('table_flip', null, null);
    }, 650);
  };

  const handleSlamPointerUp = () => {
    if (!pointerDownOnFlipRef.current) return;
    pointerDownOnFlipRef.current = false;
    const wasFlipped = flipTriggeredRef.current;
    clearFlipTimers();
    if (!wasFlipped) {
      triggerLocalChaos('table_slam', null, null);
    }
  };

  const cancelSlamHold = () => {
    pointerDownOnFlipRef.current = false;
    clearFlipTimers();
  };

  // True "Stand Up" Freeroam + Peek-Cheating (sneak behind opponent's chair -> caught slap -300 pts!)
  const handleSelectFreeroamSpot = (spot: FreeroamSpot) => {
    if (peekTimerRef.current) {
      window.clearTimeout(peekTimerRef.current);
      peekTimerRef.current = null;
    }
    setFreeroamSpot(spot);
    soundEngine.playSelect();
    if (spot === 'seat') {
      onSendPresenceRef.current?.({ activity: 'idle' });
    } else {
      onSendPresenceRef.current?.({
        activity: 'peeking',
        detail: spot === 'switch' ? 'At light switch' : 'Peeking around!',
      });
    }
    if (spot === 'switch') {
      soundEngine.playLightSwitch();
      setLocalBlackout((b) => !b);
      onSendChaos?.('light_switch', null);
      return;
    }
    if (spot === 'peek_left' || spot === 'peek_top' || spot === 'peek_right') {
      const targetSide: ChaosSide =
        spot === 'peek_left' ? 'left' : spot === 'peek_top' ? 'top' : 'right';
      const targetSeat = seatBySideRef.current[targetSide];
      setChaosBanner({
        id: Date.now() + Math.random(),
        text: '👀 SNEAKING BEHIND THEIR CHAIR…',
        sub: `Trying to peek at ${room.seats[targetSeat].name}'s tiles!`,
        slappedMe: false,
      });
      if (!isSpectator) {
        peekTimerRef.current = window.setTimeout(() => {
          peekTimerRef.current = null;
          setFreeroamSpot('seat');
          onSendPresenceRef.current?.({ activity: 'idle' });
          onSendChaos?.('peek_caught', targetSeat);
          executeChaosAnimation({
            id: Date.now() + Math.random(),
            fromName: room.viewerName,
            fromSeat: room.viewerSeat,
            targetSeat,
            kind: 'peek_caught',
            tileKind: null,
          });
        }, 1500);
      }
    }
  };

  // VR Parlor 4.0: Toggle True 360° WASD + Space Jump + Drag-Look Parlor Freeroam!
  const toggleFreeWalk = (force?: boolean) => {
    soundEngine.playSelect();
    setFreeroamSpot('seat');
    setIsFreeWalking((prev) => {
      const next = typeof force === 'boolean' ? force : !prev;
      if (next) {
        roamRef.current = { x: 0, y: 0.22, z: 10.6, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: -0.14, crouchBlend: 0, lastStompAt: 0, onRoof: false, freefalling: false, coyoteTimer: 0, jumpBuffer: 0, landDip: 0, landDipVel: 0, strafeRoll: 0, climbingDir: 0 };
        onSendPresenceRef.current?.({
          activity: 'roaming',
          detail: 'Walking around room!',
          roamX: 0,
          roamY: 0.22,
          roamZ: 10.6,
          roamRotY: 0,
          emote: activeEmoteRef.current,
        });
      } else {
        keysHeldRef.current.clear();
        setRoamPrompt(null);
        onSendPresenceRef.current?.({
          activity: activeEmoteRef.current ? 'emoting' : 'idle',
          emote: activeEmoteRef.current,
        });
      }
      return next;
    });
  };

  const handleRoamInteract = () => {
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
    } else if (p.kind === 'switch') {
      triggerLocalChaosRef.current('light_switch', null, null);
    } else if (p.kind === 'table') {
      triggerLocalChaosRef.current('table_flip', null, null);
    } else if (p.kind === 'window') {
      setFanCranked((v) => !v);
      chaosSystemRef.current?.triggerVictoryConfetti('bottom');
    } else if (p.kind === 'left' || p.kind === 'top' || p.kind === 'right') {
      const targetSeat = seatBySideRef.current[p.kind];
      triggerLocalChaosRef.current('slap', targetSeat, null);
      chaosSystemRef.current?.triggerRant(p.kind, 'OI DON\'T PEEK MY TILES!!');
    }
  };
  const handleRoamInteractRef = useRef(handleRoamInteract);
  handleRoamInteractRef.current = handleRoamInteract;

  const handleToggleEmote = (emote: VrEmoteKind) => {
    soundEngine.playSelect();
    setActiveEmote((prev) => {
      const next = prev === emote ? null : emote;
      if (next === 'rude_finger') {
        soundEngine.playCensorScold();
        triggerLocalChaos('rude_finger', seatBySideRef.current[chaosTargetSide], null);
      }
      onSendPresenceRef.current?.({
        activity: isFreeWalkingRef.current ? 'roaming' : next ? 'emoting' : 'idle',
        detail: next ? `${VR_EMOTES.find((e) => e.id === next)?.emoji ?? '✨'} Emoting!` : null,
        roamX: isFreeWalkingRef.current ? roamRef.current.x : undefined,
        roamY: isFreeWalkingRef.current ? roamRef.current.y : undefined,
        roamZ: isFreeWalkingRef.current ? roamRef.current.z : undefined,
        roamRotY: isFreeWalkingRef.current ? roamRef.current.yaw : undefined,
        emote: next,
      });
      return next;
    });
  };

  const handleFireScold = (rantText?: string) => {
    const picked =
      rantText ?? SCOLD_RANTS[Math.floor(Math.random() * SCOLD_RANTS.length)]!.text;
    triggerLocalChaos('scold_rant', seatBySideRef.current[chaosTargetSide], null, {
      rantText: picked,
    });
  };

  // Built-in 9:16 TikTok / Reels "Clip 15s" Video Recorder (loaded lazily on demand!)
  const handleToggleClipRecord = () => {
    if (clipRecording && clipRecorderRef.current) {
      clipRecorderRef.current.stop();
      clipRecorderRef.current = null;
      return;
    }
    const canvas = rendererRef.current?.domElement;
    if (!canvas) return;
    setClipSeconds(0);
    setClipRecording(true);
    void import('../../lib/clipRecorder')
      .then(({ startVerticalClipRecording }) => {
        if (rendererRef.current?.domElement !== canvas) {
          setClipRecording(false);
          return;
        }
        const rec = startVerticalClipRecording(canvas, {
          roomCode: room.roomCode,
          rulesetName: room.rulesetShortName,
          maxSeconds: 15,
          onTick: (sec) => setClipSeconds(sec),
          onComplete: (status, message) => {
            setClipRecording(false);
            clipRecorderRef.current = null;
            if (status === 'downloaded') {
              setClipToast('🎬 Saved 9:16 TikTok clip (.webm)!');
            } else {
              setClipToast(message ?? 'Could not record clip.');
            }
            window.setTimeout(() => setClipToast(null), 3500);
          },
        });
        clipRecorderRef.current = rec;
      })
      .catch(() => {
        setClipRecording(false);
        setClipToast('Could not load clip recorder.');
        window.setTimeout(() => setClipToast(null), 3500);
      });
  };

  useEffect(() => {
    return () => {
      clearFlipTimers();
      if (botRetaliateTimerRef.current) {
        window.clearTimeout(botRetaliateTimerRef.current);
      }
      if (peekTimerRef.current) {
        window.clearTimeout(peekTimerRef.current);
      }
      if (starShieldTimerRef.current) {
        window.clearTimeout(starShieldTimerRef.current);
      }
      if (clipRecorderRef.current) {
        clipRecorderRef.current.stop();
      }
    };
  }, []);

  // Process ALL remote friends' incoming chaos events via queue (skip stale events > 5s old!)
  useEffect(() => {
    if (!chaosEvents || chaosEvents.length === 0) return;
    const now = Date.now();
    for (const ev of chaosEvents) {
      if (processedChaosIdsRef.current.has(ev.id)) continue;
      processedChaosIdsRef.current.add(ev.id);
      if (processedChaosIdsRef.current.size > 120) {
        const first = processedChaosIdsRef.current.values().next().value;
        if (first !== undefined) processedChaosIdsRef.current.delete(first);
      }
      const isServerAuthoritative =
        ev.kind === 'hot_bomb_toss' ||
        ev.kind === 'hot_bomb_boom' ||
        ev.kind === 'roulette_click' ||
        ev.kind === 'roulette_boom' ||
        ev.kind === 'bluff_call';
      if (ev.fromGuestId === room.viewerGuestId && !isServerAuthoritative) continue;
      if (now - ev.timestamp > 5000) continue;

      if (!chaosMode) {
        if (
          !calmPropsRef.current &&
          ev.targetSeat === bottomSeat &&
          !isSpectator &&
          ev.kind !== 'stinger' &&
          ev.kind !== 'dice_roll'
        ) {
          const emoji = WEAPON_EMOJI[ev.kind as ArmedChaosWeapon] ?? '💥';
          setNonVrBaitToast({
            id: ev.id,
            text: `${emoji} ${ev.fromName} just attacked you in VR Fun!`,
          });
        }
        continue;
      }

      // If player enabled Calm Props in VR mode, ignore non-essential spam props while keeping crisp VR visuals!
      if (calmPropsRef.current && !isServerAuthoritative && ev.kind !== 'dice_roll') {
        continue;
      }

      executeChaosAnimation({
        id: ev.id,
        fromName: ev.fromName,
        fromSeat: ev.fromSeat,
        targetSeat: ev.targetSeat,
        kind: ev.kind,
        tileKind: ev.tileKind,
        stingerId: ev.stingerId,
        comboCount: ev.comboCount,
        rantText: ev.rantText ?? null,
      });
    }
  }, [chaosMode, chaosEvents, room.viewerGuestId, bottomSeat, rightSeat, topSeat, leftSeat, room.seats, isSpectator]);

  const lastExternalFlipRef = useRef<number>(externalFlipNonce);
  useEffect(() => {
    if (externalFlipNonce > lastExternalFlipRef.current) {
      lastExternalFlipRef.current = externalFlipNonce;
      if (chaosModeRef.current) {
        triggerLocalChaosRef.current('table_flip', null, null);
      }
    }
  }, [externalFlipNonce]);

  useEffect(() => {
    if (!nonVrBaitToast) return;
    const t = window.setTimeout(() => setNonVrBaitToast(null), 4800);
    return () => window.clearTimeout(t);
  }, [nonVrBaitToast]);

  useEffect(() => {
    if (!chaosBanner) return;
    const t = window.setTimeout(() => setChaosBanner(null), 1950);
    return () => window.clearTimeout(t);
  }, [chaosBanner]);

  useEffect(() => {
    if (!povSplat) return;
    // Keyed ONLY on povSplat.id so tapping never resets the 2150ms auto-clear timer!
    const t = window.setTimeout(() => setPovSplat(null), 2150);
    return () => window.clearTimeout(t);
  }, [povSplat?.id]);

  const recentThrows = useMemo(() => {
    const ld = hand?.lastDiscard;
    if (!hand || !ld) return [];
    return ([0, 1, 2, 3] as SeatIndex[])
      .flatMap((s) =>
        hand.players[s].discards
          .filter((d) => d.claimedBy === null)
          .map((d) => ({ tile: d.tile, turn: d.turnNumber })),
      )
      .sort((a, b) => b.turn - a.turn)
      .filter((item) => item.tile.id !== ld.tile.id)
      .slice(0, 3);
  }, [hand]);

  if (webglError) {
    return (
      <div className="mj-3d-shell">
        <div className="mj-webgl-fallback" role="status">
          {onFallbackToClub ? 'Switching to 2D…' : '3D is unavailable in this browser.'}
        </div>
        {bottomHud && <div className="mj-fullroom-bottom-stack">{bottomHud}</div>}
      </div>
    );
  }

  if (!hand) return null;

  const renderFloatingBadge = (seatIdx: SeatIndex, side: RelSide) => {
    const p = room.seats[seatIdx];
    const pHand = hand.players[seatIdx];
    const wind = WIND_LABELS[SEAT_WINDS[seatIdx]];
    const isActive = hand.phase === 'discard' && hand.activeSeat === seatIdx;
    const isDealer = hand.dealerSeat === seatIdx;
    const isMe = seatIdx === room.viewerSeat;
    const voicePeer = p.guestId
      ? room.voiceParticipants.find((v) => v.guestId === p.guestId)
      : undefined;
    const isSpeaking = Boolean(p.guestId && speakingGuestIds?.has(p.guestId));
    const reactionKey = p.guestId ?? (p.personaId ? `bot:${p.personaId}` : null);
    const reaction = reactionKey ? seatReactions?.[reactionKey] : undefined;
    const livePresence = p.guestId ? seatPresences?.[p.guestId] : undefined;
    const videoStream = p.guestId ? videoStreamsByGuestId?.[p.guestId] : undefined;

    const isSlappableOpp = chaosMode && side !== 'bottom';
    const isChaosSelectedTarget = isSlappableOpp && chaosTargetSide === side;
    const isGrabAimed = Boolean(grabbingProp && grabAimSide === side);

    // Live transient presence (only meaningful active states — zero noisy "Thinking..." / "Checking discard..." spam!)
    let activityPill: { text: string; tone: string } | null = null;
    if (livePresence && livePresence.activity !== 'idle' && livePresence.activity !== 'picking_tile') {
      if (livePresence.activity === 'grabbing_prop') {
        activityPill = { text: livePresence.detail || 'Holding prop', tone: 'chaos' };
      } else if (livePresence.activity === 'drawing') {
        activityPill = { text: 'At Chalkboard', tone: 'draw' };
      } else if (livePresence.activity === 'typing') {
        activityPill = { text: 'Writing…', tone: 'chat' };
      } else if (livePresence.activity === 'peeking') {
        activityPill = { text: 'Peeking', tone: 'chaos' };
      } else if (livePresence.activity === 'roaming') {
        activityPill = { text: 'Walking room', tone: 'chaos' };
      } else if (livePresence.activity === 'ranting') {
        activityPill = { text: 'Scolding', tone: 'chaos' };
      } else if (livePresence.activity === 'emoting') {
        activityPill = { text: 'Emoting', tone: 'chaos' };
      }
    } else if (isMe) {
      if (grabbingProp) {
        activityPill = { text: `Holding ${grabbingProp.label}`, tone: 'chaos' };
      } else if (whiteboardOpen) {
        activityPill = { text: 'At Chalkboard', tone: 'draw' };
      } else if (isFreeWalking || freeroamSpot !== 'seat') {
        activityPill = { text: 'Roaming Parlor', tone: 'chaos' };
      }
    } else if (p.seatWallet?.rivalWhisper) {
      activityPill = { text: p.seatWallet.rivalWhisper, tone: 'idle' };
    }

    return (
      <div
        className={[
          'mj-3d-badge',
          `mj-3d-badge--${side}`,
          isActive ? 'is-active' : '',
          isSpeaking ? 'is-speaking' : '',
          isMe ? 'is-viewer' : '',
          isSlappableOpp ? 'is-chaos-slappable' : '',
          isChaosSelectedTarget ? 'is-chaos-target' : '',
          isGrabAimed ? 'is-grab-aimed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-seat={seatIdx}
        role={isSlappableOpp ? 'button' : undefined}
        tabIndex={isSlappableOpp ? 0 : undefined}
        title={
          isSlappableOpp
            ? `Tap to hit ${p.name} with ${WEAPON_EMOJI[armedWeapon]} ${WEAPON_LABEL[armedWeapon]}!`
            : undefined
        }
        onClick={
          isSlappableOpp
            ? () => {
                setChaosTargetSide(side);
                if (
                  room.activeRaid?.kind === 'hot_bomb' &&
                  room.viewerSeat !== null &&
                  room.activeRaid.bombHolderSeat === room.viewerSeat &&
                  onPassRaidBomb
                ) {
                  soundEngine.playYeet();
                  onPassRaidBomb(seatIdx);
                  return;
                }
                triggerLocalChaos(armedWeapon, seatIdx, null);
              }
            : undefined
        }
        onKeyDown={
          isSlappableOpp
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  setChaosTargetSide(side);
                  if (
                    room.activeRaid?.kind === 'hot_bomb' &&
                    room.viewerSeat !== null &&
                    room.activeRaid.bombHolderSeat === room.viewerSeat &&
                    onPassRaidBomb
                  ) {
                    soundEngine.playYeet();
                    onPassRaidBomb(seatIdx);
                    return;
                  }
                  triggerLocalChaos(armedWeapon, seatIdx, null);
                }
              }
            : undefined
        }
      >
        {videoStream && (
          <AvatarVideoBubble
            stream={videoStream}
            name={p.name}
            isSelf={isMe}
            isSpeaking={isSpeaking}
            isMuted={Boolean(voicePeer?.muted)}
            position={side}
          />
        )}
        {reaction && (
          <div key={reaction.id} className="mj-reaction-bubble" aria-live="polite">
            <span>{reaction.emoji}</span>
            {reaction.label && <strong>{reaction.label}</strong>}
          </div>
        )}
        <span className={`mj-wind-medallion ${isActive ? 'is-lit' : ''}`}>
          {wind.zh}
        </span>
        <div className="mj-3d-badge__info">
          <div className="mj-3d-badge__top">
            {p.seatWallet && <KowloonSealBadge tierId={p.seatWallet.tierId} size={16} />}
            <span className="mj-3d-badge__name">{p.name}</span>
            {seatRanks?.[seatIdx] && <RankTabletBadge rank={seatRanks[seatIdx]} />}
            {p.seatWallet?.isPromotionMatch && (
              <span className="mj-dealer-badge" title="Promotion Match">升</span>
            )}
            {voicePeer && (
              <span
                className={`mj-seat-voice-tag ${isSpeaking ? 'is-speaking' : ''} ${voicePeer.muted ? 'is-muted' : ''}`}
                title={voicePeer.muted ? 'Voice muted' : 'In voice'}
              >
                {voicePeer.muted ? <MicOff size={10} /> : <Mic size={10} />}
              </span>
            )}
            {isDealer && <span className="mj-dealer-badge">莊</span>}
            {pHand.isRiichi && <span className="mj-riichi-tag">立直</span>}
          </div>
          <div className="mj-3d-badge__meta mj-tabular">
            <strong>{p.score.toLocaleString()}</strong>
          </div>
          {((pHand.bonusTiles && pHand.bonusTiles.length > 0) ||
            (pHand.flowers && pHand.flowers.length > 0)) && (
            <div className="mj-badge-bonus-row" aria-label={`${p.name} flowers and animals`}>
              {(pHand.bonusTiles ?? []).map((animal, idx) => (
                <BonusMahjongTile key={`a-${animal}-${idx}`} kind={animal} size="xs" />
              ))}
              {(pHand.flowers ?? []).map((flower, idx) => (
                <BonusMahjongTile
                  key={`f-${flower}-${idx}`}
                  kind={flower}
                  size="xs"
                  isSeatMatch={isSeatMatchingFlower(flower, SEAT_WINDS[seatIdx])}
                />
              ))}
            </div>
          )}
          {activityPill && (
            <div className={`mj-seat-activity-pill is-${activityPill.tone}`}>
              <span>{activityPill.text}</span>
            </div>
          )}
        </div>
        {isActive && <span className="mj-turn-beacon" aria-label="Active turn" />}
      </div>
    );
  };

  const fireArmedWeapon = (weapon: ArmedChaosWeapon) => {
    setArmedWeapon(weapon);
    triggerLocalChaos(weapon, seatBySideRef.current[chaosTargetSide], null);
  };

  const bindDpadKey = (code: string) => ({
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      keysHeldRef.current.add(code);
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      keysHeldRef.current.delete(code);
    },
    onPointerCancel: () => {
      keysHeldRef.current.delete(code);
    },
    onLostPointerCapture: () => {
      keysHeldRef.current.delete(code);
    },
  });

  const chaosDockNode = chaosMode ? (
    <aside
      ref={isMobileViewport ? mobileDrawerRef : undefined}
      className={`mj-chaos-dock ${!isMobileViewport && effectiveCollapsed ? 'is-collapsed' : ''} ${isMobileViewport && mobileDockOpen ? 'is-mobile-open' : ''}`}
      role="toolbar"
      aria-label="VR Chaos slapstick arsenal"
    >
      <div className="mj-chaos-dock__head">
        {(isMobileViewport || !effectiveCollapsed) && (
          <span className="mj-chaos-dock__eyebrow">
            <Zap size={11} />
            <span>VR PARLOR</span>
          </span>
        )}
        {!isMobileViewport ? (
          <button
            type="button"
            className="mj-chaos-dock__toggle mj-desktop-only-btn"
            onClick={() => {
              soundEngine.playSelect();
              setDockCollapsed((c) => !c);
            }}
            title={effectiveCollapsed ? 'Expand VR Fun dock' : 'Collapse VR Fun dock to icon rail'}
            aria-label={effectiveCollapsed ? 'Expand VR Fun dock' : 'Collapse VR Fun dock'}
          >
            {effectiveCollapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        ) : (
          <button
            type="button"
            className="mj-chaos-dock__toggle mj-mobile-only-btn"
            onClick={() => setMobileDockOpen(false)}
            aria-label="Close VR Fun drawer"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {!isMobileViewport && effectiveCollapsed ? (
                  <div className="mj-chaos-rail" data-cd-tick={cooldownTick}>
                    {(() => {
                      const gunCd = getChaosCooldownLeftSec('pop_gun');
                      const rantCd = getChaosCooldownLeftSec('scold_rant');
                      const flipCd = getChaosCooldownLeftSec('table_flip');
                      return (
                        <>
                          <button
                            type="button"
                            className={`mj-chaos-btn is-gun ${armedWeapon === 'pop_gun' ? 'is-armed' : ''}`}
                            style={{ position: 'relative', opacity: gunCd > 0 ? 0.55 : 1 }}
                            onClick={() => fireArmedWeapon('pop_gun')}
                            title={gunCd > 0 ? `Cooldown ${gunCd}s` : 'Shoot Parlor Revolver (G)'}
                          >
                            <span>🔫</span>
                            {gunCd > 0 && <span className="mj-chaos-cooldown-badge">{gunCd}s</span>}
                          </button>
                          <button
                            type="button"
                            className="mj-chaos-btn is-rant"
                            style={{ position: 'relative', opacity: rantCd > 0 ? 0.55 : 1 }}
                            onClick={() => handleFireScold()}
                            title={rantCd > 0 ? `Cooldown ${rantCd}s` : 'Bleeped Vulgarity Scold (Q)'}
                          >
                            <span>🤬</span>
                            {rantCd > 0 && <span className="mj-chaos-cooldown-badge">{rantCd}s</span>}
                          </button>
                          <button
                            type="button"
                            className="mj-chaos-btn is-flip-hold"
                            style={{ position: 'relative', opacity: flipCd > 0 ? 0.55 : 1 }}
                            onClick={() => triggerLocalChaos('table_flip', null, null)}
                            title={flipCd > 0 ? `Cooldown ${flipCd}s` : 'Flip The Table (20s cooldown)'}
                          >
                            <span>💥</span>
                            {flipCd > 0 && <span className="mj-chaos-cooldown-badge">{flipCd}s</span>}
                          </button>
                        </>
                      );
                    })()}
                    <button
                      type="button"
                      className={`mj-chaos-btn ${isFreeWalking ? 'is-armed' : ''}`}
                      onClick={() => toggleFreeWalk()}
                      title="360° Walk Around Parlor (F)"
                    >
                      <Footprints size={14} />
                    </button>
                    <button
                      type="button"
                      className={`mj-chaos-btn ${whiteboardOpen ? 'is-armed' : ''}`}
                      onClick={() => {
                        soundEngine.playSelect();
                        setWhiteboardOpen((o) => !o);
                      }}
                      title="Draw on Back-Wall Whiteboard"
                    >
                      <Palette size={14} />
                    </button>
                    {avatarStyle && onUpdateAvatarStyle && (
                      <button
                        type="button"
                        className={`mj-chaos-btn ${avatarPickerOpen ? 'is-armed' : ''}`}
                        onClick={() => {
                          setAvatarPickerOpen((o) => !o);
                          setSoundboardOpen(false);
                        }}
                        title="Customize VR Avatar"
                      >
                        <Sparkles size={14} />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="mj-chaos-dock__body">
                    {/* Pinned Opponent Target Picker (Always Visible Across All 3 Tabs!) */}
                    <div className="mj-chaos-targets" aria-label="Pick opponent target">
                      {(
                        [
                          { side: 'left' as const, arrow: '←', seat: leftSeat, label: formatShortTargetName(room.seats[leftSeat].name) },
                          { side: 'top' as const, arrow: '↑', seat: topSeat, label: formatShortTargetName(room.seats[topSeat].name) },
                          { side: 'right' as const, arrow: '→', seat: rightSeat, label: formatShortTargetName(room.seats[rightSeat].name) },
                        ] as const
                      ).map((t) => (
                        <button
                          key={t.side}
                          type="button"
                          className={`mj-chaos-target-btn ${chaosTargetSide === t.side ? 'is-active' : ''}`}
                          onClick={() => {
                            setChaosTargetSide(t.side);
                            soundEngine.playSelect();
                          }}
                          title={`Target ${room.seats[t.seat].name}`}
                        >
                          {t.arrow}{t.label}
                        </button>
                      ))}
                    </div>

                    {/* Zero-Clutter 3-Tab Switcher: Chaos | Rant | Roam */}
                    <div className="mj-chaos-tabs" role="tablist" aria-label="VR Parlor categories">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={dockTab === 'chaos'}
                        className={`mj-chaos-tab ${dockTab === 'chaos' ? 'is-active' : ''}`}
                        onClick={() => setDockTab('chaos')}
                      >
                        🔫 Chaos
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={dockTab === 'rant'}
                        className={`mj-chaos-tab ${dockTab === 'rant' ? 'is-active' : ''}`}
                        onClick={() => setDockTab('rant')}
                      >
                        🤬 Rant
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={dockTab === 'roam'}
                        className={`mj-chaos-tab ${dockTab === 'roam' ? 'is-active' : ''}`}
                        onClick={() => setDockTab('roam')}
                      >
                        🚶 Roam
                      </button>
                    </div>

                    {dockTab === 'chaos' && (
                      <>
                        {/* Hero Combat Row: Cartoon Revolver (G) + Backhand Slap */}
                        <div className="mj-chaos-primary-row">
                          <button
                            type="button"
                            className={`mj-chaos-btn is-gun ${armedWeapon === 'pop_gun' ? 'is-armed' : ''}`}
                            onClick={() => fireArmedWeapon('pop_gun')}
                            title="Pull the cartoon parlor revolver! (Hotkey: G)"
                          >
                            <span>🔫 Shoot</span>
                          </button>
                          <button
                            type="button"
                            className={`mj-chaos-btn is-slap ${armedWeapon === 'slap' ? 'is-armed' : ''}`}
                            onClick={() => fireArmedWeapon('slap')}
                            title="Backhand slap (also arms face taps!)"
                          >
                            <Hand size={12} />
                            <span>Slap</span>
                          </button>
                        </div>

                        {/* Instant 1-Click Flip Table + Slam Table Row */}
                        <div className="mj-chaos-primary-row">
                          <button
                            type="button"
                            className="mj-chaos-btn is-flip-hold"
                            onClick={() => triggerLocalChaos('table_flip', null, null)}
                            title="Instant 1-click FLIP THE TABLE!! (Zero-G VHS Rewind)"
                          >
                            <span>💥 Flip!</span>
                          </button>
                          <button
                            type="button"
                            className="mj-chaos-btn is-slam"
                            onClick={() => triggerLocalChaos('table_slam', null, null)}
                            title="Slam both hands on the Mahjong table!"
                          >
                            <span>👊 Slam</span>
                          </button>
                        </div>

                        {!isSpectator && (
                          <button
                            type="button"
                            className="mj-chaos-btn is-yeet is-full"
                            disabled={
                              !canDiscard ||
                              selectedTileId === null ||
                              (lockedTileId !== null && lockedTileId !== selectedTileId) ||
                              Boolean(riichiAllowedTileIds && !riichiAllowedTileIds.has(selectedTileId))
                            }
                            onClick={() => {
                              if (!canDiscard || selectedTileId === null) return;
                              if (lockedTileId !== null && lockedTileId !== selectedTileId) return;
                              if (riichiAllowedTileIds && !riichiAllowedTileIds.has(selectedTileId)) return;
                              const tileObj = myConcealedRef.current.find(
                                (t) => t.id === selectedTileId,
                              );
                              triggerLocalChaos(
                                'tile_bonk',
                                seatBySideRef.current[chaosTargetSide],
                                tileObj?.kind ?? null,
                              );
                              onDiscardTile(selectedTileId);
                            }}
                            title="Discard selected tile by chucking it at their forehead!"
                          >
                            <span>🀄 Yeet Selected Tile</span>
                          </button>
                        )}

                        <div className="mj-chaos-props-grid" aria-label="Throwable props">
                          {(
                            [
                              { id: 'throw_out_window' as const, emoji: '🪟', title: 'Throw Opponent Out the 48th-Floor Window (Shatter Glass!)' },
                              { id: 'chair_throw' as const, emoji: '🪑', title: 'Throw Metal Folding Chair' },
                              { id: 'bottle_smash' as const, emoji: '🍾', title: 'Smash Sugar-Glass Beer Bottle' },
                              { id: 'slipper' as const, emoji: '🩴', title: 'Flying Slipper (拖鞋)' },
                              { id: 'pie' as const, emoji: '🥧', title: 'Cream Pie' },
                              { id: 'tomato' as const, emoji: '🍅', title: 'Ripe Tomato' },
                              { id: 'coffee' as const, emoji: '☕', title: 'Hot Kopi / Milk Tea' },
                              { id: 'boba' as const, emoji: '🧋', title: 'Iced Boba Tea' },
                              { id: 'plunger' as const, emoji: '🪠', title: 'Toilet Plunger' },
                              { id: 'firecracker' as const, emoji: '🧨', title: 'Firecrackers (Smoke Bomb)' },
                              { id: 'cash' as const, emoji: '💵', title: 'Cash Cannon' },
                              { id: 'chicken' as const, emoji: '🐔', title: 'Rubber Chicken (Helium!)' },
                              { id: 'ricochet_duck' as const, emoji: '🪃', title: 'Ricochet Frame-Job Duck' },
                            ] as const
                          ).map((prop) => (
                            <button
                              key={prop.id}
                              type="button"
                              className={`mj-chaos-btn is-prop ${armedWeapon === prop.id ? 'is-armed' : ''}`}
                              onClick={() => fireArmedWeapon(prop.id)}
                              title={prop.title}
                            >
                              <span>{prop.emoji}</span>
                            </button>
                          ))}
                        </div>

                        <div className="mj-chaos-armed-note">
                          <span>{WEAPON_EMOJI[armedWeapon]} {WEAPON_LABEL[armedWeapon]}</span>
                        </div>

                        <div className="mj-chaos-tools-grid" aria-label="Quick parlor tools">
                          <button
                            type="button"
                            className={`mj-chaos-btn is-tool ${whiteboardOpen ? 'is-armed' : ''}`}
                            onClick={() => {
                              soundEngine.playSelect();
                              setWhiteboardOpen((o) => !o);
                              setMobileDockOpen(false);
                            }}
                            title="Draw on the shared back-wall parlor whiteboard!"
                          >
                            <Palette size={12} />
                            <span>Board</span>
                          </button>
                          <button
                            type="button"
                            className={`mj-chaos-btn is-tool ${soundboardOpen ? 'is-armed' : ''}`}
                            onClick={() => {
                              setSoundboardOpen((o) => !o);
                              setAvatarPickerOpen(false);
                              setMobileDockOpen(false);
                            }}
                            title="Meme Soundboard & Shouts"
                          >
                            <Volume2 size={12} />
                            <span>SFX</span>
                          </button>
                          {avatarStyle && onUpdateAvatarStyle && (
                            <button
                              type="button"
                              className={`mj-chaos-btn is-tool ${avatarPickerOpen ? 'is-armed' : ''}`}
                              onClick={() => {
                                setAvatarPickerOpen((o) => !o);
                                setSoundboardOpen(false);
                                setMobileDockOpen(false);
                              }}
                              title="Customize your VR Avatar Hat & Face"
                            >
                              <Sparkles size={12} />
                              <span>Drip</span>
                            </button>
                          )}
                          {onStartRoulette && !isSpectator && (
                            <button
                              type="button"
                              className={`mj-chaos-btn is-tool ${room.roulette ? 'is-armed' : ''}`}
                              disabled={Boolean(room.roulette)}
                              onClick={() => {
                                soundEngine.playCylinderSpin();
                                onStartRoulette();
                                setMobileDockOpen(false);
                              }}
                              title="Start 6-Chamber Parlor Roulette (1 Live, 5 Blanks!)"
                            >
                              <span>🎲</span>
                              <span>Roulette</span>
                            </button>
                          )}
                        </div>
                      </>
                    )}

                    {dockTab === 'rant' && (
                      <>
                        <button
                          type="button"
                          className="mj-chaos-btn is-rant is-full"
                          onClick={() => handleFireScold()}
                          title="Yell a random TV-bleeped parlor vulgarity rant! (Hotkey: Q)"
                        >
                          <span>🤬 SCOLD THEM! (Q)</span>
                        </button>

                        <div className="mj-rant-grid" aria-label="Quick bleeped vulgarity rants">
                          {SCOLD_RANTS.map((r) => (
                            <button
                              key={r.id}
                              type="button"
                              className="mj-rant-chip"
                              onClick={() => handleFireScold(r.text)}
                              title={r.text}
                            >
                              {r.short}
                            </button>
                          ))}
                        </div>

                        <button
                          type="button"
                          className={`mj-chaos-btn is-tool is-full ${armedWeapon === 'rude_finger' ? 'is-armed' : ''}`}
                          onClick={() => fireArmedWeapon('rude_finger')}
                          title="Flash a 3D pixelated TV-censored rude hand!"
                        >
                          <span>🖕 Pixel-Censor Hand</span>
                        </button>

                        {onCallBluff && !isSpectator && (
                          <button
                            type="button"
                            className="mj-chaos-btn is-tool is-full"
                            disabled={
                              Boolean(room.bluffCalledSeats?.includes(bottomSeat)) ||
                              hand.turnNumber < 4 ||
                              hand.phase === 'finished' ||
                              hand.players[seatBySideRef.current[chaosTargetSide]].isRiichi
                            }
                            onClick={() => {
                              const tSeat = seatBySideRef.current[chaosTargetSide];
                              soundEngine.playSelect();
                              onCallBluff(tSeat, 'tenpai');
                              setMobileDockOpen(false);
                            }}
                            title="Liar's Bar Call-Out: accuse target of secretly being 1 tile away from Hu (Tenpai)! +100 if right, -50 if wrong!"
                          >
                            <span>
                              🔍{' '}
                              {room.bluffCalledSeats?.includes(bottomSeat)
                                ? 'Called Bluff This Hand'
                                : `Call Tenpai on ${formatShortTargetName(room.seats[seatBySideRef.current[chaosTargetSide]].name)}?`}
                            </span>
                          </button>
                        )}

                        <div className="mj-chaos-tools-grid" aria-label="Meme soundboard stingers">
                          {SOUNDBOARD_STINGERS.map((s) => (
                            <button
                              key={s.id}
                              type="button"
                              className="mj-chaos-btn is-tool"
                              onClick={() =>
                                triggerLocalChaos('stinger', null, null, { stingerId: s.id })
                              }
                              title={s.label}
                            >
                              <span>{s.emoji}</span>
                              <span>{s.label.split(' ')[0]}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}

                    {dockTab === 'roam' && (
                      <>
                        <button
                          type="button"
                          className={`mj-chaos-btn is-walk is-full ${isFreeWalking ? 'is-armed' : ''}`}
                          onClick={() => {
                            toggleFreeWalk();
                            setMobileDockOpen(false);
                          }}
                          title="Stand up and walk 360° around the Mahjong parlor (WASD + Space Jump + Drag Look)!"
                        >
                          <Footprints size={13} />
                          <span>{isFreeWalking ? '🪑 Sit Down (F)' : '🚶 Walk 360° (F)'}</span>
                        </button>

                        <div className="mj-chaos-armed-note">
                          <span>Emotes (Seated or Walking!)</span>
                        </div>
                        <div className="mj-chaos-tools-grid" aria-label="3D Avatar Emotes">
                          {VR_EMOTES.map((em) => (
                            <button
                              key={em.id}
                              type="button"
                              className={`mj-chaos-btn is-tool ${activeEmote === em.id ? 'is-armed' : ''}`}
                              onClick={() => handleToggleEmote(em.id)}
                              title={`Toggle ${em.label} emote`}
                            >
                              <span>{em.emoji}</span>
                              <span>{em.label}</span>
                            </button>
                          ))}
                        </div>

                        {onTriggerRaid && (
                          <button
                            type="button"
                            className={`mj-chaos-btn is-rant is-full ${room.activeRaid?.kind === 'hot_bomb' ? 'is-armed' : ''}`}
                            disabled={Boolean(room.activeRaid)}
                            onClick={() => {
                              soundEngine.playBombTick(0.25);
                              onTriggerRaid('hot_bomb');
                              setMobileDockOpen(false);
                            }}
                            title="Fall Guys Hot Potato Bomb! Pass the sizzling tile bomb before it explodes!"
                          >
                            <span>💣 Launch Hot Potato Bomb!</span>
                          </button>
                        )}

                        <div className="mj-chaos-tools-grid" aria-label="Parlor room chaos tools">
                          <button
                            type="button"
                            className={`mj-chaos-btn is-tool ${localBlackout ? 'is-armed' : ''}`}
                            onClick={() => {
                              soundEngine.playLightSwitch();
                              setLocalBlackout((b) => !b);
                              onSendChaos?.('light_switch', null);
                            }}
                            title="Flip parlor lights for Blackout Flashlight mode!"
                          >
                            <span>💡</span>
                            <span>Lights</span>
                          </button>
                          <button
                            type="button"
                            className={`mj-chaos-btn is-tool ${freeroamSpot !== 'seat' ? 'is-armed' : ''}`}
                            onClick={() => {
                              handleSelectFreeroamSpot(freeroamSpot === 'seat' ? 'peek_top' : 'seat');
                              setMobileDockOpen(false);
                            }}
                            title="Sneak behind opponent's chair to peek-cheat!"
                          >
                            <span>👀</span>
                            <span>Peek</span>
                          </button>
                          {onTriggerRaid && (
                            <button
                              type="button"
                              className={`mj-chaos-btn is-tool ${room.activeRaid ? 'is-armed' : ''}`}
                              onClick={() => {
                                const kinds: ('police_raid' | 'blackout' | 'musical_chairs' | 'hot_bomb')[] = [
                                  'hot_bomb',
                                  'police_raid',
                                  'blackout',
                                  'musical_chairs',
                                ];
                                const nextKind = kinds[Math.floor(Math.random() * kinds.length)]!;
                                if (nextKind === 'hot_bomb') soundEngine.playBombTick(0.25);
                                else soundEngine.playPoliceSiren();
                                onTriggerRaid(nextKind);
                                setMobileDockOpen(false);
                              }}
                              title="Trigger a Live Parlor Raid!"
                            >
                              <Siren size={12} />
                              <span>Raid</span>
                            </button>
                          )}
                          <button
                            type="button"
                            className={`mj-chaos-btn is-tool ${clipRecording ? 'is-recording' : ''}`}
                            onClick={handleToggleClipRecord}
                            title="Record a 9:16 vertical highlight clip (up to 15s)!"
                          >
                            <Clapperboard size={12} />
                            <span>{clipRecording ? `${15 - clipSeconds}s` : 'Clip'}</span>
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </aside>
  ) : null;

  return (
    <div ref={shellRef} className="mj-3d-shell">
      <div className={`mj-3d-stage ${isFinalLap ? 'is-final-lap' : ''}`} data-testid="mahjong-table-3d">
        <div ref={mountRef} className="mj-3d-canvas-mount" aria-label="3D Traditional Mahjong Table" />

        {chaosMode && starShieldActive && (
          <div className="mj-star-shield-aura" aria-hidden="true">
            <span>⭐ STAR SHIELD ACTIVE</span>
          </div>
        )}

        {/* Physical 3D Prop & Parlor Toy Hover / Drag-to-Throw Floating Hint */}
        {chaosMode && (grabbingProp || hoveredWorldTip) && (
          <div className={`mj-grab-hint-pill ${grabbingProp ? 'is-grabbing' : ''}`} role="status">
            {grabbingProp ? (
              <span>
                ✋ Dragging <strong>{grabbingProp.emoji} {grabbingProp.label}</strong> —{' '}
                {grabAimSide
                  ? `release to fling at ${room.seats[seatBySideRef.current[grabAimSide]].name}!`
                  : 'aim at a player & release to throw!'}
              </span>
            ) : hoveredWorldTip?.isProp ? (
              <span>
                ✋ Grab <strong>{hoveredWorldTip.emoji} {hoveredWorldTip.label}</strong> & drag to throw!
              </span>
            ) : hoveredWorldTip ? (
              <span>
                {hoveredWorldTip.emoji} {hoveredWorldTip.label}
              </span>
            ) : null}
          </div>
        )}

        {/* Shared Interactive Back-Wall Whiteboard Drawing Overlay (Lazy-loaded only when opened!) */}
        {whiteboardOpen && (
          <Suspense fallback={null}>
            <LazyWhiteboardOverlay
              open={whiteboardOpen}
              strokes={wbStrokes}
              localGuestId={room.viewerGuestId}
              localName={room.viewerName}
              onStroke={(stroke) => {
                liveWbStrokeRef.current = null;
                onSendWhiteboardStroke?.(stroke);
              }}
              onLiveStrokePreview={(live) => {
                liveWbStrokeRef.current = live;
                parlorWorldRef.current?.redrawWhiteboard(wbStrokesRef.current, live);
              }}
              onClear={() => {
                liveWbStrokeRef.current = null;
                onSendWhiteboardClear?.();
              }}
              onClose={() => setWhiteboardOpen(false)}
            />
          </Suspense>
        )}

        {/* Top Opponent Seat Pill (Single-row above Kowloon Neon Sign!) */}
        {renderFloatingBadge(topSeat, 'top')}

        {/* Unified Collision-Proof LEFT HUD Column: Left Opponent Badge + Desktop Collapsible VR Dock */}
        <div ref={leftColumnRef} className={`mj-left-hud-column ${effectiveCollapsed ? 'is-dock-collapsed' : ''}`}>
          {renderFloatingBadge(leftSeat, 'left')}
          {chaosMode && !isMobileViewport && chaosDockNode}
        </div>

        {/* Mobile/Landscape Left-Edge Quick Trigger Rail — direct child of stage (NEVER trapped in z-24 left column!) */}
        {chaosMode && isMobileViewport && (
          <div ref={mobileFabRef} className="mj-mobile-chaos-fab" role="group" aria-label="Quick VR Chaos actions">
            <button
              type="button"
              className="mj-mobile-fab-btn is-primary"
              onClick={() => fireArmedWeapon(armedWeapon)}
              title={`Fire ${WEAPON_LABEL[armedWeapon]}`}
              aria-label={`Fire ${WEAPON_LABEL[armedWeapon]}`}
            >
              <span>{WEAPON_EMOJI[armedWeapon]}</span>
            </button>
            <button
              type="button"
              className="mj-mobile-fab-btn is-rant"
              onClick={() => handleFireScold()}
              title="Scold with bleeped parlor rant!"
              aria-label="Scold with bleeped parlor rant"
            >
              <span>🤬</span>
            </button>
            <button
              type="button"
              className={`mj-mobile-fab-btn ${mobileDockOpen ? 'is-open' : ''}`}
              onClick={() => {
                soundEngine.playSelect();
                setMobileDockOpen((o) => !o);
              }}
              title="Open VR Parlor Arsenal, Rants & 360° Walk"
              aria-label="Open VR Chaos Arsenal"
              aria-expanded={mobileDockOpen}
            >
              <Zap size={15} />
            </button>
          </div>
        )}

        {/* Mobile/Landscape Slide-Over VR Chaos Drawer (Portaled to body with dismiss backdrop — NEVER buried behind Turn Bar!) */}
        {chaosMode &&
          isMobileViewport &&
          mobileDockOpen &&
          createPortal(
            <div
              className="mj-chaos-mobile-backdrop"
              onClick={(e) => {
                if (e.target === e.currentTarget) setMobileDockOpen(false);
              }}
            >
              {chaosDockNode}
            </div>,
            document.body,
          )}

        {/* Unified Collision-Proof RIGHT HUD Column: Right Opponent Badge + VR Focus/Calm Bar + Upgraded Last Discard Spotlight */}
        <div className="mj-right-hud-column">
          {renderFloatingBadge(rightSeat, 'right')}

          {isSoftwareWebgl && onFallbackToClub && (
            <button
              type="button"
              className="mj-potato-2d-chip"
              onClick={() => {
                soundEngine.playSelect();
                onFallbackToClub();
              }}
              title="Switch to ultra-snappy zero-WebGL 2D Fast Mode"
            >
              <Zap size={12} />
              <span>2D Fast Mode</span>
            </button>
          )}

          {chaosMode && (
            <div className="mj-vr-quick-bar" role="group" aria-label="VR table view & anti-spam controls">
              <button
                type="button"
                className={`mj-vr-focus-btn ${vrTableFocus ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  setVrTableFocus((v) => !v);
                }}
                title="Toggle overhead Table Focus to inspect every thrown tile (Shortcut: V)"
              >
                <Crosshair size={12} />
                <span className="mj-vr-focus-btn__label">
                  {vrTableFocus ? 'VR Seat' : 'Look Down'}
                  <span className="mj-kbd-suffix"> (V)</span>
                </span>
              </button>
              <button
                type="button"
                className={`mj-vr-focus-btn ${calmProps ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  setCalmProps((v) => !v);
                }}
                title="Mute incoming slapstick props so nobody can spam your screen"
              >
                <Shield size={12} />
                <span>{calmProps ? 'Props Muted' : 'Calm'}</span>
              </button>
            </div>
          )}

          {cooldownNotice && (
            <div className="mj-vr-focus-btn is-active" role="status" style={{ pointerEvents: 'none' }}>
              <span>{cooldownNotice}</span>
            </div>
          )}

          {/* Crystal-Clear Live "Last Thrown Tile" Spotlight + Recent 3 Throws Strip (tap to zoom all discards!) */}
          {hand.lastDiscard && (() => {
            const ld = hand.lastDiscard;
            const dirArrow =
              ld.seat === rightSeat
                ? '→'
                : ld.seat === topSeat
                  ? '↑'
                  : ld.seat === leftSeat
                    ? '←'
                    : '↓';
            return (
              <button
                key={ld.tile.id}
                type="button"
                className="mj-last-discard-card is-spotlight"
                onClick={() => setDiscardInspectorOpen((o) => !o)}
                title="Latest thrown tile — click to inspect every discard on the table"
                aria-label={`Latest thrown tile: ${formatTileName(ld.tile.kind)} by ${room.seats[ld.seat].name}. Tap to inspect all discards.`}
              >
                <div className="mj-last-discard-card__tile">
                  <MahjongTile kind={ld.tile.kind} size="md" highlighted showIndex />
                </div>
                <div className="mj-last-discard-card__info">
                  <span className="mj-last-discard-card__who">
                    {dirArrow} {formatShortTargetName(room.seats[ld.seat].name)} threw
                  </span>
                  <strong className="mj-last-discard-card__name">
                    {formatTileName(ld.tile.kind)}
                  </strong>
                  {recentThrows.length > 0 && (
                    <div className="mj-last-discard-card__recent" aria-label="Previous throws">
                      {recentThrows.map((rt) => (
                        <MahjongTile key={rt.tile.id} kind={rt.tile.kind} size="xs" showIndex={false} />
                      ))}
                    </div>
                  )}
                </div>
              </button>
            );
          })()}

          {itemBoxNode}

          {rightColumnExtra}
        </div>

        {!bottomHud && !bottomHudRef && renderFloatingBadge(bottomSeat, 'bottom')}

        {/* Floating Self-Cam Live Video Bubble when player enables Video Call in full-bleed 3D! */}
        {(bottomHud || bottomHudRef) &&
          room.viewerSeat !== null &&
          (() => {
            const me = room.seats[bottomSeat];
            const myStream = me.guestId ? videoStreamsByGuestId?.[me.guestId] : undefined;
            if (!myStream) return null;
            const myVoice = me.guestId
              ? room.voiceParticipants.find((v) => v.guestId === me.guestId)
              : undefined;
            const mySpeaking = Boolean(me.guestId && speakingGuestIds?.has(me.guestId));
            return (
              <div className="mj-self-video-anchor">
                <AvatarVideoBubble
                  stream={myStream}
                  name={me.name}
                  isSelf
                  isSpeaking={mySpeaking}
                  isMuted={Boolean(myVoice?.muted)}
                  position="bottom"
                />
              </div>
            );
          })()}

        {/* Full Crisp 2D Discard Inspector Overlay (Portaled to body so it never clips under Topbar/Toasts!) */}
        {discardInspectorOpen &&
          createPortal(
            <div
              className="mj-discard-zoom-backdrop"
              onPointerDown={(e) => {
                discardBackdropDownRef.current = e.target === e.currentTarget;
              }}
              onClick={(e) => {
                if (discardBackdropDownRef.current && e.target === e.currentTarget) {
                  discardBackdropDownRef.current = false;
                  setDiscardInspectorOpen(false);
                }
              }}
            >
              <div className="mj-discard-zoom" role="dialog" aria-modal="true" aria-label="All Discarded Tiles">
                <div className="mj-discard-zoom__head">
                  <div className="mj-discard-zoom__title">
                    <Eye size={14} />
                    <span>Table Discards (Big View)</span>
                  </div>
                  <button
                    type="button"
                    className="mj-icon-btn mj-discard-zoom__close"
                    onClick={() => setDiscardInspectorOpen(false)}
                    aria-label="Close big discard view"
                  >
                    <X size={16} />
                  </button>
                </div>
                <div className="mj-discard-zoom__rows">
                  {([topSeat, leftSeat, rightSeat, bottomSeat] as SeatIndex[]).map((seatIdx) => {
                    const p = room.seats[seatIdx];
                    // Only show unclaimed discards here so claimed meld tiles are NEVER double-counted!
                    const discs = hand.players[seatIdx].discards.filter((d) => d.claimedBy === null);
                    const wind = WIND_LABELS[SEAT_WINDS[seatIdx]];
                    return (
                      <div key={seatIdx} className="mj-discard-zoom__row">
                        <div className="mj-discard-zoom__seat">
                          <span className="mj-wind-chip">{wind.zh}</span>
                          <strong>{p.name}</strong>
                          <span>({discs.length})</span>
                        </div>
                        <div className="mj-discard-zoom__tiles">
                          {discs.length === 0 ? (
                            <span className="mj-discard-zoom__empty">No discards yet</span>
                          ) : (
                            discs.map((entry) => (
                              <MahjongTile
                                key={entry.tile.id}
                                kind={entry.tile.kind}
                                size="sm"
                                highlighted={hand.lastDiscard?.tile.id === entry.tile.id}
                                showIndex
                              />
                            ))
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>,
            document.body,
          )}

        {/* Cheeky Non-VR Slap Bait Toast when a friend attacks you from VR Fun! */}
        {!chaosMode && nonVrBaitToast && (
          <div key={nonVrBaitToast.id} className="mj-vr-bait-toast" role="status">
            <span>{nonVrBaitToast.text}</span>
            {onEnterChaos && (
              <button
                type="button"
                className="mj-btn mj-btn--gold mj-btn--sm"
                onClick={() => {
                  setNonVrBaitToast(null);
                  onEnterChaos();
                }}
              >
                Switch to VR Fun
              </button>
            )}
            <button
              type="button"
              className="mj-toast-close"
              onClick={() => setNonVrBaitToast(null)}
              aria-label="Dismiss"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Mid-Air SWAT BACK Parry Prompt during incoming attacks! */}
        {chaosMode && parryWindow && (
          <button
            type="button"
            className="mj-parry-btn"
            onClick={handleParryAttempt}
            aria-label="Swat incoming projectile back"
          >
            <span>✋ SWAT BACK {parryWindow.emoji}!</span>
            <small>TAP or SPACE</small>
          </button>
        )}

        {/* Built-In 9:16 TikTok Clip Status Toast */}
        {clipToast && (
          <div className="mj-clip-toast" role="status">
            {clipToast}
          </div>
        )}

        {/* Parlor Raid Live Overlay (Police Raid / Hot Potato Bomb / Blackout / Musical Chairs!) */}
        {room.activeRaid && (
          <div className={`mj-raid-banner is-${room.activeRaid.kind}`} role="alert">
            {room.activeRaid.kind === 'police_raid' ? (
              <>
                <strong>🚨 POLICE RAID!! HIDE TILES & DRINK TEA!</strong>
                {room.viewerSeat !== null && !room.activeRaid.hiddenSeats.includes(room.viewerSeat) ? (
                  <button
                    type="button"
                    className="mj-btn mj-btn--gold mj-btn--sm"
                    onClick={() => {
                      soundEngine.playLuckyCatBell();
                      onRaidHide?.();
                    }}
                  >
                    🍵 SIP TEA & HIDE TILES!
                  </button>
                ) : (
                  <span>🍵 Acting natural… ({room.activeRaid.hiddenSeats.length} hiding)</span>
                )}
              </>
            ) : room.activeRaid.kind === 'hot_bomb' ? (
              <>
                <strong>
                  💣 HOT POTATO BOMB!!{' '}
                  {room.activeRaid.bombHolderSeat === room.viewerSeat
                    ? 'YOU HOLD IT!!'
                    : `${room.seats[room.activeRaid.bombHolderSeat ?? 0].name} holds it!`}
                </strong>
                {room.viewerSeat !== null && room.activeRaid.bombHolderSeat === room.viewerSeat && onPassRaidBomb ? (
                  <button
                    type="button"
                    className="mj-btn mj-btn--danger mj-btn--sm"
                    onClick={() => {
                      const tSeat = seatBySideRef.current[chaosTargetSide];
                      soundEngine.playYeet();
                      onPassRaidBomb(tSeat);
                    }}
                  >
                    💣 PASS TO {formatShortTargetName(room.seats[seatBySideRef.current[chaosTargetSide]].name).toUpperCase()}!
                  </button>
                ) : (
                  <span>Passes: {room.activeRaid.bombPassCount ?? 0} · Tap anyone when you get it!</span>
                )}
              </>
            ) : room.activeRaid.kind === 'blackout' ? (
              <strong>💡 PARLOR BLACKOUT — Move cursor/finger to aim Flashlight!</strong>
            ) : (
              <strong>🪑 MUSICAL CHAIRS!! Hold onto your tiles!</strong>
            )}
          </div>
        )}

        {/* Liar's Bar / Buckshot Parlor Roulette Live Overlay (6 Chambers, 1 Live, 5 Blanks!) */}
        {room.roulette && (() => {
          const r = room.roulette;
          const chambersLeft = Math.max(0, r.chambersTotal - r.currentIndex);
          return (
            <div className="mj-raid-banner is-roulette" role="alert">
              <div className="mj-roulette-head">
                <strong>🎲 PARLOR ROULETTE</strong>
                <span
                  className="mj-roulette-chambers"
                  aria-label={`${chambersLeft} of ${r.chambersTotal} chambers left`}
                >
                  {Array.from({ length: r.chambersTotal }, (_, i) => (
                    <span
                      key={i}
                      className={`mj-chamber-pip ${i < chambersLeft ? 'is-loaded' : 'is-spent'}`}
                    />
                  ))}
                </span>
                <span className="mj-roulette-pot">Pot {r.pot}</span>
              </div>
              {room.viewerSeat !== null && r.turnSeat === room.viewerSeat && onPullRoulette ? (
                <div className="mj-roulette-actions">
                  <button
                    type="button"
                    className="mj-btn mj-btn--gold mj-btn--sm"
                    onClick={() => {
                      soundEngine.playCylinderSpin();
                      onPullRoulette('self');
                    }}
                  >
                    🔫 Self (+{room.rulesetId === 'riichi' ? 500 : 50})
                  </button>
                  <button
                    type="button"
                    className="mj-btn mj-btn--danger mj-btn--sm"
                    onClick={() => {
                      soundEngine.playCylinderSpin();
                      onPullRoulette(seatBySideRef.current[chaosTargetSide]);
                    }}
                  >
                    😈 Shoot {formatShortTargetName(room.seats[seatBySideRef.current[chaosTargetSide]].name)}
                  </button>
                </div>
              ) : (
                <span>
                  Aiming at <strong>{room.seats[r.turnSeat].name}</strong>…{' '}
                  {r.lastShot
                    ? `(${r.lastShot.actorName} ${r.lastShot.wasLive ? '💥 BOOM!' : '*click*'} ${r.lastShot.targetName})`
                    : ''}
                </span>
              )}
            </div>
          );
        })()}

        {/* True 360° Parlor Freeroam Controls Bar + Mobile Touch Mini D-Pad */}
        {chaosMode && isFreeWalking && (
          <>
            <div className="mj-fps-reticle" aria-hidden="true" />
            {roamPrompt && (
              <button
                type="button"
                className="mj-roam-interact-pill"
                onClick={handleRoamInteract}
              >
                {roamPrompt.label}
              </button>
            )}
            <div className="mj-freeroam-bar is-360" role="toolbar" aria-label="360° Parlor Freeroam">
              <span className="mj-freeroam-tip">
                🚶 <strong>ROAMING</strong> · WASD · Shift Sprint · C Crouch · Space Jump · E Interact · Drag Look
              </span>
              <button
                type="button"
                className="mj-btn mj-btn--danger mj-btn--sm"
                onClick={() => fireArmedWeapon('pop_gun')}
              >
                🔫 Shoot
              </button>
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                onClick={() => handleFireScold()}
              >
                🤬 Scold
              </button>
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                onClick={() => {
                  const onRoofNow = roamRef.current.onRoof;
                  roamRef.current.onRoof = !onRoofNow;
                  roamRef.current.freefalling = false;
                  roamRef.current.x = -6.8;
                  roamRef.current.y = !onRoofNow ? 13.85 : 0.22;
                  roamRef.current.z = -12.0;
                  roamRef.current.vy = 0;
                  soundEngine.playYeet();
                }}
                title="Climb the ladder onto the open starry Rooftop Skydeck (walk off edge to skydive!)"
              >
                🪜 Rooftop
              </button>
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                onClick={() => {
                  const sides: ChaosSide[] = ['top', 'left', 'right'];
                  const pickSide = sides[Math.floor(Math.random() * sides.length)]!;
                  chaosSystemRef.current?.triggerAvatarRoofJump(pickSide);
                  chaosSystemRef.current?.triggerRant(pickSide, 'AIGHT IMMA CLIMB TO THE ROOF!! 🪜🪂');
                  soundEngine.playYeet();
                }}
                title="Make a seated AI player walk to the ladder, climb to the roof, and skydive past the window (Shortcut: K)"
              >
                🪂 Drop Bot (K)
              </button>
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--sm"
                onClick={() => toggleFreeWalk(false)}
              >
                🪑 Sit Down (F)
              </button>
            </div>

            {isMobileViewport && (
              <div className="mj-mobile-dpad" role="group" aria-label="Touch movement pad">
                <button
                  type="button"
                  className="mj-dpad-btn is-up"
                  {...bindDpadKey('KeyW')}
                  aria-label="Walk forward"
                >
                  ↑
                </button>
                <div className="mj-dpad-mid">
                  <button
                    type="button"
                    className="mj-dpad-btn"
                    {...bindDpadKey('KeyA')}
                    aria-label="Strafe left"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    className="mj-dpad-btn is-jump"
                    {...bindDpadKey('Space')}
                    aria-label="Jump"
                  >
                    ⬆
                  </button>
                  <button
                    type="button"
                    className="mj-dpad-btn"
                    {...bindDpadKey('KeyD')}
                    aria-label="Strafe right"
                  >
                    →
                  </button>
                </div>
                <button
                  type="button"
                  className="mj-dpad-btn is-down"
                  {...bindDpadKey('KeyS')}
                  aria-label="Walk backward"
                >
                  ↓
                </button>
              </div>
            )}
          </>
        )}

        {/* Quick Peek / Switch Viewpoint Bar when sneaking behind a chair */}
        {chaosMode && !isFreeWalking && freeroamSpot !== 'seat' && (
          <div className="mj-freeroam-bar" role="toolbar" aria-label="Parlor Freeroam">
            <button type="button" className="mj-btn mj-btn--primary mj-btn--sm" onClick={() => handleSelectFreeroamSpot('seat')}>
              🪑 Sit Back Down
            </button>
            <button type="button" className="mj-btn mj-btn--secondary mj-btn--sm" onClick={() => handleSelectFreeroamSpot('switch')}>
              💡 Flip Lights
            </button>
            <button type="button" className="mj-btn mj-btn--danger mj-btn--sm" onClick={() => handleSelectFreeroamSpot('peek_left')}>
              👀 Peek ←
            </button>
            <button type="button" className="mj-btn mj-btn--danger mj-btn--sm" onClick={() => handleSelectFreeroamSpot('peek_top')}>
              👀 Peek ↑
            </button>
            <button type="button" className="mj-btn mj-btn--danger mj-btn--sm" onClick={() => handleSelectFreeroamSpot('peek_right')}>
              👀 Peek →
            </button>
          </div>
        )}

        {/* Non-Blocking POV Screen Splat (outer container is pointer-events: none; 1-tap SVG directly to wipe!) */}
        {chaosMode && povSplat && (
          <div
            key={povSplat.id}
            className={`mj-pov-splat mj-pov-splat--${povSplat.kind} ${
              povSplat.kind === 'pie' ||
              povSplat.kind === 'tomato' ||
              povSplat.kind === 'coffee' ||
              povSplat.kind === 'boba' ||
              povSplat.kind === 'blooper_ink'
                ? 'is-wipeable'
                : ''
            }`}
          >
            {povSplat.kind === 'pop_gun' && (
              <div className="mj-wasted-overlay" aria-hidden="true">
                <svg viewBox="0 0 400 240" className="mj-wasted-holes">
                  <g stroke="#e2e8f0" strokeWidth="2" opacity="0.72">
                    <circle cx="92" cy="76" r="7" fill="#09090b" />
                    <path d="M92 69 L84 48 M98 74 L118 68 M86 80 L68 92 M95 83 L104 102" />
                    <circle cx="308" cy="148" r="8" fill="#09090b" />
                    <path d="M308 140 L318 118 M300 148 L278 142 M314 154 L334 166 M304 156 L296 178" />
                    <circle cx="212" cy="64" r="6" fill="#09090b" />
                    <path d="M212 58 L206 40 M218 64 L236 58 M206 67 L190 78" />
                  </g>
                </svg>
                <div className="mj-wasted-banner">💀 WASTED!!</div>
              </div>
            )}
            {povSplat.kind === 'pie' && (
              <svg
                viewBox="0 0 320 220"
                className="mj-pov-splat__svg"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.playSelect();
                  setPovSplat(null);
                }}
              >
                <path
                  d="M160 22 C192 14 218 42 246 44 C282 46 300 78 278 108 C295 138 262 164 232 152 C226 178 212 204 204 166 C188 184 176 216 162 174 C146 212 128 192 128 158 C96 172 60 156 72 124 C40 112 36 74 68 62 C78 30 124 30 160 22 Z"
                  fill="#fffdf8"
                  stroke="#e9dfd0"
                  strokeWidth="4"
                />
                <circle cx="176" cy="96" r="17" fill="#e61c2c" />
                <circle cx="170" cy="90" r="5" fill="#ff9ca4" />
                <circle cx="62" cy="154" r="10" fill="#fffdf8" />
                <circle cx="268" cy="148" r="9" fill="#fffdf8" />
              </svg>
            )}
            {povSplat.kind === 'tomato' && (
              <svg
                viewBox="0 0 320 220"
                className="mj-pov-splat__svg"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.playSelect();
                  setPovSplat(null);
                }}
              >
                <path
                  d="M158 28 C185 16 206 50 236 42 C268 34 282 72 256 96 C288 118 270 154 236 144 C228 178 214 212 206 162 C188 174 174 214 164 168 C144 198 134 174 128 152 C92 168 62 146 78 118 C46 102 52 62 86 64 C96 32 132 40 158 28 Z"
                  fill="#dc1919"
                  stroke="#990d0d"
                  strokeWidth="4"
                />
                <ellipse cx="144" cy="94" rx="5" ry="9" fill="#ffe066" transform="rotate(-24 144 94)" />
                <ellipse cx="182" cy="108" rx="5" ry="9" fill="#ffe066" transform="rotate(18 182 108)" />
                <ellipse cx="158" cy="132" rx="4" ry="8" fill="#ffe066" transform="rotate(8 158 132)" />
                <circle cx="52" cy="142" r="11" fill="#dc1919" />
                <circle cx="278" cy="54" r="8" fill="#dc1919" />
              </svg>
            )}
            {povSplat.kind === 'coffee' && (
              <svg
                viewBox="0 0 320 220"
                className="mj-pov-splat__svg"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.playSelect();
                  setPovSplat(null);
                }}
              >
                <path
                  d="M158 24 C194 14 222 46 254 44 C284 42 296 86 266 112 C284 146 248 168 216 154 C206 196 188 214 176 166 C158 206 138 192 134 156 C96 172 60 148 76 116 C44 98 52 56 88 58 C102 26 134 32 158 24 Z"
                  fill="rgba(59, 29, 12, 0.9)"
                  stroke="#210e05"
                  strokeWidth="4"
                />
                <circle cx="136" cy="92" r="14" fill="rgba(230, 200, 163, 0.85)" />
                <circle cx="184" cy="108" r="11" fill="rgba(230, 200, 163, 0.8)" />
                <circle cx="162" cy="134" r="8" fill="rgba(230, 200, 163, 0.78)" />
                <circle cx="54" cy="144" r="11" fill="rgba(59, 29, 12, 0.88)" />
                <circle cx="274" cy="146" r="9" fill="rgba(59, 29, 12, 0.88)" />
              </svg>
            )}
            {povSplat.kind === 'boba' && (
              <svg
                viewBox="0 0 320 220"
                className="mj-pov-splat__svg"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.playSelect();
                  setPovSplat(null);
                }}
              >
                <path
                  d="M154 36 C192 22 224 52 254 58 C280 64 286 106 254 122 C268 154 232 172 202 156 C188 194 172 204 164 164 C142 192 120 176 116 148 C82 156 54 130 76 104 C56 76 80 42 114 50 C128 32 140 42 154 36 Z"
                  fill="rgba(214, 152, 92, 0.88)"
                  stroke="#9c6230"
                  strokeWidth="3"
                />
                <circle cx="128" cy="96" r="13" fill="#1e120c" />
                <circle cx="168" cy="84" r="14" fill="#1e120c" />
                <circle cx="196" cy="118" r="12" fill="#1e120c" />
                <circle cx="148" cy="132" r="13" fill="#1e120c" />
                <circle cx="106" cy="126" r="10" fill="#1e120c" />
                <circle cx="216" cy="88" r="10" fill="#1e120c" />
              </svg>
            )}
            {povSplat.kind === 'blooper_ink' && (
              <svg
                viewBox="0 0 320 220"
                className="mj-pov-splat__svg"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  soundEngine.playSelect();
                  setPovSplat(null);
                }}
              >
                <path
                  d="M158 18 C196 10 232 36 262 34 C294 32 308 82 276 112 C298 148 258 182 220 162 C208 202 186 216 172 170 C150 212 124 196 120 158 C80 176 42 150 62 114 C28 96 40 48 82 52 C98 20 132 26 158 18 Z"
                  fill="rgba(12, 16, 32, 0.94)"
                  stroke="#312e81"
                  strokeWidth="4"
                />
                <ellipse cx="128" cy="72" rx="18" ry="8" fill="rgba(148, 163, 184, 0.28)" transform="rotate(-18 128 72)" />
                <circle cx="48" cy="158" r="14" fill="rgba(12, 16, 32, 0.9)" />
                <circle cx="282" cy="162" r="11" fill="rgba(12, 16, 32, 0.9)" />
              </svg>
            )}
            {(povSplat.kind === 'pie' ||
              povSplat.kind === 'tomato' ||
              povSplat.kind === 'coffee' ||
              povSplat.kind === 'boba' ||
              povSplat.kind === 'blooper_ink') && (
              <span className="mj-pov-splat__wipe-hint">Tap splat to wipe</span>
            )}
            {povSplat.kind === 'blue_shell' && <div className="mj-pov-splat__stamp">追數 · DEBT COLLECTOR</div>}
            {povSplat.kind === 'banana_slip' && <div className="mj-pov-splat__stamp">倒茶 · MILK TEA SPILL</div>}
            {povSplat.kind === 'slipper' && <div className="mj-pov-splat__stamp">拖鞋 · SLIPPER HIT</div>}
            {povSplat.kind === 'slap' && <div className="mj-pov-splat__stamp">掌 · SLAP</div>}
            {povSplat.kind === 'boxing_punch' && <div className="mj-pov-splat__stamp">拳 · KNOCKOUT</div>}
            {povSplat.kind === 'plunger' && <div className="mj-pov-splat__stamp">吸 · PLUNGER</div>}
            {povSplat.kind === 'cash' && <div className="mj-pov-splat__stamp">財 · HOUSE SHOWER</div>}
            {povSplat.kind === 'chicken' && <div className="mj-pov-splat__stamp">雞 · SQUAWK</div>}
            {povSplat.kind === 'firecracker' && <div className="mj-pov-splat__stamp">炮 · FIRECRACKER</div>}
            {povSplat.kind === 'incense' && <div className="mj-pov-splat__stamp">香 · INCENSE SMOKE</div>}
            {povSplat.kind === 'chair_throw' && <div className="mj-pov-splat__stamp">椅 · CHAIR CLANG</div>}
            {povSplat.kind === 'bottle_smash' && <div className="mj-pov-splat__stamp">瓶 · BOTTLE SMASH</div>}
            {povSplat.kind === 'rude_finger' && <div className="mj-pov-splat__stamp">禁 · CENSORED</div>}
            {(povSplat.kind === 'duck' || povSplat.kind === 'ricochet_duck' || povSplat.kind === 'tile_bonk') && (
              <div className="mj-pov-splat__stamp">
                {povSplat.kind === 'tile_bonk' ? '牌 · TILE BONK' : '鴨 · QUACK'}
              </div>
            )}
          </div>
        )}

        {chaosMode && chaosBanner && (
          <div
            key={chaosBanner.id}
            className={`mj-chaos-banner ${chaosBanner.slappedMe ? 'is-slapped-me' : ''}`}
            aria-live="polite"
          >
            {chaosBanner.comboLabel && (
              <em className="mj-chaos-combo">{chaosBanner.comboLabel}</em>
            )}
            <strong>{chaosBanner.text}</strong>
            <span>{chaosBanner.sub}</span>
          </div>
        )}

        {/* Meme Soundboard & Salty Quips Popover */}
        {chaosMode && soundboardOpen && (
          <div ref={chaosPopoverRef} className={`mj-chaos-popover ${effectiveCollapsed ? 'is-dock-collapsed' : ''}`} role="dialog" aria-label="Meme Soundboard">
            <div className="mj-chaos-popover__head">
              <strong>🔊 Meme Soundboard</strong>
              <button
                type="button"
                className="mj-icon-btn mj-icon-btn--xs"
                onClick={() => setSoundboardOpen(false)}
                aria-label="Close soundboard"
              >
                <X size={13} />
              </button>
            </div>
            <div className="mj-soundboard-grid">
              {SOUNDBOARD_STINGERS.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  className="mj-soundboard-btn"
                  onClick={() => {
                    triggerLocalChaos('stinger', null, null, { stingerId: s.id });
                  }}
                >
                  <span>{s.emoji}</span>
                  <strong>{s.label}</strong>
                </button>
              ))}
            </div>
            <div className="mj-soundboard-shouts">
              {QUICK_SHOUTS.map((q) => (
                <button
                  key={q.text}
                  type="button"
                  className="mj-shout-chip"
                  onClick={() => {
                    onSendReaction?.(q.emoji, q.text);
                    setSoundboardOpen(false);
                  }}
                >
                  {q.emoji} {q.text}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Unified Parlor Table Attire Popover (Synced Live to All Seated Players) */}
        {chaosMode && avatarPickerOpen && avatarStyle && onUpdateAvatarStyle && (
          <div
            ref={chaosPopoverRef}
            className={`mj-chaos-popover mj-chaos-popover--drip ${effectiveCollapsed ? 'is-dock-collapsed' : ''}`}
            role="dialog"
            aria-label="Parlor Table Attire"
          >
            <div className="mj-chaos-popover__head">
              <strong>Table Attire · 雀館裝束</strong>
              <button
                type="button"
                className="mj-icon-btn mj-icon-btn--xs"
                onClick={() => setAvatarPickerOpen(false)}
                aria-label="Close table attire"
              >
                <X size={13} />
              </button>
            </div>
            <Suspense fallback={null}>
              <LazyParlorWardrobeSelector
                value={avatarStyle}
                onChange={(next) => onUpdateAvatarStyle(next)}
                compact
              />
            </Suspense>
          </div>
        )}
      </div>

      {/* Ultra-Slim Floating Bottom HUD Stack Over Full-Bleed 3D Parlor Room (Zero Table Obstruction!) */}
      {bottomHud && (
        <div ref={bottomStackRef} className="mj-fullroom-bottom-stack">
          {bottomHud}
        </div>
      )}
    </div>
  );
});
