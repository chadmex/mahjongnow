import * as THREE from 'three';
import type { TileKind } from '@mahjongnow/engine';
import { getTileFaceTexture } from './tileTextures';

export type ChaosSide = 'top' | 'left' | 'right';
export type VrChaosPropKind = 'tile_bonk' | 'slipper' | 'pie' | 'tomato' | 'coffee' | 'duck' | 'boba';
export type VrHitStyle = 'slap' | VrChaosPropKind;

export interface VrAvatarRig {
  side: ChaosSide;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headPivot: THREE.Group;
  hatGroup: THREE.Group;
  propeller: THREE.Object3D | null;
  skinMat: THREE.MeshStandardMaterial;
  baseSkinColor: THREE.Color;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
  leftPupil: THREE.Mesh;
  rightPupil: THREE.Mesh;
  baseDerp: number;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  normalMouth: THREE.Mesh;
  shockMouth: THREE.Mesh;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  starsGroup: THREE.Group;
  pieSplat: THREE.Group;
  tomatoSplat: THREE.Group;
  coffeeSplat: THREE.Group;
  bobaSplat: THREE.Group;
  slapMark: THREE.Mesh;
  hitTime: number;
  hitDir: number;
  jumpTime: number;
  pieSplatTime: number;
  tomatoSplatTime: number;
  coffeeSplatTime: number;
  bobaSplatTime: number;
  slapMarkTime: number;
  rageLevel: number;
  rageTimer: number;
  steamCooldown: number;
  phaseOffset: number;
  basePos: THREE.Vector3;
  baseRotY: number;
}

export interface ChaosProjectile {
  mesh: THREE.Object3D;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetSide: ChaosSide | 'bottom' | null;
  kind: 'slap' | VrChaosPropKind;
  startTime: number;
  duration: number;
  arcHeight: number;
  impactFired: boolean;
  onImpact?: () => void;
}

interface ChaosParticle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  gravity: number;
  spin: THREE.Vector3;
  age: number;
  life: number;
  baseScale: number;
  grow?: boolean;
}

export interface VrChaosSystem {
  group: THREE.Group;
  avatars: Record<ChaosSide, VrAvatarRig>;
  povHandsGroup: THREE.Group;
  projectilesGroup: THREE.Group;
  projectiles: ChaosProjectile[];
  cameraShakeTime: number;
  cameraShakePower: number;
  triggerHit: (side: ChaosSide, dir?: number, style?: VrHitStyle) => void;
  triggerTableSlam: () => void;
  launchSlap: (
    fromSide: ChaosSide | 'bottom',
    targetSide: ChaosSide | 'bottom',
    onImpact?: () => void,
  ) => void;
  launchProp: (
    kind: VrChaosPropKind,
    fromSide: ChaosSide | 'bottom',
    targetSide: ChaosSide | 'bottom',
    tileKind?: TileKind | null,
    onImpact?: () => void,
  ) => void;
  update: (
    nowMs: number,
    dtSec: number,
    activeSide: ChaosSide | 'bottom' | null,
    speakingSides?: ReadonlySet<ChaosSide>,
  ) => {
    shakeX: number;
    shakeY: number;
  };
  dispose: () => void;
}

const ANGRY_RED = new THREE.Color(0xff5c4a);

function tagSide(obj: THREE.Object3D, side: ChaosSide) {
  obj.traverse((child) => {
    child.userData.chaosSide = side;
  });
}

function makeVrMitten(color = 0xfff8ee): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.42, metalness: 0.04 });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.6 });

  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), mat);
  palm.scale.set(1.0, 0.72, 1.15);
  g.add(palm);

  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 10), mat);
  thumb.position.set(0.31, 0.04, 0.08);
  thumb.scale.set(1.2, 0.8, 0.8);
  g.add(thumb);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.18, 12), cuffMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, 0, -0.38);
  g.add(cuff);

  return g;
}

function makeGiantSlapHand(): THREE.Group {
  const g = new THREE.Group();
  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.34,
    metalness: 0.04,
  });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xe03a2a, roughness: 0.45 });

  const palm = new THREE.Mesh(new THREE.BoxGeometry(1.3, 1.18, 0.38), gloveMat);
  g.add(palm);

  for (let i = 0; i < 4; i += 1) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.58, 6, 10), gloveMat);
    finger.position.set(-0.44 + i * 0.29, 0.86 + (i === 1 || i === 2 ? 0.09 : 0), 0);
    g.add(finger);
  }

  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.46, 6, 10), gloveMat);
  thumb.position.set(-0.82, 0.06, 0.05);
  thumb.rotation.z = 0.75;
  g.add(thumb);

  const cuff = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.26, 0.42), stripeMat);
  cuff.position.set(0, -0.66, 0);
  g.add(cuff);

  g.scale.setScalar(1.15);
  return g;
}

/** Classic Asian Mom Flying Rubber Slipper (拖鞋 / Chancla) — boomerang spin! */
function makeSlipper(): THREE.Group {
  const g = new THREE.Group();
  const soleBlue = new THREE.MeshStandardMaterial({ color: 0x1d7dfa, roughness: 0.52 });
  const soleWhite = new THREE.MeshStandardMaterial({ color: 0xf9fafb, roughness: 0.48 });
  const strapMat = new THREE.MeshStandardMaterial({ color: 0x1557c0, roughness: 0.42 });

  const bottomSole = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.11, 1.48), soleBlue);
  bottomSole.position.y = -0.05;
  const topFootbed = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.09, 1.44), soleWhite);
  topFootbed.position.y = 0.04;

  const toeCap = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.19, 14), soleWhite);
  toeCap.position.set(0, -0.01, 0.68);
  const heelCap = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.29, 0.19, 14), soleBlue);
  heelCap.position.set(0, -0.01, -0.68);

  // V-shaped rubber thong strap
  const strapL = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.54, 6, 8), strapMat);
  strapL.position.set(-0.15, 0.22, 0.2);
  strapL.rotation.set(0.7, 0.22, -0.35);

  const strapR = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.54, 6, 8), strapMat);
  strapR.position.set(0.15, 0.22, 0.2);
  strapR.rotation.set(0.7, -0.22, 0.35);

  const toePost = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.22, 8), strapMat);
  toePost.position.set(0, 0.16, 0.42);

  g.add(bottomSole, topFootbed, toeCap, heelCap, strapL, strapR, toePost);
  g.scale.setScalar(1.12);
  return g;
}

/** Slapstick Whipped-Cream Pie Tin with Maraschino Cherry on top! */
function makeCreamPie(): THREE.Group {
  const g = new THREE.Group();
  const tinMat = new THREE.MeshStandardMaterial({
    color: 0xd8dee6,
    roughness: 0.24,
    metalness: 0.85,
  });
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.48 });
  const cherryMat = new THREE.MeshStandardMaterial({ color: 0xe61c2c, roughness: 0.18 });

  const tin = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.54, 0.22, 18), tinMat);
  tin.position.y = -0.08;
  g.add(tin);

  const creamBase = new THREE.Mesh(
    new THREE.SphereGeometry(0.68, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    creamMat,
  );
  creamBase.scale.set(1, 0.72, 1);
  creamBase.position.y = 0.02;
  g.add(creamBase);

  // Fluffy whipped-cream dollops around the edge
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const puff = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), creamMat);
    puff.position.set(Math.cos(a) * 0.44, 0.14, Math.sin(a) * 0.44);
    g.add(puff);
  }

  const swirl = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.34, 12), creamMat);
  swirl.position.y = 0.54;
  g.add(swirl);

  const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), cherryMat);
  cherry.position.y = 0.72;
  g.add(cherry);

  g.scale.setScalar(1.06);
  return g;
}

/** Plump Juicy Glossy Red Tomato! */
function makeTomato(): THREE.Group {
  const g = new THREE.Group();
  const redMat = new THREE.MeshStandardMaterial({ color: 0xef2323, roughness: 0.22 });
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x22a648, roughness: 0.5 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.52, 16, 14), redMat);
  body.scale.set(1.12, 0.9, 1.12);
  g.add(body);

  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.32, 6), leafMat);
    leaf.position.set(Math.cos(a) * 0.16, 0.44, Math.sin(a) * 0.16);
    leaf.rotation.z = -Math.cos(a) * 1.15;
    leaf.rotation.x = Math.sin(a) * 1.15;
    g.add(leaf);
  }

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.24, 8), leafMat);
  stem.position.y = 0.56;
  stem.rotation.z = 0.22;
  g.add(stem);

  g.scale.setScalar(1.06);
  return g;
}

function makeRubberDuck(): THREE.Group {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffd829, roughness: 0.28 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xf46b1a, roughness: 0.35 });
  const black = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.2 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.48, 14, 12), yellow);
  body.scale.set(1.0, 0.78, 1.25);
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), yellow);
  head.position.set(0, 0.41, 0.32);
  g.add(head);

  const bill = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 10), orange);
  bill.rotation.x = Math.PI / 2;
  bill.position.set(0, 0.37, 0.66);
  g.add(bill);

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), black);
  eyeL.position.set(-0.16, 0.5, 0.56);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.16;
  g.add(eyeL, eyeR);

  g.scale.setScalar(1.12);
  return g;
}

function makeBobaCup(): THREE.Group {
  const g = new THREE.Group();
  const teaMat = new THREE.MeshStandardMaterial({ color: 0xdfa974, roughness: 0.28 });
  const pearlMat = new THREE.MeshStandardMaterial({ color: 0x1e130e, roughness: 0.22 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0xfff8f0, roughness: 0.22 });
  const strawMat = new THREE.MeshStandardMaterial({ color: 0xff4081, roughness: 0.28 });

  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.28, 0.88, 14), teaMat);
  g.add(cup);

  const pearls = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.27, 0.24, 14), pearlMat);
  pearls.position.y = -0.32;
  g.add(pearls);

  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(0.36, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    lidMat,
  );
  lid.position.y = 0.43;
  g.add(lid);

  const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.72, 10), strawMat);
  straw.position.set(0.07, 0.72, 0);
  straw.rotation.z = -0.18;
  g.add(straw);

  g.scale.setScalar(1.12);
  return g;
}

/** Hot Takeaway Kopi / Coffee Cup for splashing opponents! */
function makeCoffeeCup(): THREE.Group {
  const g = new THREE.Group();
  const cupMat = new THREE.MeshStandardMaterial({ color: 0xf4eee6, roughness: 0.55 });
  const sleeveMat = new THREE.MeshStandardMaterial({ color: 0xa46b3e, roughness: 0.72 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0x241d19, roughness: 0.32 });
  const coffeeMat = new THREE.MeshStandardMaterial({ color: 0x3b1d0d, roughness: 0.16 });

  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.27, 0.92, 14), cupMat);
  g.add(cup);

  const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.31, 0.36, 14), sleeveMat);
  sleeve.position.y = 0.04;
  g.add(sleeve);

  const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.12, 14), lidMat);
  lid.position.y = 0.49;
  g.add(lid);

  // Splashing hot coffee wave bursting out the top!
  const splash = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), coffeeMat);
  splash.position.set(0.08, 0.64, 0.05);
  splash.scale.set(1.1, 0.8, 1.1);
  g.add(splash);

  g.scale.setScalar(1.12);
  return g;
}

function makeFlyingTileProp(tileKind?: TileKind | null): THREE.Group {
  const g = new THREE.Group();
  const ivory = new THREE.MeshStandardMaterial({ color: 0xfbf5e8, roughness: 0.36 });
  const back = new THREE.MeshStandardMaterial({ color: 0x1b6d52, roughness: 0.32 });

  const frontBox = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.26, 1.06), ivory);
  frontBox.position.y = 0.09;
  const backBox = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.22, 1.06), back);
  backBox.position.y = -0.14;
  g.add(frontBox, backBox);

  const faceKind: TileKind = tileKind ?? 'C';
  const faceTex = getTileFaceTexture(faceKind, true, 4);
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.7,
    metalness: 0,
  });
  const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.98), faceMat);
  facePlane.rotation.x = -Math.PI / 2;
  facePlane.position.y = 0.225;
  g.add(facePlane);

  return g;
}

/** Builds persistent 3D cartoon splats attached directly to an avatar's face! */
function makeFacePieSplat(): THREE.Group {
  const g = new THREE.Group();
  const creamMat = new THREE.MeshStandardMaterial({ color: 0xfffef9, roughness: 0.44 });
  const cherryMat = new THREE.MeshStandardMaterial({ color: 0xe61c2c, roughness: 0.18 });

  const blobs: [number, number, number, number][] = [
    [0, 0.78, 1.02, 0.44],
    [-0.42, 0.94, 0.92, 0.28],
    [0.44, 0.9, 0.92, 0.26],
    [-0.28, 0.46, 0.96, 0.24],
    [0.32, 0.48, 0.96, 0.22],
    [0.05, 1.15, 0.9, 0.22],
    [-0.14, 0.22, 0.98, 0.14], // dripping dollop
  ];
  for (const [x, y, z, r] of blobs) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), creamMat);
    m.scale.set(1.1, 1.0, 0.45);
    m.position.set(x, y, z);
    g.add(m);
  }

  const cherry = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), cherryMat);
  cherry.position.set(0.18, 0.86, 1.18);
  g.add(cherry);

  g.visible = false;
  return g;
}

function makeFaceTomatoSplat(): THREE.Group {
  const g = new THREE.Group();
  const juiceMat = new THREE.MeshStandardMaterial({ color: 0xd91818, roughness: 0.24 });
  const seedMat = new THREE.MeshStandardMaterial({ color: 0xffe066, roughness: 0.4 });

  const spots: [number, number, number, number][] = [
    [0.04, 0.82, 1.01, 0.4],
    [-0.36, 1.02, 0.92, 0.2],
    [0.42, 0.72, 0.92, 0.22],
    [-0.24, 0.46, 0.96, 0.18],
    [0.14, 0.34, 0.98, 0.12],
  ];
  for (const [x, y, z, r] of spots) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), juiceMat);
    m.scale.set(1.15, 1.05, 0.26);
    m.position.set(x, y, z);
    g.add(m);
  }
  const seeds: [number, number, number][] = [
    [-0.12, 0.88, 1.1],
    [0.2, 0.74, 1.1],
    [0.02, 0.62, 1.1],
  ];
  for (const [x, y, z] of seeds) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.045, 6, 6), seedMat);
    s.position.set(x, y, z);
    g.add(s);
  }
  g.visible = false;
  return g;
}

function makeFaceCoffeeSplat(): THREE.Group {
  const g = new THREE.Group();
  const espressoMat = new THREE.MeshStandardMaterial({ color: 0x3b1d0c, roughness: 0.18 });
  const foamMat = new THREE.MeshStandardMaterial({ color: 0xe6c8a3, roughness: 0.4 });

  const blobs: [number, number, number, number][] = [
    [0.02, 0.8, 1.01, 0.44],
    [-0.38, 0.96, 0.92, 0.24],
    [0.42, 0.76, 0.92, 0.24],
    [-0.18, 0.42, 0.97, 0.2],
    [0.2, 0.34, 0.98, 0.15],
  ];
  for (const [x, y, z, r] of blobs) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), espressoMat);
    m.scale.set(1.18, 1.02, 0.24);
    m.position.set(x, y, z);
    g.add(m);
  }
  const foamSpots: [number, number, number][] = [
    [-0.14, 0.9, 1.09],
    [0.18, 0.78, 1.09],
    [0.0, 0.62, 1.09],
  ];
  for (const [x, y, z] of foamSpots) {
    const f = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 8), foamMat);
    f.position.set(x, y, z);
    g.add(f);
  }
  g.visible = false;
  return g;
}

function makeFaceBobaSplat(): THREE.Group {
  const g = new THREE.Group();
  const teaMat = new THREE.MeshStandardMaterial({ color: 0xd4965a, roughness: 0.3 });
  const pearlMat = new THREE.MeshStandardMaterial({ color: 0x1b100b, roughness: 0.18 });

  const splash1 = new THREE.Mesh(new THREE.SphereGeometry(0.38, 10, 8), teaMat);
  splash1.scale.set(1.2, 0.95, 0.22);
  splash1.position.set(-0.08, 0.78, 1.01);
  g.add(splash1);

  const pearlCoords: [number, number, number][] = [
    [-0.28, 0.96, 1.04],
    [0.26, 0.86, 1.05],
    [-0.08, 0.56, 1.06],
    [0.14, 1.1, 1.0],
    [-0.36, 0.62, 1.0],
  ];
  for (const [x, y, z] of pearlCoords) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), pearlMat);
    p.position.set(x, y, z);
    g.add(p);
  }
  g.visible = false;
  return g;
}

function buildAvatar(side: ChaosSide): VrAvatarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  // Positioned right behind the mahogany rail leaning eagerly over the table
  // so ALL THREE goofy avatars stay big & unmistakable even on narrow mobile screens!
  const configs: Record<
    ChaosSide,
    {
      pos: THREE.Vector3;
      rotY: number;
      skin: number;
      shirt: number;
      style: 'shades-boss' | 'batam-uncle' | 'chaos-gremlin';
      phase: number;
    }
  > = {
    top: {
      pos: new THREE.Vector3(0, 0.22, -6.1),
      rotY: 0,
      skin: 0xffcfa8,
      shirt: 0xe04538,
      style: 'shades-boss',
      phase: 0.2,
    },
    left: {
      pos: new THREE.Vector3(-6.05, 0.22, -0.35),
      rotY: Math.PI / 2 - 0.14,
      skin: 0xf0ba8d,
      shirt: 0x1a996e,
      style: 'batam-uncle',
      phase: 2.1,
    },
    right: {
      pos: new THREE.Vector3(6.05, 0.22, -0.35),
      rotY: -Math.PI / 2 + 0.14,
      skin: 0xffe0c4,
      shirt: 0x7a4be0,
      style: 'chaos-gremlin',
      phase: 4.3,
    },
  };

  const cfg = configs[side];
  root.position.copy(cfg.pos);
  root.rotation.y = cfg.rotY;
  root.scale.setScalar(1.12);

  const baseSkinColor = new THREE.Color(cfg.skin);
  const skinMat = new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.52 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: cfg.shirt, roughness: 0.62 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.14 });
  const browMat = new THREE.MeshStandardMaterial({ color: 0x1f1713, roughness: 0.65 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x3b1212, roughness: 0.6 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.84, 0.74, 8, 16), shirtMat);
  torso.position.y = 0.72;
  torso.scale.set(1.2, 1.0, 0.8);
  torso.castShadow = true;
  bodyGroup.add(torso);

  if (cfg.style === 'batam-uncle') {
    const chain = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.08, 8, 20, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xf6c930, roughness: 0.2, metalness: 0.88 }),
    );
    chain.position.set(0, 1.32, 0.56);
    chain.rotation.x = 0.55;
    chain.rotation.z = Math.PI;
    bodyGroup.add(chain);
  }

  // Oversized Springy Bobble-Head Pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.7, 0);
  bodyGroup.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 18), skinMat);
  head.position.y = 0.82;
  head.scale.set(1.06, 1.02, 0.98);
  head.castShadow = true;
  headPivot.add(head);

  // Invisible generous hit-sphere so tapping an avatar on mobile touchscreens ALWAYS registers effortlessly!
  const hitSphere = new THREE.Mesh(
    new THREE.SphereGeometry(1.85, 10, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitSphere.position.set(0, 1.15, 0.2);
  headPivot.add(hitSphere);

  const earL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), skinMat);
  earL.position.set(-1.02, 0.78, -0.02);
  const earR = earL.clone();
  earR.position.x = 1.02;
  headPivot.add(earL, earR);

  // Giant Bulging Googly Eyes (with tracked pupils!)
  const makeEye = (x: number, pupilOffsetX: number) => {
    const eg = new THREE.Group();
    eg.position.set(x, 0.96, 0.86);
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 12), whiteMat);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), pupilMat);
    pupil.position.set(pupilOffsetX, 0, 0.2);
    eg.add(sclera, pupil);
    return { eg, pupil };
  };
  const baseDerp = cfg.style === 'chaos-gremlin' ? 0.06 : 0;
  const leftEyeBuild = makeEye(-0.36, baseDerp);
  const rightEyeBuild = makeEye(0.36, -baseDerp);
  headPivot.add(leftEyeBuild.eg, rightEyeBuild.eg);

  const browGeo = new THREE.BoxGeometry(0.44, 0.11, 0.1);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.position.set(-0.36, 1.32, 0.9);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.position.set(0.36, 1.32, 0.9);
  headPivot.add(leftBrow, rightBrow);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 10), skinMat);
  nose.position.set(0, 0.72, 1.0);
  headPivot.add(nose);

  const normalMouth = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.11, 0.08), mouthMat);
  normalMouth.position.set(0, 0.38, 0.92);
  const shockMouth = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.07, 8, 16), mouthMat);
  shockMouth.position.set(0, 0.38, 0.95);
  shockMouth.visible = false;
  headPivot.add(normalMouth, shockMouth);

  if (cfg.style === 'batam-uncle') {
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.15, 0.13), browMat);
    stache.position.set(0, 0.56, 0.98);
    headPivot.add(stache);
  }

  // Persistent 3D Slapstick Face Splats & Slap Cheek Mark!
  const pieSplat = makeFacePieSplat();
  const tomatoSplat = makeFaceTomatoSplat();
  const coffeeSplat = makeFaceCoffeeSplat();
  const bobaSplat = makeFaceBobaSplat();
  const slapMark = new THREE.Mesh(
    new THREE.SphereGeometry(0.24, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xe62929, roughness: 0.45 }),
  );
  slapMark.scale.set(1.2, 0.85, 0.2);
  slapMark.position.set(0.52, 0.62, 0.84);
  slapMark.visible = false;
  headPivot.add(pieSplat, tomatoSplat, coffeeSplat, bobaSplat, slapMark);

  // Removable Hat / Accessory Group (launches spinning when bonked or slapped!)
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.64, 0);
  headPivot.add(hatGroup);
  let propeller: THREE.Object3D | null = null;

  if (cfg.style === 'shades-boss') {
    const shadesMat = new THREE.MeshStandardMaterial({
      color: 0x111114,
      roughness: 0.16,
      metalness: 0.45,
    });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.26, 0.15), shadesMat);
    frame.position.set(0, -0.68, 1.02);
    hatGroup.add(frame);

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.52 }),
    );
    cap.position.y = -0.7;
    hatGroup.add(cap);

    const propPivot = new THREE.Group();
    propPivot.position.set(0, 0.36, 0);
    const blade1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.05, 0.15),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.32 }),
    );
    const blade2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.15, 0.05, 0.96),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.32 }),
    );
    propPivot.add(blade1, blade2);
    hatGroup.add(propPivot);
    propeller = propPivot;
  } else if (cfg.style === 'batam-uncle') {
    const hatMat = new THREE.MeshStandardMaterial({ color: 0xf7be2a, roughness: 0.55 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.54, 0.15, 18), hatMat);
    brim.position.y = -0.02;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 1.02, 0.68, 16), hatMat);
    crown.position.y = 0.34;
    hatGroup.add(brim, crown);
  } else {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.96, 1.65, 16),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.48 }),
    );
    cone.position.y = 0.66;
    const pom = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.38 }),
    );
    pom.position.y = 1.52;
    hatGroup.add(cone, pom);
  }

  // Orbiting Golden Cartoon Dizzy Stars Halo
  const starsGroup = new THREE.Group();
  starsGroup.position.set(0, 2.15, 0);
  starsGroup.visible = false;
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffdf36,
    emissive: 0xaa7600,
    emissiveIntensity: 0.6,
    roughness: 0.22,
  });
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.21, 0), starMat);
    star.position.set(Math.cos(angle) * 1.25, 0, Math.sin(angle) * 1.25);
    starsGroup.add(star);
  }
  headPivot.add(starsGroup);

  const leftHand = makeVrMitten();
  leftHand.position.set(-1.38, 1.32, 0.96);
  const rightHand = makeVrMitten();
  rightHand.position.set(1.38, 1.32, 0.96);
  bodyGroup.add(leftHand, rightHand);

  tagSide(root, side);

  return {
    side,
    root,
    bodyGroup,
    headPivot,
    hatGroup,
    propeller,
    skinMat,
    baseSkinColor,
    leftEye: leftEyeBuild.eg,
    rightEye: rightEyeBuild.eg,
    leftPupil: leftEyeBuild.pupil,
    rightPupil: rightEyeBuild.pupil,
    baseDerp,
    leftBrow,
    rightBrow,
    normalMouth,
    shockMouth,
    leftHand,
    rightHand,
    starsGroup,
    pieSplat,
    tomatoSplat,
    coffeeSplat,
    bobaSplat,
    slapMark,
    hitTime: 0,
    hitDir: 1,
    jumpTime: 0,
    pieSplatTime: 0,
    tomatoSplatTime: 0,
    coffeeSplatTime: 0,
    bobaSplatTime: 0,
    slapMarkTime: 0,
    rageLevel: 0,
    rageTimer: 0,
    steamCooldown: 0,
    phaseOffset: cfg.phase,
    basePos: cfg.pos.clone(),
    baseRotY: cfg.rotY,
  };
}

function getSideOriginPos(side: ChaosSide | 'bottom'): THREE.Vector3 {
  if (side === 'bottom') return new THREE.Vector3(1.8, 2.5, 5.4);
  if (side === 'top') return new THREE.Vector3(0, 2.5, -5.2);
  if (side === 'left') return new THREE.Vector3(-5.2, 2.5, -0.35);
  return new THREE.Vector3(5.2, 2.5, -0.35);
}

function getTargetFacePos(side: ChaosSide | 'bottom'): THREE.Vector3 {
  if (side === 'bottom') return new THREE.Vector3(0, 4.4, 9.8);
  if (side === 'top') return new THREE.Vector3(0, 2.75, -5.4);
  if (side === 'left') return new THREE.Vector3(-5.4, 2.75, -0.35);
  return new THREE.Vector3(5.4, 2.75, -0.35);
}

export function createVrChaosSystem(): VrChaosSystem {
  const group = new THREE.Group();
  const avatars: Record<ChaosSide, VrAvatarRig> = {
    top: buildAvatar('top'),
    left: buildAvatar('left'),
    right: buildAvatar('right'),
  };
  group.add(avatars.top.root, avatars.left.root, avatars.right.root);

  // PokerStars-VR style floating POV Player Mittens resting near bottom corners of the table!
  const povHandsGroup = new THREE.Group();
  const povLeft = makeVrMitten(0xfff5e4);
  povLeft.position.set(-4.35, 1.05, 5.45);
  povLeft.rotation.set(-0.25, 0.35, 0.12);
  povLeft.scale.setScalar(1.25);

  const povRight = makeVrMitten(0xfff5e4);
  povRight.position.set(4.35, 1.05, 5.45);
  povRight.rotation.set(-0.25, -0.35, -0.12);
  povRight.scale.set(-1.25, 1.25, 1.25);
  povHandsGroup.add(povLeft, povRight);
  group.add(povHandsGroup);

  const projectilesGroup = new THREE.Group();
  const particlesGroup = new THREE.Group();
  group.add(projectilesGroup, particlesGroup);

  // Shared lightweight geometries for comic burst particles & rage steam puffs (zero GC churn!)
  const sharedDropGeo = new THREE.SphereGeometry(0.13, 8, 8);
  const sharedStarGeo = new THREE.OctahedronGeometry(0.17, 0);
  const particles: ChaosParticle[] = [];

  let povThrowTimer = 0;
  let povSlamTimer = 0;
  const tmpColor = new THREE.Color();
  const tmpLocal = new THREE.Vector3();

  const spawnBurst = (pos: THREE.Vector3, style: VrHitStyle) => {
    const configs: Record<VrHitStyle, { colors: number[]; star: boolean; count: number; scale: number }> = {
      pie: { colors: [0xfffef9, 0xfff7e6, 0xe61c2c], star: false, count: 14, scale: 1.35 },
      tomato: { colors: [0xe61919, 0xb80f0f, 0xffd166], star: false, count: 14, scale: 1.1 },
      coffee: { colors: [0x3b1d0c, 0x6b3a1e, 0xe6c8a3], star: false, count: 15, scale: 1.12 },
      boba: { colors: [0xdba063, 0x1c110c, 0x26160f], star: false, count: 13, scale: 1.0 },
      duck: { colors: [0xffdc2e, 0xf97316, 0xfff59d], star: true, count: 11, scale: 1.0 },
      slipper: { colors: [0x2563eb, 0xffdf36, 0xff5a36], star: true, count: 13, scale: 1.15 },
      slap: { colors: [0xffdf36, 0xff6b35, 0xffffff], star: true, count: 12, scale: 1.1 },
      tile_bonk: { colors: [0xffdf36, 0x22c55e, 0xfaf5e8], star: true, count: 12, scale: 1.05 },
    };
    const cfg = configs[style];

    for (let i = 0; i < cfg.count; i += 1) {
      const color = cfg.colors[i % cfg.colors.length]!;
      const mat = new THREE.MeshStandardMaterial({
        color,
        roughness: 0.35,
        emissive: cfg.star ? color : 0x000000,
        emissiveIntensity: cfg.star ? 0.35 : 0,
      });
      const mesh = new THREE.Mesh(cfg.star ? sharedStarGeo : sharedDropGeo, mat);
      mesh.position.copy(pos);
      const scale = cfg.scale * (0.7 + Math.random() * 0.75);
      mesh.scale.setScalar(scale);
      particlesGroup.add(mesh);

      const angle = (i / cfg.count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = 2.6 + Math.random() * 3.8;
      particles.push({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          2.1 + Math.random() * 3.2,
          Math.sin(angle) * speed,
        ),
        gravity: 11.5,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        age: 0,
        life: 0.52 + Math.random() * 0.35,
        baseScale: scale,
      });
    }
  };

  const spawnRageSteam = (rig: VrAvatarRig) => {
    const worldEarL = new THREE.Vector3(-1.15, 2.55, 0).applyMatrix4(rig.root.matrixWorld);
    const worldEarR = new THREE.Vector3(1.15, 2.55, 0).applyMatrix4(rig.root.matrixWorld);
    for (const [idx, pos] of [worldEarL, worldEarR].entries()) {
      const mat = new THREE.MeshStandardMaterial({
        color: 0xf4f4f6,
        roughness: 0.9,
        transparent: true,
        opacity: 0.8,
      });
      const mesh = new THREE.Mesh(sharedDropGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(0.8);
      particlesGroup.add(mesh);

      const outDir = new THREE.Vector3(idx === 0 ? -1.4 : 1.4, 2.3, 0).applyAxisAngle(
        new THREE.Vector3(0, 1, 0),
        rig.baseRotY,
      );
      particles.push({
        mesh,
        vel: outDir,
        gravity: -1.8, // steam floats UP!
        spin: new THREE.Vector3(0, 0, 0),
        age: 0,
        life: 0.65,
        baseScale: 0.95,
        grow: true,
      });
    }
  };

  const system: VrChaosSystem = {
    group,
    avatars,
    povHandsGroup,
    projectilesGroup,
    projectiles: [],
    cameraShakeTime: 0,
    cameraShakePower: 0,

    triggerHit(side: ChaosSide, dir = 1, style: VrHitStyle = 'slap') {
      const rig = avatars[side];
      rig.hitTime = 2.45;
      rig.hitDir = dir >= 0 ? 1 : -1;
      rig.starsGroup.visible = true;
      rig.shockMouth.visible = true;
      rig.normalMouth.visible = false;

      // Escalate cartoon rage meter!
      rig.rageLevel = Math.min(4, rig.rageLevel + 1);
      rig.rageTimer = 8.0;

      // Apply persistent 3D face splats!
      if (style === 'pie') {
        rig.pieSplatTime = 4.2;
        rig.pieSplat.visible = true;
      } else if (style === 'tomato') {
        rig.tomatoSplatTime = 3.8;
        rig.tomatoSplat.visible = true;
      } else if (style === 'coffee') {
        rig.coffeeSplatTime = 4.0;
        rig.coffeeSplat.visible = true;
        // Hot coffee immediately steams their ears!
        rig.rageLevel = Math.max(rig.rageLevel, 2);
      } else if (style === 'boba') {
        rig.bobaSplatTime = 3.4;
        rig.bobaSplat.visible = true;
      } else if (style === 'slap' || style === 'slipper') {
        rig.slapMarkTime = 2.8;
        rig.slapMark.visible = true;
        rig.slapMark.position.x = dir >= 0 ? 0.52 : -0.52;
      }

      spawnBurst(getTargetFacePos(side), style);
    },

    triggerTableSlam() {
      system.cameraShakeTime = 0.42;
      system.cameraShakePower = 0.3;
      povSlamTimer = 0.36;
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        avatars[side].jumpTime = 0.76;
      }
    },

    launchSlap(fromSide, targetSide, onImpact) {
      if (fromSide === 'bottom') povThrowTimer = 0.34;
      const hand = makeGiantSlapHand();
      const startPos = getSideOriginPos(fromSide);
      const targetPos = getTargetFacePos(targetSide);
      hand.position.copy(startPos);
      projectilesGroup.add(hand);

      system.projectiles.push({
        mesh: hand,
        startPos,
        targetPos,
        targetSide,
        kind: 'slap',
        startTime: performance.now(),
        duration: 360,
        arcHeight: 1.1,
        impactFired: false,
        onImpact,
      });
    },

    launchProp(kind, fromSide, targetSide, tileKind, onImpact) {
      if (fromSide === 'bottom') povThrowTimer = 0.34;
      const mesh =
        kind === 'slipper'
          ? makeSlipper()
          : kind === 'pie'
            ? makeCreamPie()
            : kind === 'tomato'
              ? makeTomato()
              : kind === 'coffee'
                ? makeCoffeeCup()
                : kind === 'duck'
                  ? makeRubberDuck()
                  : kind === 'boba'
                    ? makeBobaCup()
                    : makeFlyingTileProp(tileKind);
      const startPos = getSideOriginPos(fromSide);
      const targetPos = getTargetFacePos(targetSide);
      mesh.position.copy(startPos);
      projectilesGroup.add(mesh);

      const duration =
        kind === 'tile_bonk' ? 320 : kind === 'slipper' ? 350 : kind === 'tomato' ? 340 : 410;
      const arcHeight =
        kind === 'tile_bonk' ? 1.55 : kind === 'slipper' ? 1.35 : kind === 'pie' ? 1.9 : 2.3;

      system.projectiles.push({
        mesh,
        startPos,
        targetPos,
        targetSide,
        kind,
        startTime: performance.now(),
        duration,
        arcHeight,
        impactFired: false,
        onImpact,
      });
    },

    update(nowMs, dtSec, activeSide, speakingSides) {
      const t = nowMs * 0.001;

      // Animate YOUR floating POV mittens (idle bob + throw lunge + table slam!)
      if (povSlamTimer > 0) {
        povSlamTimer = Math.max(0, povSlamTimer - dtSec);
        const p = 1 - povSlamTimer / 0.36;
        const slamDip = p < 0.35 ? -Math.sin((p / 0.35) * Math.PI * 0.5) * 0.72 : -0.72 * (1 - (p - 0.35) / 0.65);
        povLeft.position.set(-4.35, 1.05 + slamDip, 5.45 - Math.abs(slamDip) * 0.6);
        povRight.position.set(4.35, 1.05 + slamDip, 5.45 - Math.abs(slamDip) * 0.6);
      } else {
        povLeft.position.set(-4.35, 1.05 + Math.sin(t * 2.1) * 0.09, 5.45);
        if (povThrowTimer > 0) {
          povThrowTimer = Math.max(0, povThrowTimer - dtSec);
          const tp = Math.sin((1 - povThrowTimer / 0.34) * Math.PI);
          povRight.position.set(4.35 - tp * 1.4, 1.05 + tp * 0.85, 5.45 - tp * 1.85);
          povRight.rotation.x = -0.25 - tp * 0.9;
        } else {
          povRight.position.set(4.35, 1.05 + Math.cos(t * 2.1) * 0.09, 5.45);
          povRight.rotation.x = -0.25;
        }
      }

      // 1. Update 3 Goofy VR Avatars (splats, rage steam, eye tracking, voice talking!)
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        const rig = avatars[side];
        const isTurn = activeSide === side;
        const isSpeaking = Boolean(speakingSides?.has(side));

        // Decay face splats
        if (rig.pieSplatTime > 0) {
          rig.pieSplatTime = Math.max(0, rig.pieSplatTime - dtSec);
          rig.pieSplat.visible = rig.pieSplatTime > 0;
        }
        if (rig.tomatoSplatTime > 0) {
          rig.tomatoSplatTime = Math.max(0, rig.tomatoSplatTime - dtSec);
          rig.tomatoSplat.visible = rig.tomatoSplatTime > 0;
        }
        if (rig.coffeeSplatTime > 0) {
          rig.coffeeSplatTime = Math.max(0, rig.coffeeSplatTime - dtSec);
          rig.coffeeSplat.visible = rig.coffeeSplatTime > 0;
        }
        if (rig.bobaSplatTime > 0) {
          rig.bobaSplatTime = Math.max(0, rig.bobaSplatTime - dtSec);
          rig.bobaSplat.visible = rig.bobaSplatTime > 0;
        }
        if (rig.slapMarkTime > 0) {
          rig.slapMarkTime = Math.max(0, rig.slapMarkTime - dtSec);
          rig.slapMark.visible = rig.slapMarkTime > 0;
        }

        // Decay rage & tint skin reddish + emit ear steam puffs when boiling mad!
        if (rig.rageTimer > 0) {
          rig.rageTimer = Math.max(0, rig.rageTimer - dtSec);
          if (rig.rageTimer === 0) rig.rageLevel = 0;
        }
        const rageFactor = Math.min(1, rig.rageLevel / 4) * (rig.rageTimer > 0 ? 0.52 : 0);
        tmpColor.copy(rig.baseSkinColor).lerp(ANGRY_RED, rageFactor);
        rig.skinMat.color.copy(tmpColor);

        if (rig.rageLevel >= 2 && rig.rageTimer > 0) {
          rig.steamCooldown -= dtSec;
          if (rig.steamCooldown <= 0) {
            rig.steamCooldown = rig.rageLevel >= 3 ? 0.24 : 0.42;
            spawnRageSteam(rig);
          }
        }

        if (rig.propeller) {
          rig.propeller.rotation.y +=
            dtSec * (rig.hitTime > 0 ? 28 : rig.rageLevel >= 2 ? 17 : isTurn ? 11 : 5);
        }

        // Incoming projectile eye tracking & panic widen!
        const incoming = system.projectiles.find(
          (p) => p.targetSide === side && !p.impactFired,
        );
        const blinkCycle = (t + rig.phaseOffset) % 4.0;
        const eyeScaleY = incoming ? 1.28 : blinkCycle > 3.88 ? 0.12 : 1.0;
        const eyeScaleX = incoming ? 1.24 : 1.0;
        rig.leftEye.scale.set(eyeScaleX, eyeScaleY, 1.0);
        rig.rightEye.scale.set(eyeScaleX, eyeScaleY, 1.0);

        if (incoming) {
          tmpLocal.copy(incoming.mesh.position);
          rig.headPivot.worldToLocal(tmpLocal);
          const px = THREE.MathUtils.clamp(tmpLocal.x * 0.03, -0.09, 0.09);
          const py = THREE.MathUtils.clamp((tmpLocal.y - 0.96) * 0.03, -0.07, 0.08);
          rig.leftPupil.position.set(px, py, 0.2);
          rig.rightPupil.position.set(px, py, 0.2);
        } else {
          const idleLookX = Math.sin(t * 0.9 + rig.phaseOffset) * 0.035;
          rig.leftPupil.position.set(rig.baseDerp + idleLookX, 0, 0.2);
          rig.rightPupil.position.set(-rig.baseDerp + idleLookX, 0, 0.2);
        }

        const idleBob = Math.sin(t * 2.3 + rig.phaseOffset) * 0.09;
        let jumpOffset = 0;
        if (rig.jumpTime > 0) {
          rig.jumpTime = Math.max(0, rig.jumpTime - dtSec);
          const jp = 1 - rig.jumpTime / 0.76;
          jumpOffset = Math.sin(jp * Math.PI) * 1.15;
        }
        rig.bodyGroup.position.y = idleBob + jumpOffset;

        if (rig.hitTime > 0) {
          rig.hitTime = Math.max(0, rig.hitTime - dtSec);
          const elapsed = 2.45 - rig.hitTime;

          const decay = Math.exp(-elapsed * 3.5);
          const wobble = Math.sin(elapsed * 26) * decay;
          rig.headPivot.rotation.z = wobble * 0.68 * rig.hitDir;
          rig.headPivot.rotation.x = -Math.abs(Math.sin(elapsed * 14)) * decay * 0.62;
          rig.headPivot.rotation.y = Math.sin(elapsed * 18) * decay * 0.6 * rig.hitDir;

          rig.leftBrow.rotation.z = -0.45;
          rig.rightBrow.rotation.z = 0.45;

          if (elapsed < 1.15) {
            const hp = elapsed / 1.15;
            rig.hatGroup.position.y = 1.64 + Math.sin(hp * Math.PI) * 2.35;
            rig.hatGroup.rotation.z = hp * Math.PI * 2 * rig.hitDir;
            rig.hatGroup.rotation.x = Math.sin(hp * Math.PI) * 0.65;
          } else {
            rig.hatGroup.position.y = 1.64;
            rig.hatGroup.rotation.set(0, 0, 0);
          }

          rig.starsGroup.visible = true;
          rig.starsGroup.rotation.y = elapsed * 7.2;

          rig.leftHand.position.y = 1.98 + Math.sin(elapsed * 28) * 0.48;
          rig.rightHand.position.y = 1.98 + Math.cos(elapsed * 28) * 0.48;
        } else {
          const angryShake = rig.rageLevel >= 3 ? Math.sin(t * 42) * 0.055 : 0;
          rig.headPivot.rotation.x *= 0.85;
          rig.headPivot.rotation.z = rig.headPivot.rotation.z * 0.85 + angryShake;
          rig.headPivot.rotation.y = Math.sin(t * 1.15 + rig.phaseOffset) * 0.16;
          rig.hatGroup.position.y = 1.64;
          rig.hatGroup.rotation.set(0, 0, 0);
          rig.starsGroup.visible = false;
          rig.shockMouth.visible = Boolean(incoming);
          rig.normalMouth.visible = !incoming;

          // Live voice-chat mouth flapping!
          if (isSpeaking && !incoming) {
            const talkOpen = 1.1 + Math.abs(Math.sin(t * 17 + rig.phaseOffset)) * 2.6;
            rig.normalMouth.scale.set(1.12, talkOpen, 1);
          } else {
            rig.normalMouth.scale.set(1, 1, 1);
          }

          const browAngle = rig.rageLevel >= 2 ? 0.36 : isTurn ? 0.16 : 0;
          rig.leftBrow.rotation.z = -browAngle;
          rig.rightBrow.rotation.z = browAngle;

          const handLift = isTurn ? 0.34 : isSpeaking ? 0.22 : rig.rageLevel >= 3 ? 0.3 : 0;
          const handFreq = rig.rageLevel >= 3 ? 14 : isSpeaking ? 9.5 : 2.7;
          const handAmp = rig.rageLevel >= 3 ? 0.25 : isSpeaking ? 0.22 : 0.11;
          rig.leftHand.position.y =
            1.32 + handLift + Math.sin(t * handFreq + rig.phaseOffset) * handAmp;
          rig.rightHand.position.y =
            1.32 + handLift + Math.cos(t * handFreq + rig.phaseOffset) * handAmp;
        }
      }

      // 2. Advance Chaos Projectiles (Slap hand, slipper, pie, tomato, duck, boba, yeeted Mahjong tile!)
      for (let i = system.projectiles.length - 1; i >= 0; i -= 1) {
        const proj = system.projectiles[i]!;
        const rawT = (nowMs - proj.startTime) / proj.duration;

        if (proj.kind === 'slap') {
          const clamped = Math.min(1, Math.max(0, rawT));
          if (clamped < 0.55) {
            const p = clamped / 0.55;
            const eased = p * p;
            proj.mesh.position.lerpVectors(proj.startPos, proj.targetPos, eased);
            proj.mesh.position.y += Math.sin(p * Math.PI) * 0.9;
            proj.mesh.rotation.set(0.3, -1.2 + p * 2.9, -0.5 + p * 1.35);
          } else {
            if (!proj.impactFired) {
              proj.impactFired = true;
              if (proj.targetSide && proj.targetSide !== 'bottom') {
                system.triggerHit(proj.targetSide, 1, 'slap');
              }
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.2);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.15);
              proj.onImpact?.();
            }
            const fp = (clamped - 0.55) / 0.45;
            proj.mesh.position.x = proj.targetPos.x - fp * 2.4;
            proj.mesh.position.y = proj.targetPos.y + fp * 0.6;
            proj.mesh.rotation.y += dtSec * 8;
            proj.mesh.scale.setScalar(Math.max(0.05, 1.15 * (1 - fp)));
          }
        } else {
          if (rawT < 0.72) {
            const p = rawT / 0.72;
            proj.mesh.position.lerpVectors(proj.startPos, proj.targetPos, p);
            proj.mesh.position.y += Math.sin(p * Math.PI) * proj.arcHeight;
            if (proj.kind === 'slipper') {
              // Lethal Asian mom helicopter-boomerang slipper spin!
              proj.mesh.rotation.y += dtSec * 28;
              proj.mesh.rotation.x = 0.25;
              proj.mesh.rotation.z = Math.sin(p * Math.PI * 3) * 0.35;
            } else if (proj.kind === 'pie') {
              // Pie tilts face-first straight at their nose!
              proj.mesh.lookAt(proj.targetPos);
              proj.mesh.rotateX(Math.PI / 2);
            } else {
              proj.mesh.rotation.x += dtSec * 14;
              proj.mesh.rotation.y += dtSec * 10;
              proj.mesh.rotation.z += dtSec * 8;
            }
          } else {
            if (!proj.impactFired) {
              proj.impactFired = true;
              if (proj.targetSide && proj.targetSide !== 'bottom') {
                system.triggerHit(proj.targetSide, -1, proj.kind);
              }
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.2);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.16);
              proj.onImpact?.();
            }
            const bp = (rawT - 0.72) / 0.28;
            if (proj.kind === 'pie' || proj.kind === 'tomato') {
              // Squish flat on impact & vanish cleanly into the 3D face splat!
              proj.mesh.scale.set(1 + bp * 0.9, Math.max(0.05, 1 - bp * 1.4), 1 + bp * 0.9);
            } else {
              const bounceDir = new THREE.Vector3()
                .subVectors(proj.startPos, proj.targetPos)
                .normalize();
              proj.mesh.position.copy(proj.targetPos).addScaledVector(bounceDir, bp * 2.2);
              proj.mesh.position.y = proj.targetPos.y + Math.sin(bp * Math.PI) * 1.1 - bp * 1.8;
              proj.mesh.rotation.x += dtSec * 22;
              proj.mesh.rotation.z += dtSec * 18;
              proj.mesh.scale.setScalar(Math.max(0.05, 1 - bp * 0.85));
            }
          }
        }

        if (rawT >= 1) {
          projectilesGroup.remove(proj.mesh);
          proj.mesh.traverse((child) => {
            if (child instanceof THREE.Mesh) {
              child.geometry.dispose();
              const mat = child.material;
              if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
              else mat.dispose();
            }
          });
          system.projectiles.splice(i, 1);
        }
      }

      // 3. Advance 3D Comic Impact Burst Particles & Rage Steam Puffs
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i]!;
        pt.age += dtSec;
        if (pt.age >= pt.life) {
          particlesGroup.remove(pt.mesh);
          (pt.mesh.material as THREE.Material).dispose();
          particles.splice(i, 1);
          continue;
        }
        pt.vel.y -= pt.gravity * dtSec;
        pt.mesh.position.addScaledVector(pt.vel, dtSec);
        pt.mesh.rotation.x += pt.spin.x * dtSec;
        pt.mesh.rotation.y += pt.spin.y * dtSec;
        pt.mesh.rotation.z += pt.spin.z * dtSec;

        const progress = pt.age / pt.life;
        if (pt.grow) {
          pt.mesh.scale.setScalar(pt.baseScale * (0.7 + progress * 1.3));
          const mat = pt.mesh.material as THREE.MeshStandardMaterial;
          mat.opacity = Math.max(0, (1 - progress) * 0.78);
        } else {
          pt.mesh.scale.setScalar(Math.max(0.02, pt.baseScale * (1 - progress)));
        }
      }

      let shakeX = 0;
      let shakeY = 0;
      if (system.cameraShakeTime > 0) {
        system.cameraShakeTime = Math.max(0, system.cameraShakeTime - dtSec);
        const mag = system.cameraShakePower * (system.cameraShakeTime / 0.42);
        shakeX = (Math.random() * 2 - 1) * mag;
        shakeY = (Math.random() * 2 - 1) * mag;
      }

      return { shakeX, shakeY };
    },

    dispose() {
      for (const pt of particles) {
        particlesGroup.remove(pt.mesh);
        (pt.mesh.material as THREE.Material).dispose();
      }
      particles.length = 0;
      sharedDropGeo.dispose();
      sharedStarGeo.dispose();

      group.traverse((child) => {
        if (child instanceof THREE.Mesh) {
          if (child.geometry !== sharedDropGeo && child.geometry !== sharedStarGeo) {
            child.geometry.dispose();
          }
          const mat = child.material;
          if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
          else mat.dispose();
        }
      });
    },
  };

  return system;
}
