import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  ArrowLeft,
  Coins,
  Crosshair,
  Hand,
  RefreshCw,
  RotateCw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  applyPokerAction,
  choosePokerBotAction,
  createInitialPokerTable,
  describeLivePlayerHand,
  formatRankShort,
  getLegalPokerActions,
  startNextPokerHand,
  SUIT_SYMBOLS,
  type PokerCard,
  type PokerSeatIndex,
  type PokerTableState,
} from '../../lib/pokerEngine';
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

interface PokerVRTableProps {
  playerName: string;
  onGoHome: () => void;
}

const SEAT_TO_CHAOS_SIDE: Record<1 | 2 | 3, ChaosSide> = {
  1: 'right',
  2: 'top',
  3: 'left',
};

const DEALER_PUCK_POS: Record<PokerSeatIndex, [number, number]> = {
  0: [1.95, 2.55],
  1: [3.65, -0.95],
  2: [-1.95, -2.55],
  3: [-3.65, 0.95],
};

const SEAT_BET_POS: Record<PokerSeatIndex, [number, number]> = {
  0: [0, 1.95],
  1: [3.2, 0.05],
  2: [0, -1.95],
  3: [-3.2, 0.05],
};

const SEAT_STACK_POS: Record<PokerSeatIndex, [number, number]> = {
  0: [-2.85, 2.95],
  1: [4.55, 0.85],
  2: [2.55, -2.95],
  3: [-4.55, -0.85],
};

const CHIP_DENOMS: ReadonlyArray<{ value: number; color: number }> = [
  { value: 1000, color: 0xe6a632 },
  { value: 500, color: 0x7c3ec9 },
  { value: 100, color: 0x2e3138 },
  { value: 25, color: 0x1f9460 },
  { value: 5, color: 0xd9382e },
];

/** Builds the luxury casino emerald-baize oval felt texture with subtle gold betting oval & Kowloon watermark. */
function createPokerEmeraldFeltTexture(quality: ResolvedGraphicsTier): THREE.CanvasTexture {
  const w = quality === 'high' ? 1024 : 512;
  const h = quality === 'high' ? 680 : 340;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(w * 0.5, h * 0.48, w * 0.05, w * 0.5, h * 0.5, w * 0.58);
  grad.addColorStop(0, '#239868');
  grad.addColorStop(0.55, '#1b7a52');
  grad.addColorStop(1, '#12543a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven baize diagonal texture
  if (quality !== 'potato') {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.025)';
    ctx.lineWidth = 1;
    for (let i = -h; i < w + h; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
  }

  // Brushed gold casino oval betting line
  ctx.save();
  ctx.strokeStyle = 'rgba(242, 206, 126, 0.48)';
  ctx.lineWidth = Math.max(2, w / 280);
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, w * 0.37, h * 0.34, 0, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(242, 206, 126, 0.2)';
  ctx.lineWidth = Math.max(1, w / 512);
  ctx.beginPath();
  ctx.ellipse(w * 0.5, h * 0.5, w * 0.355, h * 0.32, 0, 0, Math.PI * 2);
  ctx.stroke();

  // Subtle center watermark above community cards
  ctx.fillStyle = 'rgba(245, 218, 152, 0.22)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 ${Math.round(w * 0.028)}px "Cormorant Garamond", Georgia, serif`;
  ctx.fillText('KOWLOON PARLOR · NO-LIMIT HOLD’EM', w * 0.5, h * 0.31);
  ctx.font = `700 ${Math.round(w * 0.022)}px "Noto Serif TC", Georgia, serif`;
  ctx.fillText('九龍雀館 · 德州撲克', w * 0.5, h * 0.7);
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

function createDealerButtonTexture(): THREE.CanvasTexture {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#faf6eb';
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = '#c99738';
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
  ctx.fillStyle = '#996a1c';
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
}: {
  card: PokerCard;
  size?: 'sm' | 'md';
  highlighted?: boolean;
}) {
  const isRed = card.suit === 'H' || card.suit === 'D';
  return (
    <div
      className={`pk-card-2d ${size === 'sm' ? 'pk-card-2d--sm' : ''} ${isRed ? 'is-red' : ''} ${
        highlighted ? 'is-highlight' : ''
      }`}
    >
      <span className="pk-card-2d__corner">{formatRankShort(card.rank)}</span>
      <span className="pk-card-2d__suit">{SUIT_SYMBOLS[card.suit]}</span>
    </div>
  );
}

export function PokerVRTable({ playerName, onGoHome }: PokerVRTableProps) {
  const { prefs, updatePrefs } = useTheme();
  const [highRoller, setHighRoller] = useState(false);
  const [table, setTable] = useState<PokerTableState>(() =>
    createInitialPokerTable({
      playerName: playerName || 'You',
      startingChips: 2000,
      smallBlind: 25,
      bigBlind: 50,
    }),
  );
  const [topDownFocus, setTopDownFocus] = useState(false);
  const [raiseInput, setRaiseInput] = useState(100);
  const [webglError, setWebglError] = useState(false);

  const mountRef = useRef<HTMLDivElement | null>(null);
  const tableRef = useRef<PokerTableState>(table);
  tableRef.current = table;
  const highRollerRef = useRef(highRoller);
  highRollerRef.current = highRoller;
  const topDownRef = useRef(topDownFocus);
  topDownRef.current = topDownFocus;

  // Keep player display name synced if session hydrates after direct /poker URL load
  useEffect(() => {
    const clean = playerName.trim();
    if (!clean) return;
    setTable((cur) => {
      if (cur.players[0].name === clean) return cur;
      const players = cur.players.map((p, i) => (i === 0 ? { ...p, name: clean } : p)) as typeof cur.players;
      return { ...cur, players };
    });
  }, [playerName]);

  const chaosSystemRef = useRef<VrChaosSystem | null>(null);
  const burstSystemRef = useRef<GameplayBurstSystem | null>(null);
  const shadowDirtyRef = useRef<boolean>(true);
  const syncSceneCardsRef = useRef<((st: PokerTableState) => void) | null>(null);
  const lastEventIdRef = useRef<number>(0);

  const me = table.players[0];
  const legal = useMemo(() => getLegalPokerActions(table, 0), [table]);
  const liveHand = useMemo(
    () => describeLivePlayerHand(me.holeCards, table.community),
    [me.holeCards, table.community],
  );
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

  // Keep raise slider clamped to legal bounds whenever turn opens
  useEffect(() => {
    if (legal.canRaise) {
      setRaiseInput((prev) =>
        Math.max(legal.minRaiseTo, Math.min(legal.maxRaiseTo, prev < legal.minRaiseTo ? legal.minRaiseTo : prev)),
      );
    }
  }, [legal.canRaise, legal.minRaiseTo, legal.maxRaiseTo, table.handNumber, table.street]);

  // Bot turn scheduler (snappy, human-feeling cadence!)
  useEffect(() => {
    if (table.street === 'showdown' || table.actionSeat === null || table.actionSeat === 0) {
      return undefined;
    }
    const actingSeat = table.actionSeat;
    const delay = 620 + Math.floor(Math.random() * 480);
    const timer = window.setTimeout(() => {
      setTable((cur) => {
        if (cur.street === 'showdown' || cur.actionSeat !== actingSeat) return cur;
        const { action, banter } = choosePokerBotAction(cur, actingSeat);
        return applyPokerAction(cur, actingSeat, action, banter);
      });
    }, delay);
    return () => window.clearTimeout(timer);
  }, [table.street, table.actionSeat, table.lastEvent.id]);

  // Always keep 3D cards & chips synced with latest table state; deduplicate SFX/particles cleanly by event key!
  useEffect(() => {
    syncSceneCardsRef.current?.(table);
    shadowDirtyRef.current = true;

    const eventKey = table.handNumber * 10000 + table.lastEvent.id;
    if (eventKey === lastEventIdRef.current) return;
    lastEventIdRef.current = eventKey;
    const ev = table.lastEvent;

    if (ev.kind === 'deal' || ev.kind === 'flop' || ev.kind === 'turn' || ev.kind === 'river') {
      soundEngine.playDiscard(true);
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.25, 0), 0xf6d07a, 14, 'bonus');
    } else if (ev.kind === 'all_in') {
      soundEngine.playTableSlam();
      burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.35, 0), 0xffc845, 36, 'call');
      chaosSystemRef.current?.triggerTableSlam();
    } else if (ev.kind === 'bet') {
      soundEngine.playSelect();
      if (ev.seat !== null) {
        const [bx, bz] = SEAT_BET_POS[ev.seat];
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(bx, 0.22, bz), 0xe8be6a, 10, 'slam');
      }
    } else if (ev.kind === 'check' || ev.kind === 'fold') {
      soundEngine.playSelect();
    } else if (ev.kind === 'showdown') {
      const playerWon = table.winners.some((w) => w.seat === 0);
      if (playerWon) {
        soundEngine.playWin();
        burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.5, 0.6), 0xffd566, 52, 'call');
        chaosSystemRef.current?.triggerVictoryConfetti('bottom');
      } else {
        soundEngine.playSelect();
        const winSeat = table.winners[0]?.seat;
        if (winSeat === 1 || winSeat === 2 || winSeat === 3) {
          chaosSystemRef.current?.triggerVictoryConfetti(SEAT_TO_CHAOS_SIDE[winSeat]);
        }
      }
    }
  }, [table]);

  // Keyboard shortcuts: V = Table Focus, Space = Next Hand at Showdown, Escape = Exit Focus / Home
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        soundEngine.playSelect();
        if (topDownRef.current) {
          setTopDownFocus(false);
        } else {
          onGoHome();
        }
      } else if (e.key === 'v' || e.key === 'V') {
        soundEngine.playSelect();
        setTopDownFocus((v) => !v);
      } else if (e.code === 'Space' && tableRef.current.street === 'showdown') {
        e.preventDefault();
        soundEngine.playDiscard();
        const rebuyAmt = highRollerRef.current ? 10000 : 2000;
        setTable((cur) =>
          startNextPokerHand(cur, Math.random, {
            autoRebuyBots: true,
            rebuyPlayerTo: cur.players[0].chips < cur.bigBlind ? rebuyAmt : undefined,
          }),
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onGoHome]);

  const handlePlayerAction = useCallback((kind: 'fold' | 'check' | 'call' | 'raise', amount?: number) => {
    setTable((cur) => applyPokerAction(cur, 0, { kind, amount }));
  }, []);

  const handleDealNext = useCallback(() => {
    soundEngine.playDiscard();
    const rebuyAmt = highRoller ? 10000 : 2000;
    setTable((cur) =>
      startNextPokerHand(cur, Math.random, {
        autoRebuyBots: true,
        rebuyPlayerTo: cur.players[0].chips < cur.bigBlind ? rebuyAmt : undefined,
      }),
    );
  }, [highRoller]);

  const handleToggleStakes = useCallback(() => {
    soundEngine.playSelect();
    const next = !highRoller;
    lastEventIdRef.current = -1;
    setHighRoller(next);
    setTable(
      createInitialPokerTable({
        playerName: playerName || 'You',
        startingChips: next ? 10000 : 2000,
        smallBlind: next ? 100 : 25,
        bigBlind: next ? 200 : 50,
      }),
    );
  }, [highRoller, playerName]);

  const handleSlapOpponent = useCallback((seat: 1 | 2 | 3) => {
    const side = SEAT_TO_CHAOS_SIDE[seat];
    soundEngine.playSlap();
    chaosSystemRef.current?.launchSlap('bottom', side, () => {
      soundEngine.playBonk();
    });
  }, []);

  const handleThrowProp = useCallback((kind: 'cash' | 'slipper' | 'pie') => {
    const activeOpps = ([2, 1, 3] as const).filter((s) => !tableRef.current.players[s].folded);
    const targetSeat = activeOpps[Math.floor(Math.random() * activeOpps.length)] ?? 2;
    const side = SEAT_TO_CHAOS_SIDE[targetSeat];
    soundEngine.playYeet();
    chaosSystemRef.current?.launchProp(kind, 'bottom', side, null, () => {
      soundEngine.playBonk();
    });
  }, []);

  const handleTableSlam = useCallback(() => {
    soundEngine.playTableSlam();
    chaosSystemRef.current?.triggerTableSlam();
    burstSystemRef.current?.spawnBurst(new THREE.Vector3(0, 0.25, 0), 0xf6c96e, 20, 'slam');
  }, []);

  // ============================================================================
  // Mount Cinema 3D Kowloon VR Poker Parlor Scene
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
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = isPotato ? 1.26 : 1.32;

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
    scene.background = new THREE.Color(0x35242b);
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 130);

    // 1. Cinema HDRI Sky Dome + PMREM Reflections + Panoramic Kowloon Parlor Room (Poker Hand-Rankings Board & Aligned Chairs!)
    const hdriRig: ParlorHdriRig = createParlorHdriEnvironment(renderer, activeTier);
    if (hdriRig.envTarget) {
      scene.environment = hdriRig.envTarget.texture;
      scene.environmentIntensity = isHigh ? 1.05 : 0.95;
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

    // 2. 5-Light Photometric Cinema Rig (identical look-dev grade to Mahjong!)
    const keyLight = new THREE.DirectionalLight(0xffe8c6, isPotato ? 2.45 : 2.65);
    keyLight.position.set(2.6, 14.5, 4.4);
    if (isRich) {
      keyLight.castShadow = true;
      keyLight.shadow.camera.left = -8.2;
      keyLight.shadow.camera.right = 8.2;
      keyLight.shadow.camera.top = 7.4;
      keyLight.shadow.camera.bottom = -7.4;
      keyLight.shadow.camera.near = 3.5;
      keyLight.shadow.camera.far = 26;
      const sm = isHigh ? 2048 : 1024;
      keyLight.shadow.mapSize.set(sm, sm);
      keyLight.shadow.bias = -0.00025;
      keyLight.shadow.normalBias = 0.022;
      keyLight.shadow.radius = isHigh ? 3.4 : 2.8;
      keyLight.shadow.intensity = 0.52;
    }
    const hemiLight = new THREE.HemisphereLight(0xfff2dc, 0x855336, isPotato ? 1.55 : 1.35);
    const rimLight = new THREE.DirectionalLight(0x7dd8ec, isPotato ? 0.95 : 1.15);
    rimLight.position.set(-9.0, 8.2, -11.5);
    const fillLight = new THREE.DirectionalLight(0xffdfb8, isPotato ? 0.65 : 0.72);
    fillLight.position.set(-3.2, 5.8, 13.5);
    scene.add(keyLight, hemiLight, rimLight, fillLight);

    let overheadSpot: THREE.SpotLight | null = null;
    if (isRich) {
      overheadSpot = new THREE.SpotLight(0xffd48e, isHigh ? 68 : 64, 38, Math.PI / 2.45, 0.88, 1.35);
      overheadSpot.position.set(0, 12.6, 0.35);
      overheadSpot.target.position.set(0, 0, 0.15);
      scene.add(overheadSpot, overheadSpot.target);
    }

    // 3. Volumetric Lamp Cone + Lantern Halos + Veranda Sunbeams + Golden Dust + Burst Sparks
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

    // 4. Sculpted Oval Casino Poker Table (Emerald Baize + Rosewood Racetrack + Oxblood Leather Rail + Brass Cupholders!)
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

    const pokerFeltTex = createPokerEmeraldFeltTexture(activeTier);
    ownedTexs.push(pokerFeltTex);
    const feltMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: pokerFeltTex,
            roughnessMap: createFeltRoughnessMap(activeTier),
            roughness: 1.0,
            metalness: 0.01,
            sheen: 0.85,
            sheenRoughness: 0.6,
            sheenColor: new THREE.Color('#8ae6be'),
            envMapIntensity: 0.68,
          })
        : new THREE.MeshStandardMaterial({
            map: pokerFeltTex,
            roughness: 0.84,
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

    // Oval Emerald Felt Slab (normalized planar UVs with V inverted for flipY=true so felt text reads upright!)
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

    // Lacquered Rosewood Racetrack Collar
    const woodTex = createWoodTexture('#8f5836', activeTier);
    const woodMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: woodTex,
            roughnessMap: createWoodRoughnessMap(activeTier),
            roughness: 1.0,
            ...(isHigh ? { bumpMap: createWoodBumpMap('high'), bumpScale: 0.014 } : {}),
            metalness: 0.04,
            clearcoat: isHigh ? 0.68 : 0.45,
            clearcoatRoughness: 0.18,
            envMapIntensity: 0.95,
          })
        : new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.36 }),
    );
    const racetrackGeo = trackGeo(createOvalRingGeometry(6.15, 4.25, 5.58, 3.74, 0.22, 56));
    const racetrack = new THREE.Mesh(racetrackGeo, woodMat);
    racetrack.position.y = -0.14;
    racetrack.castShadow = isRich;
    racetrack.receiveShadow = isRich;
    scene.add(racetrack);

    // Padded Oxblood Burgundy Leather Armrest Rail
    const leatherMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            color: 0x6b1d26,
            roughness: 0.34,
            metalness: 0.04,
            clearcoat: 0.42,
            clearcoatRoughness: 0.28,
            sheen: 0.28,
            sheenColor: new THREE.Color(0xb8525c),
            envMapIntensity: 0.95,
          })
        : new THREE.MeshStandardMaterial({ color: 0x6b1d26, roughness: 0.44 }),
    );
    const armrestGeo = trackGeo(createOvalRingGeometry(6.78, 4.82, 6.08, 4.18, 0.38, 56));
    const armrest = new THREE.Mesh(armrestGeo, leatherMat);
    armrest.position.y = -0.04;
    armrest.castShadow = isRich;
    armrest.receiveShadow = isRich;
    scene.add(armrest);

    // Brushed Brass Cup-Holders embedded in the Racetrack (4 seats)
    const brassMat = trackMat(
      isRich
        ? new THREE.MeshStandardMaterial({
            color: 0xe8c068,
            roughnessMap: createBrushedBrassRoughnessMap(),
            roughness: 1.0,
            metalness: 0.88,
            envMapIntensity: 1.25,
          })
        : new THREE.MeshStandardMaterial({ color: 0xe8c068, roughness: 0.28, metalness: 0.82 }),
    );
    const cupGeo = trackGeo(new THREE.TorusGeometry(0.24, 0.045, 10, 20));
    cupGeo.rotateX(Math.PI / 2);
    const cupWellGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.04, 16));
    const cupWellMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x161210, roughness: 0.6 }));
    for (const [cx, cz] of [
      [3.35, 3.2],
      [-3.35, -3.2],
      [5.55, -1.65],
      [-5.55, 1.65],
    ] as [number, number][]) {
      const rim = new THREE.Mesh(cupGeo, brassMat);
      rim.position.set(cx, 0.14, cz);
      const well = new THREE.Mesh(cupWellGeo, cupWellMat);
      well.position.set(cx, 0.11, cz);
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
    const apronMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x261a14, roughness: 0.6 }));
    const apron = new THREE.Mesh(apronGeo, apronMat);
    apron.position.y = -0.78;
    scene.add(apron);

    // 5. Glowing Dealer Puck ('D')
    const dealerTex = createDealerButtonTexture();
    ownedTexs.push(dealerTex);
    const dealerSideMat = trackMat(
      new THREE.MeshStandardMaterial({ color: 0xf4ecda, roughness: 0.26, metalness: 0.1 }),
    );
    const dealerTopMat = trackMat(
      new THREE.MeshStandardMaterial({ map: dealerTex, roughness: 0.24, metalness: 0.08 }),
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
    // Pull opponents snugly around the oval poker table & give them iconic Kowloon poker drip!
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

    // 7. Instanced 3D Clay-Composite Poker Chips (1 draw call for all seat stacks + active bets + center pot!)
    const chipGeo = trackGeo(new THREE.CylinderGeometry(0.21, 0.21, 0.055, isPotato ? 10 : 18));
    const chipMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            roughness: 0.46,
            metalness: 0.04,
            clearcoat: 0.18,
            clearcoatRoughness: 0.36,
          })
        : new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.48 }),
    );
    const MAX_CHIPS = 260;
    const chipInst = new THREE.InstancedMesh(chipGeo, chipMat, MAX_CHIPS);
    chipInst.frustumCulled = false;
    chipInst.castShadow = isRich;
    chipInst.receiveShadow = isRich;
    chipInst.count = 0;
    scene.add(chipInst);

    // 8. Dynamic 3D Playing Cards Layer (5 Community Cards + 8 Seated Hole Cards)
    const cardsGroup = new THREE.Group();
    scene.add(cardsGroup);
    const cardGeo = trackGeo(new THREE.BoxGeometry(0.86, 0.022, 1.2));
    const cardEdgeMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xf4ecda, roughness: 0.4 }));
    const cardBackMat = trackMat(
      isRich
        ? new THREE.MeshPhysicalMaterial({
            map: getPokerCardBackTexture(),
            roughnessMap: getPokerCardRoughnessMap(),
            roughness: 1.0,
            clearcoat: 0.32,
            clearcoatRoughness: 0.26,
            envMapIntensity: 0.55,
          })
        : new THREE.MeshStandardMaterial({ map: getPokerCardBackTexture(), roughness: 0.38 }),
    );
    const cardFaceMatCache = new Map<string, THREE.Material>();
    const getCardFaceMat = (card: PokerCard): THREE.Material => {
      let mat = cardFaceMatCache.get(card.id);
      if (!mat) {
        mat = trackMat(
          isRich
            ? new THREE.MeshPhysicalMaterial({
                map: getPokerCardFaceTexture(card),
                roughnessMap: getPokerCardRoughnessMap(),
                roughness: 1.0,
                clearcoat: 0.32,
                clearcoatRoughness: 0.26,
                envMapIntensity: 0.55,
              })
            : new THREE.MeshStandardMaterial({ map: getPokerCardFaceTexture(card), roughness: 0.38 }),
        );
        cardFaceMatCache.set(card.id, mat);
      }
      return mat;
    };

    const cardShadowGeo = trackGeo(new THREE.PlaneGeometry(0.98, 1.32));
    cardShadowGeo.rotateX(-Math.PI / 2);
    const cardShadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        map: createContactShadowTexture(),
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
      }),
    );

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
      baseScale: number;
      cardId: string | null;
      targetPos: THREE.Vector3;
      targetRot: THREE.Euler;
      highlight?: THREE.Mesh;
    }
    const cardEntryMap = new Map<string, AnimatedCardEntry>();
    let cardEntries: AnimatedCardEntry[] = [];

    const upsertCardEntry = (
      slotKey: string,
      card: PokerCard | null,
      faceUp: boolean,
      pos: [number, number, number],
      rot: [number, number, number],
      isWinning: boolean,
      scale = 1.0,
    ) => {
      const topMat = card ? getCardFaceMat(card) : cardBackMat;
      const desiredY = pos[1] + (isWinning ? 0.14 : 0);
      const desiredRotZ = faceUp ? rot[2] : rot[2] + Math.PI;
      const existing = cardEntryMap.get(slotKey);

      if (existing) {
        // Reuse existing 3D card mesh smoothly (zero teleport/re-deal on bets/checks/raises!)
        if (existing.cardId !== (card?.id ?? null)) {
          const mats = existing.mesh.material as THREE.Material[];
          mats[2] = topMat;
          existing.cardId = card?.id ?? null;
        }
        existing.baseScale = scale;
        existing.mesh.scale.setScalar(scale);
        existing.targetPos.set(pos[0], desiredY, pos[2]);
        existing.targetRot.set(rot[0], rot[1], desiredRotZ);
        existing.shadow.position.set(pos[0], 0.008, pos[2]);
        existing.shadow.rotation.y = rot[1];
        existing.shadow.scale.setScalar(scale);

        if (isWinning && !existing.highlight) {
          const hl = new THREE.Mesh(winHaloGeo, winHaloMat);
          hl.position.set(pos[0], 0.014, pos[2]);
          hl.scale.set(scale * 0.92, 1, scale * 1.24);
          cardsGroup.add(hl);
          existing.highlight = hl;
        } else if (!isWinning && existing.highlight) {
          cardsGroup.remove(existing.highlight);
          existing.highlight = undefined;
        }
        return;
      }

      // Brand-new card for this hand/street: glide smoothly from dealer center!
      const materials = [
        cardEdgeMat,
        cardEdgeMat,
        topMat,
        cardBackMat,
        cardEdgeMat,
        cardEdgeMat,
      ];
      const mesh = new THREE.Mesh(cardGeo, materials);
      mesh.castShadow = isRich;
      mesh.receiveShadow = isRich;
      mesh.scale.setScalar(scale);
      mesh.position.set(0, 0.35, -0.4);
      mesh.rotation.set(rot[0], rot[1], desiredRotZ);

      const shadow = new THREE.Mesh(cardShadowGeo, cardShadowMat);
      shadow.position.set(pos[0], 0.008, pos[2]);
      shadow.rotation.y = rot[1];
      shadow.scale.setScalar(scale);

      let highlight: THREE.Mesh | undefined;
      if (isWinning) {
        highlight = new THREE.Mesh(winHaloGeo, winHaloMat);
        highlight.position.set(pos[0], 0.014, pos[2]);
        highlight.scale.set(scale * 0.92, 1, scale * 1.24);
        cardsGroup.add(highlight);
      }
      cardsGroup.add(mesh, shadow);
      cardEntryMap.set(slotKey, {
        mesh,
        shadow,
        baseScale: scale,
        cardId: card?.id ?? null,
        targetPos: new THREE.Vector3(pos[0], desiredY, pos[2]),
        targetRot: new THREE.Euler(rot[0], rot[1], desiredRotZ),
        highlight,
      });
    };

    const dummy = new THREE.Object3D();
    const tmpColor = new THREE.Color();

    const syncPoker3DScene = (st: PokerTableState) => {
      const seenKeys = new Set<string>();
      const handPrefix = `h${st.handNumber}:${st.smallBlind}`;
      const winIds = new Set<string>();
      for (const w of st.winners) {
        for (const id of w.bestCardIds) winIds.add(id);
      }
      const isShowdown = st.street === 'showdown';

      // 1. Center 5 Community Cards (Flop, Turn, River) right in the bright overhead lamp pool!
      const comCount = st.community.length;
      for (let i = 0; i < comCount; i += 1) {
        const card = st.community[i]!;
        const x = (i - 2) * 1.06;
        const key = `${handPrefix}:com-${i}`;
        seenKeys.add(key);
        upsertCardEntry(key, card, true, [x, 0.032, -0.15], [0, 0, 0], isShowdown && winIds.has(card.id), 1.08);
      }

      // 2. Player's 2 Large Tilted POV Hole Cards near bottom rail
      const myP = st.players[0];
      if (!myP.folded && myP.holeCards.length === 2) {
        const k0 = `${handPrefix}:seat-0-0`;
        const k1 = `${handPrefix}:seat-0-1`;
        seenKeys.add(k0);
        seenKeys.add(k1);
        upsertCardEntry(
          k0,
          myP.holeCards[0]!,
          true,
          [-0.58, 0.44, 2.75],
          [0.52, 0.09, 0],
          isShowdown && winIds.has(myP.holeCards[0]!.id),
          1.16,
        );
        upsertCardEntry(
          k1,
          myP.holeCards[1]!,
          true,
          [0.58, 0.44, 2.75],
          [0.52, -0.09, 0],
          isShowdown && winIds.has(myP.holeCards[1]!.id),
          1.16,
        );
      }

      // 3. Opponent Hole Cards (face-down during play, smoothly flip face-up in place at Showdown!)
      const oppSpecs: Array<{
        seat: 1 | 2 | 3;
        positions: [[number, number], [number, number]];
        rotY: number;
      }> = [
        { seat: 2, positions: [[-0.48, -2.65], [0.48, -2.65]], rotY: 0 },
        { seat: 3, positions: [[-4.15, -0.52], [-4.15, 0.48]], rotY: Math.PI / 2 },
        { seat: 1, positions: [[4.15, 0.52], [4.15, -0.48]], rotY: -Math.PI / 2 },
      ];
      const revealAll = isShowdown && st.players.filter((p) => !p.folded).length > 1;
      for (const spec of oppSpecs) {
        const opp = st.players[spec.seat];
        if (opp.folded || opp.holeCards.length < 2) continue;
        opp.holeCards.forEach((card, idx) => {
          const [cx, cz] = spec.positions[idx]!;
          const key = `${handPrefix}:seat-${spec.seat}-${idx}`;
          seenKeys.add(key);
          upsertCardEntry(
            key,
            revealAll ? card : null,
            revealAll,
            [cx, 0.032, cz],
            [0, spec.rotY + (idx === 0 ? -0.08 : 0.08), 0],
            revealAll && winIds.has(card.id),
            0.88,
          );
        });
      }

      // Prune folded or previous-hand cards cleanly
      for (const [key, entry] of cardEntryMap.entries()) {
        if (!seenKeys.has(key)) {
          cardsGroup.remove(entry.mesh, entry.shadow);
          if (entry.highlight) cardsGroup.remove(entry.highlight);
          cardEntryMap.delete(key);
        }
      }
      cardEntries = Array.from(cardEntryMap.values());

      // 4. Move Dealer Puck smoothly to current dealer
      const [dx, dz] = DEALER_PUCK_POS[st.dealerSeat];
      dealerTarget.set(dx, 0.06, dz);

      // 5. Populate Instanced 3D Clay Chip Stacks (Seat Bankrolls + Street Bets + Center Pot Pyramid!)
      let chipIdx = 0;
      const pushStack = (cx: number, cz: number, totalAmount: number, maxCols: number) => {
        if (totalAmount <= 0 || chipIdx >= MAX_CHIPS) return;
        let rem = totalAmount;
        let col = 0;
        for (const denom of CHIP_DENOMS) {
          if (col >= maxCols || chipIdx >= MAX_CHIPS) break;
          const cnt = Math.min(10, Math.floor(rem / denom.value));
          if (cnt <= 0) continue;
          rem -= cnt * denom.value;
          const ox = cx + (col - (maxCols - 1) * 0.5) * 0.46;
          const oz = cz + ((col % 2) - 0.5) * 0.16;
          tmpColor.setHex(denom.color);
          for (let h = 0; h < cnt && chipIdx < MAX_CHIPS; h += 1) {
            dummy.position.set(ox, 0.03 + h * 0.058, oz);
            dummy.rotation.set(0, h * 0.3, 0);
            dummy.scale.set(1, 1, 1);
            dummy.updateMatrix();
            chipInst.setMatrixAt(chipIdx, dummy.matrix);
            chipInst.setColorAt(chipIdx, tmpColor);
            chipIdx += 1;
          }
          col += 1;
        }
      };

      for (const p of st.players) {
        const [sx, sz] = SEAT_STACK_POS[p.seat];
        pushStack(sx, sz, p.chips, 3);
        const [bx, bz] = SEAT_BET_POS[p.seat];
        pushStack(bx, bz, p.streetBet, 2);
      }

      // Center pot chip pyramid right below the 5 community cards
      pushStack(0, 1.02, st.pot, 4);

      chipInst.count = chipIdx;
      chipInst.instanceMatrix.needsUpdate = true;
      if (chipInst.instanceColor) chipInst.instanceColor.needsUpdate = true;
    };

    syncSceneCardsRef.current = syncPoker3DScene;
    syncPoker3DScene(tableRef.current);

    // Click any 3D VR avatar directly to slap them!
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const handleCanvasClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(chaosSys.avatarHitProxies, false);
      const side = hits[0]?.object?.userData?.chaosSide as ChaosSide | undefined;
      if (side === 'top' || side === 'left' || side === 'right') {
        soundEngine.playSlap();
        chaosSys.launchSlap('bottom', side, () => soundEngine.playBonk());
      }
    };
    renderer.domElement.addEventListener('click', handleCanvasClick);

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(160, Math.floor(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    let rafId = 0;
    const startMs = performance.now();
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

      // Animate dealer puck + dealt cards gliding into slots
      dealerPuck.position.lerp(dealerTarget, damp);
      for (const entry of cardEntries) {
        entry.mesh.position.lerp(entry.targetPos, Math.min(1, dtSec * 11));
        entry.mesh.rotation.x += (entry.targetRot.x - entry.mesh.rotation.x) * Math.min(1, dtSec * 11);
        entry.mesh.rotation.y += (entry.targetRot.y - entry.mesh.rotation.y) * Math.min(1, dtSec * 11);
        entry.mesh.rotation.z += (entry.targetRot.z - entry.mesh.rotation.z) * Math.min(1, dtSec * 11);
        if (entry.highlight) {
          const pulse = 1 + Math.sin(nowSec * 6.0) * 0.05;
          entry.highlight.scale.set(entry.baseScale * 0.92 * pulse, 1, entry.baseScale * 1.24 * pulse);
        }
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

      if (isRich && shadowDirtyRef.current) {
        renderer.shadowMap.needsUpdate = true;
        shadowDirtyRef.current = false;
      }

      renderer.render(scene, camera);
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
      renderer.domElement.removeEventListener('click', handleCanvasClick);
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLoss);
      renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);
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
            <span>Pot {table.pot.toLocaleString()}</span>
          </span>
        </div>

        <div className="pk-topbar__right">
          <button
            type="button"
            className={`pk-btn ${highRoller ? 'is-active' : ''}`}
            onClick={handleToggleStakes}
            title="Switch between Street (25/50) and High Roller (100/200) blinds"
          >
            <Sparkles size={13} />
            <span>{highRoller ? 'High Roller' : 'Street 25/50'}</span>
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

        {/* Quick VR Fun Toys (Slap / Cash Shower / Slipper / Table Slam!) */}
        <div className="pk-vr-fun-dock" aria-label="VR Poker Parlor Fun">
          <span className="pk-vr-fun-dock__eyebrow">VR PARLOR</span>
          <div className="pk-vr-fun-dock__row">
            <button
              type="button"
              className="pk-fun-btn pk-fun-btn--slap"
              onClick={() => handleSlapOpponent(2)}
              title="Slap Uncle Ah Seng (or click any player in 3D!)"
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

        {/* 3 Clickable 3D Opponent Badges */}
        {([
          [2, 'top'],
          [3, 'left'],
          [1, 'right'],
        ] as const).map(([seatIdx, posClass]) => {
          const p = table.players[seatIdx];
          const isActing = table.actionSeat === seatIdx;
          const isWin = winnerSeatSet.has(seatIdx);
          return (
            <button
              key={seatIdx}
              type="button"
              className={`pk-seat-badge pk-seat-badge--${posClass} ${isActing ? 'is-acting' : ''} ${
                isWin ? 'is-winner' : ''
              } ${p.folded ? 'is-folded' : ''}`}
              onClick={() => handleSlapOpponent(seatIdx)}
              title={`Click to slap ${p.name}!`}
            >
              <div className="pk-seat-badge__head">
                <span className="pk-seat-badge__name">{p.name}</span>
                <span className="pk-seat-badge__chips">${p.chips.toLocaleString()}</span>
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
              {p.banter && <span className="pk-seat-badge__banter">“{p.banter}”</span>}
            </button>
          );
        })}

        {/* Status / Showdown Celebration Toast */}
        <div className={`pk-status-toast ${playerWonShowdown ? 'is-win' : ''}`} role="status">
          {table.statusLine}
        </div>

        {/* Bottom Poker Control Dock */}
        <div className="pk-bottom-dock">
          {table.community.length > 0 && (
            <div className="pk-community-strip" aria-label="Community Board Cards">
              <span className="pk-community-strip__label">{table.street}</span>
              {table.community.map((card) => (
                <PokerCard2D
                  key={card.id}
                  card={card}
                  size="sm"
                  highlighted={table.street === 'showdown' && winningCardSet.has(card.id)}
                />
              ))}
            </div>
          )}

          <div className="pk-dock-card">
            <div className="pk-player-hand">
              <div className="pk-hole-pair">
                {me.holeCards.map((card) => (
                  <PokerCard2D
                    key={card.id}
                    card={card}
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
                </div>
                <div className="pk-hand-meta__chips">${me.chips.toLocaleString()}</div>
                <div className="pk-hand-meta__rank">{me.folded ? 'Folded' : liveHand.label}</div>
                {!me.folded && (
                  <div className="pk-strength-bar" aria-label={`Hand strength ${liveHand.strengthPct}%`}>
                    <div
                      className="pk-strength-bar__fill"
                      style={{ width: `${liveHand.strengthPct}%` }}
                    />
                  </div>
                )}
              </div>
            </div>

            <div className="pk-actions">
              {table.street === 'showdown' ? (
                <div className="pk-action-row">
                  <button type="button" className="pk-act-btn pk-act-btn--raise" onClick={handleDealNext}>
                    {me.chips < table.bigBlind ? <RefreshCw size={15} /> : <RotateCw size={15} />}
                    <span>
                      {me.chips < table.bigBlind
                        ? `Rebuy $${(highRoller ? 10000 : 2000).toLocaleString()} & Deal Next`
                        : 'Deal Next Hand (Space)'}
                    </span>
                  </button>
                </div>
              ) : table.actionSeat === 0 ? (
                <>
                  {legal.canRaise && (
                    <div className="pk-raise-bar">
                      <button
                        type="button"
                        className="pk-preset-chip"
                        onClick={() => setRaiseInput(legal.minRaiseTo)}
                      >
                        Min
                      </button>
                      <button
                        type="button"
                        className="pk-preset-chip"
                        onClick={() =>
                          setRaiseInput(
                            Math.max(
                              legal.minRaiseTo,
                              Math.min(
                                legal.maxRaiseTo,
                                Math.round((table.currentBet + Math.max(table.bigBlind, table.pot * 0.5)) / 25) * 25,
                              ),
                            ),
                          )
                        }
                      >
                        ½ Pot
                      </button>
                      <button
                        type="button"
                        className="pk-preset-chip"
                        onClick={() =>
                          setRaiseInput(
                            Math.max(
                              legal.minRaiseTo,
                              Math.min(
                                legal.maxRaiseTo,
                                Math.round((table.currentBet + Math.max(table.bigBlind * 2, table.pot)) / 25) * 25,
                              ),
                            ),
                          )
                        }
                      >
                        Pot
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
                    </div>
                  )}

                  <div className="pk-action-row">
                    {legal.canFold && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--fold"
                        onClick={() => handlePlayerAction('fold')}
                      >
                        Fold
                      </button>
                    )}
                    {legal.canCheck && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--check"
                        onClick={() => handlePlayerAction('check')}
                      >
                        Check
                      </button>
                    )}
                    {legal.canCall && (
                      <button
                        type="button"
                        className="pk-act-btn pk-act-btn--check"
                        onClick={() => handlePlayerAction('call')}
                      >
                        {legal.isAllInCall
                          ? `Call All-In ($${legal.callAmount.toLocaleString()})`
                          : `Call $${legal.callAmount.toLocaleString()}`}
                      </button>
                    )}
                    {legal.canRaise && (
                      <>
                        <button
                          type="button"
                          className="pk-act-btn pk-act-btn--raise"
                          onClick={() => handlePlayerAction('raise', raiseInput)}
                        >
                          {table.currentBet === 0
                            ? `Bet $${raiseInput.toLocaleString()}`
                            : `Raise to $${raiseInput.toLocaleString()}`}
                        </button>
                        <button
                          type="button"
                          className="pk-act-btn pk-act-btn--allin"
                          onClick={() => handlePlayerAction('raise', legal.maxRaiseTo)}
                        >
                          ALL-IN ${legal.maxRaiseTo.toLocaleString()}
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
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
