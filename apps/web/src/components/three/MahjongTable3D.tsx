import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Bot, Mic, MicOff } from 'lucide-react';
import { SEAT_WINDS, WIND_LABELS } from '@mahjongnow/engine';
import type { ClientRoomState, Meld, SeatIndex, TileInstance, TileKind } from '@mahjongnow/engine';
import { useTheme } from '../../theme/ThemeContext';
import { DEPTH_LEVEL_VARS, FELT_PRESETS, TILE_BACK_PRESETS } from '../../theme/themes';
import { soundEngine } from '../../lib/sound';
import type { IncomingTableReaction } from '../../lib/useRoomSocket';
import {
  createDieFaceTexture,
  createFeltTexture,
  createWoodTexture,
  drawCenterCompassCanvas,
  getTileFaceTexture,
} from './tileTextures';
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
  speakingGuestIds?: Set<string>;
  seatReactions?: Record<string, IncomingTableReaction>;
  onSelectTile: (tileId: number | null) => void;
  onDiscardTile: (tileId: number) => void;
  onFallbackToClub?: () => void;
}

type RelSide = 'bottom' | 'right' | 'top' | 'left';

interface FlyingTileAnim {
  group: THREE.Group;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startRot: THREE.Euler;
  endRot: THREE.Euler;
  arcHeight: number;
  startTime: number;
  duration: number;
  revealOnLand?: THREE.Object3D | null;
  spawnRippleOnLand?: boolean;
}

interface ImpactRipple {
  mesh: THREE.Mesh;
  startTime: number;
  duration: number;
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
  ivory: THREE.MeshPhysicalMaterial;
  ivoryDim: THREE.MeshPhysicalMaterial;
  back: THREE.MeshPhysicalMaterial;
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
  maxAnisotropy: number;
  tileId?: number;
}): THREE.Group {
  const geos = getSharedTileGeometries();
  const group = new THREE.Group();
  const ivoryMat = options.dimmed ? options.mats.ivoryDim : options.mats.ivory;
  const backMat = options.mats.back;

  if (options.standing === 'opponent') {
    // White bone-ivory BEHIND (-Z, toward opponent)
    const ivoryT = STAND_D * 0.58;
    const ivoryMesh = new THREE.Mesh(geos.standIvory, ivoryMat);
    ivoryMesh.position.z = -ivoryT + 0.01;
    ivoryMesh.castShadow = true;
    ivoryMesh.receiveShadow = true;
    group.add(ivoryMesh);

    // Colored acrylic backing IN FRONT (+Z, facing table center & camera!)
    const backMesh = new THREE.Mesh(geos.standBack, backMat);
    backMesh.position.z = -0.01;
    backMesh.castShadow = true;
    backMesh.receiveShadow = true;
    group.add(backMesh);

    return group;
  }

  if (options.standing === 'player' && options.kind) {
    // Colored acrylic backing BEHIND (-Z, toward table felt)
    const backT = 0.12;
    const backMesh = new THREE.Mesh(geos.playerStandBack, backMat);
    backMesh.position.z = -backT + 0.01;
    backMesh.castShadow = true;
    backMesh.receiveShadow = true;
    group.add(backMesh);

    // Sculpted white bone-ivory IN FRONT (+Z, facing YOU!)
    const ivoryT = 0.17;
    const ivoryMesh = new THREE.Mesh(geos.playerStandIvory, ivoryMat);
    ivoryMesh.position.z = -0.01;
    ivoryMesh.castShadow = true;
    ivoryMesh.receiveShadow = true;
    if (options.tileId !== undefined) {
      ivoryMesh.userData.playerTileId = options.tileId;
    }
    group.add(ivoryMesh);

    // Carved high-res face plate flush on the +Z ivory face (matte anti-glare ink for razor legibility!)
    const faceTex = getTileFaceTexture(options.kind, options.showIndex, options.maxAnisotropy);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      roughness: 0.78,
      metalness: 0.0,
      envMapIntensity: 0.14,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const faceMesh = new THREE.Mesh(geos.playerStandFacePlate, faceMat);
    faceMesh.position.z = ivoryT - 0.008;
    if (options.tileId !== undefined) {
      faceMesh.userData.playerTileId = options.tileId;
    }
    group.add(faceMesh);

    return group;
  }

  // Flat laid tile (either face-up discard/meld or face-down wall/concealed kong)
  const flatIvoryH = TILE_H * 0.62;
  const flatBackH = TILE_H * 0.42;

  if (options.faceUp && options.kind) {
    // Bottom colored backing slab
    const backMesh = new THREE.Mesh(geos.flatBack, backMat);
    backMesh.position.y = 0;
    backMesh.castShadow = true;
    backMesh.receiveShadow = true;
    group.add(backMesh);

    // Top ivory slab
    const ivoryMesh = new THREE.Mesh(geos.flatIvory, ivoryMat);
    ivoryMesh.position.y = flatBackH - 0.018;
    ivoryMesh.castShadow = true;
    ivoryMesh.receiveShadow = true;
    group.add(ivoryMesh);

    // Crisp carved face plate on top of the ivory bevel (anti-glare so discard symbols pop clearly!)
    const faceTex = getTileFaceTexture(options.kind, options.showIndex, options.maxAnisotropy);
    const faceMat = new THREE.MeshStandardMaterial({
      map: faceTex,
      color: options.dimmed ? 0x9b958a : 0xffffff,
      roughness: 0.76,
      metalness: 0.0,
      envMapIntensity: 0.16,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const faceMesh = new THREE.Mesh(geos.flatFacePlate, faceMat);
    faceMesh.position.y = flatBackH + flatIvoryH - 0.015;
    group.add(faceMesh);
  } else {
    // Face-down tile (wall tile or concealed Kong end-tile): ivory bottom + glossy colored backing on top
    const ivoryMesh = new THREE.Mesh(geos.flatIvory, ivoryMat);
    ivoryMesh.position.y = 0;
    ivoryMesh.castShadow = true;
    ivoryMesh.receiveShadow = true;
    group.add(ivoryMesh);

    const backMesh = new THREE.Mesh(geos.flatBack, backMat);
    backMesh.position.y = flatIvoryH - 0.018;
    backMesh.castShadow = true;
    backMesh.receiveShadow = true;
    group.add(backMesh);
  }

  return group;
}

/** Computes world coordinates for all 88 double-stacked wall tiles around the inner square */
function computeWallSlots(): { pos: THREE.Vector3; rotY: number }[] {
  const slots: { pos: THREE.Vector3; rotY: number }[] = [];
  const stacksPerSide = 11;
  const step = TILE_W + 0.026;
  const span = (stacksPerSide - 1) * step;
  const wallRadius = 3.5;

  const sides: { build: (i: number) => { x: number; z: number; rotY: number } }[] = [
    { build: (i) => ({ x: -span / 2 + i * step, z: -wallRadius, rotY: Math.PI }) },
    { build: (i) => ({ x: wallRadius, z: -span / 2 + i * step, rotY: Math.PI / 2 }) },
    { build: (i) => ({ x: span / 2 - i * step, z: wallRadius, rotY: 0 }) },
    { build: (i) => ({ x: -wallRadius, z: span / 2 - i * step, rotY: -Math.PI / 2 }) },
  ];

  for (const side of sides) {
    for (let i = 0; i < stacksPerSide; i += 1) {
      const { x, z, rotY } = side.build(i);
      slots.push({ pos: new THREE.Vector3(x, TILE_H + 0.004, z), rotY });
      slots.push({ pos: new THREE.Vector3(x, 0, z), rotY });
    }
  }

  return slots;
}

const WALL_SLOTS = computeWallSlots();

function getSideHandOrigin(side: RelSide): { pos: THREE.Vector3; rotY: number } {
  switch (side) {
    case 'bottom':
      return { pos: new THREE.Vector3(0.3, 0.55, 4.92), rotY: 0 };
    case 'right':
      return { pos: new THREE.Vector3(4.92, 0.5, 0), rotY: Math.PI / 2 };
    case 'top':
      return { pos: new THREE.Vector3(0, 0.5, -4.92), rotY: Math.PI };
    case 'left':
      return { pos: new THREE.Vector3(-4.92, 0.5, 0), rotY: -Math.PI / 2 };
  }
}

function getDiscardSlotTransform(
  side: RelSide,
  idx: number,
): { pos: THREE.Vector3; rotY: number } {
  const cols = 6;
  const col = idx % cols;
  const row = Math.floor(idx / cols);
  const stepX = TILE_W + 0.025;
  const stepZ = TILE_D + 0.025;
  const localX = (col - (cols - 1) / 2) * stepX;
  const localZ = 1.44 + row * stepZ;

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
        // Shared tile geometries are cached globally and NOT disposed here
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => {
            if (!protectedMats.has(m)) m.dispose();
          });
        } else if (!protectedMats.has(obj.material)) {
          obj.material.dispose();
        }
      }
    });
  }
}

export function MahjongTable3D({
  room,
  selectedTileId,
  canDiscard,
  speakingGuestIds,
  seatReactions,
  onSelectTile,
  onDiscardTile,
  onFallbackToClub,
}: MahjongTable3DProps) {
  const { prefs } = useTheme();
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState(false);

  // Persistent Three.js refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const feltMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const woodMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const sharedMatsRef = useRef<SharedMaterials | null>(null);
  const compassCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const compassTexRef = useRef<THREE.CanvasTexture | null>(null);
  const turnLedRef = useRef<THREE.Mesh | null>(null);

  const wallGroupRef = useRef<THREE.Group | null>(null);
  const oppRacksGroupRef = useRef<THREE.Group | null>(null);
  const playerRackGroupRef = useRef<THREE.Group | null>(null);
  const discardsGroupRef = useRef<THREE.Group | null>(null);
  const meldsGroupRef = useRef<THREE.Group | null>(null);
  const highlightMeshRef = useRef<THREE.Mesh | null>(null);
  const animLayerRef = useRef<THREE.Group | null>(null);
  const rippleLayerRef = useRef<THREE.Group | null>(null);

  // Interactive & animation state refs
  const activeAnimsRef = useRef<FlyingTileAnim[]>([]);
  const activeRipplesRef = useRef<ImpactRipple[]>([]);
  const playerTileEntriesRef = useRef<PlayerTileEntry[]>([]);
  const playerTilePositionsRef = useRef<Map<number, THREE.Vector3>>(new Map());
  const hoveredTileIdRef = useRef<number | null>(null);
  const selectedTileIdRef = useRef<number | null>(selectedTileId);
  const canDiscardRef = useRef<boolean>(canDiscard);
  const onSelectRef = useRef(onSelectTile);
  const onDiscardRef = useRef(onDiscardTile);

  const pointerOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const targetPitchRef = useRef<number>(DEPTH_LEVEL_VARS[prefs.depthLevel].camPitch);
  const prevHistoryIdRef = useRef<number>(0);
  const prevWallCountRef = useRef<number>(room.hand?.wallRemaining ?? 83);
  const discardMeshMapRef = useRef<Map<number, THREE.Group>>(new Map());

  selectedTileIdRef.current = selectedTileId;
  canDiscardRef.current = canDiscard;
  onSelectRef.current = onSelectTile;
  onDiscardRef.current = onDiscardTile;

  const hand = room.hand;
  const bottomSeat: SeatIndex = room.viewerSeat ?? 0;
  const rightSeat = ((bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((bottomSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((bottomSeat + 3) % 4) as SeatIndex;

  const seatToRelSide = (seat: SeatIndex): RelSide => {
    if (seat === bottomSeat) return 'bottom';
    if (seat === rightSeat) return 'right';
    if (seat === topSeat) return 'top';
    return 'left';
  };

  useEffect(() => {
    targetPitchRef.current = DEPTH_LEVEL_VARS[prefs.depthLevel].camPitch;
  }, [prefs.depthLevel]);

  // 1. Initialize Studio PBR WebGL Scene, RoomEnvironment, Wood/Brass Table, Dice, Raycaster & 60fps Loop
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.88;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    // Controlled Studio PMREM environment (subtle rich reflections, zero white glare washout!)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    scene.environmentIntensity = 0.45;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    cameraRef.current = camera;

    // Shared Glossy Acrylic PBR Tile Materials (warm rich ivory, controlled reflections)
    const initialBack = TILE_BACK_PRESETS[prefs.tileBack];
    const sharedMats: SharedMaterials = {
      ivory: new THREE.MeshPhysicalMaterial({
        color: 0xf1e8d6,
        roughness: 0.3,
        metalness: 0.02,
        clearcoat: 0.65,
        clearcoatRoughness: 0.2,
        envMapIntensity: 0.45,
      }),
      ivoryDim: new THREE.MeshPhysicalMaterial({
        color: 0xb2aa9b,
        roughness: 0.46,
        metalness: 0.02,
        clearcoat: 0.25,
        clearcoatRoughness: 0.3,
        envMapIntensity: 0.3,
      }),
      back: new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(initialBack.depthColor),
        roughness: 0.28,
        metalness: 0.05,
        clearcoat: 0.78,
        clearcoatRoughness: 0.16,
        envMapIntensity: 0.65,
      }),
    };
    sharedMatsRef.current = sharedMats;

    // Warm Moody Parlor Lighting Rig (balanced so tile ink is vivid & never washed out!)
    const hemiLight = new THREE.HemisphereLight(0xfff1dc, 0x1c1410, 0.38);
    scene.add(hemiLight);

    const overheadSpot = new THREE.SpotLight(0xffe9c7, 22, 36, Math.PI / 3.2, 0.62, 1.45);
    overheadSpot.position.set(1.0, 14.5, 2.2);
    overheadSpot.target.position.set(0, 0, 0.2);
    overheadSpot.castShadow = true;
    overheadSpot.shadow.mapSize.set(2048, 2048);
    overheadSpot.shadow.camera.near = 5;
    overheadSpot.shadow.camera.far = 26;
    overheadSpot.shadow.bias = -0.0004;
    overheadSpot.shadow.radius = 3;
    scene.add(overheadSpot, overheadSpot.target);

    const rimLight = new THREE.DirectionalLight(0xcddcf0, 0.34);
    rimLight.position.set(-7, 9, -8);
    scene.add(rimLight);

    // Table Felt Surface
    const feltPreset = FELT_PRESETS[prefs.feltColor];
    const feltTex = createFeltTexture(feltPreset.centerHex, feltPreset.edgeHex);
    const feltMat = new THREE.MeshStandardMaterial({
      map: feltTex,
      roughness: 0.92,
      metalness: 0.02,
    });
    feltMatRef.current = feltMat;

    const feltMesh = new THREE.Mesh(new THREE.BoxGeometry(11.3, 0.32, 11.3), feltMat);
    feltMesh.position.y = -0.16;
    feltMesh.receiveShadow = true;
    scene.add(feltMesh);

    // Lacquered Walnut / Rosewood Wood Grain Rails + Brushed Brass Trim & Corner Brackets
    const woodTex = createWoodTexture(feltPreset.woodHex);
    const woodMat = new THREE.MeshPhysicalMaterial({
      map: woodTex,
      roughness: 0.34,
      metalness: 0.04,
      clearcoat: 0.62,
      clearcoatRoughness: 0.2,
    });
    woodMatRef.current = woodMat;

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xd6b066,
      roughness: 0.26,
      metalness: 0.86,
    });

    const plinthMat = new THREE.MeshStandardMaterial({
      color: 0x16110e,
      roughness: 0.72,
      metalness: 0.08,
    });

    const plinth = new THREE.Mesh(new THREE.BoxGeometry(12.5, 0.52, 12.5), plinthMat);
    plinth.position.y = -0.34;
    plinth.receiveShadow = true;
    scene.add(plinth);

    const railThick = 0.56;
    const railHeight = 0.44;
    const railLen = 12.42;
    const railOffset = 5.93;

    const rails: [number, number, number, number][] = [
      [0, -railOffset, railLen, railThick],
      [0, railOffset, railLen, railThick],
      [-railOffset, 0, railThick, railLen - railThick * 2],
      [railOffset, 0, railThick, railLen - railThick * 2],
    ];
    for (const [rx, rz, rw, rd] of rails) {
      const railMesh = new THREE.Mesh(new THREE.BoxGeometry(rw, railHeight, rd), woodMat);
      railMesh.position.set(rx, 0.05, rz);
      railMesh.castShadow = true;
      railMesh.receiveShadow = true;
      scene.add(railMesh);
    }

    // Thin brushed brass inner lip around the felt mat
    const trimOffset = 5.64;
    const trimLen = 11.32;
    const trimBars: [number, number, number, number][] = [
      [0, -trimOffset, trimLen, 0.045],
      [0, trimOffset, trimLen, 0.045],
      [-trimOffset, 0, 0.045, trimLen],
      [trimOffset, 0, 0.045, trimLen],
    ];
    for (const [tx, tz, tw, td] of trimBars) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(tw, 0.08, td), brassMat);
      trim.position.set(tx, 0.04, tz);
      scene.add(trim);
    }

    // 4 Brushed Brass Corner Plates on the wooden frame
    const cornerDist = 5.93;
    const corners: [number, number][] = [
      [-cornerDist, -cornerDist],
      [cornerDist, -cornerDist],
      [-cornerDist, cornerDist],
      [cornerDist, cornerDist],
    ];
    for (const [cx, cz] of corners) {
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.46, 0.62), brassMat);
      cap.position.set(cx, 0.055, cz);
      cap.castShadow = true;
      scene.add(cap);
    }

    // Center Ebony Wind & Wall Compass Block with Brass Bezel
    const compassCanvas = document.createElement('canvas');
    compassCanvas.width = 256;
    compassCanvas.height = 256;
    compassCanvasRef.current = compassCanvas;
    const compassTex = new THREE.CanvasTexture(compassCanvas);
    compassTex.colorSpace = THREE.SRGBColorSpace;
    compassTex.anisotropy = 8;
    compassTexRef.current = compassTex;

    const hubSideMat = new THREE.MeshPhysicalMaterial({
      color: 0x181715,
      roughness: 0.3,
      metalness: 0.18,
      clearcoat: 0.45,
    });
    const hubTopMat = new THREE.MeshStandardMaterial({
      map: compassTex,
      roughness: 0.28,
      metalness: 0.12,
    });
    const compassBlock = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.16, 2.04), [
      hubSideMat,
      hubSideMat,
      hubTopMat,
      hubSideMat,
      hubSideMat,
      hubSideMat,
    ]);
    compassBlock.position.y = 0.08;
    compassBlock.castShadow = true;
    compassBlock.receiveShadow = true;
    scene.add(compassBlock);

    // Subtle animated LED turn bar along the active side of the center ebony block
    const turnLedMat = new THREE.MeshBasicMaterial({
      color: 0xf59d4d,
      transparent: true,
      opacity: 0.92,
    });
    const turnLed = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.035, 0.055), turnLedMat);
    turnLed.position.set(0, 0.165, 1.03);
    scene.add(turnLed);
    turnLedRef.current = turnLed;

    // 2 Physical 3D Carved Ivory Dice resting neatly on the felt corner beside the center hub!
    const dieFaces = [1, 2, 3, 4, 5, 6].map(
      (n) =>
        new THREE.MeshPhysicalMaterial({
          map: createDieFaceTexture(n),
          roughness: 0.2,
          clearcoat: 0.75,
        }),
    );
    const dieGeo = new THREE.BoxGeometry(0.24, 0.24, 0.24);
    const die1 = new THREE.Mesh(dieGeo, dieFaces);
    die1.position.set(0.68, 0.28, -0.68);
    die1.rotation.y = 0.42;
    die1.castShadow = true;
    const die2 = new THREE.Mesh(dieGeo, dieFaces);
    die2.position.set(0.96, 0.28, -0.56);
    die2.rotation.y = -0.35;
    die2.rotation.x = Math.PI / 2;
    die2.castShadow = true;
    scene.add(die1, die2);

    // Dynamic Scene Layers
    const wallGroup = new THREE.Group();
    const oppRacksGroup = new THREE.Group();
    const playerRackGroup = new THREE.Group();
    const discardsGroup = new THREE.Group();
    const meldsGroup = new THREE.Group();
    const animLayer = new THREE.Group();
    const rippleLayer = new THREE.Group();
    scene.add(
      wallGroup,
      oppRacksGroup,
      playerRackGroup,
      discardsGroup,
      meldsGroup,
      animLayer,
      rippleLayer,
    );

    wallGroupRef.current = wallGroup;
    oppRacksGroupRef.current = oppRacksGroup;
    playerRackGroupRef.current = playerRackGroup;
    discardsGroupRef.current = discardsGroup;
    meldsGroupRef.current = meldsGroup;
    animLayerRef.current = animLayer;
    rippleLayerRef.current = rippleLayer;

    // Warm Glowing Rim Highlight for Latest Discarded Tile
    const ringGeo = new THREE.RingGeometry(0.29, 0.35, 4);
    ringGeo.rotateZ(Math.PI / 4);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf49d4f,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
    });
    const highlightMesh = new THREE.Mesh(ringGeo, ringMat);
    highlightMesh.visible = false;
    highlightMesh.position.y = TILE_H + 0.025;
    scene.add(highlightMesh);
    highlightMeshRef.current = highlightMesh;

    // Raycaster for direct 3D interaction with YOUR standing POV tiles!
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();

    const pickPlayerTileId = (e: PointerEvent): number | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
      pointerNdc.y = -((e.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(playerRackGroup.children, true);
      for (const hit of hits) {
        const id = hit.object.userData.playerTileId;
        if (typeof id === 'number') return id;
      }
      return null;
    };

    const handlePointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      pointerOffsetRef.current = { x: nx * 0.42, y: ny * 0.22 };

      const hitId = pickPlayerTileId(e);
      if (hitId !== hoveredTileIdRef.current) {
        hoveredTileIdRef.current = hitId;
        renderer.domElement.style.cursor = hitId !== null ? 'pointer' : 'default';
      }
    };

    const handlePointerLeave = () => {
      pointerOffsetRef.current = { x: 0, y: 0 };
      hoveredTileIdRef.current = null;
      renderer.domElement.style.cursor = 'default';
    };

    const handleCanvasClick = (e: MouseEvent) => {
      const hitId = pickPlayerTileId(e as unknown as PointerEvent);
      if (hitId === null) return;

      const isCoarse =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(pointer: coarse)').matches;

      if (selectedTileIdRef.current === hitId) {
        if (canDiscardRef.current && !isCoarse) {
          soundEngine.playDiscard();
          onDiscardRef.current(hitId);
        } else {
          soundEngine.playSelect();
          onSelectRef.current(null);
        }
      } else {
        soundEngine.playSelect();
        onSelectRef.current(hitId);
      }
    };

    container.addEventListener('pointermove', handlePointerMove);
    container.addEventListener('pointerleave', handlePointerLeave);
    renderer.domElement.addEventListener('click', handleCanvasClick);

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(200, Math.floor(rect.height));
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    updateSize();
    const resizeObserver = new ResizeObserver(updateSize);
    resizeObserver.observe(container);

    const spawnLandingRipple = (pos: THREE.Vector3) => {
      const geo = new THREE.RingGeometry(0.18, 0.24, 24);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf4b66a,
        transparent: true,
        opacity: 0.72,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(pos.x, 0.015, pos.z);
      rippleLayer.add(mesh);
      activeRipplesRef.current.push({
        mesh,
        startTime: performance.now(),
        duration: 420,
      });
    };

    // 60fps Render, Smooth Hover/Select Physics, Draw/Throw Flights, & Impact Ripples
    let rafId = 0;
    let smoothPitch = targetPitchRef.current;
    let smoothPx = 0;
    let smoothPy = 0;

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);

      smoothPitch += (targetPitchRef.current - smoothPitch) * 0.08;
      smoothPx += (pointerOffsetRef.current.x - smoothPx) * 0.06;
      smoothPy += (pointerOffsetRef.current.y - smoothPy) * 0.06;

      const aspect = camera.aspect;
      const baseDist = aspect < 1.0 ? 22.0 / Math.max(0.62, aspect) : 16.5;
      const camY = Math.sin(smoothPitch) * baseDist;
      const camZ = Math.cos(smoothPitch) * baseDist + 0.9;

      camera.position.set(smoothPx, camY + smoothPy * 0.32, camZ);
      camera.lookAt(0, -0.1, 0.45);

      // Gentle pulse on latest discard highlight ring & active turn LED bar
      if (highlightMesh.visible) {
        const pulse = 1 + Math.sin(now * 0.0065) * 0.06;
        highlightMesh.scale.set(pulse, 1, pulse * 1.24);
      }
      if (turnLedRef.current && turnLedRef.current.visible) {
        const mat = turnLedRef.current.material as THREE.MeshBasicMaterial;
        mat.opacity = 0.65 + Math.sin(now * 0.006) * 0.28;
      }

      // Smooth 60fps hover & selection elevation on YOUR standing 3D POV tiles!
      const selId = selectedTileIdRef.current;
      const hovId = hoveredTileIdRef.current;
      for (const entry of playerTileEntriesRef.current) {
        const isSel = entry.tileId === selId;
        const isHov = entry.tileId === hovId;
        const targetY = entry.baseY + (isSel ? 0.28 : isHov ? 0.13 : 0);
        const targetZ = entry.baseZ + (isSel ? 0.08 : isHov ? 0.03 : 0);
        const targetRotX = entry.baseRotX + (isSel ? 0.16 : isHov ? 0.08 : 0);

        entry.group.position.y += (targetY - entry.group.position.y) * 0.22;
        entry.group.position.z += (targetZ - entry.group.position.z) * 0.22;
        entry.group.rotation.x += (targetRotX - entry.group.rotation.x) * 0.22;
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
          if (anim.revealOnLand) {
            anim.revealOnLand.visible = true;
          }
          if (anim.spawnRippleOnLand) {
            spawnLandingRipple(anim.endPos);
          }
          animLayer.remove(anim.group);
          anims.splice(i, 1);
          continue;
        }

        const t = 1 - Math.pow(1 - rawT, 3);
        const pos = new THREE.Vector3().lerpVectors(anim.startPos, anim.endPos, t);
        const arc = Math.sin(rawT * Math.PI) * anim.arcHeight;
        const bounce = rawT > 0.84 ? Math.sin(((rawT - 0.84) / 0.16) * Math.PI) * 0.075 : 0;
        pos.y += arc + bounce;
        anim.group.position.copy(pos);

        anim.group.rotation.set(
          THREE.MathUtils.lerp(anim.startRot.x, anim.endRot.x, t),
          THREE.MathUtils.lerp(anim.startRot.y, anim.endRot.y, t),
          THREE.MathUtils.lerp(anim.startRot.z, anim.endRot.z, t),
        );
      }

      // Advance landing impact ripples
      const ripples = activeRipplesRef.current;
      for (let i = ripples.length - 1; i >= 0; i -= 1) {
        const rip = ripples[i]!;
        const rt = (now - rip.startTime) / rip.duration;
        if (rt >= 1) {
          rippleLayer.remove(rip.mesh);
          rip.mesh.geometry.dispose();
          (rip.mesh.material as THREE.Material).dispose();
          ripples.splice(i, 1);
          continue;
        }
        const scale = 1 + rt * 2.4;
        rip.mesh.scale.set(scale, 1, scale);
        (rip.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - rt) * 0.65;
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      container.removeEventListener('pointermove', handlePointerMove);
      container.removeEventListener('pointerleave', handlePointerLeave);
      renderer.domElement.removeEventListener('click', handleCanvasClick);
      activeAnimsRef.current = [];
      activeRipplesRef.current = [];
      disposeDynamicGroup(wallGroup, sharedMats);
      disposeDynamicGroup(oppRacksGroup, sharedMats);
      disposeDynamicGroup(playerRackGroup, sharedMats);
      disposeDynamicGroup(discardsGroup, sharedMats);
      disposeDynamicGroup(meldsGroup, sharedMats);
      disposeDynamicGroup(animLayer, sharedMats);
      sharedMats.ivory.dispose();
      sharedMats.ivoryDim.dispose();
      sharedMats.back.dispose();
      feltTex.dispose();
      woodTex.dispose();
      compassTex.dispose();
      envTarget.dispose();
      renderer.dispose();
      rendererRef.current = null;
      sceneRef.current = null;
    };
  }, []);

  // 2. Live-Update Felt, Wood Grain, and Tile Back Acrylic Material when Settings change
  useEffect(() => {
    const feltPreset = FELT_PRESETS[prefs.feltColor];
    if (feltMatRef.current) {
      const oldMap = feltMatRef.current.map;
      feltMatRef.current.map = createFeltTexture(feltPreset.centerHex, feltPreset.edgeHex);
      feltMatRef.current.needsUpdate = true;
      oldMap?.dispose();
    }
    if (woodMatRef.current) {
      const oldWood = woodMatRef.current.map;
      woodMatRef.current.map = createWoodTexture(feltPreset.woodHex);
      woodMatRef.current.needsUpdate = true;
      oldWood?.dispose();
    }
  }, [prefs.feltColor]);

  useEffect(() => {
    const backPreset = TILE_BACK_PRESETS[prefs.tileBack];
    if (sharedMatsRef.current) {
      sharedMatsRef.current.back.color.set(backPreset.depthColor);
    }
  }, [prefs.tileBack]);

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

    const maxAniso = Math.min(8, rendererRef.current.capabilities.getMaxAnisotropy());

    // A. Update Center Compass Canvas & Active Turn LED Bar
    if (compassCanvasRef.current && compassTexRef.current) {
      drawCenterCompassCanvas(compassCanvasRef.current, {
        wallRemaining: hand.wallRemaining,
        prevalentWind: hand.prevalentWind,
        bottomSeat,
        activeSeat: hand.activeSeat,
        phase: hand.phase,
      });
      compassTexRef.current.needsUpdate = true;
    }

    if (turnLedRef.current) {
      if (hand.phase === 'finished') {
        turnLedRef.current.visible = false;
      } else {
        turnLedRef.current.visible = true;
        const activeSide = seatToRelSide(hand.activeSeat);
        if (activeSide === 'bottom') {
          turnLedRef.current.position.set(0, 0.165, 1.03);
          turnLedRef.current.rotation.y = 0;
        } else if (activeSide === 'top') {
          turnLedRef.current.position.set(0, 0.165, -1.03);
          turnLedRef.current.rotation.y = 0;
        } else if (activeSide === 'right') {
          turnLedRef.current.position.set(1.03, 0.165, 0);
          turnLedRef.current.rotation.y = Math.PI / 2;
        } else {
          turnLedRef.current.position.set(-1.03, 0.165, 0);
          turnLedRef.current.rotation.y = Math.PI / 2;
        }
      }
    }

    // B. Rebuild 4 Double-Stacked Beveled Tile Walls matching exact wallRemaining
    disposeDynamicGroup(wallGroup, sharedMats);
    const totalSlots = WALL_SLOTS.length;
    const visibleWallCount = Math.min(totalSlots, Math.max(0, hand.wallRemaining));
    const startIdx = totalSlots - visibleWallCount;

    for (let i = startIdx; i < totalSlots; i += 1) {
      const slot = WALL_SLOTS[i]!;
      const tile = createBeveledTileGroup({
        faceUp: false,
        mats: sharedMats,
        showIndex: false,
        maxAnisotropy: maxAniso,
      });
      tile.position.copy(slot.pos);
      tile.rotation.y = slot.rotY;
      wallGroup.add(tile);
    }

    // C. Rebuild 3 Opponent Standing Racks — Colored Backing IN FRONT (facing center), White Ivory BEHIND!
    disposeDynamicGroup(oppRacksGroup, sharedMats);
    const oppDefs: { seat: SeatIndex; side: RelSide }[] = [
      { seat: topSeat, side: 'top' },
      { seat: leftSeat, side: 'left' },
      { seat: rightSeat, side: 'right' },
    ];

    const standStep = STAND_W + 0.022;
    const rackRadius = 4.92;

    for (const def of oppDefs) {
      const count = Math.min(14, hand.players[def.seat].concealedCount);
      const isActive = hand.phase === 'discard' && hand.activeSeat === def.seat;
      const span = (Math.max(1, count) - 1) * standStep;

      for (let i = 0; i < count; i += 1) {
        const tile = createBeveledTileGroup({
          faceUp: false,
          standing: 'opponent',
          mats: sharedMats,
          showIndex: false,
          maxAnisotropy: maxAniso,
        });
        const offset = -span / 2 + i * standStep;
        const liftY = STAND_H / 2 + (isActive ? 0.045 : 0);

        if (def.side === 'top') {
          tile.position.set(offset, liftY, -rackRadius);
          tile.rotation.y = 0; // +Z (colored backing) faces inward toward table center!
        } else if (def.side === 'left') {
          tile.position.set(-rackRadius, liftY, offset);
          tile.rotation.y = Math.PI / 2; // +Z (colored backing) faces +X (inward toward center!)
        } else {
          tile.position.set(rackRadius, liftY, -offset);
          tile.rotation.y = -Math.PI / 2; // +Z (colored backing) faces -X (inward toward center!)
        }
        oppRacksGroup.add(tile);
      }
    }

    // D. Rebuild YOUR OWN Standing 3D POV Hand along the Bottom Rail (interactive + face-up toward YOU!)
    const prevPlayerPositions = new Map(playerTilePositionsRef.current);
    disposeDynamicGroup(playerRackGroup, sharedMats);
    playerTileEntriesRef.current = [];
    playerTilePositionsRef.current.clear();

    const myHandView = hand.players[bottomSeat];
    const myConcealed = myHandView.concealed ?? [];
    if (myConcealed.length > 0) {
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
      const baseZ = 4.92;
      const baseY = 0.34;
      const baseRotX = -0.34; // tilted gently back so carved faces read crisply from POV!

      const placePlayerTile = (tile: TileInstance, xPos: number, isDrawn: boolean) => {
        const group = createBeveledTileGroup({
          kind: tile.kind,
          faceUp: true,
          standing: 'player',
          mats: sharedMats,
          showIndex: prefs.showTileIndices,
          maxAnisotropy: maxAniso,
          tileId: tile.id,
        });
        const isSel = tile.id === selectedTileIdRef.current;
        group.position.set(xPos, baseY + (isSel ? 0.28 : 0), baseZ + (isSel ? 0.08 : 0));
        group.rotation.x = baseRotX + (isSel ? 0.16 : 0);
        playerRackGroup.add(group);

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

    // E. Rebuild 4 Perpendicular Face-Up Discard Rivers
    disposeDynamicGroup(discardsGroup, sharedMats);
    discardMeshMapRef.current.clear();

    const allSeats: { seat: SeatIndex; side: RelSide }[] = [
      { seat: bottomSeat, side: 'bottom' },
      { seat: rightSeat, side: 'right' },
      { seat: topSeat, side: 'top' },
      { seat: leftSeat, side: 'left' },
    ];

    let latestDiscardWorldPos: THREE.Vector3 | null = null;
    const latestDiscardTileId: number | null = hand.lastDiscard?.tile.id ?? null;

    for (const { seat, side } of allSeats) {
      const discards = hand.players[seat].discards;
      for (let idx = 0; idx < discards.length; idx += 1) {
        const entry = discards[idx]!;
        const tf = getDiscardSlotTransform(side, idx);
        const tile = createBeveledTileGroup({
          kind: entry.tile.kind,
          faceUp: true,
          mats: sharedMats,
          showIndex: prefs.showTileIndices,
          dimmed: entry.claimedBy !== null,
          maxAnisotropy: maxAniso,
        });
        tile.position.copy(tf.pos);
        tile.rotation.y = tf.rotY;
        discardsGroup.add(tile);
        discardMeshMapRef.current.set(entry.tile.id, tile);

        if (entry.tile.id === latestDiscardTileId) {
          latestDiscardWorldPos = tf.pos.clone();
        }
      }
    }

    if (highlightMesh) {
      if (latestDiscardWorldPos && hand.phase !== 'finished') {
        highlightMesh.visible = true;
        highlightMesh.position.set(
          latestDiscardWorldPos.x,
          TILE_H + 0.03,
          latestDiscardWorldPos.z,
        );
      } else {
        highlightMesh.visible = false;
      }
    }

    // F. Rebuild 3D Exposed Melds along each seat's right-hand outer corner
    disposeDynamicGroup(meldsGroup, sharedMats);
    const placeMeldsForSide = (melds: Meld[], side: RelSide) => {
      let cursor = 0;
      const step = TILE_W + 0.022;
      const railDist = 4.66;

      for (const meld of melds) {
        meld.tiles.forEach((tileInst, ti) => {
          const isFaceDown =
            meld.type === 'kong_concealed' && (ti === 0 || ti === 3);
          const mesh = createBeveledTileGroup({
            kind: tileInst.kind,
            faceUp: !isFaceDown,
            mats: sharedMats,
            showIndex: prefs.showTileIndices,
            maxAnisotropy: maxAniso,
          });
          const distFromCorner = 4.55 - cursor * step;

          if (side === 'bottom') {
            mesh.position.set(distFromCorner, 0, railDist);
            mesh.rotation.y = 0;
          } else if (side === 'top') {
            mesh.position.set(-distFromCorner, 0, -railDist);
            mesh.rotation.y = Math.PI;
          } else if (side === 'right') {
            mesh.position.set(railDist, 0, -distFromCorner);
            mesh.rotation.y = Math.PI / 2;
          } else {
            mesh.position.set(-railDist, 0, distFromCorner);
            mesh.rotation.y = -Math.PI / 2;
          }
          meldsGroup.add(mesh);
          cursor += 1;
        });
        cursor += 0.34;
      }
    };

    for (const { seat, side } of allSeats) {
      placeMeldsForSide(hand.players[seat].melds, side);
    }

    // G. Trigger Real-Life 3D Throw & Draw Flight Animations for ALL new history events
    const prevId = prevHistoryIdRef.current;
    const prevWall = prevWallCountRef.current;
    prevWallCountRef.current = hand.wallRemaining;

    const latestEntry = hand.history[hand.history.length - 1];
    if (latestEntry && latestEntry.id !== prevId) {
      const newEvents = prevId === 0 ? [] : hand.history.filter((ev) => ev.id > prevId);
      prevHistoryIdRef.current = latestEntry.id;

      let hadDiscard = false;
      const nowMs = performance.now();

      for (const ev of newEvents) {
        if (ev.seat === null) continue;
        const actorSide = seatToRelSide(ev.seat);

        // 1. Real 3D Throw / Discard Arc (launches straight from exact player 3D tile slot when YOU discard!)
        if (ev.kind === 'discard' && hand.lastDiscard && hand.lastDiscard.seat === ev.seat) {
          const disc = hand.lastDiscard;
          const targetMesh = discardMeshMapRef.current.get(disc.tile.id) ?? null;
          if (targetMesh) {
            hadDiscard = true;
            targetMesh.visible = false;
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
            });
            animLayer.add(flyingTile);
            activeAnimsRef.current.push({
              group: flyingTile,
              startPos: exactStart.clone(),
              endPos: targetMesh.position.clone(),
              startRot: new THREE.Euler(0.72, origin.rotY + 0.25, 0.16),
              endRot: new THREE.Euler(0, targetMesh.rotation.y, 0),
              arcHeight: 1.42,
              startTime: nowMs,
              duration: 340,
              revealOnLand: targetMesh,
              spawnRippleOnLand: true,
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
      }
    }
  }, [
    hand,
    bottomSeat,
    rightSeat,
    topSeat,
    leftSeat,
    prefs.showTileIndices,
  ]);

  if (webglError) {
    return (
      <div className="mj-webgl-fallback">
        <p>3D WebGL view is unavailable in this browser context.</p>
        {onFallbackToClub && (
          <button type="button" className="mj-btn mj-btn--secondary" onClick={onFallbackToClub}>
            Switch to Club Parlor View
          </button>
        )}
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
    const reaction = p.guestId ? seatReactions?.[p.guestId] : undefined;

    return (
      <div
        className={[
          'mj-3d-badge',
          `mj-3d-badge--${side}`,
          isActive ? 'is-active' : '',
          isSpeaking ? 'is-speaking' : '',
          isMe ? 'is-viewer' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-seat={seatIdx}
      >
        {reaction && (
          <div key={reaction.id} className="mj-reaction-bubble" aria-live="polite">
            <span>{reaction.emoji}</span>
            {reaction.label && <strong>{reaction.label}</strong>}
          </div>
        )}
        <span className={`mj-wind-medallion ${isActive ? 'is-lit' : ''}`}>{wind.zh}</span>
        <div className="mj-3d-badge__info">
          <div className="mj-3d-badge__top">
            <span className="mj-3d-badge__name">{p.name}</span>
            {isMe && <span className="mj-pill-you">YOU</span>}
            {p.kind === 'bot' && (
              <span className="mj-pill-bot">
                <Bot size={10} /> BOT
              </span>
            )}
            {voicePeer && (
              <span
                className={`mj-seat-voice-tag ${isSpeaking ? 'is-speaking' : ''} ${voicePeer.muted ? 'is-muted' : ''}`}
                title={voicePeer.muted ? 'In voice (muted)' : 'In voice'}
              >
                {voicePeer.muted ? <MicOff size={10} /> : <Mic size={10} />}
              </span>
            )}
            {isDealer && <span className="mj-dealer-badge">莊</span>}
          </div>
          <div className="mj-3d-badge__meta">
            <span>{p.score} pts</span>
            {!isMe && <span>· {pHand.concealedCount} tiles</span>}
            {pHand.melds.length > 0 && <span>· {pHand.melds.length} melds</span>}
          </div>
        </div>
        {isActive && <span className="mj-turn-beacon" aria-label="Active turn" />}
      </div>
    );
  };

  return (
    <div className="mj-3d-stage" data-testid="mahjong-table-3d">
      <div ref={mountRef} className="mj-3d-canvas-mount" aria-label="3D Traditional Mahjong Table" />

      {/* Clean Floating Seat Badges Framing the 3D Table */}
      {renderFloatingBadge(topSeat, 'top')}
      {renderFloatingBadge(leftSeat, 'left')}
      {renderFloatingBadge(rightSeat, 'right')}
      {renderFloatingBadge(bottomSeat, 'bottom')}
    </div>
  );
}
