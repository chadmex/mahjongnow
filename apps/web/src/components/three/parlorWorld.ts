import * as THREE from 'three';
import type { WhiteboardStroke } from '@mahjongnow/engine';
import { createChaosPropMesh } from './vrChaosScene';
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
  update: (nowMs: number, dtSec: number, state: ParlorWorldState) => void;
  dispose: () => void;
}

function createNeonSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#120b09';
  ctx.fillRect(0, 0, 512, 192);

  // Authentic 1990s Mong Kok / Kowloon vermilion glass neon frame
  ctx.strokeStyle = '#e83929';
  ctx.lineWidth = 7;
  ctx.shadowColor = '#d62c1c';
  ctx.shadowBlur = 20;
  ctx.strokeRect(14, 14, 484, 164);

  // Inner warm tungsten brass hairline
  ctx.strokeStyle = '#f4be5e';
  ctx.lineWidth = 2.5;
  ctx.shadowColor = '#d99a32';
  ctx.shadowBlur = 12;
  ctx.strokeRect(26, 26, 460, 140);

  // Cantonese parlor title
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#fff3d6';
  ctx.shadowColor = '#f4be5e';
  ctx.shadowBlur = 22;
  ctx.font = '900 66px "Noto Serif TC", Georgia, serif';
  ctx.fillText('九龍雀館', 256, 78);

  ctx.fillStyle = '#38d399';
  ctx.shadowColor = '#1aa36f';
  ctx.shadowBlur = 12;
  ctx.font = '700 24px "IBM Plex Mono", monospace';
  ctx.fillText('KOWLOON PARLOR · 24H', 256, 138);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createExitSignTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#072215';
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = '#22ff88';
  ctx.lineWidth = 8;
  ctx.shadowColor = '#00e676';
  ctx.shadowBlur = 18;
  ctx.strokeRect(10, 10, 492, 140);
  ctx.fillStyle = '#6bffad';
  ctx.font = '900 66px "Noto Serif TC", system-ui, sans-serif';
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
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  // Classic retro Hong Kong Cha Chaan Teng / Mahjong Parlor mosaic checker tiles!
  const step = 64;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const even = ((x / step) + (y / step)) % 2 === 0;
      ctx.fillStyle = even ? '#26332c' : '#1b221f';
      ctx.fillRect(x, y, step, step);
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(9, 9);
  tex.needsUpdate = true;
  return tex;
}

function makeChairPair(brokeSignTex: THREE.CanvasTexture): {
  niceChair: THREE.Group;
  plasticStool: THREE.Group;
} {
  const niceChair = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2916, roughness: 0.5 });
  const cushion = new THREE.MeshStandardMaterial({ color: 0x7c1d24, roughness: 0.65 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.28, 2.1), cushion);
  seat.position.y = -1.65;
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.2, 0.24), wood);
  back.position.set(0, -0.55, -0.95);
  niceChair.add(seat, back);
  for (const [lx, lz] of [
    [-0.95, -0.85],
    [0.95, -0.85],
    [-0.95, 0.85],
    [0.95, 0.85],
  ] as [number, number][]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 2.4, 8), wood);
    leg.position.set(lx, -2.85, lz);
    niceChair.add(leg);
  }

  // Iconic Red Plastic Kopitiam Stool + Cardboard "BROKE" Sign for last-place/negative player!
  const plasticStool = new THREE.Group();
  const redPlastic = new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.36 });
  const topDisc = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.88, 0.22, 16), redPlastic);
  topDisc.position.y = -1.75;
  plasticStool.add(topDisc);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.06, 2.35, 8), redPlastic);
    leg.position.set(Math.cos(a) * 0.66, -2.88, Math.sin(a) * 0.66);
    leg.rotation.z = -Math.cos(a) * 0.12;
    leg.rotation.x = Math.sin(a) * 0.12;
    plasticStool.add(leg);
  }
  const brokeSign = new THREE.Mesh(
    new THREE.BoxGeometry(1.55, 0.58, 0.06),
    new THREE.MeshStandardMaterial({ map: brokeSignTex, roughness: 0.7 }),
  );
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
export function createParlorWorld(): ParlorWorld {
  const group = new THREE.Group();
  const clickablesGroup = new THREE.Group();
  const grabbablesGroup = new THREE.Group();
  group.add(clickablesGroup, grabbablesGroup);

  const disposableTextures: THREE.Texture[] = [];

  // 1. Parlor Mosaic Tile Floor & Mahogany Table Pedestal
  const floorTex = createFloorTileTexture();
  disposableTextures.push(floorTex);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(46, 46),
    new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.78, metalness: 0.06 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -4.1;
  floor.receiveShadow = true;
  group.add(floor);

  // Heavy teak table pedestal under the mahjong table so it never floats in mid-air!
  const pedestalMat = new THREE.MeshStandardMaterial({ color: 0x24160e, roughness: 0.6 });
  const pedestal = new THREE.Mesh(new THREE.BoxGeometry(3.4, 3.6, 3.4), pedestalMat);
  pedestal.position.y = -2.32;
  group.add(pedestal);

  // 2. Warm Teahouse Walls + Wainscoting
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x221b18, roughness: 0.88 });
  const wainscotMat = new THREE.MeshStandardMaterial({ color: 0x3a2114, roughness: 0.65 });
  const wallBack = new THREE.Mesh(new THREE.BoxGeometry(44, 17, 0.6), wallMat);
  wallBack.position.set(0, 4.3, -15.5);
  const wallLeft = new THREE.Mesh(new THREE.BoxGeometry(0.6, 17, 36), wallMat);
  wallLeft.position.set(-18.5, 4.3, 1.5);
  const wallRight = new THREE.Mesh(new THREE.BoxGeometry(0.6, 17, 36), wallMat);
  wallRight.position.set(18.5, 4.3, 1.5);
  const wainscotBack = new THREE.Mesh(new THREE.BoxGeometry(43.8, 5.2, 0.75), wainscotMat);
  wainscotBack.position.set(0, -1.5, -15.2);
  group.add(wallBack, wallLeft, wallRight, wainscotBack);

  // 2B. One-Sided South Exit Wall + Parlor Ceiling (invisible from seated camera behind wall, 360° immersive in Freeroam!)
  const southWallMat = new THREE.MeshStandardMaterial({
    color: 0x221b18,
    roughness: 0.88,
    side: THREE.FrontSide,
  });
  const southWainscotMat = new THREE.MeshStandardMaterial({
    color: 0x3a2114,
    roughness: 0.65,
    side: THREE.FrontSide,
  });
  const wallSouth = new THREE.Mesh(new THREE.PlaneGeometry(38, 17), southWallMat);
  wallSouth.position.set(0, 4.3, 18.2);
  wallSouth.rotation.y = Math.PI;
  const wainscotSouth = new THREE.Mesh(new THREE.PlaneGeometry(37.8, 5.2), southWainscotMat);
  wainscotSouth.position.set(0, -1.5, 18.14);
  wainscotSouth.rotation.y = Math.PI;

  const exitTex = createExitSignTexture();
  disposableTextures.push(exitTex);
  const exitSign = new THREE.Mesh(
    new THREE.PlaneGeometry(4.8, 1.5),
    new THREE.MeshStandardMaterial({
      map: exitTex,
      emissive: 0x16a34a,
      emissiveMap: exitTex,
      emissiveIntensity: 0.95,
      side: THREE.FrontSide,
    }),
  );
  exitSign.position.set(0, 7.6, 18.08);
  exitSign.rotation.y = Math.PI;

  const posterTex = createNoFlipPosterTexture();
  disposableTextures.push(posterTex);
  const noFlipPoster = new THREE.Mesh(
    new THREE.PlaneGeometry(5.6, 3.5),
    new THREE.MeshStandardMaterial({
      map: posterTex,
      roughness: 0.55,
      side: THREE.FrontSide,
    }),
  );
  noFlipPoster.position.set(0, 4.1, 18.08);
  noFlipPoster.rotation.y = Math.PI;

  const ceiling = new THREE.Mesh(
    new THREE.PlaneGeometry(38, 35),
    new THREE.MeshStandardMaterial({
      color: 0x1a1310,
      roughness: 0.92,
      side: THREE.FrontSide,
    }),
  );
  ceiling.position.set(0, 11.4, 1.3);
  ceiling.rotation.x = Math.PI / 2;
  group.add(wallSouth, wainscotSouth, exitSign, noFlipPoster, ceiling);

  // 3. Glowing Kowloon Neon Sign ("九龍雀館 · MAHJONG NOW 24H") mounted high above the Whiteboard!
  const neonTex = createNeonSignTexture();
  disposableTextures.push(neonTex);
  const neonMat = new THREE.MeshStandardMaterial({
    map: neonTex,
    emissive: 0xff6b9d,
    emissiveMap: neonTex,
    emissiveIntensity: 1.15,
    roughness: 0.3,
  });
  const neonSign = new THREE.Mesh(new THREE.PlaneGeometry(7.8, 2.15), neonMat);
  neonSign.position.set(0, 8.42, -15.05);
  group.add(neonSign);

  const neonGlowLight = new THREE.PointLight(0xff4f8b, 1.35, 22, 1.6);
  neonGlowLight.position.set(0, 7.6, -12.5);
  group.add(neonGlowLight);

  // 3B. BIG SHARED INTERACTIVE WHITEBOARD ON BACK WALL (Draw live in 3D or pop-out canvas!)
  const wbCanvas = document.createElement('canvas');
  wbCanvas.width = 1024;
  wbCanvas.height = 512;
  const wbCtx = wbCanvas.getContext('2d')!;
  const wbTex = new THREE.CanvasTexture(wbCanvas);
  wbTex.colorSpace = THREE.SRGBColorSpace;
  disposableTextures.push(wbTex);

  const drawSingleStroke = (s: WhiteboardStroke) => {
    if (s.stamp && s.points[0]) {
      const [nx, ny] = s.points[0];
      wbCtx.save();
      wbCtx.font = `900 ${Math.round(44 + s.width * 3)}px "Noto Serif TC", "Apple Color Emoji", sans-serif`;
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
    wbCtx.lineWidth = Math.max(3, s.width * 1.45);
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
      for (let i = 1; i < s.points.length; i += 1) {
        wbCtx.lineTo(s.points[i]![0] * 1024, s.points[i]![1] * 512);
      }
      wbCtx.stroke();
    }
    wbCtx.restore();
  };

  const paintWhiteboard = (
    strokes: readonly WhiteboardStroke[],
    liveStroke?: WhiteboardStroke | null,
  ) => {
    // Authentic dark slate Hong Kong parlor chalkboard (黑板)
    const grad = wbCtx.createLinearGradient(0, 0, 0, 512);
    grad.addColorStop(0, '#18221e');
    grad.addColorStop(1, '#111815');
    wbCtx.fillStyle = grad;
    wbCtx.fillRect(0, 0, 1024, 512);

    // Hairline inlaid brass chalk border
    wbCtx.strokeStyle = 'rgba(212, 166, 83, 0.24)';
    wbCtx.lineWidth = 2;
    wbCtx.strokeRect(18, 18, 988, 476);

    // Subtle chalk ledger header
    wbCtx.fillStyle = 'rgba(243, 234, 216, 0.52)';
    wbCtx.font = '700 20px "Noto Serif TC", Georgia, serif';
    wbCtx.textAlign = 'left';
    wbCtx.textBaseline = 'top';
    wbCtx.fillText('雀館黑板 · PARLOR CHALKBOARD', 34, 28);

    if (strokes.length === 0 && !liveStroke) {
      wbCtx.fillStyle = 'rgba(243, 234, 216, 0.45)';
      wbCtx.font = '700 38px "Cormorant Garamond", Georgia, serif';
      wbCtx.textAlign = 'center';
      wbCtx.textBaseline = 'middle';
      wbCtx.fillText('Click Chalkboard to Write House Notes', 512, 258);
    } else {
      for (const st of strokes) drawSingleStroke(st);
      if (liveStroke) drawSingleStroke(liveStroke);
      wbCtx.fillStyle = 'rgba(212, 166, 83, 0.14)';
      wbCtx.fillRect(764, 452, 224, 34);
      wbCtx.fillStyle = 'rgba(243, 234, 216, 0.78)';
      wbCtx.font = '600 17px "IBM Plex Mono", monospace';
      wbCtx.textAlign = 'right';
      wbCtx.textBaseline = 'middle';
      wbCtx.fillText('WRITE ON CHALKBOARD', 972, 470);
    }
    wbTex.needsUpdate = true;
  };

  const wbGroup = new THREE.Group();
  wbGroup.position.set(0, 4.68, -14.82);

  // Aged teak wood frame instead of corporate aluminum
  const wbFrameMat = new THREE.MeshStandardMaterial({
    color: 0x3f2515,
    roughness: 0.48,
    metalness: 0.15,
  });
  const wbBackFrame = new THREE.Mesh(new THREE.BoxGeometry(10.9, 4.8, 0.24), wbFrameMat);
  wbBackFrame.position.z = -0.06;
  const wbSurfaceMat = new THREE.MeshStandardMaterial({
    map: wbTex,
    roughness: 0.78,
    metalness: 0.02,
    emissive: 0x16201c,
    emissiveMap: wbTex,
    emissiveIntensity: 0.22,
  });
  const whiteboardMesh = new THREE.Mesh(new THREE.PlaneGeometry(10.4, 4.35), wbSurfaceMat);
  whiteboardMesh.position.z = 0.07;
  whiteboardMesh.userData.parlorAction = 'whiteboard';
  wbBackFrame.userData.parlorAction = 'whiteboard';

  // Oiled teak chalk tray + pastel chalk sticks & felt duster
  const wbTray = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.16, 0.45), wbFrameMat);
  wbTray.position.set(0, -2.36, 0.22);
  wbTray.userData.parlorAction = 'whiteboard';
  wbGroup.add(wbBackFrame, whiteboardMesh, wbTray);

  const markerColors = [0xf3ead8, 0xe05344, 0xe5be67, 0x5ca987];
  markerColors.forEach((hex, idx) => {
    const mk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.055, 0.055, 0.72, 8),
      new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85 }),
    );
    mk.rotation.z = Math.PI / 2;
    mk.position.set(-2.2 + idx * 1.05, -2.23, 0.28);
    mk.userData.parlorAction = 'whiteboard';
    wbGroup.add(mk);
  });
  const eraser = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.18, 0.26),
    new THREE.MeshStandardMaterial({ color: 0x4b2e1b, roughness: 0.82 }),
  );
  eraser.position.set(2.4, -2.22, 0.26);
  eraser.userData.parlorAction = 'whiteboard';
  wbGroup.add(eraser);
  clickablesGroup.add(wbGroup);

  // Soft overhead whiteboard lamp so drawings stay super bright & readable
  const wbLamp = new THREE.PointLight(0xfffbeb, 1.4, 16, 1.4);
  wbLamp.position.set(0, 5.9, -12.4);
  group.add(wbLamp);

  // 3C. Two Parlor Side Tables + Physical Draggable & Throwable Room Props!
  const sideTableMat = new THREE.MeshStandardMaterial({ color: 0x4b2b18, roughness: 0.56 });
  for (const sx of [-10.2, 10.2]) {
    const stGroup = new THREE.Group();
    stGroup.position.set(sx, -1.6, -3.8);
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.1, 0.26, 4.4), sideTableMat);
    top.position.y = 1.65;
    stGroup.add(top);
    for (const [lx, lz] of [
      [-1.3, -1.9],
      [1.3, -1.9],
      [-1.3, 1.9],
      [1.3, 1.9],
    ] as [number, number][]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.08, 4.1, 8), sideTableMat);
      leg.position.set(lx, -0.45, lz);
      stGroup.add(leg);
    }
    group.add(stGroup);
  }

  const grabbableProps: GrabbableRoomProp[] = [];
  let grabbablesBuilt = false;
  const propSpecs: ReadonlyArray<{
    id: string;
    kind: VrChaosPropKind;
    label: string;
    emoji: string;
    pos: [number, number, number];
    rotY: number;
    scale: number;
  }> = [
    { id: 'room_slipper', kind: 'slipper', label: 'Blue Slipper', emoji: '🩴', pos: [-6.45, 0.48, 2.75], rotY: 0.5, scale: 0.92 },
    { id: 'room_coffee', kind: 'coffee', label: 'Hot Coffee', emoji: '☕', pos: [6.45, 0.66, 2.55], rotY: -0.4, scale: 0.88 },
    { id: 'room_cash', kind: 'cash', label: 'Cash Stack', emoji: '💵', pos: [-5.3, 0.46, 5.75], rotY: 0.25, scale: 0.9 },
    { id: 'room_gun', kind: 'pop_gun', label: 'Parlor Revolver', emoji: '🔫', pos: [-6.45, 0.56, -2.35], rotY: 0.65, scale: 0.94 },
    { id: 'room_bottle', kind: 'bottle_smash', label: 'Green Beer Bottle', emoji: '🍾', pos: [6.45, 0.72, -2.35], rotY: -0.25, scale: 0.94 },
    { id: 'room_duck', kind: 'duck', label: 'Rubber Duck', emoji: '🦆', pos: [-6.45, 0.55, -4.85], rotY: 0.9, scale: 0.88 },
    { id: 'room_tomato', kind: 'tomato', label: 'Ripe Tomato', emoji: '🍅', pos: [6.45, 0.62, -4.85], rotY: 0, scale: 0.86 },
    { id: 'room_pie', kind: 'pie', label: 'Cream Pie', emoji: '🥧', pos: [-9.8, 0.42, -2.7], rotY: 0.2, scale: 1.02 },
    { id: 'room_chicken', kind: 'chicken', label: 'Rubber Chicken', emoji: '🐔', pos: [-10.4, 0.92, -4.8], rotY: 0.7, scale: 0.92 },
    { id: 'room_boba', kind: 'boba', label: 'Boba Milk Tea', emoji: '🧋', pos: [9.8, 0.72, -2.7], rotY: -0.3, scale: 0.98 },
    { id: 'room_plunger', kind: 'plunger', label: 'Toilet Plunger', emoji: '🪠', pos: [10.45, 0.95, -4.8], rotY: -0.5, scale: 0.95 },
    { id: 'room_firecracker', kind: 'firecracker', label: 'Firecrackers', emoji: '🧨', pos: [-9.6, 0.72, -5.2], rotY: 0.4, scale: 0.92 },
  ];

  // Lazy-build the 12 physical chaos props ONLY when Backroom Chaos mode is actually entered!
  const ensureGrabbablesBuilt = () => {
    if (grabbablesBuilt) return;
    grabbablesBuilt = true;
    for (const spec of propSpecs) {
      const mesh = createChaosPropMesh(spec.kind);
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

  // 4. Two Swaying Red Silk Parlor Lanterns
  const lanterns: THREE.Group[] = [];
  const lanternRedMat = new THREE.MeshStandardMaterial({
    color: 0xd92525,
    emissive: 0x8f140b,
    emissiveIntensity: 0.85,
    roughness: 0.5,
  });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xe6bc63, roughness: 0.25, metalness: 0.85 });
  for (const lx of [-8.8, 8.8]) {
    const lGroup = new THREE.Group();
    lGroup.position.set(lx, 9.6, -10.5);
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.2, 6), brassMat);
    cord.position.y = -1.1;
    const globe = new THREE.Mesh(new THREE.SphereGeometry(0.95, 14, 12), lanternRedMat);
    globe.scale.set(1.05, 0.82, 1.05);
    globe.position.y = -2.5;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.2, 12), brassMat);
    capTop.position.y = -1.78;
    const tassel = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.85, 8), brassMat);
    tassel.position.y = -3.65;
    lGroup.add(cord, globe, capTop, tassel);
    group.add(lGroup);
    lanterns.push(lGroup);
  }

  // 5. Spinning Parlor Ceiling Fan (positioned cleanly above Kowloon Neon Sign on both Desktop & Portrait Mobile!)
  const fanPivot = new THREE.Group();
  fanPivot.position.set(0, 9.65, -7.8);
  const fanHub = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.55, 0.45, 14), brassMat);
  fanPivot.add(fanHub);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x5c361d, roughness: 0.55 });
  for (let i = 0; i < 4; i += 1) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.08, 0.56), bladeMat);
    const a = (i / 4) * Math.PI * 2;
    blade.position.set(Math.cos(a) * 1.95, -0.05, Math.sin(a) * 1.95);
    blade.rotation.y = -a;
    blade.userData.parlorAction = 'fan_crank';
    fanPivot.add(blade);
  }
  fanHub.userData.parlorAction = 'fan_crank';
  clickablesGroup.add(fanPivot);

  // 6. Clickable Wall Light Switch (Right Back Wall -> Triggers Parlor Blackout!)
  const switchGroup = new THREE.Group();
  switchGroup.position.set(9.8, 3.3, -14.95);
  const switchPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 1.45, 0.14),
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

  // 7. Clickable Rail Fidget Toy #1: Golden Beckoning Lucky Cat (招財貓) on front-left table corner!
  const luckyCat = new THREE.Group();
  luckyCat.position.set(-5.88, 0.34, 4.95);
  luckyCat.rotation.y = 0.55;
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xf7c948, roughness: 0.28, metalness: 0.62 });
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
  clickablesGroup.add(luckyCat);

  // 8. Clickable Rail Fidget Toy #2: Bamboo Dim Sum Steamer Basket on front-right corner!
  const dimSum = new THREE.Group();
  dimSum.position.set(5.88, 0.32, 4.95);
  const bambooMat = new THREE.MeshStandardMaterial({ color: 0xd9a86c, roughness: 0.68 });
  const bambooDark = new THREE.MeshStandardMaterial({ color: 0x9c6e38, roughness: 0.72 });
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
  clickablesGroup.add(dimSum);

  // 9. Chairs & Visible Poverty Stools behind Top / Left / Right seats + Table Chip Stacks
  const brokeSignTex = createBrokeSignTexture();
  disposableTextures.push(brokeSignTex);
  const chairs: Record<ChaosSide, { niceChair: THREE.Group; plasticStool: THREE.Group }> = {
    top: makeChairPair(brokeSignTex),
    left: makeChairPair(brokeSignTex),
    right: makeChairPair(brokeSignTex),
  };
  const chairPos: Record<ChaosSide, { x: number; z: number; rotY: number }> = {
    top: { x: 0, z: -8.35, rotY: 0 },
    left: { x: -8.35, z: 0, rotY: Math.PI / 2 },
    right: { x: 8.35, z: 0, rotY: -Math.PI / 2 },
  };
  for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
    const cfg = chairPos[side];
    chairs[side].niceChair.position.set(cfg.x, 0, cfg.z);
    chairs[side].niceChair.rotation.y = cfg.rotY;
    chairs[side].plasticStool.position.set(cfg.x, 0, cfg.z);
    chairs[side].plasticStool.rotation.y = cfg.rotY;
    group.add(chairs[side].niceChair, chairs[side].plasticStool);
  }

  // Viewer's own empty bottom chair — revealed when standing up in 360° Freeroam!
  const bottomChairPair = makeChairPair(brokeSignTex);
  bottomChairPair.niceChair.position.set(0, 0, 8.35);
  bottomChairPair.niceChair.rotation.y = Math.PI;
  bottomChairPair.niceChair.visible = false;
  group.add(bottomChairPair.niceChair);

  // Physical Poker/Mahjong Chip Stacks on the 4 wood rails (shrink visibly when you're losing!)
  const chipStacks: Record<ChaosSide | 'bottom', THREE.Mesh> = {} as Record<ChaosSide | 'bottom', THREE.Mesh>;
  const chipCoords: Record<ChaosSide | 'bottom', [number, number]> = {
    bottom: [-3.95, 5.9],
    top: [3.95, -5.9],
    left: [-5.9, -3.95],
    right: [5.9, 3.95],
  };
  const chipGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.6, 14);
  const chipMat = new THREE.MeshStandardMaterial({ color: 0xe6b84c, roughness: 0.3, metalness: 0.65 });
  for (const side of ['bottom', 'top', 'left', 'right'] as const) {
    const [cx, cz] = chipCoords[side];
    const stack = new THREE.Mesh(chipGeo, chipMat);
    stack.position.set(cx, 0.45, cz);
    group.add(stack);
    chipStacks[side] = stack;
  }

  // 10. Roaming 5th NPC: "Boss Ah Fatt" (Parlor Boss / Loan Shark carrying a Hong Kong Milk-Tea Tray!)
  const bossNpc = new THREE.Group();
  const bossSuit = new THREE.MeshStandardMaterial({ color: 0x3b1f2b, roughness: 0.55 });
  const bossSkin = new THREE.MeshStandardMaterial({ color: 0xf4c496, roughness: 0.5 });
  const bossTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.74, 1.95, 12), bossSuit);
  bossTorso.position.y = -0.8;
  const bossHead = new THREE.Mesh(new THREE.SphereGeometry(0.56, 12, 10), bossSkin);
  bossHead.position.y = 0.68;
  const bossShades = new THREE.Mesh(
    new THREE.BoxGeometry(0.86, 0.2, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.2, metalness: 0.6 }),
  );
  bossShades.position.set(0, 0.72, 0.52);
  const bossHat = new THREE.Mesh(
    new THREE.CylinderGeometry(0.64, 0.72, 0.28, 14),
    new THREE.MeshStandardMaterial({ color: 0xd9a02b, roughness: 0.35, metalness: 0.5 }),
  );
  bossHat.position.y = 1.24;
  // Milk tea tray!
  const tray = new THREE.Mesh(
    new THREE.CylinderGeometry(0.58, 0.52, 0.08, 14),
    new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.25, metalness: 0.85 }),
  );
  tray.position.set(0.65, -0.25, 0.68);
  const teaCup = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.11, 0.28, 10),
    new THREE.MeshStandardMaterial({ color: 0xc27b48, roughness: 0.35 }),
  );
  teaCup.position.set(0.65, -0.06, 0.68);
  bossNpc.add(bossTorso, bossHead, bossShades, bossHat, tray, teaCup);
  bossNpc.position.set(-10.5, -1.65, -10.5);
  bossNpc.traverse((obj) => {
    obj.userData.parlorAction = 'boss_npc';
  });
  clickablesGroup.add(bossNpc);

  // 11. Police Raid Siren Lights & Blackout Flashlight — attached lazily ONLY while active so normal shaders compile with 4 fewer lights!
  let policeRedLight: THREE.PointLight | null = null;
  let policeBlueLight: THREE.PointLight | null = null;
  let flashlight: THREE.SpotLight | null = null;
  let flashlightTarget: THREE.Object3D | null = null;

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
      wbSurfaceMat.emissiveIntensity = hovered ? 0.38 : 0.26;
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

    update(nowMs, dtSec, state) {
      const t = nowMs * 0.001;

      // Sway lanterns gently
      lanterns.forEach((l, idx) => {
        l.rotation.z = Math.sin(t * 1.2 + idx * 1.7) * (state.fanCranked ? 0.14 : 0.045);
      });

      // Spin ceiling fan (fast turbo spin when cranked!)
      fanPivot.rotation.y += dtSec * (state.fanCranked ? 14.5 : 2.8);

      // Flicker Kowloon neon slightly for lived-in HK parlor charm (dims during Blackout)
      const neonBase = state.blackoutActive ? 0.12 : 1.05 + Math.sin(t * 7.3) * 0.06;
      neonMat.emissiveIntensity = neonBase;
      neonGlowLight.intensity = state.blackoutActive ? 0.15 : 1.25;
      switchToggle.rotation.x = state.blackoutActive ? 0.55 : -0.45;

      // Beckoning Lucky Cat paw wave!
      if (luckyCatExcited > 0) {
        luckyCatExcited = Math.max(0, luckyCatExcited - dtSec);
      }
      const catFreq = luckyCatExcited > 0 ? 18 : 3.6;
      catPaw.rotation.x = -0.35 + Math.sin(t * catFreq) * (luckyCatExcited > 0 ? 0.65 : 0.35);
      luckyCat.position.y = 0.34 + (luckyCatExcited > 0 ? Math.abs(Math.sin(t * 12)) * 0.18 : 0);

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
      bottomChairPair.niceChair.visible = Boolean(state.isFreeWalking);
      if (state.chaosMode) ensureGrabbablesBuilt();
      grabbablesGroup.visible = state.chaosMode;

      // Scale table chip stacks dynamically by score ratio
      for (const side of ['bottom', 'top', 'left', 'right'] as const) {
        const lvl = Math.max(0.14, Math.min(1.8, state.chipLevels[side] ?? 0.8));
        chipStacks[side].scale.y = lvl;
        chipStacks[side].position.y = 0.27 + lvl * 0.3;
      }

      // Roaming 5th NPC "Boss Ah Fatt" smooth patrol around the back/sides of the parlor!
      const patrolAngle = t * 0.24;
      const px = Math.sin(patrolAngle) * 11.4;
      const pz = -10.8 + Math.cos(patrolAngle * 2) * 1.8;
      if (bossSpillTimer > 0) {
        bossSpillTimer = Math.max(0, bossSpillTimer - dtSec);
        const bp = 1 - bossSpillTimer / 1.65;
        const hop = Math.sin(Math.min(1, bp * 2.2) * Math.PI) * 1.1;
        bossNpc.position.set(px, -1.65 + Math.max(0, hop), pz);
        bossNpc.rotation.z = Math.sin(t * 28) * 0.2 * (bossSpillTimer / 1.65);
        // Milk-tea tray & cup go flying into the air before landing back in his hand!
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

      // Animate physical grabbable room props (subtle hover levitation & bouncy respawn!)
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
        prop.mesh.scale.setScalar(curScale + (targetScale - curScale) * Math.min(1, dtSec * 12));
        const hoverY = isHovered ? 0.34 + Math.sin(t * 7 + i) * 0.09 : Math.sin(t * 2 + i) * 0.025;
        prop.mesh.position.set(prop.homePos.x, prop.homePos.y + hoverY, prop.homePos.z);
        prop.mesh.rotation.y = isHovered ? prop.mesh.rotation.y + dtSec * 2.8 : prop.homeRotY;
      }

      // Blackout dims whiteboard lamp slightly too
      wbLamp.intensity = state.blackoutActive ? 0.25 : 1.45;

      // Police Raid strobes (lazy-attached so normal play avoids 2 extra PointLight shader loops!)
      if (state.policeRaidActive) {
        if (!policeRedLight) {
          policeRedLight = new THREE.PointLight(0xff1e2d, 0, 26, 1.4);
          policeRedLight.position.set(-6.5, 6.5, -6.5);
          policeBlueLight = new THREE.PointLight(0x1e6bff, 0, 26, 1.4);
          policeBlueLight.position.set(6.5, 6.5, -6.5);
          group.add(policeRedLight, policeBlueLight);
        }
        const flash = Math.sin(t * 18) > 0;
        policeRedLight.intensity = flash ? 6.5 : 0.4;
        if (policeBlueLight) policeBlueLight.intensity = flash ? 0.4 : 6.5;
      } else if (policeRedLight) {
        group.remove(policeRedLight);
        if (policeBlueLight) group.remove(policeBlueLight);
        policeRedLight = null;
        policeBlueLight = null;
      }

      // Blackout cursor-tracking Flashlight (lazy-attached ONLY during blackout!)
      if (state.blackoutActive) {
        if (!flashlight) {
          flashlight = new THREE.SpotLight(0xfff4d6, 5.5, 28, Math.PI / 6, 0.5, 1.2);
          flashlight.position.set(0, 9.5, 7.5);
          flashlightTarget = new THREE.Object3D();
          flashlight.target = flashlightTarget;
          group.add(flashlight, flashlightTarget);
        }
        flashlight.intensity = 5.5;
        flashlightTarget?.position.set(state.pointerNdcX * 6.5, 0.2, -state.pointerNdcY * 5.2);
      } else if (flashlight) {
        group.remove(flashlight);
        if (flashlightTarget) group.remove(flashlightTarget);
        flashlight = null;
        flashlightTarget = null;
      }

      // Riichi Excalibur golden aura ring!
      if (excaliburTimer > 0) {
        excaliburTimer = Math.max(0, excaliburTimer - dtSec);
        const p = 1 - excaliburTimer / 1.15;
        excaliburRing.scale.setScalar(1 + p * 4.2);
        excaliburMat.opacity = (1 - p) * 0.85;
        if (excaliburTimer === 0) excaliburRing.visible = false;
      }
    },

    dispose() {
      for (const tex of disposableTextures) {
        tex.dispose();
      }
      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          child.geometry.dispose();
          const mat = child.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      });
    },
  };
}
