import * as THREE from 'three';
import type { WhiteboardStroke } from '@mahjongnow/engine';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';
import { createContactShadowTexture } from './tileTextures';
import { createCyberpunkSkyline } from './cyberpunkSkyline';
import type { ChaosSide, VrChaosPropKind } from './vrChaosScene';

export interface GrabbableRoomProp {
  id: string;
  kind: VrChaosPropKind;
  label: string;
  emoji: string;
  mesh: THREE.Group;
  homePos: THREE.Vector3;
  homeRotY: number;
  baseScale: number;
  held: boolean;
  respawnAt: number;
}

export interface ParlorWorldState {
  chaosMode: boolean;
  blackoutActive: boolean;
  policeRaidActive: boolean;
  fanCranked: boolean;
  /** Which relative sides are currently "Broke" (lowest/negative score -> Red Plastic Kopitiam Stool + BROKE sign!) */
  brokeSides: ReadonlySet<ChaosSide>;
  /** Relative score ratios 0..1 per side for physical chip stacks on the rail */
  chipLevels: Record<ChaosSide | 'bottom', number>;
  /** Pointer NDC for Blackout Flashlight beam */
  pointerNdcX: number;
  pointerNdcY: number;
  /** True when the viewer stood up into 360° Parlor Freeroam (reveals their empty chair!) */
  isFreeWalking?: boolean;
}

export interface ParlorWorld {
  group: THREE.Group;
  clickablesGroup: THREE.Group;
  grabbablesGroup: THREE.Group;
  whiteboardMesh: THREE.Mesh;
  getGrabbableProp: (id: string) => GrabbableRoomProp | null;
  setHoveredProp: (id: string | null) => void;
  setWhiteboardHover: (hovered: boolean) => void;
  pickUpProp: (id: string) => GrabbableRoomProp | null;
  moveHeldProp: (id: string, worldPos: THREE.Vector3) => void;
  releaseHeldProp: (id: string, thrown: boolean) => void;
  redrawWhiteboard: (
    strokes: readonly WhiteboardStroke[],
    liveStroke?: WhiteboardStroke | null,
  ) => void;
  triggerLuckyCat: () => void;
  triggerDimSumSteam: () => void;
  triggerBossSpill: () => void;
  triggerRiichiExcalibur: (side: ChaosSide | 'bottom') => void;
  triggerBotSkydive: (coatHex?: number) => void;
  shatterWindowAt: (x: number, y: number, z?: number) => void;
  update: (nowMs: number, dtSec: number, state: ParlorWorldState) => void;
  dispose: () => void;
}

function createNeonSignTexture(compact = false): THREE.CanvasTexture {
  const scale = compact ? 0.5 : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(512 * scale);
  canvas.height = Math.round(192 * scale);
  const ctx = canvas.getContext('2d')!;
  if (scale !== 1) ctx.scale(scale, scale);

  ctx.fillStyle = '#120b09';
  ctx.fillRect(0, 0, 512, 192);

  // Authentic 1990s Mong Kok / Kowloon vermilion glass neon frame (layered glow avoids slow Canvas2D shadowBlur!)
  ctx.strokeStyle = 'rgba(214, 44, 28, 0.32)';
  ctx.lineWidth = 15;
  ctx.strokeRect(14, 14, 484, 164);
  ctx.strokeStyle = '#e83929';
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 484, 164);

  // Inner warm tungsten brass hairline
  ctx.strokeStyle = 'rgba(217, 154, 50, 0.34)';
  ctx.lineWidth = 7;
  ctx.strokeRect(26, 26, 460, 140);
  ctx.strokeStyle = '#f4be5e';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(26, 26, 460, 140);

  // Cantonese parlor title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 66px "Noto Serif TC", Georgia, serif';
  ctx.fillStyle = 'rgba(244, 190, 94, 0.32)';
  ctx.fillText('九龍雀館', 256, 80);
  ctx.fillStyle = '#fff3d6';
  ctx.fillText('九龍雀館', 256, 78);

  ctx.font = '700 24px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#38d399';
  ctx.fillText('KOWLOON PARLOR · 24H', 256, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createExitSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(0.5, 0.5);
  ctx.fillStyle = '#072215';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = 'rgba(0, 230, 118, 0.34)';
  ctx.lineWidth = 16;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.strokeStyle = '#22ff88';
  ctx.lineWidth = 7;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.fillStyle = '#6bffad';
  ctx.font = '700 66px "Noto Serif TC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('出口  EXIT', 256, 84);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createNoFlipPosterTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 320;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#fdf3d0';
  ctx.fillRect(0, 0, 512, 320);
  ctx.strokeStyle = '#b91c1c';
  ctx.lineWidth = 14;
  ctx.strokeRect(14, 14, 484, 292);
  ctx.fillStyle = '#b91c1c';
  ctx.fillRect(28, 28, 456, 74);
  ctx.fillStyle = '#fff9eb';
  ctx.font = '900 44px "Noto Serif TC", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('請勿掀桌 · NO FLIPPING', 256, 66);
  ctx.fillStyle = '#1f2937';
  ctx.font = '900 96px system-ui, sans-serif';
  ctx.fillText('0', 256, 178);
  ctx.fillStyle = '#b91c1c';
  ctx.font = '800 28px system-ui, sans-serif';
  ctx.fillText('DAYS SINCE LAST TABLE FLIP', 256, 260);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createBrokeSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#e7d7b9';
  ctx.fillRect(0, 0, 256, 96);
  ctx.strokeStyle = '#6b4226';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, 246, 86);
  ctx.fillStyle = '#a8231c';
  ctx.font = '900 36px "Noto Serif TC", Georgia, serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('欠單 · I.O.U.', 128, 50);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createFloorTileTexture(): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // 40th-Floor Kowloon Penthouse Luxury Dark-Marble & Brushed-Brass Inlay Floor
  const step = 128;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const even = ((x / step) + (y / step)) % 2 === 0;
      const g = ctx.createLinearGradient(x, y, x + step, y + step);
      if (even) {
        g.addColorStop(0, '#20312c');
        g.addColorStop(0.5, '#192623');
        g.addColorStop(1, '#121c1a');
      } else {
        g.addColorStop(0, '#182026');
        g.addColorStop(0.5, '#13191f');
        g.addColorStop(1, '#0e1318');
      }
      ctx.fillStyle = g;
      ctx.fillRect(x, y, step, step);

      // Subtle diagonal marble veining
      ctx.strokeStyle = even ? 'rgba(130, 185, 168, 0.08)' : 'rgba(218, 178, 96, 0.06)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(x + 12, y + step * 0.28);
      ctx.quadraticCurveTo(x + step * 0.45, y + step * 0.52, x + step - 10, y + step * 0.74);
      ctx.stroke();

      // Crisp recessed dark grout + subtle brushed-brass penthouse inlay border
      ctx.strokeStyle = '#090c0e';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 2, y + 2, step - 4, step - 4);
      ctx.strokeStyle = 'rgba(212, 166, 83, 0.24)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x + 7, y + 7, step - 14, step - 14);

      // Small gold corner diamond accent
      ctx.fillStyle = 'rgba(232, 188, 102, 0.34)';
      ctx.beginPath();
      ctx.moveTo(x + step, y + step - 6);
      ctx.lineTo(x + step - 6, y + step);
      ctx.lineTo(x + step, y + step);
      ctx.closePath();
      ctx.fill();
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.needsUpdate = true;
  return tex;
}

function createFloorBumpMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Deep recessed grout seams (dark) vs smoothly beveled raised ceramic tiles (bright)
  ctx.fillStyle = 'rgb(42, 42, 42)';
  ctx.fillRect(0, 0, size, size);
  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      ctx.fillStyle = 'rgb(156, 156, 156)';
      ctx.fillRect(x + 2, y + 2, step - 4, step - 4);
      ctx.fillStyle = 'rgb(228, 228, 228)';
      ctx.fillRect(x + 4, y + 4, step - 8, step - 8);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.needsUpdate = true;
  return tex;
}

function createLanternSilkTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm illuminated silk core gradient (bright amber-crimson equator, deeper crimson poles)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#6e110c');
  grad.addColorStop(0.22, '#bd2216');
  grad.addColorStop(0.5, '#eb4c22');
  grad.addColorStop(0.78, '#bd2216');
  grad.addColorStop(1, '#6e110c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle horizontal bamboo silk-lantern ribbing
  for (let y = 10; y < h; y += 11) {
    ctx.fillStyle = 'rgba(42, 6, 4, 0.34)';
    ctx.fillRect(0, y, w, 2);
    ctx.fillStyle = 'rgba(255, 210, 145, 0.14)';
    ctx.fillRect(0, y + 2, w, 1);
  }
  // Subtle vertical silk panel seams
  for (let x = 0; x < w; x += 16) {
    ctx.fillStyle = 'rgba(54, 10, 6, 0.22)';
    ctx.fillRect(x, 0, 1.5, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function createFloorRoughnessMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Matte grout base (236) vs glazed ceramic mosaic squares (64 / 82)
  ctx.fillStyle = 'rgb(236, 236, 236)';
  ctx.fillRect(0, 0, size, size);
  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const even = ((x / step) + (y / step)) % 2 === 0;
      const v = even ? 64 : 82;
      ctx.fillStyle = `rgb(${v}, ${v}, ${v})`;
      ctx.fillRect(x + 3, y + 3, step - 6, step - 6);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  tex.channel = 0;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.needsUpdate = true;
  return tex;
}

interface SharedChairAssets {
  wood: THREE.Material;
  cushion: THREE.Material;
  redPlastic: THREE.Material;
  brokeSignMat: THREE.Material;
  contactAoMat: THREE.Material;
  seatAoMat: THREE.Material;
  seatGeo: THREE.BoxGeometry;
  backGeo: THREE.BoxGeometry;
  legGeo: THREE.CylinderGeometry;
  topDiscGeo: THREE.CylinderGeometry;
  stoolLegGeo: THREE.CylinderGeometry;
  brokeSignGeo: THREE.BoxGeometry;
  floorShadowGeo: THREE.PlaneGeometry;
  seatShadowGeo: THREE.PlaneGeometry;
}

function makeChairPair(assets: SharedChairAssets): {
  niceChair: THREE.Group;
  plasticStool: THREE.Group;
} {
  const niceChair = new THREE.Group();
  const seat = new THREE.Mesh(assets.seatGeo, assets.cushion);
  seat.position.y = -1.65;
  const back = new THREE.Mesh(assets.backGeo, assets.wood);
  back.position.set(0, -0.55, -0.95);
  // Soft contact AO shadows grounding chair on mosaic floor & seated avatar on cushion
  const floorAo = new THREE.Mesh(assets.floorShadowGeo, assets.contactAoMat);
  floorAo.position.y = -4.085;
  const seatAo = new THREE.Mesh(assets.seatShadowGeo, assets.seatAoMat);
  seatAo.position.y = -1.505;
  niceChair.add(seat, back, floorAo, seatAo);
  for (const [lx, lz] of [
    [-0.95, -0.85],
    [0.95, -0.85],
    [-0.95, 0.85],
    [0.95, 0.85],
  ] as [number, number][]) {
    const leg = new THREE.Mesh(assets.legGeo, assets.wood);
    leg.position.set(lx, -2.85, lz);
    niceChair.add(leg);
  }

  // Iconic Red Plastic Kopitiam Stool + Cardboard "BROKE" Sign for last-place/negative player!
  const plasticStool = new THREE.Group();
  const topDisc = new THREE.Mesh(assets.topDiscGeo, assets.redPlastic);
  topDisc.position.y = -1.75;
  const stoolAo = new THREE.Mesh(assets.floorShadowGeo, assets.contactAoMat);
  stoolAo.position.y = -4.085;
  plasticStool.add(topDisc, stoolAo);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(assets.stoolLegGeo, assets.redPlastic);
    leg.position.set(Math.cos(a) * 0.66, -2.88, Math.sin(a) * 0.66);
    leg.rotation.z = -Math.cos(a) * 0.12;
    leg.rotation.x = Math.sin(a) * 0.12;
    plasticStool.add(leg);
  }
  const brokeSign = new THREE.Mesh(assets.brokeSignGeo, assets.brokeSignMat);
  brokeSign.position.set(0, -1.2, 0.92);
  brokeSign.rotation.z = -0.08;
  plasticStool.add(brokeSign);
  plasticStool.visible = false;

  return { niceChair, plasticStool };
}

/**
 * Low-Poly Hong Kong Mahjong Parlor / Kowloon Neon Room with:
 * - Retro mosaic floor, wainscot walls, glowing Kowloon neon sign & swaying red lanterns
 * - Spinning Ceiling Fan (clickable/crankable!) & Wall Light Switch (triggers Blackout!)
 * - Clickable Rail Toys: Golden Beckoning Lucky Cat (招財貓) & Bamboo Dim Sum Steamer
 * - Physical table chip stacks + Red Plastic Kopitiam Stool for broke players
 * - Roaming 5th NPC "Boss Ah Fatt" (Parlor Boss / Loan Shark) carrying a milk-tea tray!
 */
export function createParlorWorld(options?: {
  lightweight?: boolean;
  quality?: ResolvedGraphicsTier;
  propMeshFactory?: ((kind: VrChaosPropKind) => THREE.Group) | null;
  hideTableRailToys?: boolean;
  whiteboardMode?: 'mahjong' | 'poker';
  chairPositions?: Partial<Record<ChaosSide, { x: number; z: number; rotY?: number }>>;
}): ParlorWorld {
  const quality: ResolvedGraphicsTier = options?.quality ?? (options?.lightweight ? 'balanced' : 'high');
  const isPotato = quality === 'potato';
  const isRich = !isPotato;
  const hideTableRailToys = Boolean(options?.hideTableRailToys);
  const whiteboardMode = options?.whiteboardMode ?? 'mahjong';
  const makeMat = (params: THREE.MeshStandardMaterialParameters): THREE.Material =>
    new THREE.MeshStandardMaterial(params);
  const group = new THREE.Group();
  const clickablesGroup = new THREE.Group();
  const grabbablesGroup = new THREE.Group();
  group.add(clickablesGroup, grabbablesGroup);

  const disposableTextures: THREE.Texture[] = [];

  // 0. 3D Cyberpunk Kowloon Mega-City Skyscraper Skyline right outside the panoramic veranda windows!
  const cyberSkyline = createCyberpunkSkyline(group, quality);

  // 1. Parlor Mosaic Tile Floor & Mahogany Table Pedestal + Pedestal Contact-AO Skirt
  const floorTex = createFloorTileTexture();
  disposableTextures.push(floorTex);
  let floorRoughMap: THREE.CanvasTexture | undefined;
  let floorBumpMap: THREE.CanvasTexture | undefined;
  if (isRich) {
    floorRoughMap = createFloorRoughnessMap();
    floorBumpMap = createFloorBumpMap();
    disposableTextures.push(floorRoughMap, floorBumpMap);
  }
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 46),
    isRich
      ? makeMat({
          map: floorTex,
          roughnessMap: floorRoughMap,
          bumpMap: floorBumpMap,
          bumpScale: 0.024,
          roughness: 1.0,
          metalness: 0.08,
          envMapIntensity: 1.05,
        })
      : makeMat({
          map: floorTex,
          roughness: 0.42,
          metalness: 0.06,
        }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4.1;
  floor.receiveShadow = isRich;
  group.add(floor);

  // Static pedestal contact-AO skirt at y = -4.09 (grounds the heavy teak pedestal on the mosaic floor)
  const pedestalAoSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 5.6),
    new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    }),
  );
  pedestalAoSkirt.rotation.x = -Math.PI / 2;
  pedestalAoSkirt.position.y = -4.09;
  group.add(pedestalAoSkirt);

  // Heavy oiled teak pedestal under the parlor table so it never floats in mid-air!
  const pedestalMat = makeMat({ color: 0x3d2214, roughness: 0.42 });
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.6, 3.4), pedestalMat);
  pedestal.position.y = -2.32;
  group.add(pedestal);

  // 2. Luxury 40th-Floor Penthouse — Low Oiled Teak Plinth + Unobstructed Floor-to-Ceiling Panoramic Glass!
  // Low plinth spans y = -4.1 .. +0.35 so both seated players and 360° Free Roam walkers enjoy a
  // sweeping, unobstructed floor-to-ceiling view of the midnight skyscraper skyline!
  const wallMat = makeMat({ color: 0x3b2d24, roughness: 0.86 });
  const wainscotMat = makeMat({ color: 0x3a2012, roughness: 0.36, metalness: 0.08, envMapIntensity: 0.95 });
  const slimFrameMat = makeMat({ color: 0x161920, roughness: 0.28, metalness: 0.82, envMapIntensity: 1.3 });
  const clerestoryBrassMat = makeMat({ color: 0xd9ad52, roughness: 0.22, metalness: 0.92, envMapIntensity: 1.35 });

  // Lower architectural plinth walls (y = -4.1 .. +0.35, height = 4.45, centered at y = -1.875)
  const wainscotBack = new THREE.Mesh(new THREE.BoxGeometry(38.0, 4.45, 0.72), wainscotMat);
  wainscotBack.position.set(0, -1.875, -15.45);
  const wainscotLeft = new THREE.Mesh(new THREE.BoxGeometry(0.72, 4.45, 36.0), wainscotMat);
  wainscotLeft.position.set(-18.5, -1.875, 1.5);
  const wainscotRight = new THREE.Mesh(new THREE.BoxGeometry(0.72, 4.45, 36.0), wainscotMat);
  wainscotRight.position.set(18.5, -1.875, 1.5);
  group.add(wainscotBack, wainscotLeft, wainscotRight);

  // Center back plaster pier (X in [-5.4, +5.4], Y in [+0.35, +11.4]) backing Whiteboard, Neon & Light Switch!
  const centerBackPier = new THREE.Mesh(new THREE.BoxGeometry(10.8, 11.05, 0.62), wallMat);
  centerBackPier.position.set(0, 5.875, -15.5);
  // Corner structural columns flanking the open panoramic glass bays
  const cornerColGeo = new THREE.BoxGeometry(0.85, 11.05, 0.85);
  const cornerBL = new THREE.Mesh(cornerColGeo, slimFrameMat);
  cornerBL.position.set(-18.35, 5.875, -15.4);
  const cornerBR = new THREE.Mesh(cornerColGeo, slimFrameMat);
  cornerBR.position.set(18.35, 5.875, -15.4);
  group.add(centerBackPier, cornerBL, cornerBR);

  // Panoramic back-left & back-right Floor-to-Ceiling Penthouse Window Sills & Header (ZERO eye-level bars!)
  const backSillLedge = new THREE.Mesh(new THREE.BoxGeometry(37.6, 0.18, 0.88), wainscotMat);
  backSillLedge.position.set(0, 0.42, -15.35);
  const backBrassTrim = new THREE.Mesh(new THREE.BoxGeometry(37.4, 0.04, 0.06), clerestoryBrassMat);
  backBrassTrim.position.set(0, 0.53, -15.05);
  const backTopBeam = new THREE.Mesh(new THREE.BoxGeometry(37.6, 0.28, 0.52), slimFrameMat);
  backTopBeam.position.set(0, 11.32, -15.45);
  group.add(backSillLedge, backBrassTrim, backTopBeam);

  // Ultra-slim dark-titanium architectural glass mullions ONLY at wide structural spans (crystal-clear skyline!)
  const fullMullionGeo = new THREE.BoxGeometry(0.07, 10.9, 0.1);
  for (const mx of [-11.8, -5.45, 5.45, 11.8]) {
    const mullion = new THREE.Mesh(fullMullionGeo, slimFrameMat);
    mullion.position.set(mx, 5.88, -15.42);
    group.add(mullion);
  }

  // Left & Right Panoramic Side Glass Galleries (open unobstructed skyline above y = 0.42!)
  const sideSillGeo = new THREE.BoxGeometry(0.88, 0.18, 34.4);
  const sideBrassTrimGeo = new THREE.BoxGeometry(0.06, 0.04, 34.2);
  const sideTopGeo = new THREE.BoxGeometry(0.52, 0.28, 34.4);
  const sideMullionGeo = new THREE.BoxGeometry(0.1, 10.9, 0.07);
  for (const sideX of [-18.45, 18.45]) {
    const sillB = new THREE.Mesh(sideSillGeo, wainscotMat);
    sillB.position.set(sideX, 0.42, 1.5);
    const sillTrim = new THREE.Mesh(sideBrassTrimGeo, clerestoryBrassMat);
    sillTrim.position.set(sideX > 0 ? sideX - 0.38 : sideX + 0.38, 0.53, 1.5);
    const topB = new THREE.Mesh(sideTopGeo, slimFrameMat);
    topB.position.set(sideX, 11.32, 1.5);
    group.add(sillB, sillTrim, topB);
    for (const mz of [-9.0, 1.5, 11.5]) {
      const m = new THREE.Mesh(sideMullionGeo, slimFrameMat);
      m.position.set(sideX, 5.88, mz);
      group.add(m);
    }
  }

  // 2A-ROOF. Prominent 3D Rooftop Access Ladder RIGHT beside the whiteboard pier (x=-6.8, z=-14.65 — clearly visible from table!)
  const ladderGroup = new THREE.Group();
  const ladderRailMat = new THREE.MeshBasicMaterial({ color: 0xf4c562, fog: false });
  const ladderRungMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, fog: false });
  const ladderRailGeo = new THREE.CylinderGeometry(0.085, 0.085, 18.2, 8);
  const ladderRungGeo = new THREE.CylinderGeometry(0.052, 0.052, 1.28, 8);
  const railL = new THREE.Mesh(ladderRailGeo, ladderRailMat);
  railL.position.set(-0.62, 4.9, 0);
  const railR = new THREE.Mesh(ladderRailGeo, ladderRailMat);
  railR.position.set(0.62, 4.9, 0);
  ladderGroup.add(railL, railR);
  for (let i = 0; i < 20; i += 1) {
    const rung = new THREE.Mesh(ladderRungGeo, ladderRungMat);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, -3.5 + i * 0.88, 0);
    ladderGroup.add(rung);
  }
  // Glowing ROOFTOP LADDER placard mounted right on the ladder at eye level!
  const ladderSignCanvas = document.createElement('canvas');
  ladderSignCanvas.width = 256;
  ladderSignCanvas.height = 80;
  const lsCtx = ladderSignCanvas.getContext('2d')!;
  lsCtx.fillStyle = '#0c1322';
  lsCtx.fillRect(0, 0, 256, 80);
  lsCtx.strokeStyle = '#38bdf8';
  lsCtx.lineWidth = 6;
  lsCtx.strokeRect(4, 4, 248, 72);
  lsCtx.fillStyle = '#f8fafc';
  lsCtx.font = '800 28px system-ui, sans-serif';
  lsCtx.textAlign = 'center';
  lsCtx.textBaseline = 'middle';
  lsCtx.fillText('🪜 ROOFTOP [E]', 128, 42);
  const ladderSignTex = new THREE.CanvasTexture(ladderSignCanvas);
  ladderSignTex.colorSpace = THREE.SRGBColorSpace;
  disposableTextures.push(ladderSignTex);
  const ladderSign = new THREE.Mesh(
    new THREE.PlaneGeometry(2.4, 0.75),
    new THREE.MeshBasicMaterial({ map: ladderSignTex, fog: false }),
  );
  ladderSign.position.set(0, 2.8, 0.18);
  ladderGroup.add(ladderSign);
  ladderGroup.position.set(-6.8, 0, -14.65);
  group.add(ladderGroup);

  // Open Penthouse Rooftop Skydeck at y = 13.8 — ONLY visible during Free Roam so seated cameras NEVER clip into a ceiling!
  const roofDeckGroup = new THREE.Group();
  const roofDeckMat = makeMat({ color: 0x1a1f28, roughness: 0.84, metalness: 0.12 });
  const roofDeck = new THREE.Mesh(new THREE.BoxGeometry(36.8, 0.24, 33.4), roofDeckMat);
  roofDeck.position.set(0, 13.68, 1.3);
  roofDeckGroup.add(roofDeck);
  const roofBeaconGeo = new THREE.BoxGeometry(0.5, 0.18, 0.5);
  const roofBeaconMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, fog: false });
  const roofBeaconCorners: Array<[number, number]> = [
    [-17.8, -14.9],
    [17.8, -14.9],
    [-17.8, 17.4],
    [17.8, 17.4],
  ];
  for (const [bx, bz] of roofBeaconCorners) {
    const b = new THREE.Mesh(roofBeaconGeo, roofBeaconMat);
    b.position.set(bx, 13.88, bz);
    roofDeckGroup.add(b);
  }
  roofDeckGroup.visible = false;
  group.add(roofDeckGroup);

  // Active Cartoon Skydivers dropping right past the panoramic windows when [K] is pressed!
  interface BotSkydiver {
    root: THREE.Group;
    leftArm: THREE.Mesh;
    rightArm: THREE.Mesh;
    chute: THREE.Group;
    age: number;
    startX: number;
    startZ: number;
    vx: number;
    vz: number;
    spinSpeed: number;
  }
  const activeSkydivers: BotSkydiver[] = [];
  let skydiveSideFlip = 0;

  // 3D Shattering Penthouse Glass Window System (shared cached geometry/materials for 60 FPS!)
  interface GlassShard {
    mesh: THREE.Mesh;
    vx: number;
    vy: number;
    vz: number;
    rx: number;
    ry: number;
    rz: number;
    age: number;
    maxAge: number;
  }
  interface ShatteredHole {
    mesh: THREE.Mesh;
    mat: THREE.MeshBasicMaterial;
    age: number;
    maxAge: number;
  }
  const activeGlassShards: GlassShard[] = [];
  const activeWindowHoles: ShatteredHole[] = [];
  let sharedShardGeo: THREE.BufferGeometry | null = null;
  let sharedShardMat: THREE.MeshBasicMaterial | null = null;
  let sharedHoleTex: THREE.CanvasTexture | null = null;
  let sharedHoleGeo: THREE.PlaneGeometry | null = null;
  const ensureGlassShatterAssets = () => {
    if (sharedShardGeo && sharedShardMat && sharedHoleTex && sharedHoleGeo) return;
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.42);
    shape.lineTo(-0.26, -0.22);
    shape.lineTo(0.08, -0.34);
    shape.lineTo(0.32, 0.04);
    shape.closePath();
    sharedShardGeo = new THREE.ShapeGeometry(shape);
    sharedShardMat = new THREE.MeshBasicMaterial({
      color: 0xd8f8ff,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      fog: false,
    });

    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 256, 256);
    // Jagged cartoon spiderweb break hole
    ctx.strokeStyle = 'rgba(224, 248, 255, 0.92)';
    ctx.lineWidth = 3;
    for (let k = 0; k < 14; k += 1) {
      const ang = (k / 14) * Math.PI * 2 + (k % 2) * 0.14;
      const innerR = 32 + (k % 3) * 9;
      const outerR = 96 + (k % 4) * 8;
      ctx.beginPath();
      ctx.moveTo(128 + Math.cos(ang) * innerR, 128 + Math.sin(ang) * innerR);
      ctx.lineTo(128 + Math.cos(ang + 0.06) * ((innerR + outerR) * 0.5), 128 + Math.sin(ang + 0.06) * ((innerR + outerR) * 0.5));
      ctx.lineTo(128 + Math.cos(ang) * outerR, 128 + Math.sin(ang) * outerR);
      ctx.stroke();
    }
    // Jagged glass teeth around the busted-out center
    ctx.fillStyle = 'rgba(186, 236, 255, 0.55)';
    ctx.beginPath();
    for (let k = 0; k <= 16; k += 1) {
      const ang = (k / 16) * Math.PI * 2;
      const r = k % 2 === 0 ? 48 : 74;
      const px = 128 + Math.cos(ang) * r;
      const py = 128 + Math.sin(ang) * r;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.stroke();
    // Concentric stress rings
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(128, 128, 62, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.stroke();

    sharedHoleTex = new THREE.CanvasTexture(c);
    sharedHoleTex.colorSpace = THREE.SRGBColorSpace;
    disposableTextures.push(sharedHoleTex);
    sharedHoleGeo = new THREE.PlaneGeometry(4.8, 4.8);
  };

  // 2B. Freeroam-Only South Wall / Exit Sign / No-Flip Poster / Open-Sky Skylight Frame (lazy-built ONLY when walking!)
  let freeroamShellBuilt = false;
  let bottomChairNice: THREE.Group | null = null;
  const ensureFreeroamShellBuilt = (chairAssets: SharedChairAssets) => {
    if (freeroamShellBuilt) return;
    freeroamShellBuilt = true;
    const southWallMat = makeMat({ color: 0x4e3c30, roughness: 0.88, side: THREE.FrontSide });
    const southWainscotMat = makeMat({ color: 0x4a2917, roughness: 0.42, metalness: 0.04, side: THREE.FrontSide });
    const wallSouth = new THREE.Mesh(new THREE.PlaneGeometry(38, 11.4), southWallMat);
    wallSouth.position.set(0, 1.5, 18.2);
    wallSouth.rotation.y = Math.PI;
    const wainscotSouth = new THREE.Mesh(new THREE.PlaneGeometry(37.8, 5.2), southWainscotMat);
    wainscotSouth.position.set(0, -1.5, 18.14);
    wainscotSouth.rotation.y = Math.PI;

    const exitTex = createExitSignTexture();
    disposableTextures.push(exitTex);
    const exitSign = new THREE.Mesh(
      new THREE.PlaneGeometry(4.8, 1.5),
      makeMat({
        map: exitTex,
        emissive: 0x16a34a,
        emissiveMap: exitTex,
        emissiveIntensity: 0.95,
        side: THREE.FrontSide,
      }),
    );
    exitSign.position.set(0, 6.4, 18.08);
    exitSign.rotation.y = Math.PI;

    const posterTex = createNoFlipPosterTexture();
    disposableTextures.push(posterTex);
    const noFlipPoster = new THREE.Mesh(
      new THREE.PlaneGeometry(5.6, 3.5),
      makeMat({ map: posterTex, roughness: 0.55, side: THREE.FrontSide }),
    );
    noFlipPoster.position.set(0, 3.8, 18.08);
    noFlipPoster.rotation.y = Math.PI;

    // 4-beam recessed Kowloon skylight frame at y = 11.4 leaving a wide open 14x14 golden-hour sky aperture!
    const ceilingMat = makeMat({ color: 0x2c1f18, roughness: 0.90, side: THREE.FrontSide });
    const ceilNorth = new THREE.Mesh(new THREE.PlaneGeometry(38, 10.5), ceilingMat);
    ceilNorth.position.set(0, 11.4, -12.25);
    ceilNorth.rotation.x = Math.PI / 2;
    const ceilSouth = new THREE.Mesh(new THREE.PlaneGeometry(38, 11.5), ceilingMat);
    ceilSouth.position.set(0, 11.4, 12.75);
    ceilSouth.rotation.x = Math.PI / 2;
    const ceilWest = new THREE.Mesh(new THREE.PlaneGeometry(12, 14), ceilingMat);
    ceilWest.position.set(-13, 11.4, 0);
    ceilWest.rotation.x = Math.PI / 2;
    const ceilEast = new THREE.Mesh(new THREE.PlaneGeometry(12, 14), ceilingMat);
    ceilEast.position.set(13, 11.4, 0);
    ceilEast.rotation.x = Math.PI / 2;

    // Recessed teak skylight lip beams framing the 14x14 open sky aperture
    const skyBeamLongGeo = new THREE.BoxGeometry(14.8, 0.48, 0.42);
    const skyBeamSideGeo = new THREE.BoxGeometry(0.42, 0.48, 14.0);
    const skyBeamN = new THREE.Mesh(skyBeamLongGeo, wainscotMat);
    skyBeamN.position.set(0, 11.2, -7);
    const skyBeamS = new THREE.Mesh(skyBeamLongGeo, wainscotMat);
    skyBeamS.position.set(0, 11.2, 7);
    const skyBeamW = new THREE.Mesh(skyBeamSideGeo, wainscotMat);
    skyBeamW.position.set(-7, 11.2, 0);
    const skyBeamE = new THREE.Mesh(skyBeamSideGeo, wainscotMat);
    skyBeamE.position.set(7, 11.2, 0);

    const bottomChairPair = makeChairPair(chairAssets);
    bottomChairPair.niceChair.position.set(0, 0, 7.85);
    bottomChairPair.niceChair.rotation.y = Math.PI;
    bottomChairPair.niceChair.visible = true;
    bottomChairPair.plasticStool.visible = false;
    bottomChairNice = bottomChairPair.niceChair;
    group.add(
      wallSouth,
      wainscotSouth,
      exitSign,
      noFlipPoster,
      ceilNorth,
      ceilSouth,
      ceilWest,
      ceilEast,
      skyBeamN,
      skyBeamS,
      skyBeamW,
      skyBeamE,
      bottomChairPair.niceChair,
      bottomChairPair.plasticStool,
    );
  };

  // 3. Glowing Kowloon Neon Sign ("九龍雀館 · MAHJONG NOW 24H") mounted regally above the Whiteboard!
  const neonTex = createNeonSignTexture(isPotato);
  disposableTextures.push(neonTex);
  const neonMat = makeMat({
    map: neonTex,
    emissive: 0xffc080,
    emissiveMap: neonTex,
    emissiveIntensity: isPotato ? 1.0 : 1.15,
    roughness: 0.28,
  }) as THREE.MeshStandardMaterial;
  const neonSign = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.05), neonMat);
  neonSign.position.set(0, 5.22, -14.95);
  group.add(neonSign);

  const neonGlowLight = isRich ? new THREE.PointLight(0xff6836, 2.4, 24, 1.6) : null;
  if (neonGlowLight) {
    neonGlowLight.position.set(0, 5.2, -12.8);
    group.add(neonGlowLight);
  }

  // 3B. CRYSTAL-CLEAR 2048x1024 SHARED INTERACTIVE WHITEBOARD ON BACK WALL!
  const wbScale = isPotato ? 1 : 2;
  const wbCanvas = document.createElement('canvas');
  wbCanvas.width = Math.round(1024 * wbScale);
  wbCanvas.height = Math.round(512 * wbScale);
  const wbCtx = wbCanvas.getContext('2d')!;
  wbCtx.scale(wbScale, wbScale);
  const wbTex = new THREE.CanvasTexture(wbCanvas);
  wbTex.colorSpace = THREE.SRGBColorSpace;
  wbTex.generateMipmaps = true;
  wbTex.minFilter = THREE.LinearMipmapLinearFilter;
  wbTex.magFilter = THREE.LinearFilter;
  wbTex.anisotropy = isPotato ? 4 : 16;
  disposableTextures.push(wbTex);

  const drawSingleStroke = (s: WhiteboardStroke) => {
    if (s.stamp && s.points[0]) {
      const [nx, ny] = s.points[0];
      wbCtx.save();
      wbCtx.font = `900 ${Math.round(48 + s.width * 3.2)}px "Noto Serif TC", "Apple Color Emoji", sans-serif`;
      wbCtx.textAlign = 'center';
      wbCtx.textBaseline = 'middle';
      wbCtx.fillStyle = s.color;
      wbCtx.fillText(s.stamp, nx * 1024, ny * 512);
      wbCtx.restore();
      return;
    }
    if (s.points.length === 0) return;
    wbCtx.save();
    wbCtx.strokeStyle = s.color;
    wbCtx.fillStyle = s.color;
    wbCtx.lineWidth = Math.max(3.6, s.width * 1.65);
    wbCtx.lineCap = 'round';
    wbCtx.lineJoin = 'round';
    if (s.points.length === 1) {
      const [nx, ny] = s.points[0]!;
      wbCtx.beginPath();
      wbCtx.arc(nx * 1024, ny * 512, wbCtx.lineWidth / 2, 0, Math.PI * 2);
      wbCtx.fill();
    } else {
      wbCtx.beginPath();
      wbCtx.moveTo(s.points[0]![0] * 1024, s.points[0]![1] * 512);
      for (let i = 1; i < s.points.length - 1; i += 1) {
        const xc = ((s.points[i]![0] + s.points[i + 1]![0]) * 0.5) * 1024;
        const yc = ((s.points[i]![1] + s.points[i + 1]![1]) * 0.5) * 512;
        wbCtx.quadraticCurveTo(s.points[i]![0] * 1024, s.points[i]![1] * 512, xc, yc);
      }
      const last = s.points[s.points.length - 1]!;
      wbCtx.lineTo(last[0] * 1024, last[1] * 512);
      wbCtx.stroke();
    }
    wbCtx.restore();
  };

  const paintWhiteboard = (
    strokes: readonly WhiteboardStroke[],
    liveStroke?: WhiteboardStroke | null,
  ) => {
    // Crisp high-contrast porcelain dry-erase whiteboard surface (readable from across the table!)
    const grad = wbCtx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#fcfaf4');
    grad.addColorStop(1, '#f0eadc');
    wbCtx.fillStyle = grad;
    wbCtx.fillRect(0, 0, 1024, 512);

    // Subtle crisp dot-grid for clean writing & drawing
    wbCtx.fillStyle = 'rgba(38, 28, 18, 0.06)';
    for (let gy = 56; gy < 472; gy += 36) {
      for (let gx = 40; gx < 996; gx += 36) {
        wbCtx.fillRect(gx, gy, 2, 2);
      }
    }

    // Hairline inlaid brass border
    wbCtx.strokeStyle = 'rgba(138, 102, 48, 0.45)';
    wbCtx.lineWidth = 3.5;
    wbCtx.strokeRect(14, 14, 996, 484);

    if (whiteboardMode === 'poker' && strokes.length === 0 && !liveStroke) {
      wbCtx.fillStyle = '#5c1816';
      wbCtx.font = '800 24px "Noto Serif TC", Georgia, serif';
      wbCtx.textAlign = 'left';
      wbCtx.textBaseline = 'top';
      wbCtx.fillText('九龍德州撲克 · KOWLOON HOLD’EM', 34, 28);

      wbCtx.fillStyle = '#2b2119';
      wbCtx.font = '700 32px "Cormorant Garamond", Georgia, serif';
      wbCtx.textAlign = 'center';
      wbCtx.textBaseline = 'middle';
      wbCtx.fillText('HAND RANKINGS (HIGHEST → LOWEST)', 512, 134);

      wbCtx.font = '700 21px "IBM Plex Mono", monospace';
      wbCtx.fillStyle = '#7c241c';
      wbCtx.fillText('1. ROYAL FLUSH  ·  2. STRAIGHT FLUSH  ·  3. FOUR OF A KIND', 512, 224);
      wbCtx.fillStyle = '#1b5e44';
      wbCtx.fillText('4. FULL HOUSE   ·  5. FLUSH           ·  6. STRAIGHT', 512, 294);
      wbCtx.fillStyle = '#3b2d22';
      wbCtx.fillText('7. THREE OF A KIND  ·  8. TWO PAIR    ·  9. ONE PAIR', 512, 364);

      wbCtx.fillStyle = '#8b5e2a';
      wbCtx.font = '700 18px "IBM Plex Mono", monospace';
      wbCtx.fillText('CLICK ANY OPPONENT TO SLAP · PRESS V FOR OVERHEAD VIEW', 512, 444);
      wbTex.needsUpdate = true;
      return;
    }

    // Bold parlor whiteboard header
    wbCtx.fillStyle = '#4a321e';
    wbCtx.font = '800 24px "Noto Serif TC", Georgia, serif';
    wbCtx.textAlign = 'left';
    wbCtx.textBaseline = 'top';
    wbCtx.fillText('雀館白板 · PARLOR WHITEBOARD', 34, 28);

    if (strokes.length === 0 && !liveStroke) {
      wbCtx.fillStyle = '#2d241c';
      wbCtx.font = '700 44px "Cormorant Garamond", Georgia, serif';
      wbCtx.textAlign = 'center';
      wbCtx.textBaseline = 'middle';
      wbCtx.fillText('Click Whiteboard to Draw Together', 512, 260);
      wbCtx.fillStyle = '#8b5e2a';
      wbCtx.font = '700 20px "IBM Plex Mono", monospace';
      wbCtx.fillText('LIVE SHARED MARKERS & STAMPS', 512, 326);
    } else {
      for (const st of strokes) drawSingleStroke(st);
      if (liveStroke) drawSingleStroke(liveStroke);
      wbCtx.fillStyle = 'rgba(138, 102, 48, 0.14)';
      wbCtx.fillRect(736, 448, 254, 38);
      wbCtx.fillStyle = '#4a321e';
      wbCtx.font = '700 18px "IBM Plex Mono", monospace';
      wbCtx.textAlign = 'right';
      wbCtx.textBaseline = 'middle';
      wbCtx.fillText('CLICK TO DRAW', 974, 468);
    }
    wbTex.needsUpdate = true;
  };

  const wbGroup = new THREE.Group();
  // Pixel-verified height: bottom edge (y = 2.28) sits cleanly ABOVE Uncle Ah Seng's straw hat, top (y = 4.62) inside viewport!
  wbGroup.position.set(0, 3.45, -14.62);

  // Oiled teak wood frame
  const wbFrameMat = new THREE.MeshStandardMaterial({
    color: 0x3d2214,
    roughness: 0.42,
    metalness: 0.12,
  });
  const wbBackFrame = new THREE.Mesh(new THREE.BoxGeometry(8.8, 2.35, 0.24), wbFrameMat);
  wbBackFrame.position.z = -0.06;
  const wbSurfaceMat = new THREE.MeshStandardMaterial({
    map: wbTex,
    roughness: 0.36,
    metalness: 0.02,
    emissive: 0xffffff,
    emissiveMap: wbTex,
    emissiveIntensity: isRich ? 0.34 : 0.42,
    fog: false,
  });
  const whiteboardMesh = new THREE.Mesh(new THREE.PlaneGeometry(8.6, 2.15), wbSurfaceMat);
  whiteboardMesh.position.z = 0.07;
  whiteboardMesh.userData.parlorAction = 'whiteboard';
  wbBackFrame.userData.parlorAction = 'whiteboard';

  // Oiled teak marker tray + bright markers & felt eraser
  const wbTray = new THREE.Mesh(new THREE.BoxGeometry(6.0, 0.14, 0.38), wbFrameMat);
  wbTray.position.set(0, -1.16, 0.18);
  wbTray.userData.parlorAction = 'whiteboard';
  wbGroup.add(wbBackFrame, whiteboardMesh, wbTray);

  const markerColors = [0x18181b, 0xc92a22, 0x12704b, 0x1d4ed8];
  markerColors.forEach((hex, idx) => {
    const mk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.68, 8),
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.65 }),
    );
    mk.rotation.z = Math.PI / 2;
    mk.position.set(-2.0 + idx * 0.96, -1.06, 0.24);
    mk.userData.parlorAction = 'whiteboard';
    wbGroup.add(mk);
  });
  const eraser = new THREE.Mesh(
    new THREE.BoxGeometry(0.66, 0.14, 0.22),
    new THREE.MeshStandardMaterial({ color: 0x5c3721, roughness: 0.78 }),
  );
  eraser.position.set(2.15, -1.05, 0.22);
  eraser.userData.parlorAction = 'whiteboard';
  wbGroup.add(eraser);
  clickablesGroup.add(wbGroup);

  // Always paint default whiteboard content immediately so it is NEVER an unpainted black slab!
  paintWhiteboard([], null);

  // Bright warm gallery lamp illuminating the whiteboard cleanly on BOTH High & Balanced!
  const wbLamp = isRich ? new THREE.PointLight(0xfff1dc, 2.25, 20, 1.45) : null;
  if (wbLamp) {
    wbLamp.position.set(0, 4.9, -12.2);
    group.add(wbLamp);
  } else {
    wbSurfaceMat.emissiveIntensity = 0.44;
  }

  // 3C. Two Parlor Side Tables + Physical Draggable & Throwable Room Props (shared geometries!)
  const sideTableMat = makeMat({ color: 0x3d2214, roughness: 0.42 });
  const sideTableTopGeo = new THREE.BoxGeometry(3.1, 0.26, 4.4);
  const sideTableLegGeo = new THREE.CylinderGeometry(0.1, 0.08, 4.1, 8);
  for (const sx of [-10.2, 10.2]) {
    const stGroup = new THREE.Group();
    stGroup.position.set(sx, -1.6, -3.8);
    const top = new THREE.Mesh(sideTableTopGeo, sideTableMat);
    top.position.y = 1.65;
    stGroup.add(top);
    for (const [lx, lz] of [
      [-1.3, -1.9],
      [1.3, -1.9],
      [-1.3, 1.9],
      [1.3, 1.9],
    ] as [number, number][]) {
      const leg = new THREE.Mesh(sideTableLegGeo, sideTableMat);
      leg.position.set(lx, -0.45, lz);
      stGroup.add(leg);
    }
    group.add(stGroup);
  }

  const grabbableProps: GrabbableRoomProp[] = [];
  let grabbablesBuiltCount = 0;
  let propFactoryRef: ((kind: VrChaosPropKind) => THREE.Group) | null = options?.propMeshFactory ?? null;
  let propFactoryLoading = false;
  const propSpecs: ReadonlyArray<{
    id: string;
    kind: VrChaosPropKind;
    label: string;
    emoji: string;
    pos: [number, number, number];
    rotY: number;
    scale: number;
  }> = [
    // Seated flush on wooden rails (x=±5.93, y=0.27+) or side tables (x=±9.6..±10.4) — NEVER floating in mid-air!
    { id: 'room_slipper', kind: 'slipper', label: 'Blue Slipper', emoji: '🩴', pos: [-5.93, 0.34, 2.55], rotY: 0.5, scale: 0.85 },
    { id: 'room_coffee', kind: 'coffee', label: 'Hot Coffee', emoji: '☕', pos: [5.93, 0.44, 2.35], rotY: -0.4, scale: 0.82 },
    { id: 'room_cash', kind: 'cash', label: 'Cash Stack', emoji: '💵', pos: [-5.15, 0.33, 5.93], rotY: 0.12, scale: 0.86 },
    { id: 'room_gun', kind: 'pop_gun', label: 'Parlor Revolver', emoji: '🔫', pos: [-5.93, 0.38, -2.35], rotY: 0.65, scale: 0.88 },
    { id: 'room_bottle', kind: 'bottle_smash', label: 'Green Beer Bottle', emoji: '🍾', pos: [5.93, 0.48, -2.35], rotY: -0.25, scale: 0.88 },
    { id: 'room_duck', kind: 'duck', label: 'Rubber Duck', emoji: '🦆', pos: [-9.75, 0.42, 0.65], rotY: 0.9, scale: 0.88 },
    { id: 'room_tomato', kind: 'tomato', label: 'Ripe Tomato', emoji: '🍅', pos: [9.75, 0.46, 0.65], rotY: 0, scale: 0.86 },
    { id: 'room_pie', kind: 'pie', label: 'Cream Pie', emoji: '🥧', pos: [-9.8, 0.42, -2.7], rotY: 0.2, scale: 1.02 },
    { id: 'room_chicken', kind: 'chicken', label: 'Rubber Chicken', emoji: '🐔', pos: [-10.4, 0.92, -4.8], rotY: 0.7, scale: 0.92 },
    { id: 'room_boba', kind: 'boba', label: 'Boba Milk Tea', emoji: '🧋', pos: [9.8, 0.72, -2.7], rotY: -0.3, scale: 0.98 },
    { id: 'room_plunger', kind: 'plunger', label: 'Toilet Plunger', emoji: '🪠', pos: [10.45, 0.95, -4.8], rotY: -0.5, scale: 0.95 },
    { id: 'room_firecracker', kind: 'firecracker', label: 'Firecrackers', emoji: '🧨', pos: [-9.6, 0.72, -5.2], rotY: 0.4, scale: 0.92 },
  ];

  // Stagger-build the 12 physical chaos props (2 per frame, skipped on Potato tier so Frame 1 stays <150ms!)
  const stepBuildGrabbables = () => {
    if (isPotato || grabbablesBuiltCount >= propSpecs.length) return;
    if (!propFactoryRef) {
      if (!propFactoryLoading) {
        propFactoryLoading = true;
        void import('./vrChaosScene')
          .then((m) => {
            propFactoryRef = m.createChaosPropMesh;
          })
          .catch(() => {
            propFactoryLoading = false;
          });
      }
      return;
    }
    const end = Math.min(propSpecs.length, grabbablesBuiltCount + 2);
    for (; grabbablesBuiltCount < end; grabbablesBuiltCount += 1) {
      const spec = propSpecs[grabbablesBuiltCount]!;
      const mesh = propFactoryRef(spec.kind);
      mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      mesh.rotation.y = spec.rotY;
      mesh.scale.setScalar(spec.scale);
      mesh.traverse((child) => {
        child.userData.grabbablePropId = spec.id;
        child.userData.grabbablePropKind = spec.kind;
      });
      grabbablesGroup.add(mesh);
      grabbableProps.push({
        id: spec.id,
        kind: spec.kind,
        label: spec.label,
        emoji: spec.emoji,
        mesh,
        homePos: new THREE.Vector3(spec.pos[0], spec.pos[1], spec.pos[2]),
        homeRotY: spec.rotY,
        baseScale: spec.scale,
        held: false,
        respawnAt: 0,
      });
    }
  };
  let hoveredPropId: string | null = null;

  // 4. Two Swaying Red Silk Parlor Lanterns (ribbed glowing silk silhouetted inside the veranda windows!)
  const lanterns: THREE.Group[] = [];
  const lanternSilkTex = createLanternSilkTexture();
  disposableTextures.push(lanternSilkTex);
  const lanternRedMat = makeMat({
    map: lanternSilkTex,
    color: 0xffffff,
    emissive: 0xff5422,
    emissiveMap: lanternSilkTex,
    emissiveIntensity: 1.18,
    roughness: 0.44,
  });
  const brassMat = makeMat({ color: 0xd9ad52, roughness: 0.24, metalness: 0.90, envMapIntensity: 1.25 });
  const lanternCordGeo = new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6);
  const lanternGlobeGeo = new THREE.SphereGeometry(0.92, isPotato ? 10 : 16, isPotato ? 8 : 14);
  const lanternCapGeo = new THREE.CylinderGeometry(0.4, 0.46, 0.2, 10);
  const lanternTasselGeo = new THREE.ConeGeometry(0.15, 0.82, 8);
  for (const lx of [-8.4, 8.4]) {
    const lGroup = new THREE.Group();
    lGroup.position.set(lx, 5.45, -11.6);
    const cord = new THREE.Mesh(lanternCordGeo, brassMat);
    cord.position.y = -1.05;
    const globe = new THREE.Mesh(lanternGlobeGeo, lanternRedMat);
    globe.scale.set(1.05, 0.82, 1.05);
    globe.position.y = -2.5;
    const capTop = new THREE.Mesh(lanternCapGeo, brassMat);
    capTop.position.y = -1.78;
    const tassel = new THREE.Mesh(lanternTasselGeo, brassMat);
    tassel.position.y = -3.6;
    lGroup.add(cord, globe, capTop, tassel);
    group.add(lGroup);
    lanterns.push(lGroup);
  }

  // 5. Spinning Parlor Ceiling Fan (shared blade geometry!)
  const fanPivot = new THREE.Group();
  fanPivot.position.set(0, 9.65, -7.8);
  const fanHub = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.45, 10), brassMat);
  fanPivot.add(fanHub);
  const bladeMat = makeMat({ color: 0x5c361d, roughness: 0.55 });
  const bladeGeo = new THREE.BoxGeometry(3.6, 0.08, 0.56);
  for (let i = 0; i < 4; i += 1) {
    const blade = new THREE.Mesh(bladeGeo, bladeMat);
    const a = (i / 4) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 1.95, -0.05, Math.sin(a) * 1.95);
    blade.rotation.y = -a;
    blade.userData.parlorAction = 'fan_crank';
    fanPivot.add(blade);
  }
  fanHub.userData.parlorAction = 'fan_crank';
  clickablesGroup.add(fanPivot);

  // 6. Clickable Wall Light Switch (Mounted cleanly on right margin of Center Plaster Pier, clearing Whiteboard & Sill!)
  const switchGroup = new THREE.Group();
  switchGroup.position.set(5.05, 1.85, -14.86);
  const switchPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.64, 1.32, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xf4ece0, roughness: 0.4 }),
  );
  const switchToggle = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.5, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xd93829, emissive: 0x520b05, emissiveIntensity: 0.6 }),
  );
  switchToggle.position.z = 0.1;
  switchPlate.userData.parlorAction = 'light_switch';
  switchToggle.userData.parlorAction = 'light_switch';
  switchGroup.add(switchPlate, switchToggle);
  clickablesGroup.add(switchGroup);

  // 7. Clickable Rail Fidget Toy #1: Golden Beckoning Lucky Cat (招財貓) seated flush on front-left wood rail!
  const luckyCat = new THREE.Group();
  luckyCat.position.set(-5.93, 0.29, 5.15);
  luckyCat.rotation.y = 0.55;
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xd9a838, roughness: 0.24, metalness: 0.78 });
  const catRed = new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.4 });
  const catBody = new THREE.Mesh(new THREE.SphereGeometry(0.32, 12, 10), goldMat);
  catBody.scale.set(0.95, 1.15, 0.9);
  catBody.position.y = 0.34;
  const catHead = new THREE.Mesh(new THREE.SphereGeometry(0.25, 12, 10), goldMat);
  catHead.position.y = 0.72;
  const earL = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.18, 6), goldMat);
  earL.position.set(-0.14, 0.94, 0);
  const earR = earL.clone();
  earR.position.x = 0.14;
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.045, 8, 14), catRed);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.54;
  const catPaw = new THREE.Group();
  catPaw.position.set(0.24, 0.58, 0.12);
  const pawMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.065, 0.18, 6, 8), goldMat);
  pawMesh.position.y = 0.12;
  catPaw.add(pawMesh);
  luckyCat.add(catBody, catHead, earL, earR, collar, catPaw);
  luckyCat.traverse((obj) => {
    obj.userData.parlorAction = 'lucky_cat';
  });
  luckyCat.visible = !hideTableRailToys;
  clickablesGroup.add(luckyCat);

  // 8. Clickable Rail Fidget Toy #2: Bamboo Dim Sum Steamer Basket seated flush on front-right wood rail!
  const dimSum = new THREE.Group();
  dimSum.position.set(5.93, 0.27, 5.15);
  const bambooMat = new THREE.MeshStandardMaterial({ color: 0xb8864c, roughness: 0.74 });
  const bambooDark = new THREE.MeshStandardMaterial({ color: 0x7d5326, roughness: 0.74 });
  const basket = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.32, 16), bambooMat);
  basket.position.y = 0.16;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 16), bambooDark);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 0.32;
  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.43, 0.43, 0.14, 16), bambooMat);
  lid.position.y = 0.39;
  const lidHandle = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.03, 6, 12, Math.PI), bambooDark);
  lidHandle.position.y = 0.47;
  dimSum.add(basket, rim, lid, lidHandle);
  dimSum.traverse((obj) => {
    obj.userData.parlorAction = 'dim_sum';
  });
  dimSum.visible = !hideTableRailToys;
  clickablesGroup.add(dimSum);

  // 9. Chairs & Visible Poverty Stools behind Top / Left / Right seats (ALL sharing geometries + grounded contact AO!)
  const brokeSignTex = createBrokeSignTexture();
  disposableTextures.push(brokeSignTex);
  const floorShadowGeo = new THREE.PlaneGeometry(2.8, 2.8);
  floorShadowGeo.rotateX(-Math.PI / 2);
  const seatShadowGeo = new THREE.PlaneGeometry(1.75, 1.75);
  seatShadowGeo.rotateX(-Math.PI / 2);
  const sharedChairAssets: SharedChairAssets = {
    wood: makeMat({ color: 0x3d2214, roughness: 0.42 }),
    cushion: makeMat({ color: 0x63161d, roughness: 0.72 }),
    redPlastic: makeMat({ color: 0xd92626, roughness: 0.36 }),
    brokeSignMat: makeMat({ map: brokeSignTex, roughness: 0.7 }),
    contactAoMat: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
    seatAoMat: new THREE.MeshBasicMaterial({
      map: createContactShadowTexture(),
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    }),
    seatGeo: new THREE.BoxGeometry(2.4, 0.28, 2.1),
    backGeo: new THREE.BoxGeometry(2.4, 2.2, 0.24),
    legGeo: new THREE.CylinderGeometry(0.09, 0.08, 2.4, 6),
    topDiscGeo: new THREE.CylinderGeometry(0.95, 0.88, 0.22, 12),
    stoolLegGeo: new THREE.CylinderGeometry(0.08, 0.06, 2.35, 6),
    brokeSignGeo: new THREE.BoxGeometry(1.55, 0.58, 0.06),
    floorShadowGeo,
    seatShadowGeo,
  };
  const chairs: Record<ChaosSide, { niceChair: THREE.Group; plasticStool: THREE.Group }> = {
    top: makeChairPair(sharedChairAssets),
    left: makeChairPair(sharedChairAssets),
    right: makeChairPair(sharedChairAssets),
  };
  const chairPos: Record<ChaosSide, { x: number; z: number; rotY: number }> = {
    top: {
      x: options?.chairPositions?.top?.x ?? 0,
      z: options?.chairPositions?.top?.z ?? -7.85,
      rotY: options?.chairPositions?.top?.rotY ?? 0,
    },
    left: {
      x: options?.chairPositions?.left?.x ?? -7.85,
      z: options?.chairPositions?.left?.z ?? 0,
      rotY: options?.chairPositions?.left?.rotY ?? Math.PI / 2,
    },
    right: {
      x: options?.chairPositions?.right?.x ?? 7.85,
      z: options?.chairPositions?.right?.z ?? 0,
      rotY: options?.chairPositions?.right?.rotY ?? -Math.PI / 2,
    },
  };
  for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
    const cfg = chairPos[side];
    chairs[side].niceChair.position.set(cfg.x, 0, cfg.z);
    chairs[side].niceChair.rotation.y = cfg.rotY;
    chairs[side].plasticStool.position.set(cfg.x, 0, cfg.z);
    chairs[side].plasticStool.rotation.y = cfg.rotY;
    group.add(chairs[side].niceChair, chairs[side].plasticStool);
  }

  // 10. Roaming 5th NPC: "Boss Ah Fatt" (skipped on Potato tier to cut idle CPU/draw calls)
  let bossNpc: THREE.Group | null = null;
  let tray: THREE.Mesh | null = null;
  let teaCup: THREE.Mesh | null = null;
  if (!isPotato) {
    bossNpc = new THREE.Group();
    const bossSuit = makeMat({ color: 0x3b1f2b, roughness: 0.55 });
    const bossSkin = makeMat({ color: 0xf4c496, roughness: 0.5 });
    const bossTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.74, 1.95, 10), bossSuit);
    bossTorso.position.y = -0.8;
    const bossHead = new THREE.Mesh(new THREE.SphereGeometry(0.56, 10, 8), bossSkin);
    bossHead.position.y = 0.68;
    const bossShades = new THREE.Mesh(
      new THREE.BoxGeometry(0.86, 0.2, 0.14),
      makeMat({ color: 0x111114, roughness: 0.2, metalness: 0.6 }),
    );
    bossShades.position.set(0, 0.72, 0.52);
    const bossHat = new THREE.Mesh(
      new THREE.CylinderGeometry(0.64, 0.72, 0.28, 12),
      makeMat({ color: 0xd9a02b, roughness: 0.35, metalness: 0.5 }),
    );
    bossHat.position.y = 1.24;
    tray = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.52, 0.08, 12),
      makeMat({ color: 0xd1d5db, roughness: 0.25, metalness: 0.85 }),
    );
    tray.position.set(0.65, -0.25, 0.68);
    teaCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.14, 0.11, 0.28, 8),
      makeMat({ color: 0xc27b48, roughness: 0.35 }),
    );
    teaCup.position.set(0.65, -0.06, 0.68);
    bossNpc.add(bossTorso, bossHead, bossShades, bossHat, tray, teaCup);
    bossNpc.position.set(-10.5, -1.65, -10.5);
    bossNpc.traverse((obj) => {
      obj.userData.parlorAction = 'boss_npc';
    });
    clickablesGroup.add(bossNpc);
  }

  // 11. Zero dynamic light add/remove mid-game (Police Raid & Blackout tint existing scene lights in MahjongTable3D!)

  // 12. Riichi Excalibur Aura Ring (dramatic golden burst when someone slams a Riichi stick!)
  const excaliburMat = new THREE.MeshBasicMaterial({
    color: 0xffd166,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const excaliburRing = new THREE.Mesh(new THREE.RingGeometry(0.35, 0.82, 24), excaliburMat);
  excaliburRing.rotation.x = -Math.PI / 2;
  excaliburRing.position.y = 0.08;
  excaliburRing.visible = false;
  group.add(excaliburRing);

  let luckyCatExcited = 0;
  let dimSumBounce = 0;
  let bossSpillTimer = 0;
  let excaliburTimer = 0;

  return {
    group,
    clickablesGroup,
    grabbablesGroup,
    whiteboardMesh,

    getGrabbableProp(id) {
      return grabbableProps.find((p) => p.id === id) ?? null;
    },

    setHoveredProp(id) {
      hoveredPropId = id;
    },

    setWhiteboardHover(hovered) {
      wbSurfaceMat.emissiveIntensity = hovered ? 0.30 : isRich ? 0.16 : 0.24;
    },

    pickUpProp(id) {
      const prop = grabbableProps.find((p) => p.id === id);
      if (!prop || prop.respawnAt > performance.now()) return null;
      prop.held = true;
      prop.mesh.visible = true;
      prop.mesh.scale.setScalar(prop.baseScale * 1.24);
      return prop;
    },

    moveHeldProp(id, worldPos) {
      const prop = grabbableProps.find((p) => p.id === id);
      if (!prop || !prop.held) return;
      prop.mesh.position.copy(worldPos);
      prop.mesh.rotation.y += 0.08;
    },

    releaseHeldProp(id, thrown) {
      const prop = grabbableProps.find((p) => p.id === id);
      if (!prop) return;
      prop.held = false;
      // Always reset back to homePos immediately so hidden respawning props never leave phantom mid-air hits!
      prop.mesh.position.copy(prop.homePos);
      prop.mesh.rotation.set(0, prop.homeRotY, 0);
      prop.mesh.scale.setScalar(prop.baseScale);
      if (thrown) {
        prop.mesh.visible = false;
        prop.respawnAt = performance.now() + 1850;
      }
    },

    redrawWhiteboard(strokes, liveStroke = null) {
      paintWhiteboard(strokes, liveStroke);
    },

    triggerLuckyCat() {
      luckyCatExcited = 2.4;
    },

    triggerDimSumSteam() {
      dimSumBounce = 1.6;
    },

    triggerBossSpill() {
      bossSpillTimer = 1.65;
    },

    triggerRiichiExcalibur(side) {
      excaliburTimer = 1.15;
      excaliburRing.visible = true;
      const posMap: Record<ChaosSide | 'bottom', [number, number]> = {
        bottom: [0, 1.35],
        top: [0, -1.35],
        left: [-1.35, 0],
        right: [1.35, 0],
      };
      const [ex, ez] = posMap[side];
      excaliburRing.position.set(ex, 0.12, ez);
    },

    triggerBotSkydive(coatHex = 0x2563eb) {
      const sideSign = skydiveSideFlip % 2 === 0 ? -1 : 1;
      skydiveSideFlip += 1;
      const root = new THREE.Group();
      const skinMat = new THREE.MeshBasicMaterial({ color: 0xf1c29b, fog: false });
      const coatMat = new THREE.MeshBasicMaterial({ color: coatHex, fog: false });
      const shadeMat = new THREE.MeshBasicMaterial({ color: 0x111827, fog: false });
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 1.25, 10), coatMat);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 10), skinMat);
      head.position.y = 0.95;
      const shades = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.24), shadeMat);
      shades.position.set(0, 0.98, 0.36);
      const armGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.92, 6);
      const leftArm = new THREE.Mesh(armGeo, coatMat);
      leftArm.position.set(-0.58, 0.32, 0);
      leftArm.rotation.z = 1.9;
      const rightArm = new THREE.Mesh(armGeo, coatMat);
      rightArm.position.set(0.58, 0.32, 0);
      rightArm.rotation.z = -1.9;

      // Neon-gold cartoon parachute canopy (pops open halfway down outside the window!)
      const chute = new THREE.Group();
      const canopy = new THREE.Mesh(
        new THREE.SphereGeometry(1.65, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.52),
        new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, fog: false }),
      );
      canopy.position.y = 2.65;
      chute.add(canopy);
      chute.scale.setScalar(0.01);
      chute.visible = false;

      root.add(body, head, shades, leftArm, rightArm, chute);
      const startX = sideSign * (8.4 + (skydiveSideFlip % 3) * 1.6);
      const startZ = -17.8;
      root.position.set(startX, 12.2, startZ);
      group.add(root);
      activeSkydivers.push({
        root,
        leftArm,
        rightArm,
        chute,
        age: 0,
        startX,
        startZ,
        vx: sideSign * 0.75,
        vz: -1.65,
        spinSpeed: sideSign * 4.2,
      });
    },

    shatterWindowAt(x, y, z = -15.32) {
      ensureGlassShatterAssets();
      if (!sharedShardGeo || !sharedShardMat || !sharedHoleTex || !sharedHoleGeo) return;
      const shardCount = isPotato ? 20 : 42;
      for (let i = 0; i < shardCount; i += 1) {
        const mesh = new THREE.Mesh(sharedShardGeo, sharedShardMat);
        const spreadX = (Math.random() - 0.5) * 2.4;
        const spreadY = (Math.random() - 0.5) * 2.4;
        mesh.position.set(x + spreadX, y + spreadY, z - Math.random() * 0.35);
        const s = 0.45 + Math.random() * 1.15;
        mesh.scale.set(s, s * (0.7 + Math.random() * 0.8), 1);
        mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
        group.add(mesh);
        activeGlassShards.push({
          mesh,
          vx: spreadX * 3.8 + (Math.random() - 0.5) * 5.2,
          vy: spreadY * 2.8 + 1.5 + Math.random() * 5.2,
          vz: -(7.5 + Math.random() * 12.5),
          rx: (Math.random() - 0.5) * 18,
          ry: (Math.random() - 0.5) * 18,
          rz: (Math.random() - 0.5) * 18,
          age: 0,
          maxAge: 1.9 + Math.random() * 1.1,
        });
      }
      const holeMat = new THREE.MeshBasicMaterial({
        map: sharedHoleTex,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      });
      const holeMesh = new THREE.Mesh(sharedHoleGeo, holeMat);
      holeMesh.position.set(x, y, z + 0.04);
      holeMesh.rotation.z = Math.random() * Math.PI * 2;
      group.add(holeMesh);
      activeWindowHoles.push({ mesh: holeMesh, mat: holeMat, age: 0, maxAge: 7.5 });
    },

    update(nowMs, dtSec, state) {
      const t = nowMs * 0.001;

      // Sway lanterns gently (skipped on Potato tier to keep idle frames cheap)
      if (!isPotato) {
        lanterns.forEach((l, idx) => {
          l.rotation.z = Math.sin(t * 1.2 + idx * 1.7) * (state.fanCranked ? 0.14 : 0.045);
        });
      }

      // Spin ceiling fan (fast turbo spin when cranked; slower on Potato)
      if (!isPotato || state.fanCranked) {
        fanPivot.rotation.y += dtSec * (state.fanCranked ? 14.5 : 2.8);
      }

      // Flicker Kowloon neon slightly for lived-in HK parlor charm (dims during Blackout)
      const neonBase = state.blackoutActive ? 0.14 : isPotato ? 1.0 : 1.15 + Math.sin(t * 7.3) * 0.05;
      neonMat.emissiveIntensity = neonBase;
      if (neonGlowLight) neonGlowLight.intensity = state.blackoutActive ? 0.22 : 2.4;
      switchToggle.rotation.x = state.blackoutActive ? 0.55 : -0.45;

      // Beckoning Lucky Cat paw wave!
      if (luckyCatExcited > 0) {
        luckyCatExcited = Math.max(0, luckyCatExcited - dtSec);
      }
      if (!isPotato || luckyCatExcited > 0) {
        const catFreq = luckyCatExcited > 0 ? 18 : 3.6;
        catPaw.rotation.x = -0.35 + Math.sin(t * catFreq) * (luckyCatExcited > 0 ? 0.65 : 0.35);
        luckyCat.position.y = 0.29 + (luckyCatExcited > 0 ? Math.abs(Math.sin(t * 12)) * 0.18 : 0);
      }

      // Dim Sum steamer lid rattle!
      if (dimSumBounce > 0) {
        dimSumBounce = Math.max(0, dimSumBounce - dtSec);
        lid.position.y = 0.39 + Math.abs(Math.sin(t * 28)) * 0.22 * (dimSumBounce / 1.6);
        lid.rotation.z = Math.sin(t * 24) * 0.18 * (dimSumBounce / 1.6);
      } else {
        lid.position.y = 0.39;
        lid.rotation.z = 0;
      }

      // Visible Poverty: swap nice chair -> Red Plastic Kopitiam Stool for broke/last-place opponents!
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        const isBroke = state.brokeSides.has(side);
        chairs[side].niceChair.visible = !isBroke;
        chairs[side].plasticStool.visible = isBroke;
      }
      if (state.isFreeWalking) {
        ensureFreeroamShellBuilt(sharedChairAssets);
      }
      roofDeckGroup.visible = Boolean(state.isFreeWalking);
      if (bottomChairNice) {
        bottomChairNice.visible = Boolean(state.isFreeWalking);
      }
      if (state.chaosMode) stepBuildGrabbables();
      grabbablesGroup.visible = state.chaosMode;

      // Roaming 5th NPC "Boss Ah Fatt" smooth patrol around the back/sides of the parlor!
      if (bossNpc && tray && teaCup) {
        const patrolAngle = t * 0.24;
        const px = Math.sin(patrolAngle) * 11.4;
        const pz = -10.8 + Math.cos(patrolAngle * 2) * 1.8;
        if (bossSpillTimer > 0) {
          bossSpillTimer = Math.max(0, bossSpillTimer - dtSec);
          const bp = 1 - bossSpillTimer / 1.65;
          const hop = Math.sin(Math.min(1, bp * 2.2) * Math.PI) * 1.1;
          bossNpc.position.set(px, -1.65 + Math.max(0, hop), pz);
          bossNpc.rotation.z = Math.sin(t * 28) * 0.2 * (bossSpillTimer / 1.65);
          const arc = Math.sin(bp * Math.PI);
          tray.position.set(0.65 + arc * 0.85, -0.25 + arc * 2.6, 0.68 + arc * 0.6);
          tray.rotation.set(bp * Math.PI * 3, 0, bp * Math.PI * 2);
          teaCup.position.set(0.65 + arc * 1.1, -0.06 + arc * 3.15, 0.68 + arc * 0.9);
          teaCup.rotation.set(bp * Math.PI * 4, bp * Math.PI * 2, 0);
        } else {
          bossNpc.position.set(px, -1.65 + Math.abs(Math.sin(t * 4.2)) * 0.14, pz);
          bossNpc.rotation.z = 0;
          tray.position.set(0.65, -0.25, 0.68);
          tray.rotation.set(0, 0, 0);
          teaCup.position.set(0.65, -0.06, 0.68);
          teaCup.rotation.set(0, 0, 0);
        }
        bossNpc.rotation.y = Math.atan2(-px, -pz);
      }

      // Animate physical grabbable room props only while VR Chaos mode is active!
      if (state.chaosMode && grabbableProps.length > 0) {
        const nowPerf = performance.now();
        for (let i = 0; i < grabbableProps.length; i += 1) {
          const prop = grabbableProps[i]!;
          if (prop.held) continue;
          if (prop.respawnAt > 0) {
            if (nowPerf >= prop.respawnAt) {
              prop.respawnAt = 0;
              prop.mesh.visible = true;
              prop.mesh.position.copy(prop.homePos);
              prop.mesh.rotation.set(0, prop.homeRotY, 0);
              prop.mesh.scale.setScalar(prop.baseScale * 0.15);
            } else {
              prop.mesh.visible = false;
              continue;
            }
          }
          const isHovered = hoveredPropId === prop.id;
          const targetScale = prop.baseScale * (isHovered ? 1.22 : 1.0);
          const curScale = prop.mesh.scale.x;
          prop.mesh.scale.setScalar(curScale + (targetScale - curScale) * (1 - Math.exp(-16 * dtSec)));
          const hoverY = isHovered ? 0.34 + Math.sin(t * 7 + i) * 0.09 : Math.sin(t * 2 + i) * 0.025;
          prop.mesh.position.set(prop.homePos.x, prop.homePos.y + hoverY, prop.homePos.z);
          prop.mesh.rotation.y = isHovered ? prop.mesh.rotation.y + dtSec * 2.8 : prop.homeRotY;
        }
      }

      // Blackout dims whiteboard lamp slightly too
      if (wbLamp) wbLamp.intensity = state.blackoutActive ? 0.25 : 1.35;

      // Riichi Excalibur golden aura ring!
      if (excaliburTimer > 0) {
        excaliburTimer = Math.max(0, excaliburTimer - dtSec);
        const p = 1 - excaliburTimer / 1.15;
        excaliburRing.scale.setScalar(1 + p * 4.2);
        excaliburMat.opacity = (1 - p) * 0.85;
        if (excaliburTimer === 0) excaliburRing.visible = false;
      }

      // Animate cartoon skydiving bots dropping right past the panoramic windows!
      for (let i = activeSkydivers.length - 1; i >= 0; i -= 1) {
        const d = activeSkydivers[i]!;
        d.age += dtSec;
        const chuteOpen = d.age > 1.15;
        const fallDist = chuteOpen
          ? 0.5 * 14.5 * 1.15 * 1.15 + (d.age - 1.15) * 4.8
          : 0.5 * 14.5 * d.age * d.age;
        const curY = 12.2 - fallDist;
        d.root.position.set(d.startX + d.vx * d.age, curY, d.startZ + d.vz * Math.min(d.age, 1.8));
        d.leftArm.rotation.z = 2.0 + Math.sin(t * 22 + i) * 0.55;
        d.rightArm.rotation.z = -2.0 - Math.sin(t * 22 + i) * 0.55;
        if (chuteOpen) {
          d.chute.visible = true;
          const s = Math.min(1, (d.age - 1.15) * 4.5);
          d.chute.scale.setScalar(s);
          d.root.rotation.y += dtSec * 1.2;
          d.root.rotation.z = Math.sin(t * 5 + i) * 0.22;
        } else {
          d.root.rotation.y += dtSec * d.spinSpeed;
          d.root.rotation.x = Math.sin(d.age * 7) * 0.35;
        }
        if (curY < -10.5 || d.age > 6.5) {
          group.remove(d.root);
          activeSkydivers.splice(i, 1);
        }
      }

      // Animate exploding 3D glass window shards tumbling into the Kowloon skyline!
      for (let i = activeGlassShards.length - 1; i >= 0; i -= 1) {
        const sh = activeGlassShards[i]!;
        sh.age += dtSec;
        sh.vy -= 18.5 * dtSec;
        sh.mesh.position.x += sh.vx * dtSec;
        sh.mesh.position.y += sh.vy * dtSec;
        sh.mesh.position.z += sh.vz * dtSec;
        sh.mesh.rotation.x += sh.rx * dtSec;
        sh.mesh.rotation.y += sh.ry * dtSec;
        sh.mesh.rotation.z += sh.rz * dtSec;
        if (sh.age >= sh.maxAge) {
          group.remove(sh.mesh);
          activeGlassShards.splice(i, 1);
        }
      }
      for (let i = activeWindowHoles.length - 1; i >= 0; i -= 1) {
        const h = activeWindowHoles[i]!;
        h.age += dtSec;
        if (h.age > h.maxAge - 1.2) {
          h.mat.opacity = Math.max(0, (h.maxAge - h.age) / 1.2) * 0.96;
        }
        if (h.age >= h.maxAge) {
          group.remove(h.mesh);
          h.mat.dispose();
          activeWindowHoles.splice(i, 1);
        }
      }

      cyberSkyline.update(t, state.blackoutActive ? 1 : 0);
    },

    dispose() {
      cyberSkyline.dispose();
      for (const tex of disposableTextures) {
        tex.dispose();
      }
      const disposedGeos = new Set<THREE.BufferGeometry>();
      const disposedMats = new Set<THREE.Material>();
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (!disposedGeos.has(child.geometry)) {
            disposedGeos.add(child.geometry);
            child.geometry.dispose();
          }
          const mat = child.material;
          if (Array.isArray(mat)) {
            mat.forEach((m) => {
              if (!disposedMats.has(m)) {
                disposedMats.add(m);
                m.dispose();
              }
            });
          } else if (!disposedMats.has(mat)) {
            disposedMats.add(mat);
            mat.dispose();
          }
        }
      });
    },
  };
}
