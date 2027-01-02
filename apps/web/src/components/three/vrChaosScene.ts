import * as THREE from 'three';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';

const SCRATCH_UP_AXIS = new THREE.Vector3(0, 1, 0);
const SCRATCH_BOUNCE_DIR = new THREE.Vector3();
import type { SeatActivityKind, TileKind, VrAvatarStyle, VrEmoteKind } from '@mahjongnow/engine';
import { getTileFaceTexture } from './tileTextures';

export type ChaosSide = 'top' | 'left' | 'right';
export type VrChaosPropKind =
  | 'tile_bonk'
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
  | 'pop_gun'
  | 'chair_throw'
  | 'bottle_smash'
  | 'rude_finger'
  | 'blue_shell'
  | 'banana_slip'
  | 'blooper_ink'
  | 'hot_bomb_toss';
export type VrHitStyle = 'slap' | 'boxing_punch' | VrChaosPropKind;

export interface VrAvatarRig {
  side: ChaosSide;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headPivot: THREE.Group;
  hitSphere: THREE.Mesh;
  hatGroup: THREE.Group;
  leaderCrownGroup: THREE.Group | null;
  faceAccGroup: THREE.Group;
  propeller: THREE.Object3D | null;
  skinMat: THREE.MeshStandardMaterial;
  shirtMat: THREE.MeshStandardMaterial;
  baseSkinColor: THREE.Color;
  appliedStyleKey: string;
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
  heldPropGroup: THREE.Group;
  heldPropKind: string | null;
  rantMegaphone: THREE.Group | null;
  censorHandMesh: THREE.Group | null;
  rantBubble: THREE.Sprite | null;
  presenceActivity: SeatActivityKind;
  aimSide: ChaosSide | 'bottom' | null;
  lookX: number;
  lookY: number;
  roamActive: boolean;
  roamTargetPos: THREE.Vector3;
  roamTargetRotY: number;
  roofJumpAge: number;
  roofJumpChute?: THREE.Mesh;
  roofJumpWarned?: boolean;
  windowYeetAge: number;
  windowYeetShattered: boolean;
  windowYeetTargetX: number;
  windowYeetOnShatter?: ((x: number, y: number, z: number) => void) | null;
  windowYeetMiniChute?: THREE.Group;
  windowYeetRecovered?: boolean;
  emote: VrEmoteKind | null;
  gunBlastTime: number;
  gunBlastDuration: number;
  gunBlastOffset: THREE.Vector3;
  rantTime: number;
  rudeFingerTime: number;
  starsGroup: THREE.Group;
  pieSplat: THREE.Group | null;
  tomatoSplat: THREE.Group | null;
  coffeeSplat: THREE.Group | null;
  bobaSplat: THREE.Group | null;
  plungerSplat: THREE.Group | null;
  slapMark: THREE.Mesh;
  hitTime: number;
  hitDuration: number;
  hitDir: number;
  uppercutTime: number;
  launchTime: number;
  launchDuration: number;
  launchPower: number;
  launchSpinDir: number;
  victoryTime: number;
  jumpTime: number;
  jumpDuration: number;
  chairSpinTime: number;
  hatFireTime: number;
  pieSplatTime: number;
  tomatoSplatTime: number;
  coffeeSplatTime: number;
  bobaSplatTime: number;
  plungerTime: number;
  slapMarkTime: number;
  rageLevel: number;
  rageTimer: number;
  steamCooldown: number;
  chibiTimer: number;
  starAuraTimer: number;
  crownPopTimer: number;
  phaseOffset: number;
  basePos: THREE.Vector3;
  baseRotY: number;
}

export interface ChaosProjectile {
  id: number;
  mesh: THREE.Object3D;
  fromSide: ChaosSide | 'bottom';
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetSide: ChaosSide | 'bottom' | null;
  kind: 'slap' | 'boxing_punch' | VrChaosPropKind;
  startTime: number;
  duration: number;
  arcHeight: number;
  impactFired: boolean;
  parried?: boolean;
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
  flutter?: boolean;
}

export interface VrChaosSystem {
  group: THREE.Group;
  avatars: Record<ChaosSide, VrAvatarRig>;
  avatarRoots: THREE.Object3D[];
  avatarHitProxies: THREE.Object3D[];
  povHandsGroup: THREE.Group;
  projectilesGroup: THREE.Group;
  projectiles: ChaosProjectile[];
  cameraShakeTime: number;
  cameraShakePower: number;
  applyAvatarStyle: (side: ChaosSide, style?: VrAvatarStyle | null) => void;
  getAvatarWorldPos: (side: ChaosSide) => THREE.Vector3;
  triggerHit: (side: ChaosSide, dir?: number, style?: VrHitStyle, igniteHat?: boolean) => void;
  triggerGunBlast: (side: ChaosSide, fromPos?: THREE.Vector3 | null) => void;
  triggerPovGunShot: (targetSide: ChaosSide | 'bottom') => void;
  triggerRant: (side: ChaosSide, text: string) => void;
  triggerRudeFinger: (side: ChaosSide) => void;
  triggerSkyLaunch: (side: ChaosSide, power?: number) => void;
  triggerPovLaunch: (power?: number) => void;
  triggerPovRecoil: (power?: number) => void;
  triggerVictoryConfetti: (side: ChaosSide | 'bottom') => void;
  triggerDealInMeltdown: (side: ChaosSide | 'bottom') => void;
  triggerTableSlam: () => void;
  triggerTableFlip: (slowMoZeroG?: boolean) => void;
  triggerChairSpin: (side: ChaosSide) => void;
  triggerHatFire: (side: ChaosSide) => void;
  setLeaderSide: (side: ChaosSide | null) => void;
  triggerChibiShrink: (sides: ChaosSide[], durationSec?: number) => void;
  triggerStarShield: (side: ChaosSide, durationSec?: number) => void;
  triggerAvatarRoofJump: (side: ChaosSide) => void;
  triggerWindowYeet: (
    side: ChaosSide,
    onWindowShatter?: (x: number, y: number, z: number) => void,
  ) => void;
  setBombHolderSide: (side: ChaosSide | 'bottom' | null, urgency?: number) => void;
  triggerBombExplosion: (side: ChaosSide | 'bottom') => void;
  setRouletteAimSide: (side: ChaosSide | 'bottom' | null) => void;
  clearActiveChaos: () => void;
  setPointerAim: (ndcX: number, ndcY: number) => void;
  setAvatarPresence: (
    side: ChaosSide,
    presence: {
      activity: SeatActivityKind;
      holdingProp?: string | null;
      aimSide?: ChaosSide | 'bottom' | null;
      lookX?: number;
      lookY?: number;
      roamX?: number;
      roamY?: number;
      roamZ?: number;
      roamRotY?: number;
      emote?: VrEmoteKind | null;
    } | null,
  ) => void;
  launchSlap: (
    fromSide: ChaosSide | 'bottom',
    targetSide: ChaosSide | 'bottom',
    onImpact?: () => void,
    customStartPos?: THREE.Vector3 | null,
  ) => void;
  launchBoxingPunch: (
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
    customStartPos?: THREE.Vector3 | null,
  ) => void;
  parryIncomingProjectile: (
    nowMs: number,
    onCounterImpact?: (targetSide: ChaosSide, kind: 'slap' | VrChaosPropKind) => void,
  ) => {
    ok: boolean;
    fromSide: ChaosSide | null;
    kind: 'slap' | VrChaosPropKind | null;
    hasMoreIncoming: boolean;
  };
  update: (
    nowMs: number,
    dtSec: number,
    activeSide: ChaosSide | 'bottom' | null,
    speakingSides?: ReadonlySet<ChaosSide>,
    isFreeWalking?: boolean,
  ) => {
    shakeX: number;
    shakeY: number;
    povLaunchY: number;
    povRollZ: number;
    tableHopY: number;
  };
  dispose: () => void;
}

const ANGRY_RED = new THREE.Color(0xff5c4a);

function tagSide(obj: THREE.Object3D, side: ChaosSide) {
  obj.traverse((child) => {
    child.userData.chaosSide = side;
  });
}

function makeVrMitten(color = 0xebe2d3, isRich = true): THREE.Group {
  const g = new THREE.Group();
  const mat = isRich
    ? new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.56,
        metalness: 0.0,
        sheen: 0.28,
        sheenRoughness: 0.72,
        sheenColor: new THREE.Color(0xebe2d3),
        clearcoat: 0.06,
        clearcoatRoughness: 0.38,
      })
    : new THREE.MeshStandardMaterial({ color, roughness: 0.56, metalness: 0.0 });
  const cuffMat = isRich
    ? new THREE.MeshPhysicalMaterial({
        color: 0x26262c,
        roughness: 0.82,
        sheen: 0.5,
        sheenRoughness: 0.72,
      })
    : new THREE.MeshStandardMaterial({ color: 0x26262c, roughness: 0.64 });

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

let sharedSlapAssets: {
  gloveMat: THREE.MeshStandardMaterial;
  stripeMat: THREE.MeshStandardMaterial;
  palmGeo: THREE.BoxGeometry;
  fingerGeo: THREE.CapsuleGeometry;
  thumbGeo: THREE.CapsuleGeometry;
  cuffGeo: THREE.BoxGeometry;
} | null = null;

function makeGiantSlapHand(): THREE.Group {
  if (!sharedSlapAssets) {
    sharedSlapAssets = {
      gloveMat: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0.04 }),
      stripeMat: new THREE.MeshStandardMaterial({ color: 0xe03a2a, roughness: 0.45 }),
      palmGeo: new THREE.BoxGeometry(1.3, 1.18, 0.38),
      fingerGeo: new THREE.CapsuleGeometry(0.14, 0.58, 4, 8),
      thumbGeo: new THREE.CapsuleGeometry(0.15, 0.46, 4, 8),
      cuffGeo: new THREE.BoxGeometry(1.34, 0.26, 0.42),
    };
  }
  const { gloveMat, stripeMat, palmGeo, fingerGeo, thumbGeo, cuffGeo } = sharedSlapAssets;
  const g = new THREE.Group();
  g.userData.sharedCached = true;

  const palm = new THREE.Mesh(palmGeo, gloveMat);
  g.add(palm);

  for (let i = 0; i < 4; i += 1) {
    const finger = new THREE.Mesh(fingerGeo, gloveMat);
    finger.position.set(-0.44 + i * 0.29, 0.86 + (i === 1 || i === 2 ? 0.09 : 0), 0);
    g.add(finger);
  }

  const thumb = new THREE.Mesh(thumbGeo, gloveMat);
  thumb.position.set(-0.82, 0.06, 0.05);
  thumb.rotation.z = 0.75;
  g.add(thumb);

  const cuff = new THREE.Mesh(cuffGeo, stripeMat);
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

/** Giant Glossy Red Boxing Glove for CHI / CHOW Uppercuts!! */
function makeBoxingGlove(): THREE.Group {
  const g = new THREE.Group();
  const leather = new THREE.MeshStandardMaterial({
    color: 0xd91c24,
    roughness: 0.26,
    metalness: 0.08,
  });
  const wrap = new THREE.MeshStandardMaterial({ color: 0xfaf7f2, roughness: 0.5 });
  const gold = new THREE.MeshStandardMaterial({
    color: 0xffd53d,
    emissive: 0x8f5b00,
    emissiveIntensity: 0.35,
    roughness: 0.28,
  });

  const fist = new THREE.Mesh(new THREE.SphereGeometry(0.76, 16, 14), leather);
  fist.scale.set(1.05, 0.92, 1.25);
  g.add(fist);

  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), leather);
  thumb.position.set(0.62, -0.14, 0.22);
  thumb.scale.set(0.85, 0.85, 1.35);
  g.add(thumb);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.5, 0.58, 14), wrap);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, -0.05, -0.82);
  g.add(cuff);

  const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), gold);
  star.position.set(0, 0.58, 0.38);
  g.add(star);

  g.scale.setScalar(1.22);
  return g;
}

/** Red Rubber Toilet Plunger (sticks wobbling onto their forehead!!) */
function makePlunger(): THREE.Group {
  const g = new THREE.Group();
  const rubber = new THREE.MeshStandardMaterial({ color: 0xcc2936, roughness: 0.44 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xd69f61, roughness: 0.62 });

  const cup = new THREE.Mesh(
    new THREE.SphereGeometry(0.48, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58),
    rubber,
  );
  // Open suction rim faces forward (+Z) toward target's forehead!
  cup.rotation.x = -Math.PI / 2;
  cup.position.z = 0.25;
  g.add(cup);

  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.06, 8, 18), rubber);
  lip.position.z = 0.32;
  g.add(lip);

  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.085, 1.48, 10), wood);
  handle.rotation.x = Math.PI / 2;
  handle.position.z = -0.66;
  g.add(handle);

  g.scale.setScalar(1.06);
  return g;
}

/** Stack of Green Cash Bills for Cash Cannon! */
function makeCashBundle(): THREE.Group {
  const g = new THREE.Group();
  const billMat = new THREE.MeshStandardMaterial({ color: 0x22a854, roughness: 0.5 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0xf5d042, roughness: 0.35 });

  const stack = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.28, 0.54), billMat);
  const band = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.3, 0.56), bandMat);
  g.add(stack, band);
  g.scale.setScalar(1.15);
  return g;
}

/** Screaming Floppy Yellow Rubber Chicken! */
function makeRubberChicken(): THREE.Group {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffe02b, roughness: 0.32 });
  const red = new THREE.MeshStandardMaterial({ color: 0xe62424, roughness: 0.36 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.38 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), yellow);
  body.scale.set(0.95, 1.35, 0.85);
  g.add(body);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.16, 0.72, 10), yellow);
  neck.position.set(0, 0.62, 0.04);
  g.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), yellow);
  head.position.set(0, 1.02, 0.08);
  g.add(head);

  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.3, 8), orange);
  beak.rotation.x = Math.PI / 2;
  beak.position.set(0, 0.98, 0.34);
  g.add(beak);

  const comb = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.2, 0.26), red);
  comb.position.set(0, 1.24, 0.06);
  g.add(comb);

  g.scale.setScalar(1.05);
  return g;
}

/** String of Red Lunar New Year Firecrackers (爆竹) — bursts into billowing smoke! */
function makeFirecracker(): THREE.Group {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xd91818, roughness: 0.42 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.3, metalness: 0.5 });
  const spark = new THREE.MeshStandardMaterial({
    color: 0xffae00,
    emissive: 0xff6a00,
    emissiveIntensity: 1.4,
  });
  for (let i = 0; i < 6; i += 1) {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.46, 8), red);
    cyl.position.set(i % 2 === 0 ? -0.14 : 0.14, 0.38 - i * 0.15, 0);
    cyl.rotation.z = i % 2 === 0 ? 0.55 : -0.55;
    g.add(cyl);
  }
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.16), gold);
  topCap.position.y = 0.58;
  const fuse = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 8), spark);
  fuse.position.y = -0.55;
  g.add(topCap, fuse);
  g.scale.setScalar(1.1);
  return g;
}

/** Smoking Joss Incense Sticks (拜神香) — fake luck aura + chance to ignite hat! */
function makeIncenseBundle(): THREE.Group {
  const g = new THREE.Group();
  const stickMat = new THREE.MeshStandardMaterial({ color: 0xc99c5b, roughness: 0.7 });
  const redBase = new THREE.MeshStandardMaterial({ color: 0xc02626, roughness: 0.5 });
  const emberMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff3b00,
    emissiveIntensity: 1.8,
  });
  for (const dx of [-0.1, 0, 0.1]) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.15, 6), stickMat);
    stick.position.set(dx, 0.1, 0);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.3, 6), redBase);
    base.position.set(dx, -0.45, 0);
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 6), emberMat);
    ember.position.set(dx, 0.7, 0);
    g.add(stick, base, ember);
  }
  g.scale.setScalar(1.1);
  return g;
}

function makeMarkerProp(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.08, 0.85, 10),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 }),
  );
  const cap = new THREE.Mesh(
    new THREE.ConeGeometry(0.08, 0.24, 10),
    new THREE.MeshStandardMaterial({ color: 0xe03a2d, emissive: 0x5c0f08, emissiveIntensity: 0.4 }),
  );
  cap.position.y = 0.54;
  g.add(body, cap);
  g.rotation.x = Math.PI / 3;
  return g;
}

/** VR Parlor 4.0: Chunky Cartoon Chrome Revolver with unmistakably playful bright orange safety tip! */
function makeCartoonRevolver(): THREE.Group {
  const g = new THREE.Group();
  const chrome = new THREE.MeshStandardMaterial({
    color: 0xdbe3ec,
    roughness: 0.22,
    metalness: 0.88,
  });
  const darkMetal = new THREE.MeshStandardMaterial({ color: 0x2a313b, roughness: 0.4, metalness: 0.7 });
  const gripWood = new THREE.MeshStandardMaterial({ color: 0x7c3f1c, roughness: 0.6 });
  const orangeTip = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4500,
    emissiveIntensity: 0.45,
    roughness: 0.35,
  });

  // Chunky barrel facing -Z
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.26, 1.08), chrome);
  barrel.position.set(0, 0.26, -0.52);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.2, 12), orangeTip);
  tip.rotation.x = Math.PI / 2;
  tip.position.set(0, 0.26, -1.12);
  const cylinder = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.21, 0.42, 12), darkMetal);
  cylinder.rotation.x = Math.PI / 2;
  cylinder.position.set(0, 0.16, -0.02);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.32, 0.62), chrome);
  frame.position.set(0, 0.14, 0.05);
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.62, 0.32), gripWood);
  grip.position.set(0, -0.26, 0.3);
  grip.rotation.x = 0.34;
  const hammer = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 0.14), darkMetal);
  hammer.position.set(0, 0.36, 0.32);
  hammer.rotation.x = -0.35;

  g.add(barrel, tip, cylinder, frame, grip, hammer);
  g.scale.setScalar(1.08);
  return g;
}

/** VR Parlor 4.0: Classic Metal Folding Parlor Chair for WWE slapstick chair-throws! */
function makeFoldingChair(): THREE.Group {
  const g = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.32, metalness: 0.82 });
  const redPad = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.55 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.12, 0.92), redPad);
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.95, 0.12), redPad);
  back.position.set(0, 0.56, -0.42);
  g.add(seat, back);
  for (const [lx, lz] of [
    [-0.46, -0.4],
    [0.46, -0.4],
    [-0.46, 0.4],
    [0.46, 0.4],
  ] as [number, number][]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.05, 8), steel);
    leg.position.set(lx, -0.52, lz);
    g.add(leg);
  }
  g.scale.setScalar(0.98);
  return g;
}

/** VR Parlor 4.0: Emerald Sugar-Glass Beer Bottle (shatters into 24 sparkling green shards!) */
function makeGreenBeerBottle(): THREE.Group {
  const g = new THREE.Group();
  const glass = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    roughness: 0.14,
    metalness: 0.15,
    emissive: 0x052e16,
    emissiveIntensity: 0.35,
  });
  const labelMat = new THREE.MeshStandardMaterial({ color: 0xfef08a, roughness: 0.55 });
  const goldFoil = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.25, metalness: 0.8 });

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.25, 0.78, 14), glass);
  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.24, 0.24, 14), glass);
  shoulder.position.y = 0.5;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.36, 12), glass);
  neck.position.y = 0.78;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.1, 12), goldFoil);
  cap.position.y = 0.98;
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.255, 0.32, 14), labelMat);
  label.position.y = 0.02;

  g.add(body, shoulder, neck, cap, label);
  g.scale.setScalar(1.12);
  return g;
}

/** VR Parlor 4.0: Pixelated 3D TV-Censor Mosaic Cube Hand (funny blurred rude gesture!) */
function makeCensorMosaicHand(): THREE.Group {
  const g = new THREE.Group();
  const shades = [0xf5d0b5, 0xd4a373, 0xe2e8f0, 0x94a3b8, 0xfecdd3];
  const cellGeo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
  for (let x = -1; x <= 1; x += 1) {
    for (let y = -1; y <= 1; y += 1) {
      const idx = Math.abs(x * 3 + y * 5 + 7) % shades.length;
      const cell = new THREE.Mesh(
        cellGeo,
        new THREE.MeshStandardMaterial({ color: shades[idx]!, roughness: 0.55 }),
      );
      cell.position.set(x * 0.22, y * 0.22, ((x + y) % 2) * 0.06);
      g.add(cell);
    }
  }
  const bar = new THREE.Mesh(
    new THREE.BoxGeometry(0.76, 0.18, 0.32),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, emissive: 0x7f1d1d, emissiveIntensity: 0.45 }),
  );
  bar.position.y = 0.04;
  g.add(bar);
  g.scale.setScalar(1.05);
  return g;
}

/** VR Parlor 4.0: Retro Street Megaphone held up when screaming bleeped parlor rants! */
function makeMiniMegaphone(): THREE.Group {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: 0xe11d48, roughness: 0.35 });
  const white = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.3 });
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.38, 0.72, 14, 1, true), white);
  cone.rotation.x = -Math.PI / 2;
  cone.position.z = 0.24;
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.05, 8, 14), red);
  rim.position.z = 0.6;
  const back = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.3, 12), red);
  back.rotation.x = Math.PI / 2;
  back.position.z = -0.18;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.38, 8), red);
  handle.position.set(0, -0.24, -0.1);
  g.add(cone, rim, back, handle);
  g.visible = false;
  return g;
}

/** VR Parlor 4.0: Comic-Book Jagged Speech Bubble Sprite for 3D Rants & "BANG!" Flash! */
function makeComicSpeechSprite(text: string, variant: 'rant' | 'bang' = 'rant'): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = variant === 'bang' ? 384 : 640;
  canvas.height = variant === 'bang' ? 256 : 192;
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.clearRect(0, 0, w, h);

  if (variant === 'bang') {
    // Jagged comic starburst for "BANG!" muzzle flash
    const cx = w / 2;
    const cy = h / 2;
    ctx.beginPath();
    const spikes = 14;
    for (let i = 0; i < spikes * 2; i += 1) {
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const rX = i % 2 === 0 ? w * 0.46 : w * 0.25;
      const rY = i % 2 === 0 ? h * 0.44 : h * 0.24;
      const px = cx + Math.cos(a) * rX;
      const py = cy + Math.sin(a) * rY;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = '#fde047';
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();

    ctx.fillStyle = '#b91c1c';
    ctx.font = '900 84px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 4);
  } else {
    // Bold comic rage speech bubble
    ctx.fillStyle = '#fffbeb';
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.roundRect(14, 14, w - 28, h - 52, 28);
    ctx.fill();
    ctx.stroke();

    // Pointer tail at bottom
    ctx.beginPath();
    ctx.moveTo(w / 2 - 24, h - 42);
    ctx.lineTo(w / 2, h - 8);
    ctx.lineTo(w / 2 + 24, h - 42);
    ctx.closePath();
    ctx.fillStyle = '#fffbeb';
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#991b1b';
    const fontSize = text.length > 20 ? 34 : 42;
    ctx.font = `900 ${fontSize}px system-ui, "Noto Sans TC", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 32), w / 2, (h - 26) / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const mat = new THREE.SpriteMaterial({
    map: tex,
    transparent: true,
    depthTest: false,
  });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(variant === 'bang' ? 2.4 : 4.6, variant === 'bang' ? 1.6 : 1.45, 1);
  return sprite;
}

/** Mario Kart Spiny Blue Shell (winged royal-blue carapace + white spikes)! */
function makeSpinyBlueShell(): THREE.Group {
  const g = new THREE.Group();
  const shellMat = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    roughness: 0.24,
    metalness: 0.22,
    emissive: 0x1e40af,
    emissiveIntensity: 0.22,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
  const spikeMat = new THREE.MeshStandardMaterial({ color: 0xfefce8, roughness: 0.28 });

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(0.46, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58),
    shellMat,
  );
  dome.position.y = -0.02;
  g.add(dome);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.09, 8, 18), trimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = -0.04;
  g.add(rim);

  const spikeGeo = new THREE.ConeGeometry(0.085, 0.26, 7);
  const topSpike = new THREE.Mesh(spikeGeo, spikeMat);
  topSpike.position.y = 0.52;
  g.add(topSpike);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const s = new THREE.Mesh(spikeGeo, spikeMat);
    s.position.set(Math.cos(a) * 0.3, 0.28, Math.sin(a) * 0.3);
    s.rotation.set(Math.sin(a) * 0.72, 0, -Math.cos(a) * 0.72);
    g.add(s);
  }

  // Mini white wings on sides
  const wingGeo = new THREE.BoxGeometry(0.32, 0.08, 0.2);
  const lw = new THREE.Mesh(wingGeo, trimMat);
  lw.position.set(-0.52, 0.14, 0);
  lw.rotation.z = 0.32;
  const rw = new THREE.Mesh(wingGeo, trimMat);
  rw.position.set(0.52, 0.14, 0);
  rw.rotation.z = -0.32;
  g.add(lw, rw);
  return g;
}

/** Mario Kart Giant Banana Peel! */
function makeBananaPeel(): THREE.Group {
  const g = new THREE.Group();
  const peelMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
  const stemMat = new THREE.MeshStandardMaterial({ color: 0x5c3a1e, roughness: 0.7 });

  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 0.24, 8), stemMat);
  stem.position.y = 0.34;
  g.add(stem);

  const petalGeo = new THREE.BoxGeometry(0.18, 0.54, 0.08);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    const petal = new THREE.Mesh(petalGeo, peelMat);
    petal.position.set(Math.cos(a) * 0.24, 0.06, Math.sin(a) * 0.24);
    petal.rotation.y = -a;
    petal.rotation.z = -0.78;
    g.add(petal);
  }
  return g;
}

/** Fall Guys Hot Potato Tile Bomb (sizzling cartoon sphere bomb + glowing spark)! */
function makeHotPotatoBomb(): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.32,
    metalness: 0.48,
    emissive: 0x7f1d1d,
    emissiveIntensity: 0.22,
  });
  const collarMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.65 });
  const fuseMat = new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.85 });
  const sparkMat = new THREE.MeshStandardMaterial({
    color: 0xfef08a,
    emissive: 0xf97316,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), bodyMat);
  body.name = 'bombBody';
  g.add(body);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.14, 10), collarMat);
  collar.position.y = 0.42;
  g.add(collar);

  const fuse = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.34, 8), fuseMat);
  fuse.position.set(0.08, 0.62, 0);
  fuse.rotation.z = -0.42;
  g.add(fuse);

  const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), sparkMat);
  spark.position.set(0.18, 0.78, 0);
  spark.name = 'bombSpark';
  g.add(spark);
  return g;
}

/** Mario Kart Blooper Squid Ink Projectile! */
function makeInkSplatProp(): THREE.Group {
  const g = new THREE.Group();
  const inkMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.14,
    metalness: 0.22,
    emissive: 0x312e81,
    emissiveIntensity: 0.2,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), inkMat);
  g.add(core);
  for (let i = 0; i < 4; i += 1) {
    const a = (i / 4) * Math.PI * 2;
    const drop = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), inkMat);
    drop.position.set(Math.cos(a) * 0.3, Math.sin(a) * 0.16, Math.sin(a) * 0.26);
    g.add(drop);
  }
  return g;
}

/** Floating Brushed Gold Leader Crown hovering cleanly above 1st place avatar's hat! */
function makeFloatingGoldCrown(): THREE.Group {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    metalness: 0.78,
    roughness: 0.22,
    emissive: 0xb45309,
    emissiveIntensity: 0.28,
  });
  const velvetMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    roughness: 0.72,
  });
  const gemMat = new THREE.MeshStandardMaterial({
    color: 0x10b981,
    emissive: 0x059669,
    emissiveIntensity: 0.45,
    roughness: 0.15,
  });

  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.38, 0.26, 12), goldMat);
  g.add(band);

  const cushion = new THREE.Mesh(new THREE.SphereGeometry(0.36, 10, 8), velvetMat);
  cushion.scale.set(1, 0.55, 1);
  cushion.position.y = 0.08;
  g.add(cushion);

  const pointGeo = new THREE.ConeGeometry(0.11, 0.32, 5);
  const orbGeo = new THREE.SphereGeometry(0.06, 8, 6);
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * Math.PI * 2;
    const pt = new THREE.Mesh(pointGeo, goldMat);
    pt.position.set(Math.cos(a) * 0.4, 0.26, Math.sin(a) * 0.4);
    g.add(pt);
    const orb = new THREE.Mesh(orbGeo, goldMat);
    orb.position.set(Math.cos(a) * 0.4, 0.44, Math.sin(a) * 0.4);
    g.add(orb);
  }

  const frontGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), gemMat);
  frontGem.position.set(0, 0.02, 0.45);
  g.add(frontGem);

  g.visible = false;
  return g;
}

/** Shared 3D prop factory used by thrown projectiles, avatar held hands, AND physical draggable parlor props! */
export function createChaosPropMesh(
  kind: VrChaosPropKind,
  tileKind?: TileKind | null,
): THREE.Group {
  return kind === 'slipper'
    ? makeSlipper()
    : kind === 'pie'
      ? makeCreamPie()
      : kind === 'tomato'
        ? makeTomato()
        : kind === 'coffee'
          ? makeCoffeeCup()
          : kind === 'duck' || kind === 'ricochet_duck'
            ? makeRubberDuck()
            : kind === 'boba'
              ? makeBobaCup()
              : kind === 'plunger'
                ? makePlunger()
                : kind === 'cash'
                  ? makeCashBundle()
                  : kind === 'chicken'
                    ? makeRubberChicken()
                    : kind === 'firecracker'
                      ? makeFirecracker()
                      : kind === 'incense'
                        ? makeIncenseBundle()
                        : kind === 'pop_gun'
                          ? makeCartoonRevolver()
                          : kind === 'chair_throw'
                            ? makeFoldingChair()
                            : kind === 'bottle_smash'
                              ? makeGreenBeerBottle()
                              : kind === 'rude_finger'
                                ? makeCensorMosaicHand()
                                : kind === 'blue_shell'
                                  ? makeSpinyBlueShell()
                                  : kind === 'banana_slip'
                                    ? makeBananaPeel()
                                    : kind === 'blooper_ink'
                                      ? makeInkSplatProp()
                                      : kind === 'hot_bomb_toss'
                                        ? makeHotPotatoBomb()
                                        : makeFlyingTileProp(tileKind);
}

/** Wobbling Forehead Plunger stuck right onto a victim's face! */
function makeFacePlungerSplat(): THREE.Group {
  const g = new THREE.Group();
  const plunger = makePlunger();
  plunger.rotation.y = Math.PI;
  plunger.position.set(0, 1.08, 1.38);
  plunger.scale.setScalar(0.86);
  g.add(plunger);
  g.visible = false;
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
    [0.04, 0.82, 1.04, 0.4],
    [-0.36, 1.02, 0.95, 0.2],
    [0.42, 0.72, 0.95, 0.22],
    [-0.24, 0.46, 0.99, 0.18],
    [0.14, 0.34, 1.01, 0.12],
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
    [0.02, 0.8, 1.06, 0.44],
    [-0.38, 0.96, 0.97, 0.24],
    [0.42, 0.76, 0.97, 0.24],
    [-0.18, 0.42, 1.02, 0.2],
    [0.2, 0.34, 1.03, 0.15],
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
  splash1.position.set(-0.08, 0.78, 1.08);
  g.add(splash1);

  const pearlCoords: [number, number, number][] = [
    [-0.28, 0.96, 1.11],
    [0.26, 0.86, 1.12],
    [-0.08, 0.56, 1.13],
    [0.14, 1.1, 1.07],
    [-0.36, 0.62, 1.07],
  ];
  for (const [x, y, z] of pearlCoords) {
    const p = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), pearlMat);
    p.position.set(x, y, z);
    g.add(p);
  }
  g.visible = false;
  return g;
}

function disposeGroupChildren(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0]!;
    group.remove(child);
    child.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mat = obj.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat.dispose();
      }
    });
  }
}

/** Builds custom VR hat & face drip dynamically so friends see your exact outfit across seat rotations! */
function applyStyleToRig(rig: VrAvatarRig, style: VrAvatarStyle): void {
  const key = `${style.hat}|${style.face}|${style.shirtHex}`;
  if (rig.appliedStyleKey === key) return;
  rig.appliedStyleKey = key;

  try {
    rig.shirtMat.color.set(style.shirtHex);
  } catch {
    // ignore invalid hex
  }

  disposeGroupChildren(rig.hatGroup);
  disposeGroupChildren(rig.faceAccGroup);
  rig.propeller = null;

  // 1. Hat drip (glossy Pixar figurine PBR + woven straw sheen + polished brass/steel)!
  if (style.hat === 'propeller') {
    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(1.0, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshPhysicalMaterial({
        color: 0x2563eb,
        roughness: 0.38,
        clearcoat: 0.65,
        clearcoatRoughness: 0.22,
      }),
    );
    cap.position.y = -0.7;
    rig.hatGroup.add(cap);

    const propPivot = new THREE.Group();
    propPivot.position.set(0, 0.36, 0);
    const blade1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.96, 0.05, 0.15),
      new THREE.MeshPhysicalMaterial({ color: 0xfacc15, roughness: 0.26, clearcoat: 0.7 }),
    );
    const blade2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.15, 0.05, 0.96),
      new THREE.MeshPhysicalMaterial({ color: 0xef4444, roughness: 0.26, clearcoat: 0.7 }),
    );
    propPivot.add(blade1, blade2);
    rig.hatGroup.add(propPivot);
    rig.propeller = propPivot;
  } else if (style.hat === 'straw') {
    const hatMat = new THREE.MeshPhysicalMaterial({
      color: 0xf7c336,
      roughness: 0.78,
      sheen: 0.48,
      sheenRoughness: 0.72,
      sheenColor: new THREE.Color(0xfff0be),
    });
    const ribbonMat = new THREE.MeshPhysicalMaterial({
      color: 0xc0392b,
      roughness: 0.58,
      sheen: 0.65,
      sheenColor: new THREE.Color(0xff9b8f),
    });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.38, 1.54, 0.15, 20), hatMat);
    brim.position.y = -0.02;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 1.02, 0.68, 18), hatMat);
    crown.position.y = 0.34;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.01, 1.03, 0.16, 18), ribbonMat);
    band.position.y = 0.09;
    rig.hatGroup.add(brim, crown, band);
  } else if (style.hat === 'cone') {
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.96, 1.65, 18),
      new THREE.MeshPhysicalMaterial({
        color: 0x0ea5e9,
        roughness: 0.36,
        clearcoat: 0.65,
        clearcoatRoughness: 0.22,
      }),
    );
    cone.position.y = 0.66;
    const pom = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 14, 12),
      new THREE.MeshPhysicalMaterial({
        color: 0xf43f5e,
        roughness: 0.62,
        sheen: 0.7,
        sheenColor: new THREE.Color(0xffb4c2),
      }),
    );
    pom.position.y = 1.52;
    rig.hatGroup.add(cone, pom);
  } else if (style.hat === 'dragon_tile') {
    // GIANT Red Dragon (中) Mahjong Tile balanced proudly on their head!!
    const giantTile = makeFlyingTileProp('C');
    giantTile.rotation.x = Math.PI / 2;
    giantTile.position.set(0, 0.52, 0.05);
    giantTile.scale.setScalar(1.38);
    rig.hatGroup.add(giantTile);
  } else if (style.hat === 'crown') {
    const goldMat = new THREE.MeshStandardMaterial({
      color: 0xffcf33,
      roughness: 0.18,
      metalness: 0.92,
      envMapIntensity: 1.45,
    });
    const gemMat = new THREE.MeshPhysicalMaterial({
      color: 0xe11d48,
      roughness: 0.12,
      clearcoat: 1.0,
    });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.88, 0.78, 0.46, 14), goldMat);
    base.position.y = 0.18;
    rig.hatGroup.add(base);
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI * 2;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.46, 8), goldMat);
      spike.position.set(Math.cos(a) * 0.74, 0.58, Math.sin(a) * 0.74);
      rig.hatGroup.add(spike);
    }
    const frontGem = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), gemMat);
    frontGem.position.set(0, 0.2, 0.86);
    rig.hatGroup.add(frontGem);
  } else if (style.hat === 'pot') {
    // Loan Shark Shiny Metal Cooking Pot of Shame!
    const steel = new THREE.MeshStandardMaterial({
      color: 0xd8dde4,
      roughness: 0.18,
      metalness: 0.92,
      envMapIntensity: 1.45,
    });
    const darkHandle = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.48 });
    const potBody = new THREE.Mesh(new THREE.CylinderGeometry(1.04, 0.96, 1.05, 18), steel);
    potBody.position.y = 0.28;
    const potRim = new THREE.Mesh(new THREE.TorusGeometry(1.04, 0.07, 8, 18), steel);
    potRim.rotation.x = Math.PI / 2;
    potRim.position.y = -0.22;
    const handleL = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.055, 6, 12), darkHandle);
    handleL.position.set(-1.12, 0.35, 0);
    const handleR = handleL.clone();
    handleR.position.x = 1.12;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), darkHandle);
    knob.position.y = 0.88;
    rig.hatGroup.add(potBody, potRim, handleL, handleR, knob);
  } else {
    // Cute derpy Frog Hat with twin bulging green eyes!
    const green = new THREE.MeshPhysicalMaterial({
      color: 0x22c55e,
      roughness: 0.38,
      clearcoat: 0.65,
      clearcoatRoughness: 0.22,
    });
    const white = new THREE.MeshPhysicalMaterial({ color: 0xfffdf9, roughness: 0.12, clearcoat: 0.9 });
    const black = new THREE.MeshPhysicalMaterial({ color: 0x0d0d12, roughness: 0.06, clearcoat: 1.0 });
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(1.02, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.54),
      green,
    );
    dome.position.y = -0.68;
    rig.hatGroup.add(dome);
    for (const sx of [-0.52, 0.52]) {
      const bump = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), green);
      bump.position.set(sx, 0.34, 0.12);
      const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), white);
      sclera.position.set(sx, 0.36, 0.36);
      const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), black);
      pupil.position.set(sx, 0.36, 0.52);
      rig.hatGroup.add(bump, sclera, pupil);
    }
  }

  // Sync plush shirt fabric sheen tint with live shirt color!
  if (rig.shirtMat instanceof THREE.MeshPhysicalMaterial) {
    rig.shirtMat.sheenColor.set(style.shirtHex).lerp(new THREE.Color(0xffe8cc), 0.25);
  }

  // 2. Face accessory drip!
  if (style.face === 'shades') {
    const shadesMat = new THREE.MeshPhysicalMaterial({
      color: 0x0d0e14,
      roughness: 0.08,
      metalness: 0.35,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.65,
    });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.28, 0.16), shadesMat);
    frame.position.set(0, 0.96, 1.03);
    rig.faceAccGroup.add(frame);
    rig.baseDerp = 0;
  } else if (style.face === 'stache') {
    const browMat = new THREE.MeshStandardMaterial({ color: 0x1f1713, roughness: 0.65 });
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.78, 0.16, 0.14), browMat);
    stache.position.set(0, 0.56, 0.99);
    const chain = new THREE.Mesh(
      new THREE.TorusGeometry(0.56, 0.08, 8, 20, Math.PI),
      new THREE.MeshStandardMaterial({
        color: 0xf6c930,
        roughness: 0.18,
        metalness: 0.92,
        envMapIntensity: 1.45,
      }),
    );
    chain.position.set(0, -0.38, 0.56);
    chain.rotation.x = 0.55;
    chain.rotation.z = Math.PI;
    rig.faceAccGroup.add(stache, chain);
    rig.baseDerp = 0;
  } else if (style.face === 'clown') {
    const redNose = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 16, 14),
      new THREE.MeshPhysicalMaterial({
        color: 0xef1d2a,
        roughness: 0.14,
        clearcoat: 0.9,
        clearcoatRoughness: 0.12,
      }),
    );
    redNose.position.set(0, 0.72, 1.07);
    const blushMat = new THREE.MeshStandardMaterial({ color: 0xff7aa2, roughness: 0.5 });
    const cL = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), blushMat);
    cL.scale.set(1.1, 0.7, 0.2);
    cL.position.set(-0.62, 0.58, 0.84);
    const cR = cL.clone();
    cR.position.x = 0.62;
    rig.faceAccGroup.add(redNose, cL, cR);
    rig.baseDerp = 0.04;
  } else {
    // Extra-derpy googly crossed eyes!
    rig.baseDerp = 0.08;
  }

  tagSide(rig.hatGroup, rig.side);
  tagSide(rig.faceAccGroup, rig.side);
}

interface SharedAvatarAssets {
  whiteMat: THREE.MeshStandardMaterial;
  pupilMat: THREE.MeshStandardMaterial;
  catchlightMat: THREE.MeshBasicMaterial;
  browMat: THREE.MeshStandardMaterial;
  mouthMat: THREE.MeshStandardMaterial;
  slapMarkMat: THREE.MeshStandardMaterial;
  starMat: THREE.MeshStandardMaterial;
  hitMat: THREE.MeshBasicMaterial;
  torsoGeo: THREE.CapsuleGeometry;
  headGeo: THREE.SphereGeometry;
  hitSphereGeo: THREE.SphereGeometry;
  earGeo: THREE.SphereGeometry;
  scleraGeo: THREE.SphereGeometry;
  pupilGeo: THREE.SphereGeometry;
  catchlightGeo: THREE.SphereGeometry;
  browGeo: THREE.BoxGeometry;
  noseGeo: THREE.SphereGeometry;
  normalMouthGeo: THREE.BoxGeometry;
  shockMouthGeo: THREE.TorusGeometry;
  slapMarkGeo: THREE.SphereGeometry;
  starGeo: THREE.OctahedronGeometry;
}

function createSharedAvatarAssets(quality: ResolvedGraphicsTier): SharedAvatarAssets {
  const isHigh = quality === 'high';
  const isRich = quality !== 'potato';
  const headSegW = isHigh ? 24 : isRich ? 18 : 12;
  const headSegH = isHigh ? 18 : isRich ? 14 : 10;
  return {
    whiteMat: isRich
      ? new THREE.MeshPhysicalMaterial({
          color: 0xebe7de,
          roughness: 0.14,
          clearcoat: 0.85,
          clearcoatRoughness: 0.08,
          envMapIntensity: 1.15,
        })
      : new THREE.MeshStandardMaterial({ color: 0xebe7de, roughness: 0.16 }),
    pupilMat: isRich
      ? new THREE.MeshPhysicalMaterial({
          color: 0x0d0d12,
          roughness: 0.06,
          clearcoat: 1.0,
          clearcoatRoughness: 0.04,
          envMapIntensity: 1.4,
        })
      : new THREE.MeshStandardMaterial({ color: 0x101014, roughness: 0.12 }),
    catchlightMat: new THREE.MeshBasicMaterial({ color: 0xffffff }),
    browMat: new THREE.MeshStandardMaterial({ color: 0x1f1713, roughness: 0.65 }),
    mouthMat: new THREE.MeshStandardMaterial({ color: 0x3b1212, roughness: 0.6 }),
    slapMarkMat: new THREE.MeshStandardMaterial({ color: 0xe62929, roughness: 0.45 }),
    starMat: new THREE.MeshStandardMaterial({
      color: 0xffdf36,
      emissive: 0xaa7600,
      emissiveIntensity: 0.6,
      roughness: 0.22,
    }),
    hitMat: new THREE.MeshBasicMaterial({ visible: false }),
    torsoGeo: new THREE.CapsuleGeometry(0.84, 0.74, isRich ? 8 : 4, isRich ? 18 : 10),
    headGeo: new THREE.SphereGeometry(1.0, headSegW, headSegH),
    hitSphereGeo: new THREE.SphereGeometry(1.12, 8, 6),
    earGeo: new THREE.SphereGeometry(0.24, isRich ? 12 : 8, isRich ? 10 : 6),
    scleraGeo: new THREE.SphereGeometry(0.25, isRich ? 14 : 8, isRich ? 12 : 6),
    pupilGeo: new THREE.SphereGeometry(0.12, isRich ? 10 : 8, isRich ? 8 : 6),
    catchlightGeo: new THREE.SphereGeometry(0.036, 6, 6),
    browGeo: new THREE.BoxGeometry(0.44, 0.11, 0.1),
    noseGeo: new THREE.SphereGeometry(0.15, isRich ? 12 : 8, isRich ? 10 : 6),
    normalMouthGeo: new THREE.BoxGeometry(0.5, 0.11, 0.08),
    shockMouthGeo: new THREE.TorusGeometry(0.18, 0.07, 6, 12),
    slapMarkGeo: new THREE.SphereGeometry(0.24, 8, 6),
    starGeo: new THREE.OctahedronGeometry(0.21, 0),
  };
}

function buildAvatar(side: ChaosSide, shared: SharedAvatarAssets, quality: ResolvedGraphicsTier): VrAvatarRig {
  const isRich = quality !== 'potato';
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const configs: Record<
    ChaosSide,
    {
      pos: THREE.Vector3;
      rotY: number;
      skin: number;
      defaultStyle: VrAvatarStyle;
      phase: number;
    }
  > = {
    top: {
      pos: new THREE.Vector3(0, 0.22, -6.9),
      rotY: 0,
      skin: 0xf0b58a,
      defaultStyle: { hat: 'propeller', face: 'shades', shirtHex: '#b82e24' },
      phase: 0.2,
    },
    left: {
      pos: new THREE.Vector3(-6.85, 0.22, -0.35),
      rotY: Math.PI / 2 - 0.14,
      skin: 0xdfa072,
      defaultStyle: { hat: 'straw', face: 'stache', shirtHex: '#167050' },
      phase: 2.1,
    },
    right: {
      pos: new THREE.Vector3(6.85, 0.22, -0.35),
      rotY: -Math.PI / 2 + 0.14,
      skin: 0xf2c29b,
      defaultStyle: { hat: 'cone', face: 'googly', shirtHex: '#5c35b0' },
      phase: 4.3,
    },
  };

  const cfg = configs[side];
  root.position.copy(cfg.pos);
  root.rotation.y = cfg.rotY;
  root.scale.setScalar(1.12);

  const baseSkinColor = new THREE.Color(cfg.skin);
  // Warm subsurface-like figurine skin + plush woven fabric shirt PBR on High & Balanced!
  const skinMat: THREE.MeshStandardMaterial = isRich
    ? new THREE.MeshPhysicalMaterial({
        color: cfg.skin,
        roughness: 0.50,
        metalness: 0.0,
        sheen: 0.26,
        sheenRoughness: 0.74,
        sheenColor: new THREE.Color(0xe68460),
        clearcoat: 0.08,
        clearcoatRoughness: 0.48,
        envMapIntensity: 0.78,
      })
    : new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.50 });
  const shirtMat: THREE.MeshStandardMaterial = isRich
    ? new THREE.MeshPhysicalMaterial({
        color: cfg.defaultStyle.shirtHex,
        roughness: 0.84,
        metalness: 0.0,
        sheen: 0.45,
        sheenRoughness: 0.78,
        sheenColor: new THREE.Color(cfg.defaultStyle.shirtHex).lerp(new THREE.Color(0xffe8cc), 0.25),
        envMapIntensity: 0.55,
      })
    : new THREE.MeshStandardMaterial({ color: cfg.defaultStyle.shirtHex, roughness: 0.74 });

  const torso = new THREE.Mesh(shared.torsoGeo, shirtMat);
  torso.position.y = 0.72;
  torso.scale.set(1.2, 1.0, 0.8);
  torso.castShadow = isRich;
  bodyGroup.add(torso);

  // Oversized Springy Bobble-Head Pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.7, 0);
  bodyGroup.add(headPivot);

  const head = new THREE.Mesh(shared.headGeo, skinMat);
  head.position.y = 0.82;
  head.scale.set(1.06, 1.02, 0.98);
  head.castShadow = isRich;
  headPivot.add(head);

  // Snug hit-sphere aligned strictly to avatar head (fast 3-sphere raycasting instead of ~250 child meshes!)
  const hitSphere = new THREE.Mesh(shared.hitSphereGeo, shared.hitMat);
  hitSphere.position.set(0, 0.85, 0.05);
  hitSphere.userData.chaosSide = side;
  headPivot.add(hitSphere);

  const earL = new THREE.Mesh(shared.earGeo, skinMat);
  earL.position.set(-1.02, 0.78, -0.02);
  const earR = new THREE.Mesh(shared.earGeo, skinMat);
  earR.position.set(1.02, 0.78, -0.02);
  headPivot.add(earL, earR);

  // Glossy Expressive Pixar Googly Eyes with specular catchlight glint!
  const makeEye = (x: number, pupilOffsetX: number) => {
    const eg = new THREE.Group();
    eg.position.set(x, 0.96, 0.86);
    const sclera = new THREE.Mesh(shared.scleraGeo, shared.whiteMat);
    const pupil = new THREE.Mesh(shared.pupilGeo, shared.pupilMat);
    pupil.position.set(pupilOffsetX, 0, 0.2);
    const glint = new THREE.Mesh(shared.catchlightGeo, shared.catchlightMat);
    glint.position.set(0.045, 0.045, 0.095);
    pupil.add(glint);
    eg.add(sclera, pupil);
    return { eg, pupil };
  };
  const leftEyeBuild = makeEye(-0.36, 0);
  const rightEyeBuild = makeEye(0.36, 0);
  headPivot.add(leftEyeBuild.eg, rightEyeBuild.eg);

  const leftBrow = new THREE.Mesh(shared.browGeo, shared.browMat);
  leftBrow.position.set(-0.36, 1.32, 0.9);
  const rightBrow = new THREE.Mesh(shared.browGeo, shared.browMat);
  rightBrow.position.set(0.36, 1.32, 0.9);
  headPivot.add(leftBrow, rightBrow);

  const nose = new THREE.Mesh(shared.noseGeo, skinMat);
  nose.position.set(0, 0.72, 1.0);
  headPivot.add(nose);

  const normalMouth = new THREE.Mesh(shared.normalMouthGeo, shared.mouthMat);
  normalMouth.position.set(0, 0.38, 0.92);
  const shockMouth = new THREE.Mesh(shared.shockMouthGeo, shared.mouthMat);
  shockMouth.position.set(0, 0.38, 0.95);
  shockMouth.visible = false;
  headPivot.add(normalMouth, shockMouth);

  // Dynamic Face Accessories & Hat Drip Groups
  const faceAccGroup = new THREE.Group();
  headPivot.add(faceAccGroup);

  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.64, 0);
  headPivot.add(hatGroup);

  const slapMark = new THREE.Mesh(shared.slapMarkGeo, shared.slapMarkMat);
  slapMark.scale.set(1.2, 0.85, 0.2);
  slapMark.position.set(0.52, 0.62, 0.86);
  slapMark.visible = false;
  headPivot.add(slapMark);

  // Orbiting Golden Cartoon Dizzy Stars Halo
  const starsGroup = new THREE.Group();
  starsGroup.position.set(0, 2.15, 0);
  starsGroup.visible = false;
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(shared.starGeo, shared.starMat);
    star.position.set(Math.cos(angle) * 1.25, 0, Math.sin(angle) * 1.25);
    starsGroup.add(star);
  }
  headPivot.add(starsGroup);

  const leftHand = makeVrMitten(0xebe2d3, isRich);
  leftHand.position.set(-1.38, 1.32, 0.96);

  const rightHand = makeVrMitten(0xebe2d3, isRich);
  rightHand.position.set(1.38, 1.32, 0.96);
  const heldPropGroup = new THREE.Group();
  heldPropGroup.position.set(0, 0.34, 0.28);
  rightHand.add(heldPropGroup);
  bodyGroup.add(leftHand, rightHand);

  const rig: VrAvatarRig = {
    side,
    root,
    bodyGroup,
    headPivot,
    hitSphere,
    hatGroup,
    leaderCrownGroup: null,
    faceAccGroup,
    propeller: null,
    skinMat,
    shirtMat,
    baseSkinColor,
    appliedStyleKey: '',
    leftEye: leftEyeBuild.eg,
    rightEye: rightEyeBuild.eg,
    leftPupil: leftEyeBuild.pupil,
    rightPupil: rightEyeBuild.pupil,
    baseDerp: 0,
    leftBrow,
    rightBrow,
    normalMouth,
    shockMouth,
    leftHand,
    rightHand,
    heldPropGroup,
    heldPropKind: null,
    rantMegaphone: null,
    censorHandMesh: null,
    rantBubble: null,
    presenceActivity: 'idle',
    aimSide: null,
    lookX: 0,
    lookY: 0,
    roamActive: false,
    roamTargetPos: cfg.pos.clone(),
    roamTargetRotY: cfg.rotY,
    roofJumpAge: -1,
    roofJumpWarned: false,
    windowYeetAge: -1,
    windowYeetShattered: false,
    windowYeetTargetX: 8.6,
    windowYeetOnShatter: null,
    windowYeetRecovered: false,
    emote: null,
    gunBlastTime: 0,
    gunBlastDuration: 2.2,
    gunBlastOffset: new THREE.Vector3(),
    rantTime: 0,
    rudeFingerTime: 0,
    starsGroup,
    pieSplat: null,
    tomatoSplat: null,
    coffeeSplat: null,
    bobaSplat: null,
    plungerSplat: null,
    slapMark,
    hitTime: 0,
    hitDuration: 2.45,
    hitDir: 1,
    uppercutTime: 0,
    launchTime: 0,
    launchDuration: 1.4,
    launchPower: 1,
    launchSpinDir: 1,
    victoryTime: 0,
    jumpTime: 0,
    jumpDuration: 0.76,
    chairSpinTime: 0,
    hatFireTime: 0,
    pieSplatTime: 0,
    tomatoSplatTime: 0,
    coffeeSplatTime: 0,
    bobaSplatTime: 0,
    plungerTime: 0,
    slapMarkTime: 0,
    rageLevel: 0,
    rageTimer: 0,
    steamCooldown: 0,
    chibiTimer: 0,
    starAuraTimer: 0,
    crownPopTimer: 0,
    phaseOffset: cfg.phase,
    basePos: cfg.pos.clone(),
    baseRotY: cfg.rotY,
  };

  applyStyleToRig(rig, cfg.defaultStyle);
  tagSide(root, side);
  return rig;
}

function getSideOriginPos(side: ChaosSide | 'bottom', avatars?: Record<ChaosSide, VrAvatarRig>): THREE.Vector3 {
  if (side === 'bottom') return new THREE.Vector3(1.8, 2.5, 5.4);
  if (avatars) {
    const p = avatars[side].root.position;
    return new THREE.Vector3(p.x, p.y + 2.35, p.z);
  }
  if (side === 'top') return new THREE.Vector3(0, 2.5, -5.2);
  if (side === 'left') return new THREE.Vector3(-5.2, 2.5, -0.35);
  return new THREE.Vector3(5.2, 2.5, -0.35);
}

function getTargetFacePos(side: ChaosSide | 'bottom', avatars?: Record<ChaosSide, VrAvatarRig>): THREE.Vector3 {
  if (side === 'bottom') return new THREE.Vector3(0, 6.2, 14.5);
  if (avatars) {
    const p = avatars[side].root.position;
    return new THREE.Vector3(p.x, p.y + 2.55, p.z);
  }
  if (side === 'top') return new THREE.Vector3(0, 2.75, -5.4);
  if (side === 'left') return new THREE.Vector3(-5.4, 2.75, -0.35);
  return new THREE.Vector3(5.4, 2.75, -0.35);
}

export function createVrChaosSystem(options?: {
  lightweight?: boolean;
  quality?: ResolvedGraphicsTier;
}): VrChaosSystem {
  const quality: ResolvedGraphicsTier =
    options?.quality ?? (options?.lightweight ? 'balanced' : 'high');
  const lightweight = quality === 'potato';
  const isRich = !lightweight;
  const group = new THREE.Group();
  const sharedAvatarAssets = createSharedAvatarAssets(quality);
  const avatars: Record<ChaosSide, VrAvatarRig> = {
    top: buildAvatar('top', sharedAvatarAssets, quality),
    left: buildAvatar('left', sharedAvatarAssets, quality),
    right: buildAvatar('right', sharedAvatarAssets, quality),
  };
  const avatarRoots: THREE.Object3D[] = [avatars.top.root, avatars.left.root, avatars.right.root];
  const avatarHitProxies: THREE.Object3D[] = [
    avatars.top.hitSphere,
    avatars.left.hitSphere,
    avatars.right.hitSphere,
  ];
  group.add(avatars.top.root, avatars.left.root, avatars.right.root);

  // PokerStars-VR style floating POV Player Mittens resting near bottom corners of the table!
  const povHandsGroup = new THREE.Group();
  const povLeft = makeVrMitten(0xebe2d3, isRich);
  povLeft.position.set(-4.35, 1.05, 5.45);
  povLeft.rotation.set(-0.25, 0.35, 0.12);
  povLeft.scale.setScalar(1.25);

  const povRight = makeVrMitten(0xebe2d3, isRich);
  povRight.position.set(4.35, 1.05, 5.45);
  povRight.rotation.set(-0.25, -0.35, -0.12);
  povRight.scale.set(-1.25, 1.25, 1.25);
  povHandsGroup.add(povLeft, povRight);
  group.add(povHandsGroup);

  // Lazy-built rare props (POV Revolver + BANG! canvas, Hot Potato Bomb, Roulette Revolver) — 0 cost on Frame 0!
  let povWeaponGroup: THREE.Group | null = null;
  let bangFlash: THREE.Sprite | null = null;
  let smokeRing: THREE.Mesh | null = null;
  let smokeRingMat: THREE.MeshBasicMaterial | null = null;
  const ensurePovWeapon = () => {
    if (povWeaponGroup) return;
    povWeaponGroup = new THREE.Group();
    const povRevolver = makeCartoonRevolver();
    povRevolver.scale.setScalar(1.45);
    povWeaponGroup.add(povRevolver);
    bangFlash = makeComicSpeechSprite('BANG!', 'bang');
    bangFlash.position.set(0, 0.42, -1.95);
    bangFlash.visible = false;
    povWeaponGroup.add(bangFlash);
    smokeRingMat = new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
      transparent: true,
      opacity: 0.78,
    });
    smokeRing = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.08, 8, 16), smokeRingMat);
    smokeRing.position.set(0, 0.35, -1.8);
    smokeRing.visible = false;
    povWeaponGroup.add(smokeRing);
    povWeaponGroup.visible = false;
    group.add(povWeaponGroup);
  };

  let floatingBombMesh: THREE.Group | null = null;
  const ensureFloatingBomb = (): THREE.Group => {
    if (!floatingBombMesh) {
      floatingBombMesh = makeHotPotatoBomb();
      floatingBombMesh.scale.setScalar(1.35);
      floatingBombMesh.visible = false;
      group.add(floatingBombMesh);
    }
    return floatingBombMesh;
  };

  let rouletteGunMesh: THREE.Group | null = null;
  const ensureRouletteGun = (): THREE.Group => {
    if (!rouletteGunMesh) {
      rouletteGunMesh = makeCartoonRevolver();
      rouletteGunMesh.scale.setScalar(1.65);
      rouletteGunMesh.position.set(0, 3.05, 0);
      rouletteGunMesh.visible = false;
      group.add(rouletteGunMesh);
    }
    return rouletteGunMesh;
  };

  const ensureLeaderCrown = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.leaderCrownGroup) {
      const crown = makeFloatingGoldCrown();
      crown.position.set(0, 2.68, 0);
      rig.headPivot.add(crown);
      rig.leaderCrownGroup = crown;
    }
    return rig.leaderCrownGroup;
  };
  const ensurePieSplat = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.pieSplat) {
      rig.pieSplat = makeFacePieSplat();
      rig.headPivot.add(rig.pieSplat);
    }
    return rig.pieSplat;
  };
  const ensureTomatoSplat = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.tomatoSplat) {
      rig.tomatoSplat = makeFaceTomatoSplat();
      rig.headPivot.add(rig.tomatoSplat);
    }
    return rig.tomatoSplat;
  };
  const ensureCoffeeSplat = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.coffeeSplat) {
      rig.coffeeSplat = makeFaceCoffeeSplat();
      rig.headPivot.add(rig.coffeeSplat);
    }
    return rig.coffeeSplat;
  };
  const ensureBobaSplat = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.bobaSplat) {
      rig.bobaSplat = makeFaceBobaSplat();
      rig.headPivot.add(rig.bobaSplat);
    }
    return rig.bobaSplat;
  };
  const ensurePlungerSplat = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.plungerSplat) {
      rig.plungerSplat = makeFacePlungerSplat();
      rig.headPivot.add(rig.plungerSplat);
    }
    return rig.plungerSplat;
  };
  const ensureRantMegaphone = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.rantMegaphone) {
      const mega = makeMiniMegaphone();
      mega.position.set(0.18, 0.32, 0.35);
      rig.leftHand.add(mega);
      rig.rantMegaphone = mega;
    }
    return rig.rantMegaphone;
  };
  const ensureCensorHand = (rig: VrAvatarRig): THREE.Group => {
    if (!rig.censorHandMesh) {
      const hand = makeCensorMosaicHand();
      hand.position.set(0, 0.42, 0.36);
      hand.visible = false;
      rig.rightHand.add(hand);
      rig.censorHandMesh = hand;
    }
    return rig.censorHandMesh;
  };

  const projectilesGroup = new THREE.Group();
  const particlesGroup = new THREE.Group();
  group.add(projectilesGroup, particlesGroup);

  // Pooled MeshBasicMaterial cache for opaque burst/confetti particles (zero per-particle shader/material allocs!)
  const pooledParticleMats = new Map<number, THREE.MeshBasicMaterial>();
  const getPooledParticleMat = (color: number): THREE.MeshBasicMaterial => {
    let mat = pooledParticleMats.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color });
      mat.userData.pooledParticleMat = true;
      pooledParticleMats.set(color, mat);
    }
    return mat;
  };
  const disposeParticleMatIfOwned = (mat: THREE.Material) => {
    if (!mat.userData?.pooledParticleMat) mat.dispose();
  };

  // Shared lightweight geometries for comic bursts, confetti, cash bills & table-flip tiles (zero GC churn!)
  const sharedDropGeo = new THREE.SphereGeometry(0.13, 6, 6);
  const sharedStarGeo = new THREE.OctahedronGeometry(0.17, 0);
  const sharedConfettiGeo = new THREE.BoxGeometry(0.26, 0.03, 0.16);
  const sharedMiniTileGeo = new THREE.BoxGeometry(0.36, 0.22, 0.48);
  const particles: ChaosParticle[] = [];

  let nextProjId = 1;
  let povThrowTimer = 0;
  let povThrowDuration = 0.34;
  let povThrowAimX = 0;
  let povSlamTimer = 0;
  let povFlipTimer = 0;
  let povFlipDuration = 1.15;
  let povFlipZeroG = false;
  let povLaunchTimer = 0;
  let povLaunchDuration = 1.35;
  let povLaunchPower = 1;
  let povGunTimer = 0;
  let povGunTargetX = 0;
  let tableHopTimer = 0;
  let tableHopDuration = 0.32;
  let pointerAimX = 0;
  let pointerAimY = 0;
  let currentLeaderSide: ChaosSide | null = null;
  let bombHolderSide: ChaosSide | 'bottom' | null = null;
  let bombUrgency = 0;
  let rouletteAimSide: ChaosSide | 'bottom' | null = null;
  let rouletteTargetYaw = 0;
  const MAX_PARTICLES = 140;
  const tmpColor = new THREE.Color();
  const tmpLocal = new THREE.Vector3();
  const tmpDir = new THREE.Vector3();
  const tmpPerp = new THREE.Vector3();

  const pushParticleCapped = (pt: ChaosParticle) => {
    if (particles.length >= MAX_PARTICLES) {
      const oldest = particles.shift()!;
      particlesGroup.remove(oldest.mesh);
      disposeParticleMatIfOwned(oldest.mesh.material as THREE.Material);
    }
    particles.push(pt);
  };

  const spawnBurst = (pos: THREE.Vector3, style: VrHitStyle) => {
    const configs: Record<
      VrHitStyle,
      { colors: number[]; shape: 'drop' | 'star' | 'bill'; count: number; scale: number; smoke?: boolean }
    > = {
      pie: { colors: [0xfffef9, 0xfff7e6, 0xe61c2c], shape: 'drop', count: 14, scale: 1.35 },
      tomato: { colors: [0xe61919, 0xb80f0f, 0xffd166], shape: 'drop', count: 14, scale: 1.1 },
      coffee: { colors: [0x3b1d0c, 0x6b3a1e, 0xe6c8a3], shape: 'drop', count: 15, scale: 1.12 },
      boba: { colors: [0xdba063, 0x1c110c, 0x26160f], shape: 'drop', count: 13, scale: 1.0 },
      duck: { colors: [0xffdc2e, 0xf97316, 0xfff59d], shape: 'star', count: 11, scale: 1.0 },
      ricochet_duck: { colors: [0xffdc2e, 0x38bdf8, 0xf97316], shape: 'star', count: 12, scale: 1.05 },
      chicken: { colors: [0xffe02b, 0xef4444, 0xf97316], shape: 'star', count: 13, scale: 1.1 },
      plunger: { colors: [0xcc2936, 0xfef08a, 0xffffff], shape: 'star', count: 11, scale: 1.05 },
      cash: { colors: [0x22c55e, 0x16a34a, 0xfacc15], shape: 'bill', count: 18, scale: 1.55 },
      slipper: { colors: [0x2563eb, 0xffdf36, 0xff5a36], shape: 'star', count: 13, scale: 1.15 },
      slap: { colors: [0xffdf36, 0xff6b35, 0xffffff], shape: 'star', count: 12, scale: 1.1 },
      boxing_punch: { colors: [0xffdf36, 0xef233c, 0xffffff], shape: 'star', count: 18, scale: 1.35 },
      tile_bonk: { colors: [0xffdf36, 0x22c55e, 0xfaf5e8], shape: 'star', count: 12, scale: 1.05 },
      firecracker: { colors: [0xef4444, 0xff9f1c, 0xd4d4d8, 0xa1a1aa], shape: 'drop', count: 22, scale: 2.2, smoke: true },
      incense: { colors: [0xfef08a, 0xd4d4d8, 0xf97316], shape: 'drop', count: 14, scale: 1.5, smoke: true },
      pop_gun: { colors: [0xfde047, 0xff5a1f, 0xffffff, 0xe2e8f0], shape: 'star', count: 22, scale: 1.4 },
      chair_throw: { colors: [0xd1d5db, 0xfacc15, 0xef4444], shape: 'star', count: 18, scale: 1.3 },
      bottle_smash: { colors: [0x22c55e, 0x4ade80, 0xbbf7d0, 0xfef08a], shape: 'star', count: 24, scale: 1.12 },
      rude_finger: { colors: [0xf43f5e, 0xfde047, 0xf8fafc], shape: 'bill', count: 14, scale: 1.2 },
      blue_shell: { colors: [0x2563eb, 0x38bdf8, 0xfef08a, 0xffffff], shape: 'star', count: 26, scale: 1.48 },
      banana_slip: { colors: [0xfacc15, 0xfde047, 0xf97316], shape: 'star', count: 14, scale: 1.15 },
      blooper_ink: { colors: [0x0f172a, 0x1e1b4b, 0x312e81], shape: 'drop', count: 18, scale: 1.32 },
      hot_bomb_toss: { colors: [0xf97316, 0xef4444, 0xfde047, 0x1e293b], shape: 'drop', count: 26, scale: 1.85, smoke: true },
    };
    const cfg = configs[style];
    const geo =
      cfg.shape === 'bill'
        ? sharedConfettiGeo
        : cfg.shape === 'star'
          ? sharedStarGeo
          : sharedDropGeo;

    const burstCount = lightweight ? Math.max(6, Math.round(cfg.count * 0.55)) : cfg.count;
    for (let i = 0; i < burstCount; i += 1) {
      const color = cfg.colors[i % cfg.colors.length]!;
      const mat = cfg.smoke
        ? new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82 })
        : getPooledParticleMat(color);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(pos);
      const scale = cfg.scale * (0.7 + Math.random() * 0.75);
      mesh.scale.setScalar(scale);
      particlesGroup.add(mesh);

      const angle = (i / cfg.count) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const speed = (cfg.smoke ? 1.4 : cfg.shape === 'bill' ? 1.8 : 2.6) + Math.random() * (cfg.smoke ? 2.1 : 3.8);
      pushParticleCapped({
        mesh,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          (cfg.smoke ? 1.6 : cfg.shape === 'bill' ? 3.2 : 2.1) + Math.random() * (cfg.smoke ? 1.8 : 3.2),
          Math.sin(angle) * speed,
        ),
        gravity: cfg.smoke ? -0.45 : cfg.shape === 'bill' ? 3.6 : 11.5,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
          (Math.random() - 0.5) * 14,
        ),
        age: 0,
        life: cfg.smoke ? 2.4 + Math.random() * 1.4 : cfg.shape === 'bill' ? 1.35 + Math.random() * 0.5 : 0.52 + Math.random() * 0.35,
        baseScale: scale,
        grow: Boolean(cfg.smoke),
        flutter: cfg.shape === 'bill',
      });
    }
  };

  const spawnRainbowConfetti = (origin: THREE.Vector3, count = 40) => {
    const palette = [0xff4d6d, 0xffbe0b, 0x3a86ff, 0x06d6a0, 0x9b5de5, 0xffffff];
    const finalCount = lightweight ? Math.max(14, Math.round(count * 0.55)) : count;
    for (let i = 0; i < finalCount; i += 1) {
      const color = palette[i % palette.length]!;
      const mat = getPooledParticleMat(color);
      const mesh = new THREE.Mesh(sharedConfettiGeo, mat);
      mesh.position.copy(origin);
      const scale = 1.15 + Math.random() * 0.9;
      mesh.scale.setScalar(scale);
      particlesGroup.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const spd = 1.4 + Math.random() * 4.5;
      pushParticleCapped({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 4.8 + Math.random() * 4.5, Math.sin(angle) * spd),
        gravity: 5.2,
        spin: new THREE.Vector3(
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
          (Math.random() - 0.5) * 16,
        ),
        age: 0,
        life: 1.65 + Math.random() * 0.65,
        baseScale: scale,
        flutter: true,
      });
    }
  };

  const spawnRageSteam = (rig: VrAvatarRig, isFire = false) => {
    rig.headPivot.updateWorldMatrix(true, false);
    const points = isFire
      ? [new THREE.Vector3(0, 1.95, 0).applyMatrix4(rig.headPivot.matrixWorld)]
      : [
          new THREE.Vector3(-1.12, 0.9, 0).applyMatrix4(rig.headPivot.matrixWorld),
          new THREE.Vector3(1.12, 0.9, 0).applyMatrix4(rig.headPivot.matrixWorld),
        ];
    for (const [idx, pos] of points.entries()) {
      const mat = new THREE.MeshBasicMaterial({
        color: isFire ? (Math.random() < 0.5 ? 0xff5a1f : 0xffd166) : 0xf4f4f6,
        transparent: true,
        opacity: 0.82,
      });
      const mesh = new THREE.Mesh(sharedDropGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(isFire ? 1.15 : 0.8);
      particlesGroup.add(mesh);

      const outDir = isFire
        ? new THREE.Vector3((Math.random() - 0.5) * 0.8, 3.1, (Math.random() - 0.5) * 0.8)
        : new THREE.Vector3(idx === 0 ? -1.4 : 1.4, 2.3, 0).applyAxisAngle(
            new THREE.Vector3(0, 1, 0),
            rig.baseRotY,
          );
      pushParticleCapped({
        mesh,
        vel: outDir,
        gravity: -1.8, // steam & flames float UP!
        spin: new THREE.Vector3(0, 0, 0),
        age: 0,
        life: isFire ? 0.55 : 0.65,
        baseScale: isFire ? 1.25 : 0.95,
        grow: true,
      });
    }
  };

  const clearRantBubble = (rig: VrAvatarRig) => {
    if (!rig.rantBubble) return;
    rig.headPivot.remove(rig.rantBubble);
    const mat = rig.rantBubble.material as THREE.SpriteMaterial;
    mat.map?.dispose();
    mat.dispose();
    rig.rantBubble = null;
  };

  const system: VrChaosSystem = {
    group,
    avatars,
    avatarRoots,
    avatarHitProxies,
    povHandsGroup,
    projectilesGroup,
    projectiles: [],
    cameraShakeTime: 0,
    cameraShakePower: 0,

    applyAvatarStyle(side, style) {
      if (!style) return;
      applyStyleToRig(avatars[side], style);
    },

    getAvatarWorldPos(side) {
      return getTargetFacePos(side, avatars);
    },

    triggerHit(side: ChaosSide, dir = 1, style: VrHitStyle = 'slap', igniteHat = false) {
      const rig = avatars[side];
      rig.hitTime = 2.45;
      rig.hitDuration = 2.45;
      rig.hitDir = dir >= 0 ? 1 : -1;
      rig.starsGroup.visible = true;
      rig.shockMouth.visible = true;
      rig.normalMouth.visible = false;

      if (style === 'boxing_punch' || style === 'chair_throw') {
        rig.uppercutTime = 1.15;
        rig.jumpDuration = 0.72;
        rig.jumpTime = Math.max(rig.jumpTime, 0.72);
      } else if (style === 'incense' && igniteHat) {
        rig.hatFireTime = 5.5;
      }

      // Escalate cartoon rage meter!
      rig.rageLevel = Math.min(4, rig.rageLevel + (style === 'boxing_punch' || style === 'bottle_smash' || style === 'chair_throw' ? 2 : 1));
      rig.rageTimer = 8.5;

      // Apply persistent 3D face splats (lazy-built on first impact!)
      if (style === 'pie') {
        rig.pieSplatTime = 4.2;
        ensurePieSplat(rig).visible = true;
      } else if (style === 'tomato') {
        rig.tomatoSplatTime = 3.8;
        ensureTomatoSplat(rig).visible = true;
      } else if (style === 'coffee') {
        rig.coffeeSplatTime = 4.0;
        ensureCoffeeSplat(rig).visible = true;
        rig.rageLevel = Math.max(rig.rageLevel, 2);
      } else if (style === 'boba') {
        rig.bobaSplatTime = 3.4;
        ensureBobaSplat(rig).visible = true;
      } else if (style === 'plunger') {
        rig.plungerTime = 4.4;
        ensurePlungerSplat(rig).visible = true;
      } else if (style === 'slap' || style === 'slipper' || style === 'boxing_punch') {
        rig.slapMarkTime = 3.0;
        rig.slapMark.visible = true;
        rig.slapMark.position.x = dir >= 0 ? 0.52 : -0.52;
      }

      spawnBurst(getTargetFacePos(side, avatars), style);
    },

    /** VR Parlor 4.0: Cartoon Revolver Blast! Blasts victim backward out of their chair into the wall with spinning stars! */
    triggerGunBlast(side: ChaosSide, fromPos?: THREE.Vector3 | null) {
      const rig = avatars[side];
      const facePos = getTargetFacePos(side, avatars);
      const knockDir = fromPos
        ? new THREE.Vector3().subVectors(facePos, fromPos).setY(0)
        : new THREE.Vector3(side === 'left' ? -1 : side === 'right' ? 1 : 0, 0, side === 'top' ? -1 : 0);
      if (knockDir.lengthSq() < 0.01) {
        knockDir.set(0, 0, -1);
      }
      knockDir.normalize().multiplyScalar(4.4);
      rig.gunBlastOffset.copy(knockDir);
      rig.gunBlastDuration = 2.25;
      rig.gunBlastTime = 2.25;
      rig.hitDuration = 2.6;
      rig.hitTime = Math.max(rig.hitTime, 2.6);
      rig.rageLevel = 4;
      rig.rageTimer = 9.5;
      rig.starsGroup.visible = true;
      rig.shockMouth.visible = true;
      rig.normalMouth.visible = false;
      system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.42);
      system.cameraShakePower = Math.max(system.cameraShakePower, 0.32);
      spawnBurst(facePos, 'pop_gun');
    },

    /** VR Parlor 4.0: POV Chrome Cartoon Revolver recoil + comic "BANG!" starburst + smoke ring! */
    triggerPovGunShot(targetSide: ChaosSide | 'bottom') {
      ensurePovWeapon();
      povGunTimer = 0.65;
      povGunTargetX = targetSide === 'left' ? -1.45 : targetSide === 'right' ? 1.45 : 0;
      if (povWeaponGroup) povWeaponGroup.visible = true;
      if (bangFlash) bangFlash.visible = true;
      if (smokeRing && smokeRingMat) {
        smokeRing.visible = true;
        smokeRing.position.set(0, 0.35, -1.8);
        smokeRing.scale.setScalar(0.6);
        smokeRingMat.opacity = 0.82;
      }
      system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.28);
      system.cameraShakePower = Math.max(system.cameraShakePower, 0.22);
    },

    /** VR Parlor 4.0: Bleeped Cantonese/Singlish Megaphone Rage Rant with floating 3D comic speech bubble! */
    triggerRant(side: ChaosSide, text: string) {
      const rig = avatars[side];
      clearRantBubble(rig);
      const bubble = makeComicSpeechSprite(text, 'rant');
      bubble.position.set(0, 3.35, 0.35);
      rig.headPivot.add(bubble);
      rig.rantBubble = bubble;
      rig.rantTime = 3.0;
      ensureRantMegaphone(rig).visible = true;
      rig.rageLevel = 4;
      rig.rageTimer = 7.5;
      spawnRageSteam(rig, false);
    },

    /** VR Parlor 4.0: Pixelated 3D Mosaic Censor Hand gesture! */
    triggerRudeFinger(side: ChaosSide) {
      const rig = avatars[side];
      rig.rudeFingerTime = 2.6;
      ensureCensorHand(rig).visible = true;
      rig.rageLevel = Math.max(rig.rageLevel, 2);
      rig.rageTimer = Math.max(rig.rageTimer, 5.0);
      spawnBurst(getTargetFacePos(side, avatars), 'rude_finger');
    },

    /** PENG / KONG Sky-Launch! Blasts an opponent wildly spinning into orbit before crashing back into their chair!! */
    triggerSkyLaunch(side: ChaosSide, power = 1) {
      const rig = avatars[side];
      rig.launchDuration = power > 1.15 ? 1.65 : 1.38;
      rig.launchTime = rig.launchDuration;
      rig.launchPower = power;
      rig.launchSpinDir = Math.random() < 0.5 ? 1 : -1;
      rig.hitDuration = 2.55;
      rig.hitTime = Math.max(rig.hitTime, 2.55);
      rig.rageLevel = Math.min(4, rig.rageLevel + 2);
      rig.rageTimer = 9.0;
      rig.starsGroup.visible = true;
      rig.shockMouth.visible = true;
      rig.normalMouth.visible = false;
      system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.36);
      system.cameraShakePower = Math.max(system.cameraShakePower, 0.24 * power);
      spawnBurst(getTargetFacePos(side, avatars), 'boxing_punch');
    },

    /** If YOU get PENG'd or KONG'd, rocket YOUR POV camera momentarily skyward & drop back cleanly! */
    triggerPovLaunch(power = 1) {
      povLaunchDuration = power > 1.15 ? 1.5 : 1.25;
      povLaunchTimer = povLaunchDuration;
      povLaunchPower = power;
      system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.42);
      system.cameraShakePower = Math.max(system.cameraShakePower, 0.26 * power);
    },

    /** Pure POV camera recoil when YOU get hit (NEVER makes the opponent avatars jump!). */
    triggerPovRecoil(power = 0.24) {
      system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.36);
      system.cameraShakePower = Math.max(system.cameraShakePower, power);
    },

    triggerVictoryConfetti(side) {
      const origin =
        side === 'bottom'
          ? new THREE.Vector3(0, 2.6, 4.2)
          : getTargetFacePos(side, avatars).clone().add(new THREE.Vector3(0, 1.1, 0));
      spawnRainbowConfetti(origin, 46);
      if (side !== 'bottom') {
        avatars[side].victoryTime = 2.6;
        avatars[side].rageLevel = 0;
        avatars[side].rageTimer = 0;
      }
    },

    triggerDealInMeltdown(side) {
      if (side === 'bottom') {
        system.triggerPovLaunch(1.2);
      } else {
        avatars[side].rageLevel = 4;
        avatars[side].rageTimer = 10.0;
        system.triggerSkyLaunch(side, 1.25);
      }
    },

    triggerTableSlam() {
      system.cameraShakeTime = 0.42;
      system.cameraShakePower = 0.3;
      povSlamTimer = 0.36;
      tableHopDuration = 0.32;
      tableHopTimer = 0.32;
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        avatars[side].jumpDuration = 0.76;
        avatars[side].jumpTime = 0.76;
      }
    },

    /** Hold-to-FLIP THE TABLE (掀桌!!): supports dramatic 1× Zero-G Slow-Mo floating tiles + VHS rewind! */
    triggerTableFlip(slowMoZeroG = false) {
      system.cameraShakeTime = slowMoZeroG ? 1.05 : 0.78;
      system.cameraShakePower = 0.42;
      povFlipDuration = slowMoZeroG ? 2.15 : 1.15;
      povFlipTimer = povFlipDuration;
      povFlipZeroG = slowMoZeroG;
      tableHopDuration = slowMoZeroG ? 1.95 : 0.85;
      tableHopTimer = tableHopDuration;
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        avatars[side].jumpDuration = slowMoZeroG ? 1.85 : 1.15;
        avatars[side].jumpTime = avatars[side].jumpDuration;
        avatars[side].hitDuration = 1.9;
        avatars[side].hitTime = Math.max(avatars[side].hitTime, 1.9);
        avatars[side].shockMouth.visible = true;
        avatars[side].normalMouth.visible = false;
        avatars[side].rageLevel = Math.min(4, avatars[side].rageLevel + 1);
        avatars[side].rageTimer = 7.0;
      }

      // Burst 26 temporary flying 3D mini Mahjong tiles & dice into the air (Zero-G float on first flip!)
      for (let i = 0; i < 26; i += 1) {
        const isIvory = i % 3 !== 0;
        const mat = new THREE.MeshStandardMaterial({
          color: isIvory ? 0xfbf4e4 : 0x168058,
          roughness: 0.35,
        });
        const mesh = new THREE.Mesh(sharedMiniTileGeo, mat);
        mesh.position.set(
          (Math.random() - 0.5) * 7.2,
          0.35 + Math.random() * 0.4,
          (Math.random() - 0.5) * 6.8,
        );
        const scale = 0.9 + Math.random() * 0.45;
        mesh.scale.setScalar(scale);
        particlesGroup.add(mesh);

        pushParticleCapped({
          mesh,
          vel: new THREE.Vector3(
            (Math.random() - 0.5) * (slowMoZeroG ? 2.8 : 5.2),
            slowMoZeroG ? 2.8 + Math.random() * 2.2 : 6.5 + Math.random() * 5.0,
            (slowMoZeroG ? -1.0 : -2.0) + (Math.random() - 0.5) * 4.5,
          ),
          gravity: slowMoZeroG ? 1.6 : 13.5,
          spin: new THREE.Vector3(
            (Math.random() - 0.5) * (slowMoZeroG ? 5 : 18),
            (Math.random() - 0.5) * (slowMoZeroG ? 5 : 18),
            (Math.random() - 0.5) * (slowMoZeroG ? 5 : 18),
          ),
          age: 0,
          life: slowMoZeroG ? 2.15 + Math.random() * 0.3 : 1.15 + Math.random() * 0.45,
          baseScale: scale,
        });
      }
    },

    triggerChairSpin(side) {
      avatars[side].chairSpinTime = 2.4;
      avatars[side].rageLevel = Math.min(4, avatars[side].rageLevel + 1);
      avatars[side].rageTimer = 6.0;
    },

    triggerHatFire(side) {
      avatars[side].hatFireTime = 5.5;
    },

    setLeaderSide(side) {
      if (currentLeaderSide === side) return;
      currentLeaderSide = side;
      for (const s of ['top', 'left', 'right'] as ChaosSide[]) {
        const rig = avatars[s];
        const isNowLeader = s === side;
        if (isNowLeader) {
          ensureLeaderCrown(rig).visible = true;
          rig.crownPopTimer = 0.55;
          spawnBurst(getTargetFacePos(s, avatars).clone().add(new THREE.Vector3(0, 1.3, 0)), 'cash');
        } else if (rig.leaderCrownGroup) {
          rig.leaderCrownGroup.visible = false;
        }
      }
    },

    triggerChibiShrink(sides, durationSec = 9.0) {
      for (const s of sides) {
        const rig = avatars[s];
        if (!rig) continue;
        rig.chibiTimer = Math.max(rig.chibiTimer, durationSec);
        rig.hitDuration = 1.4;
        rig.hitTime = Math.max(rig.hitTime, 1.4);
        rig.shockMouth.visible = true;
        rig.normalMouth.visible = false;
        spawnBurst(getTargetFacePos(s, avatars), 'blue_shell');
      }
      system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.32);
      system.cameraShakePower = Math.max(system.cameraShakePower, 0.24);
    },

    triggerStarShield(side, durationSec = 10.0) {
      const rig = avatars[side];
      if (!rig) return;
      rig.starAuraTimer = Math.max(rig.starAuraTimer, durationSec);
      spawnRainbowConfetti(getTargetFacePos(side, avatars), 20);
    },

    setBombHolderSide(side, urgency = 0) {
      bombHolderSide = side;
      bombUrgency = THREE.MathUtils.clamp(urgency, 0, 1);
      if (side !== null) {
        ensureFloatingBomb().visible = true;
      } else if (floatingBombMesh) {
        floatingBombMesh.visible = false;
      }
    },

    triggerBombExplosion(side) {
      bombHolderSide = null;
      if (floatingBombMesh) floatingBombMesh.visible = false;
      const pos =
        side === 'bottom'
          ? new THREE.Vector3(0, 2.6, 4.6)
          : getTargetFacePos(side, avatars).clone().add(new THREE.Vector3(0, 0.6, 0));
      spawnBurst(pos, 'hot_bomb_toss');
      spawnBurst(pos, 'firecracker');
      if (side === 'bottom') {
        system.triggerPovLaunch(1.32);
      } else {
        system.triggerSkyLaunch(side, 1.35);
      }
    },

    setRouletteAimSide(side) {
      rouletteAimSide = side;
      if (side !== null) {
        ensureRouletteGun().visible = true;
      } else if (rouletteGunMesh) {
        rouletteGunMesh.visible = false;
      }
      if (side === 'top') rouletteTargetYaw = 0;
      else if (side === 'left') rouletteTargetYaw = Math.PI / 2;
      else if (side === 'right') rouletteTargetYaw = -Math.PI / 2;
      else if (side === 'bottom') rouletteTargetYaw = Math.PI;
    },

    setPointerAim(ndcX, ndcY) {
      pointerAimX = THREE.MathUtils.clamp(ndcX, -1, 1);
      pointerAimY = THREE.MathUtils.clamp(ndcY, -1, 1);
    },

    clearActiveChaos() {
      for (let i = system.projectiles.length - 1; i >= 0; i -= 1) {
        const proj = system.projectiles[i]!;
        projectilesGroup.remove(proj.mesh);
        proj.mesh.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
            const mat = child.material;
            if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
            else mat.dispose();
          }
        });
      }
      system.projectiles.length = 0;

      for (const pt of particles) {
        particlesGroup.remove(pt.mesh);
        disposeParticleMatIfOwned(pt.mesh.material as THREE.Material);
      }
      particles.length = 0;

      system.cameraShakeTime = 0;
      system.cameraShakePower = 0;
      povThrowTimer = 0;
      povSlamTimer = 0;
      povFlipTimer = 0;
      povLaunchTimer = 0;
      povGunTimer = 0;
      if (povWeaponGroup) povWeaponGroup.visible = false;
      tableHopTimer = 0;

      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        const rig = avatars[side];
        rig.hitTime = 0;
        rig.launchTime = 0;
        rig.gunBlastTime = 0;
        rig.rantTime = 0;
        rig.rudeFingerTime = 0;
        if (rig.rantMegaphone) rig.rantMegaphone.visible = false;
        if (rig.censorHandMesh) rig.censorHandMesh.visible = false;
        clearRantBubble(rig);
        rig.chairSpinTime = 0;
        rig.hatFireTime = 0;
        rig.chibiTimer = 0;
        rig.starAuraTimer = 0;
        rig.root.scale.setScalar(1);
        rig.shirtMat.emissive.setHex(0x000000);
        rig.shirtMat.emissiveIntensity = 0;
        rig.pieSplatTime = 0;
        rig.tomatoSplatTime = 0;
        rig.coffeeSplatTime = 0;
        rig.bobaSplatTime = 0;
        rig.plungerTime = 0;
        rig.slapMarkTime = 0;
        if (rig.pieSplat) rig.pieSplat.visible = false;
        if (rig.tomatoSplat) rig.tomatoSplat.visible = false;
        if (rig.coffeeSplat) rig.coffeeSplat.visible = false;
        if (rig.bobaSplat) rig.bobaSplat.visible = false;
        if (rig.plungerSplat) rig.plungerSplat.visible = false;
        rig.slapMark.visible = false;
        rig.starsGroup.visible = false;
        rig.bodyGroup.position.set(0, 0, 0);
        rig.bodyGroup.rotation.set(0, 0, 0);
      }
    },

    triggerAvatarRoofJump(side) {
      const rig = avatars[side];
      if (!rig) return;
      rig.windowYeetAge = -1;
      rig.roofJumpAge = 0;
      rig.roofJumpWarned = false;
      system.triggerRant(side, "I'M DONE!! JUMPING OFF THE ROOF!!");
      if (!rig.roofJumpChute) {
        const chute = new THREE.Mesh(
          new THREE.SphereGeometry(2.05, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.54),
          new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide, fog: false }),
        );
        chute.position.set(0, 3.3, 0);
        chute.visible = false;
        rig.root.add(chute);
        rig.roofJumpChute = chute;
      }
      rig.roofJumpChute.visible = false;
      rig.roofJumpChute.scale.setScalar(0.01);
    },

    triggerWindowYeet(side, onWindowShatter) {
      const rig = avatars[side];
      if (!rig) return;
      rig.roofJumpAge = -1;
      if (rig.roofJumpChute) rig.roofJumpChute.visible = false;
      rig.windowYeetAge = 0;
      rig.windowYeetShattered = false;
      rig.windowYeetRecovered = false;
      rig.windowYeetOnShatter = onWindowShatter ?? null;
      // Aim straight at an unobstructed panoramic penthouse glass bay!
      rig.windowYeetTargetX = side === 'left' ? -8.6 : side === 'right' ? 8.6 : Math.random() < 0.5 ? -8.4 : 8.4;
      const panicLines = [
        'NOOO!! NOT THE WINDOW!!',
        'WAIT I FOLD!! I FOLD!!',
        'WHO PAYS FOR THE GLASS?!',
        'MY RENT DEPOSIT!!',
        'TELL MY MOM I HAD 13 ORPHANS!!',
      ];
      system.triggerRant(side, panicLines[Math.floor(Math.random() * panicLines.length)]!);
      if (!rig.windowYeetMiniChute) {
        const mini = new THREE.Group();
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.68, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
          new THREE.MeshBasicMaterial({ color: 0xf43f5e, side: THREE.DoubleSide, fog: false }),
        );
        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.035, 0.035, 1.15, 6),
          new THREE.MeshBasicMaterial({ color: 0xfef08a, fog: false }),
        );
        stick.position.y = -0.35;
        mini.add(dome, stick);
        mini.position.set(0, 2.35, 0);
        mini.visible = false;
        rig.root.add(mini);
        rig.windowYeetMiniChute = mini;
      }
      rig.windowYeetMiniChute.visible = false;
      rig.windowYeetMiniChute.scale.setScalar(0.01);
      rig.windowYeetMiniChute.rotation.set(0, 0, 0);
    },

    setAvatarPresence(side, presence) {
      const rig = avatars[side];
      if (!rig) return;
      const nextActivity: SeatActivityKind = presence?.activity ?? 'idle';
      const nextProp =
        nextActivity === 'drawing' ? 'marker' : presence?.holdingProp ?? null;
      rig.presenceActivity = nextActivity;
      rig.aimSide = presence?.aimSide ?? null;
      rig.lookX = presence?.lookX ?? 0;
      rig.lookY = presence?.lookY ?? 0;
      rig.emote = presence?.emote ?? null;

      if (
        nextActivity === 'roaming' &&
        typeof presence?.roamX === 'number' &&
        typeof presence?.roamZ === 'number'
      ) {
        rig.roamActive = true;
        const syncedY =
          typeof presence.roamY === 'number' ? presence.roamY - 1.55 : -1.35;
        rig.roamTargetPos.set(
          THREE.MathUtils.clamp(presence.roamX, -26, 26),
          THREE.MathUtils.clamp(syncedY, -14, 20),
          THREE.MathUtils.clamp(presence.roamZ, -26, 26),
        );
        if (typeof presence.roamRotY === 'number') {
          rig.roamTargetRotY = presence.roamRotY;
        }
      } else {
        rig.roamActive = false;
        rig.roamTargetPos.copy(rig.basePos);
        rig.roamTargetRotY = rig.baseRotY;
      }

      if (rig.heldPropKind !== nextProp) {
        disposeGroupChildren(rig.heldPropGroup);
        rig.heldPropKind = nextProp;
        if (nextProp === 'marker') {
          rig.heldPropGroup.add(makeMarkerProp());
        } else if (nextProp) {
          const propMesh = createChaosPropMesh(nextProp as VrChaosPropKind);
          propMesh.scale.setScalar(0.85);
          rig.heldPropGroup.add(propMesh);
        }
      }
    },

    launchSlap(fromSide, targetSide, onImpact, customStartPos) {
      if (fromSide === 'bottom') {
        povThrowDuration = 0.34;
        povThrowTimer = 0.34;
        povThrowAimX = targetSide === 'left' ? -2.8 : targetSide === 'right' ? 1.2 : -0.9;
      }
      const hand = makeGiantSlapHand();
      const startPos = customStartPos ? customStartPos.clone() : getSideOriginPos(fromSide, avatars);
      const targetPos = getTargetFacePos(targetSide, avatars);
      hand.position.copy(startPos);
      projectilesGroup.add(hand);

      // Incoming slap uses 920ms flight (~506ms pre-impact!) so Mid-Air SWAT BACK parry feels fair & crisp!
      system.projectiles.push({
        id: nextProjId++,
        mesh: hand,
        fromSide,
        startPos,
        targetPos,
        targetSide,
        kind: 'slap',
        startTime: performance.now(),
        duration: targetSide === 'bottom' ? 920 : 360,
        arcHeight: 1.1,
        impactFired: false,
        onImpact,
      });
    },

    /** CHI / CHOW Giant 3D Red Boxing Glove Uppercut!! */
    launchBoxingPunch(fromSide, targetSide, onImpact) {
      if (fromSide === 'bottom') {
        povThrowDuration = 0.38;
        povThrowTimer = 0.38;
        povThrowAimX = targetSide === 'left' ? -2.8 : targetSide === 'right' ? 1.2 : -0.9;
      }
      const glove = makeBoxingGlove();
      const startPos = getSideOriginPos(fromSide, avatars);
      const targetPos = getTargetFacePos(targetSide, avatars);
      glove.position.copy(startPos);
      glove.lookAt(targetPos);
      projectilesGroup.add(glove);

      system.projectiles.push({
        id: nextProjId++,
        mesh: glove,
        fromSide,
        startPos,
        targetPos,
        targetSide,
        kind: 'boxing_punch',
        startTime: performance.now(),
        duration: 340,
        arcHeight: 0.75,
        impactFired: false,
        onImpact,
      });
    },

    launchProp(kind, fromSide, targetSide, tileKind, onImpact, customStartPos) {
      if (fromSide === 'bottom') {
        povThrowDuration = 0.34;
        povThrowTimer = 0.34;
        povThrowAimX = targetSide === 'left' ? -2.8 : targetSide === 'right' ? 1.2 : -0.9;
      }
      const mesh = createChaosPropMesh(kind, tileKind);
      const startPos = customStartPos ? customStartPos.clone() : getSideOriginPos(fromSide, avatars);
      const targetPos = getTargetFacePos(targetSide, avatars);
      mesh.position.copy(startPos);
      projectilesGroup.add(mesh);

      // Incoming props use 780ms (~560ms before 0.72 impact) for snappy, genuinely reactable Parry Tennis!
      const baseDur =
        kind === 'tile_bonk' ? 320 : kind === 'slipper' ? 350 : kind === 'tomato' ? 340 : 410;
      const duration = targetSide === 'bottom' ? 780 : baseDur;
      const arcHeight =
        kind === 'tile_bonk' ? 1.55 : kind === 'slipper' ? 1.35 : kind === 'pie' ? 1.9 : 2.3;

      system.projectiles.push({
        id: nextProjId++,
        mesh,
        fromSide,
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

    /** Mid-Air SWAT BACK Parry! Deflects an incoming attack right back at the thrower & checks remaining threats! */
    parryIncomingProjectile(nowMs, onCounterImpact) {
      const idx = system.projectiles.findIndex(
        (p) =>
          p.targetSide === 'bottom' &&
          p.fromSide !== 'bottom' &&
          p.kind !== 'boxing_punch' &&
          !p.impactFired &&
          !p.parried,
      );
      if (idx === -1) {
        return { ok: false, fromSide: null, kind: null, hasMoreIncoming: false };
      }
      const proj = system.projectiles[idx]!;
      const attackerSide = proj.fromSide as ChaosSide;
      const originalKind = proj.kind as 'slap' | VrChaosPropKind;

      // Flip trajectory straight back into their face at supersonic speed!
      proj.parried = true;
      proj.startPos = proj.mesh.position.clone();
      proj.targetPos = getTargetFacePos(attackerSide, avatars);
      proj.fromSide = 'bottom';
      proj.targetSide = attackerSide;
      proj.startTime = nowMs;
      proj.duration = 250;
      proj.arcHeight = 1.25;
      proj.impactFired = false;
      proj.onImpact = () => {
        system.triggerSkyLaunch(attackerSide, 0.92);
        onCounterImpact?.(attackerSide, originalKind);
      };

      povThrowDuration = 0.34;
      povThrowTimer = 0.34;
      povThrowAimX = attackerSide === 'left' ? -2.8 : attackerSide === 'right' ? 1.2 : -0.9;
      spawnBurst(proj.startPos, 'boxing_punch');
      const hasMoreIncoming = system.projectiles.some(
        (p) =>
          p.targetSide === 'bottom' &&
          p.fromSide !== 'bottom' &&
          p.kind !== 'boxing_punch' &&
          !p.impactFired &&
          !p.parried,
      );
      return { ok: true, fromSide: attackerSide, kind: originalKind, hasMoreIncoming };
    },

    update(nowMs, dtSec, activeSide, speakingSides, isFreeWalking = false) {
      const t = nowMs * 0.001;

      // Hide seated POV mittens during 360° Freeroam so they don't float awkwardly over the table!
      povHandsGroup.visible = !isFreeWalking;

      // Animate Fall Guys Hot Potato Bomb hovering above holder with escalating sizzle pulse!
      if (bombHolderSide !== null && floatingBombMesh) {
        floatingBombMesh.visible = true;
        const pulseSpeed = 6 + bombUrgency * 22;
        const pulseScale = 1.3 + Math.sin(t * pulseSpeed) * (0.14 + bombUrgency * 0.18);
        floatingBombMesh.scale.setScalar(pulseScale);
        if (bombHolderSide === 'bottom') {
          floatingBombMesh.position.set(0, 2.35 + Math.sin(t * 7) * 0.14, 4.95);
        } else {
          const holderPos = avatars[bombHolderSide].root.position;
          floatingBombMesh.position.set(
            holderPos.x,
            holderPos.y + 4.45 + Math.sin(t * 7) * 0.16,
            holderPos.z,
          );
        }
        floatingBombMesh.rotation.y = t * (2.2 + bombUrgency * 6);
        const bombBody = floatingBombMesh.getObjectByName('bombBody') as THREE.Mesh | undefined;
        if (bombBody) {
          const bMat = bombBody.material as THREE.MeshStandardMaterial;
          bMat.emissiveIntensity = 0.25 + (0.5 + 0.5 * Math.sin(t * pulseSpeed)) * (0.4 + bombUrgency * 1.1);
        }
        const bombSpark = floatingBombMesh.getObjectByName('bombSpark') as THREE.Mesh | undefined;
        if (bombSpark) {
          bombSpark.rotation.x = t * 14;
          bombSpark.rotation.y = t * 18;
          bombSpark.scale.setScalar(0.85 + Math.abs(Math.sin(t * 24)) * 0.65);
        }
      } else if (floatingBombMesh) {
        floatingBombMesh.visible = false;
      }

      // Animate Parlor Roulette giant chrome revolver floating & spinning toward active seat!
      if (rouletteAimSide !== null && rouletteGunMesh) {
        rouletteGunMesh.visible = true;
        rouletteGunMesh.position.set(0, 3.05 + Math.sin(t * 3.8) * 0.16, 0);
        const dYaw = Math.atan2(
          Math.sin(rouletteTargetYaw - rouletteGunMesh.rotation.y),
          Math.cos(rouletteTargetYaw - rouletteGunMesh.rotation.y),
        );
        rouletteGunMesh.rotation.y += dYaw * (1 - Math.exp(-11.5 * dtSec));
        rouletteGunMesh.rotation.z = Math.sin(t * 2.6) * 0.08;
      } else if (rouletteGunMesh) {
        rouletteGunMesh.visible = false;
      }

      // Animate POV Chrome Cartoon Revolver recoil + comic "BANG!" starburst + smoke ring!
      if (povGunTimer > 0 && povWeaponGroup) {
        povGunTimer = Math.max(0, povGunTimer - dtSec);
        const gp = 1 - povGunTimer / 0.65;
        const recoil = Math.sin(Math.min(1, gp * 4.5) * Math.PI) * 0.58;
        povWeaponGroup.visible = true;
        povWeaponGroup.position.set(
          1.95 + povGunTargetX * 0.45,
          2.25 + recoil * 0.5,
          6.85 + recoil * 0.42,
        );
        povWeaponGroup.rotation.set(recoil * 0.72, -povGunTargetX * 0.24, -0.06);
        if (bangFlash) {
          bangFlash.visible = gp < 0.26;
          const bScale = 1 + gp * 1.4;
          bangFlash.scale.set(2.4 * bScale, 1.6 * bScale, 1);
        }
        if (smokeRing && smokeRingMat) {
          smokeRing.visible = gp < 0.85;
          smokeRing.position.set(0, 0.35 + gp * 1.1, -1.8 - gp * 2.2);
          smokeRing.scale.setScalar(0.6 + gp * 2.1);
          smokeRingMat.opacity = Math.max(0, (1 - gp / 0.85) * 0.75);
        }
        if (povGunTimer === 0) {
          povWeaponGroup.visible = false;
        }
      }

      // Animate YOUR floating POV mittens (cursor-tracking aim + throw lunge + table slam + Zero-G TABLE FLIP!)
      if (povFlipTimer > 0) {
        povFlipTimer = Math.max(0, povFlipTimer - dtSec);
        const p = 1 - povFlipTimer / Math.max(0.1, povFlipDuration);
        const lift = Math.sin(Math.min(1, p * (povFlipZeroG ? 1.1 : 1.45)) * Math.PI) * 2.6;
        povLeft.position.set(-3.6, 1.05 + lift, 4.9 - lift * 0.35);
        povRight.position.set(3.6, 1.05 + lift, 4.9 - lift * 0.35);
        povLeft.rotation.x = -0.25 - lift * 0.45;
        povRight.rotation.x = -0.25 - lift * 0.45;
      } else if (povSlamTimer > 0) {
        povSlamTimer = Math.max(0, povSlamTimer - dtSec);
        const p = 1 - povSlamTimer / 0.36;
        const slamDip =
          p < 0.35
            ? -Math.sin((p / 0.35) * Math.PI * 0.5) * 0.72
            : -0.72 * (1 - (p - 0.35) / 0.65);
        povLeft.position.set(-4.35, 1.05 + slamDip, 5.45 - Math.abs(slamDip) * 0.6);
        povRight.position.set(4.35, 1.05 + slamDip, 5.45 - Math.abs(slamDip) * 0.6);
        povLeft.rotation.x = -0.25;
        povRight.rotation.x = -0.25;
      } else {
        const aimShiftX = pointerAimX * 0.45;
        const aimShiftY = pointerAimY * 0.22;
        povLeft.position.set(-4.35 + aimShiftX * 0.4, 1.05 + aimShiftY * 0.4 + Math.sin(t * 2.1) * 0.09, 5.45);
        povLeft.rotation.x = -0.25 + aimShiftY * 0.2;
        if (povThrowTimer > 0) {
          povThrowTimer = Math.max(0, povThrowTimer - dtSec);
          const tp = Math.sin((1 - povThrowTimer / Math.max(0.1, povThrowDuration)) * Math.PI);
          povRight.position.set(
            4.35 + tp * povThrowAimX,
            1.05 + tp * 0.92,
            5.45 - tp * 1.95,
          );
          povRight.rotation.x = -0.25 - tp * 0.9;
        } else {
          povRight.position.set(4.35 + aimShiftX, 1.05 + aimShiftY + Math.cos(t * 2.1) * 0.09, 5.45);
          povRight.rotation.x = -0.25 + aimShiftY * 0.35;
        }
      }

      // 1. Update 3 Goofy VR Avatars (PENG sky-launch, CHI uppercut, splats, rage steam, eye tracking, voice!)
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        const rig = avatars[side];
        const isTurn = activeSide === side;
        const isSpeaking = Boolean(speakingSides?.has(side));

        // Decay face splats & wobbling forehead plunger!
        // Mario Kart Lightning Chibi Shrink & Rainbow Star Shield + Floating Gold Leader Crown!
        if (rig.chibiTimer > 0) {
          rig.chibiTimer = Math.max(0, rig.chibiTimer - dtSec);
        }
        const desiredScale = rig.chibiTimer > 0 ? 0.52 : 1.0;
        const impactSquash =
          rig.slapMarkTime > 3.15
            ? Math.sin(((rig.slapMarkTime - 3.15) / 0.35) * Math.PI) * 0.14
            : rig.pieSplatTime > 4.65
              ? Math.sin(((rig.pieSplatTime - 4.65) / 0.35) * Math.PI) * 0.12
              : 0;
        const curScale = rig.root.scale.x;
        const nextBaseScale = THREE.MathUtils.lerp(curScale, desiredScale, 1 - Math.exp(-11.5 * dtSec));
        if (impactSquash > 0.002) {
          rig.root.scale.set(nextBaseScale * (1 + impactSquash), nextBaseScale * (1 - impactSquash * 0.85), nextBaseScale * (1 + impactSquash));
        } else if (Math.abs(curScale - desiredScale) > 0.003 || Math.abs(rig.root.scale.y - nextBaseScale) > 0.003) {
          rig.root.scale.setScalar(nextBaseScale);
        }

        if (rig.starAuraTimer > 0) {
          rig.starAuraTimer = Math.max(0, rig.starAuraTimer - dtSec);
          rig.shirtMat.emissive.setHSL((t * 1.45 + rig.phaseOffset) % 1, 0.95, 0.45);
          rig.shirtMat.emissiveIntensity = 0.72;
          if (rig.starAuraTimer === 0) {
            rig.shirtMat.emissive.setHex(0x000000);
            rig.shirtMat.emissiveIntensity = 0;
          }
        }

        if (rig.leaderCrownGroup && rig.leaderCrownGroup.visible) {
          if (rig.crownPopTimer > 0) {
            rig.crownPopTimer = Math.max(0, rig.crownPopTimer - dtSec);
            const cp = 1 - rig.crownPopTimer / 0.55;
            const pop = cp < 0.65 ? (cp / 0.65) * 1.24 : 1.24 - ((cp - 0.65) / 0.35) * 0.24;
            rig.leaderCrownGroup.scale.setScalar(Math.max(0.05, pop));
          } else {
            rig.leaderCrownGroup.scale.setScalar(1);
          }
          rig.leaderCrownGroup.position.y = 2.68 + Math.sin(t * 3.1 + rig.phaseOffset) * 0.11;
          rig.leaderCrownGroup.rotation.y = t * 1.15;
        }

        if (rig.pieSplatTime > 0) {
          rig.pieSplatTime = Math.max(0, rig.pieSplatTime - dtSec);
          if (rig.pieSplat) rig.pieSplat.visible = rig.pieSplatTime > 0;
        }
        if (rig.tomatoSplatTime > 0) {
          rig.tomatoSplatTime = Math.max(0, rig.tomatoSplatTime - dtSec);
          if (rig.tomatoSplat) rig.tomatoSplat.visible = rig.tomatoSplatTime > 0;
        }
        if (rig.coffeeSplatTime > 0) {
          rig.coffeeSplatTime = Math.max(0, rig.coffeeSplatTime - dtSec);
          if (rig.coffeeSplat) rig.coffeeSplat.visible = rig.coffeeSplatTime > 0;
        }
        if (rig.bobaSplatTime > 0) {
          rig.bobaSplatTime = Math.max(0, rig.bobaSplatTime - dtSec);
          if (rig.bobaSplat) rig.bobaSplat.visible = rig.bobaSplatTime > 0;
        }
        if (rig.plungerTime > 0) {
          rig.plungerTime = Math.max(0, rig.plungerTime - dtSec);
          if (rig.plungerSplat) {
            rig.plungerSplat.visible = rig.plungerTime > 0;
            const wob = Math.sin(t * 22 + rig.phaseOffset) * Math.min(1, rig.plungerTime * 0.45);
            rig.plungerSplat.rotation.x = wob * 0.24;
            rig.plungerSplat.rotation.z = Math.cos(t * 17) * 0.16;
          }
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

        if (rig.hatFireTime > 0) {
          rig.hatFireTime = Math.max(0, rig.hatFireTime - dtSec);
          rig.steamCooldown -= dtSec;
          if (rig.steamCooldown <= 0) {
            rig.steamCooldown = 0.16;
            spawnRageSteam(rig, true);
          }
        } else if (rig.rageLevel >= 2 && rig.rageTimer > 0) {
          rig.steamCooldown -= dtSec;
          if (rig.steamCooldown <= 0) {
            rig.steamCooldown = rig.rageLevel >= 3 ? 0.24 : 0.42;
            spawnRageSteam(rig, false);
          }
        }

        // Hilarious 5-Stage DEFENESTRATION (Throw Out The Panoramic Window) + Upgraded Rooftop Skydive!
        let isWalkingWaddle = false;
        if (rig.windowYeetAge >= 0) {
          rig.windowYeetAge += dtSec;
          const a = rig.windowYeetAge;
          const winX = rig.windowYeetTargetX;
          const winY = 4.6;
          const winZ = -15.32;

          // Wide-eyed screaming panic face during wind-up & plunge!
          if (a < 4.05) {
            rig.normalMouth.visible = false;
            rig.shockMouth.visible = true;
            rig.leftHand.position.set(-1.35, 1.55 + Math.sin(t * 32) * 0.55, 0.2);
            rig.rightHand.position.set(1.35, 1.55 + Math.cos(t * 32) * 0.55, 0.2);
          }

          if (a < 0.55) {
            // Stage 1: Cartoon Bowser-spin wind-up lifted high above their chair!
            const p = a / 0.55;
            const orbitR = 0.85 * Math.sin(p * Math.PI);
            const spinAng = a * 24;
            rig.root.position.set(
              rig.basePos.x + Math.cos(spinAng) * orbitR,
              rig.basePos.y + p * 2.55,
              rig.basePos.z + Math.sin(spinAng) * orbitR,
            );
            rig.root.rotation.y += dtSec * 22;
            rig.root.rotation.z = Math.sin(a * 30) * 0.42;
            rig.root.rotation.x = -0.22 * p;
          } else if (a < 0.90) {
            // Stage 2: Rocket YEET straight into the panoramic penthouse glass!
            const p = (a - 0.55) / 0.35;
            const ease = p * p;
            const startY = rig.basePos.y + 2.55;
            rig.root.position.set(
              THREE.MathUtils.lerp(rig.basePos.x, winX, ease),
              THREE.MathUtils.lerp(startY, winY, ease) + Math.sin(p * Math.PI) * 1.65,
              THREE.MathUtils.lerp(rig.basePos.z, winZ, ease),
            );
            rig.root.rotation.x = -1.25 * p;
            rig.root.rotation.y = Math.atan2(winX - rig.basePos.x, winZ - rig.basePos.z);
            rig.root.rotation.z += dtSec * 14;
            // Cartoon velocity stretch!
            rig.root.scale.set(0.86, 1.24, 0.86);
          } else if (a < 4.05) {
            // Stage 3 & 4: GLASS SHATTER IMPACT + Ragdoll Skyscraper Plunge outside the window!
            if (!rig.windowYeetShattered) {
              rig.windowYeetShattered = true;
              rig.root.scale.setScalar(1);
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.45);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.52);
              spawnBurst(new THREE.Vector3(winX, winY, winZ), 'bottle_smash');
              rig.windowYeetOnShatter?.(winX, winY, winZ);
            }
            const f = a - 0.90;
            // Parabolic tumble outward into the Kowloon neon canyon
            const outwardZ = winZ - f * 5.8 + f * f * 0.65;
            const driftX = winX + (winX >= 0 ? 1 : -1) * f * 1.35;
            const fallY = winY + 2.1 * f - 0.5 * 11.8 * f * f;
            rig.root.position.set(driftX, fallY, outwardZ);
            // Full cartoon end-over-end ragdoll spin!
            rig.root.rotation.x += dtSec * 8.4;
            rig.root.rotation.y += dtSec * 6.2;
            rig.root.rotation.z += dtSec * 9.5;
            // Comically tiny umbrella pops open TOO LATE and flips inside-out!
            if (rig.windowYeetMiniChute && f > 1.25) {
              rig.windowYeetMiniChute.visible = true;
              const s = Math.min(1, (f - 1.25) * 6.0);
              rig.windowYeetMiniChute.scale.setScalar(s);
              if (f > 1.65) {
                // Flips inside-out from the wind!
                rig.windowYeetMiniChute.rotation.x = Math.min(Math.PI, (f - 1.65) * 14);
              }
            }
          } else if (a < 5.05) {
            // Stage 5: Sheepish boing-drop back into chair with spinning dizzy stars!
            const p = (a - 4.05) / 1.0;
            if (!rig.windowYeetRecovered) {
              rig.windowYeetRecovered = true;
              if (rig.windowYeetMiniChute) rig.windowYeetMiniChute.visible = false;
              rig.normalMouth.visible = true;
              rig.shockMouth.visible = false;
              rig.hitTime = 2.8;
              rig.hitDuration = 2.8;
              const recoverLines = [
                '…I landed on a Kowloon taxi.',
                'Who put glass there?!',
                'Okay I am back. Deal.',
                'My back hurts…',
              ];
              system.triggerRant(side, recoverLines[Math.floor(Math.random() * recoverLines.length)]!);
            }
            const dropBounce = p < 0.45 ? (1 - p / 0.45) * 5.2 : Math.abs(Math.sin(((p - 0.45) / 0.55) * Math.PI * 2)) * 0.55 * (1 - p);
            rig.root.position.set(rig.basePos.x, rig.basePos.y + dropBounce, rig.basePos.z);
            rig.root.rotation.set(0, rig.baseRotY, Math.sin(p * 18) * 0.14 * (1 - p));
            rig.root.scale.setScalar(1);
          } else {
            rig.windowYeetAge = -1;
            rig.windowYeetOnShatter = null;
            if (rig.windowYeetMiniChute) rig.windowYeetMiniChute.visible = false;
            rig.root.position.copy(rig.basePos);
            rig.root.rotation.set(0, rig.baseRotY, 0);
            rig.root.scale.setScalar(1);
          }
        } else if (rig.roofJumpAge >= 0) {
          rig.roofJumpAge += dtSec;
          const a = rig.roofJumpAge;
          const ladderX = -6.8;
          const ladderZ = -13.6;
          const ledgeX = -9.6;
          const ledgeZ = -17.6;
          if (a < 1.55) {
            // Stage 1: Furious stomp-walk across the parlor to the rooftop ladder!
            const p = a / 1.55;
            rig.root.position.set(
              THREE.MathUtils.lerp(rig.basePos.x, ladderX, p),
              rig.basePos.y + Math.abs(Math.sin(a * 13)) * 0.28,
              THREE.MathUtils.lerp(rig.basePos.z, ladderZ, p),
            );
            rig.root.rotation.y = Math.atan2(ladderX - rig.basePos.x, ladderZ - rig.basePos.z);
            rig.root.rotation.x = 0.08;
            rig.root.rotation.z = Math.sin(a * 13) * 0.11;
            isWalkingWaddle = true;
          } else if (a < 2.85) {
            // Stage 2: Hand-over-hand climb UP the 3D brass rooftop ladder!
            const p = (a - 1.55) / 1.3;
            rig.root.position.set(ladderX, THREE.MathUtils.lerp(rig.basePos.y, 13.8, p), ladderZ);
            rig.root.rotation.y = Math.PI;
            rig.root.rotation.x = 0;
            rig.root.rotation.z = Math.sin(a * 18) * 0.14;
            rig.leftHand.position.set(-0.9, 0.8 + Math.sin(a * 18) * 0.65, 0.6);
            rig.rightHand.position.set(0.9, 0.8 - Math.sin(a * 18) * 0.65, 0.6);
          } else if (a < 3.55) {
            // Stage 3A: Stride out to the rooftop edge outside the panoramic glass!
            const p = (a - 2.85) / 0.7;
            rig.root.position.set(
              THREE.MathUtils.lerp(ladderX, ledgeX, p),
              13.8 + Math.abs(Math.sin(a * 14)) * 0.22,
              THREE.MathUtils.lerp(ladderZ, ledgeZ, p),
            );
            rig.root.rotation.y = Math.PI;
            rig.root.rotation.z = 0;
            isWalkingWaddle = true;
          } else if (a < 4.15) {
            // Stage 3B: Nervous peek over the edge + dramatic tremble!
            if (!rig.roofJumpWarned) {
              rig.roofJumpWarned = true;
              system.triggerRant(side, "WAIT IT'S SO HIGH!! GERONIMOOO!!");
            }
            rig.normalMouth.visible = false;
            rig.shockMouth.visible = true;
            rig.root.position.set(ledgeX + Math.sin(t * 45) * 0.08, 13.8, ledgeZ);
            rig.root.rotation.set(0.45, Math.PI, Math.sin(t * 40) * 0.1);
          } else if (a < 7.65) {
            // Stage 4: Giant cannonball arc + freefall + cartoon parachute UPWARD STRAP-YANK!
            const f = a - 4.15;
            const chuteOpen = f > 1.15;
            rig.normalMouth.visible = chuteOpen;
            rig.shockMouth.visible = !chuteOpen;
            rig.leftHand.position.set(-1.3, 1.5 + Math.sin(t * 28) * 0.45, 0.1);
            rig.rightHand.position.set(1.3, 1.5 + Math.cos(t * 28) * 0.45, 0.1);
            const jumpArc = Math.max(0, 6.2 * f - 0.5 * 16.5 * f * f);
            let curY: number;
            if (!chuteOpen) {
              curY = 13.8 + jumpArc - Math.max(0, f - 0.38) * Math.max(0, f - 0.38) * 8.2;
            } else {
              const cf = f - 1.15;
              const yAtPop = 13.8 - (1.15 - 0.38) * (1.15 - 0.38) * 8.2;
              // Classic cartoon upward jerk when the chute catches wind!
              const yankUp = Math.sin(Math.min(1, cf / 0.35) * Math.PI) * 1.65;
              curY = yAtPop + yankUp - cf * 4.2;
            }
            rig.root.position.set(ledgeX - f * 0.55, curY, ledgeZ - Math.min(f, 1.5) * 1.1);
            if (chuteOpen) {
              if (rig.roofJumpChute) {
                rig.roofJumpChute.visible = true;
                const s = Math.min(1.12, (f - 1.15) * 5.2);
                rig.roofJumpChute.scale.setScalar(s);
              }
              rig.root.rotation.y += dtSec * 1.3;
              rig.root.rotation.x = 0;
              rig.root.rotation.z = Math.sin(t * 4.8) * 0.28;
            } else {
              rig.root.rotation.y += dtSec * 6.5;
              rig.root.rotation.x += dtSec * 7.8;
            }
          } else {
            // Stage 5: Clean bounce-respawn back in their chair at the table!
            rig.roofJumpAge = -1;
            rig.normalMouth.visible = true;
            rig.shockMouth.visible = false;
            if (rig.roofJumpChute) rig.roofJumpChute.visible = false;
            rig.root.position.copy(rig.basePos);
            rig.root.rotation.set(0, rig.baseRotY, 0);
          }
        } else {
          // Smoothly lerp avatar root between seated chair & live 360° Freeroam / Rooftop / Skydive coordinates!
          const prevX = rig.root.position.x;
          const prevZ = rig.root.position.z;
          const moveLerp = 1 - Math.exp(-15 * dtSec);
          rig.root.position.lerp(rig.roamTargetPos, moveLerp);
          const movedDist = Math.hypot(rig.root.position.x - prevX, rig.root.position.z - prevZ);
          const isRemoteSkydiving =
            rig.roamActive &&
            (rig.roamTargetPos.z < -14.8 ||
              Math.abs(rig.roamTargetPos.x) > 17.5 ||
              rig.roamTargetPos.y < -1.9);
          isWalkingWaddle = rig.roamActive && !isRemoteSkydiving && movedDist > 0.015;

          if (isRemoteSkydiving) {
            if (!rig.roofJumpChute) {
              const chute = new THREE.Mesh(
                new THREE.SphereGeometry(2.15, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
                new THREE.MeshStandardMaterial({ color: 0xf43f5e, emissive: 0x991b1b, emissiveIntensity: 0.35, roughness: 0.4, side: THREE.DoubleSide }),
              );
              chute.position.set(0, 3.6, 0);
              rig.root.add(chute);
              rig.roofJumpChute = chute;
            }
            rig.roofJumpChute.visible = true;
            rig.roofJumpChute.scale.setScalar(1);
            rig.root.rotation.y += dtSec * 4.2;
            rig.root.rotation.x = Math.sin(t * 7.5 + rig.phaseOffset) * 0.32;
            rig.root.rotation.z = Math.cos(t * 6.0 + rig.phaseOffset) * 0.22;
          } else {
            if (rig.roofJumpChute) rig.roofJumpChute.visible = false;
            // Smooth shortest-angle yaw interpolation + Uncle Ah Seng 180° superstitious chair spin!
            let desiredRotY = rig.roamActive ? rig.roamTargetRotY : rig.baseRotY;
            if (rig.chairSpinTime > 0) {
              rig.chairSpinTime = Math.max(0, rig.chairSpinTime - dtSec);
              const sp = 1 - rig.chairSpinTime / 2.4;
              const spinRot = sp < 0.25 ? (sp / 0.25) * Math.PI : sp < 0.75 ? Math.PI : ((1 - sp) / 0.25) * Math.PI;
              desiredRotY += spinRot;
            }
            const deltaYaw = Math.atan2(
              Math.sin(desiredRotY - rig.root.rotation.y),
              Math.cos(desiredRotY - rig.root.rotation.y),
            );
            rig.root.rotation.y += deltaYaw * (1 - Math.exp(-15.5 * dtSec));
            rig.root.rotation.x = 0;
            rig.root.rotation.z = 0;
          }
        }

        // Decay bleeped megaphone rant & pixel-censor hand gesture timers
        if (rig.rantTime > 0) {
          rig.rantTime = Math.max(0, rig.rantTime - dtSec);
          if (rig.rantMegaphone) rig.rantMegaphone.visible = rig.rantTime > 0;
          if (rig.rantBubble) {
            rig.rantBubble.position.y = 3.35 + Math.sin(t * 14) * 0.14;
            const mat = rig.rantBubble.material as THREE.SpriteMaterial;
            mat.opacity = rig.rantTime < 0.45 ? rig.rantTime / 0.45 : 1;
          }
          if (rig.rantTime === 0) {
            clearRantBubble(rig);
          }
        }
        if (rig.rudeFingerTime > 0) {
          rig.rudeFingerTime = Math.max(0, rig.rudeFingerTime - dtSec);
        }
        const showCensorHand = rig.rudeFingerTime > 0 || rig.emote === 'rude_finger';
        if (showCensorHand) {
          const hand = ensureCensorHand(rig);
          hand.visible = true;
          hand.rotation.z = Math.sin(t * 20) * 0.12;
        } else if (rig.censorHandMesh) {
          rig.censorHandMesh.visible = false;
        }

        if (rig.propeller) {
          rig.propeller.rotation.y +=
            dtSec *
            (rig.launchTime > 0 ? 45 : rig.hitTime > 0 ? 28 : rig.rageLevel >= 2 ? 17 : isTurn ? 11 : 5);
        }

        // Incoming projectile eye tracking & panic widen!
        const incoming = system.projectiles.find(
          (p) => p.targetSide === side && !p.impactFired,
        );
        const blinkCycle = (t + rig.phaseOffset) % 4.0;
        const eyeScaleY =
          incoming || rig.launchTime > 0 ? 1.32 : blinkCycle > 3.88 ? 0.12 : 1.0;
        const eyeScaleX = incoming || rig.launchTime > 0 ? 1.26 : 1.0;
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
          const jp = 1 - rig.jumpTime / Math.max(0.1, rig.jumpDuration);
          jumpOffset = Math.max(0, Math.sin(Math.min(1, jp) * Math.PI) * 1.15);
        }
        if (rig.victoryTime > 0) {
          rig.victoryTime = Math.max(0, rig.victoryTime - dtSec);
          jumpOffset += Math.abs(Math.sin(t * 10 + rig.phaseOffset)) * 0.9;
        }

        // VR Parlor 4.0: CARTOON REVOLVER KNOCKBACK!! Blasts avatar backward into the wall with spinning stars!
        if (rig.gunBlastTime > 0) {
          rig.gunBlastTime = Math.max(0, rig.gunBlastTime - dtSec);
          const gp = 1 - rig.gunBlastTime / Math.max(0.1, rig.gunBlastDuration);
          // Fly backward (0..0.28), sprawl flat on floor with dizzy stars (0.28..0.8), hop back into chair (0.8..1.0)!
          const flyOut = gp < 0.28 ? gp / 0.28 : gp < 0.8 ? 1 : (1 - gp) / 0.2;
          const localOff = tmpLocal.copy(rig.gunBlastOffset).multiplyScalar(flyOut);
          localOff.applyAxisAngle(SCRATCH_UP_AXIS, -rig.root.rotation.y);
          rig.bodyGroup.position.set(
            localOff.x,
            gp < 0.28
              ? Math.sin((gp / 0.28) * Math.PI) * 1.9
              : gp < 0.8
                ? -0.95
                : Math.sin(((gp - 0.8) / 0.2) * Math.PI) * 1.15 - (1 - (gp - 0.8) / 0.2) * 0.95,
            localOff.z,
          );
          rig.bodyGroup.rotation.set(
            -Math.min(1, flyOut * 1.25) * (Math.PI * 0.48),
            0,
            Math.sin(t * 20) * 0.08 * flyOut,
          );
          rig.leftHand.position.set(-1.55, 1.85 + Math.sin(t * 28) * 0.35, 0.9);
          rig.rightHand.position.set(1.55, 1.85 + Math.cos(t * 28) * 0.35, 0.9);
          rig.starsGroup.visible = true;
          rig.starsGroup.rotation.y = t * 10.5;
          if (rig.gunBlastTime === 0) {
            rig.bodyGroup.position.set(0, 0, 0);
            rig.bodyGroup.rotation.set(0, 0, 0);
          }
          continue;
        }

        // PENG / KONG SKY-LAUNCH PHYSICS!! Rocket them spinning into the stratosphere and crash back down!
        if (rig.launchTime > 0) {
          rig.launchTime = Math.max(0, rig.launchTime - dtSec);
          const lp = 1 - rig.launchTime / Math.max(0.1, rig.launchDuration);
          // Smooth parabolic sky arc up to +7.8 units with cartoon bounce on landing!
          const skyArc =
            lp < 0.84
              ? Math.sin((lp / 0.84) * Math.PI) * 7.6 * rig.launchPower
              : Math.sin(((lp - 0.84) / 0.16) * Math.PI) * 0.85;
          rig.bodyGroup.position.set(0, skyArc, 0);
          rig.bodyGroup.rotation.x = lp < 0.84 ? lp * Math.PI * 4.2 : 0;
          rig.bodyGroup.rotation.z =
            lp < 0.84 ? Math.sin(lp * Math.PI * 3) * 1.35 * rig.launchSpinDir : 0;
          rig.bodyGroup.rotation.y = lp < 0.84 ? lp * Math.PI * 6 * rig.launchSpinDir : 0;
          // Hat trails dramatically above them!
          rig.hatGroup.position.y = 1.64 + Math.sin(lp * Math.PI) * 1.95;
          rig.hatGroup.rotation.z = lp * Math.PI * 5 * rig.launchSpinDir;
          rig.leftHand.position.y = 2.35 + Math.sin(t * 36) * 0.55;
          rig.rightHand.position.y = 2.35 + Math.cos(t * 36) * 0.55;
          rig.starsGroup.visible = true;
          rig.starsGroup.rotation.y = t * 9.5;
          if (rig.launchTime === 0) {
            rig.bodyGroup.position.set(0, 0, 0);
            rig.bodyGroup.rotation.set(0, 0, 0);
            rig.hatGroup.position.y = 1.64;
            rig.hatGroup.rotation.set(0, 0, 0);
            system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.25);
            system.cameraShakePower = Math.max(system.cameraShakePower, 0.18);
            spawnBurst(getTargetFacePos(side, avatars), 'tile_bonk');
          }
          continue;
        } else {
          const waddleY = isWalkingWaddle ? Math.abs(Math.sin(t * 14)) * 0.34 : 0;
          const waddleTilt = isWalkingWaddle ? Math.sin(t * 14) * 0.14 : 0;
          if (rig.emote === 'ragdoll') {
            rig.bodyGroup.position.set(0, -1.05, 0);
            rig.bodyGroup.rotation.set(-Math.PI * 0.46, 0, 0.24);
          } else if (rig.emote === 'tpose') {
            rig.bodyGroup.position.set(0, 0.65 + Math.sin(t * 3.5) * 0.18, 0);
            rig.bodyGroup.rotation.set(0, Math.sin(t * 2.2) * 0.25, 0);
          } else if (rig.emote === 'dance') {
            rig.bodyGroup.position.set(Math.sin(t * 8) * 0.26, Math.abs(Math.sin(t * 10)) * 0.42, 0);
            rig.bodyGroup.rotation.set(0, Math.sin(t * 5) * 0.35, Math.sin(t * 10) * 0.18);
          } else {
            rig.bodyGroup.rotation.set(0, 0, waddleTilt);
            rig.bodyGroup.position.set(0, idleBob + jumpOffset + waddleY, 0);
          }
        }

        if (rig.uppercutTime > 0) {
          rig.uppercutTime = Math.max(0, rig.uppercutTime - dtSec);
        }

        if (rig.hitTime > 0) {
          rig.hitTime = Math.max(0, rig.hitTime - dtSec);
          const elapsed = Math.max(0, rig.hitDuration - rig.hitTime);

          const decay = Math.exp(-elapsed * 3.5);
          const wobble = Math.sin(elapsed * 26) * decay;
          const uppercutSnap = rig.uppercutTime > 0 ? Math.sin((rig.uppercutTime / 1.15) * Math.PI) * 1.1 : 0;
          rig.headPivot.rotation.z = wobble * 0.68 * rig.hitDir;
          rig.headPivot.rotation.x =
            -Math.abs(Math.sin(elapsed * 14)) * decay * 0.62 - uppercutSnap;
          rig.headPivot.rotation.y = Math.sin(elapsed * 18) * decay * 0.6 * rig.hitDir;

          rig.leftBrow.rotation.z = -0.45;
          rig.rightBrow.rotation.z = 0.45;

          if (elapsed < 1.15) {
            const hp = elapsed / 1.15;
            rig.hatGroup.position.y = 1.64 + Math.sin(hp * Math.PI) * (uppercutSnap > 0 ? 3.2 : 2.35);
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
          const act = rig.presenceActivity;
          let targetHeadY = Math.sin(t * 1.15 + rig.phaseOffset) * 0.16;
          let targetHeadX = 0;

          if (act === 'drawing') {
            targetHeadY = rig.side === 'top' ? 2.4 : rig.side === 'left' ? -0.9 : 0.9;
            targetHeadX = -0.18;
          } else if (act === 'grabbing_prop') {
            if (rig.aimSide === 'bottom') targetHeadY = 0;
            else if (rig.aimSide === 'left') targetHeadY = rig.side === 'top' ? -0.65 : 0.4;
            else if (rig.aimSide === 'right') targetHeadY = rig.side === 'top' ? 0.65 : -0.4;
            else targetHeadY = rig.lookX * 0.55;
            targetHeadX = -0.08 + rig.lookY * 0.2;
          } else if (act === 'typing') {
            targetHeadX = 0.24;
            targetHeadY = Math.sin(t * 5) * 0.08;
          } else if (act === 'picking_tile') {
            targetHeadX = 0.28;
            targetHeadY = rig.lookX * 0.4;
          } else if (act === 'peeking') {
            targetHeadY = Math.sin(t * 2.2) * 0.55;
            targetHeadX = 0.12;
          } else if (rig.lookX !== 0 || rig.lookY !== 0) {
            targetHeadY = rig.lookX * 0.38;
            targetHeadX = -rig.lookY * 0.18;
          }

          const headDamp = 1 - Math.exp(-11.5 * dtSec);
          rig.headPivot.rotation.x += (targetHeadX - rig.headPivot.rotation.x) * headDamp;
          rig.headPivot.rotation.z =
            rig.headPivot.rotation.z * Math.exp(-10 * dtSec) +
            angryShake +
            (act === 'peeking' ? Math.sin(t * 2.5) * 0.18 : 0);
          rig.headPivot.rotation.y += (targetHeadY - rig.headPivot.rotation.y) * headDamp;
          rig.hatGroup.position.y = 1.64;
          rig.hatGroup.rotation.set(0, 0, 0);
          rig.starsGroup.visible = false;
          rig.shockMouth.visible = Boolean(incoming);
          rig.normalMouth.visible = !incoming;

          // Live voice-chat OR furious megaphone rant mouth flapping!
          if ((isSpeaking || rig.rantTime > 0) && !incoming) {
            const talkOpen = 1.2 + Math.abs(Math.sin(t * (rig.rantTime > 0 ? 28 : 17) + rig.phaseOffset)) * 2.8;
            rig.normalMouth.scale.set(1.18, talkOpen, 1);
          } else {
            rig.normalMouth.scale.set(1, 1, 1);
          }

          const browAngle =
            rig.rageLevel >= 2 || rig.rantTime > 0 || act === 'grabbing_prop' ? 0.42 : isTurn ? 0.16 : 0;
          rig.leftBrow.rotation.z = -browAngle;
          rig.rightBrow.rotation.z = browAngle;

          if (rig.rantTime > 0) {
            // Left hand holds megaphone to mouth; right hand furiously wags accusingly!
            rig.leftHand.position.set(-0.52, 2.02, 1.32);
            rig.rightHand.position.set(
              1.15 + Math.sin(t * 22) * 0.35,
              2.15 + Math.cos(t * 24) * 0.32,
              1.68,
            );
          } else if (showCensorHand) {
            rig.leftHand.position.set(-1.32, 1.35, 0.92);
            rig.rightHand.position.set(0.82, 2.08 + Math.sin(t * 10) * 0.14, 1.72);
          } else if (rig.emote === 'tpose') {
            rig.leftHand.position.set(-2.35, 1.62, 0.1);
            rig.rightHand.position.set(2.35, 1.62, 0.1);
          } else if (rig.emote === 'dance') {
            rig.leftHand.position.set(-1.55, 2.25 + Math.sin(t * 14) * 0.55, 0.85);
            rig.rightHand.position.set(1.55, 2.25 - Math.sin(t * 14) * 0.55, 0.85);
          } else if (act === 'typing') {
            rig.leftHand.position.set(-0.62, 1.38 + Math.abs(Math.sin(t * 22)) * 0.22, 1.25);
            rig.rightHand.position.set(0.62, 1.38 + Math.abs(Math.cos(t * 22)) * 0.22, 1.25);
          } else if (act === 'drawing') {
            rig.leftHand.position.set(-1.32, 1.32, 0.92);
            rig.rightHand.position.set(
              1.15 + Math.sin(t * 9) * 0.45,
              2.55 + Math.cos(t * 13) * 0.32,
              0.7,
            );
          } else if (act === 'grabbing_prop') {
            rig.leftHand.position.set(-1.38, 1.42, 0.96);
            rig.rightHand.position.set(
              1.42 + Math.sin(t * 11) * 0.18,
              2.62 + Math.cos(t * 11) * 0.16,
              1.25,
            );
          } else if (isWalkingWaddle) {
            rig.leftHand.position.set(-1.42, 1.28, 0.85 + Math.sin(t * 14) * 0.52);
            rig.rightHand.position.set(1.42, 1.28, 0.85 - Math.sin(t * 14) * 0.52);
          } else {
            const handLift =
              rig.victoryTime > 0
                ? 0.95
                : isTurn || act === 'picking_tile'
                  ? 0.34
                  : isSpeaking
                    ? 0.22
                    : rig.rageLevel >= 3
                      ? 0.3
                      : 0;
            const handFreq =
              rig.victoryTime > 0 ? 15 : rig.rageLevel >= 3 ? 14 : isSpeaking ? 9.5 : 2.7;
            const handAmp =
              rig.victoryTime > 0 ? 0.45 : rig.rageLevel >= 3 ? 0.25 : isSpeaking ? 0.22 : 0.11;
            rig.leftHand.position.set(
              -1.38,
              1.32 + handLift + Math.sin(t * handFreq + rig.phaseOffset) * handAmp,
              0.96,
            );
            rig.rightHand.position.set(
              1.38,
              1.32 + handLift + Math.cos(t * handFreq + rig.phaseOffset) * handAmp,
              0.96,
            );
          }
        }
      }

      // 2. Advance Chaos Projectiles (Slap, Boxing Punch, Slipper, Pie, Tomato, Coffee, Boba, Plunger, Cash, Chicken, Tile!)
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
            proj.mesh.lookAt(proj.targetPos);
            proj.mesh.rotateY(-0.9 + p * 2.2);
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
            // Perpendicular follow-through tangent so left/right slaps sweep cleanly across their cheek!
            tmpDir.subVectors(proj.targetPos, proj.startPos);
            tmpDir.y = 0;
            if (tmpDir.lengthSq() < 0.001) tmpDir.set(0, 0, -1);
            tmpDir.normalize();
            tmpPerp.set(-tmpDir.z, 0, tmpDir.x);
            proj.mesh.position.copy(proj.targetPos).addScaledVector(tmpPerp, fp * 2.4);
            proj.mesh.position.y = proj.targetPos.y + fp * 0.6;
            proj.mesh.rotation.y += dtSec * 8;
            proj.mesh.scale.setScalar(Math.max(0.05, 1.15 * (1 - fp)));
          }
        } else if (proj.kind === 'boxing_punch') {
          const clamped = Math.min(1, Math.max(0, rawT));
          if (clamped < 0.62) {
            const p = clamped / 0.62;
            const eased = p * p;
            proj.mesh.position.lerpVectors(proj.startPos, proj.targetPos, eased);
            // Swoops low then blasts UP into their jaw like a classic uppercut!
            proj.mesh.position.y += Math.sin(p * Math.PI) * -0.45 + p * 0.45;
            proj.mesh.lookAt(proj.targetPos);
          } else {
            if (!proj.impactFired) {
              proj.impactFired = true;
              if (proj.targetSide && proj.targetSide !== 'bottom') {
                system.triggerHit(proj.targetSide, 1, 'boxing_punch');
              }
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.34);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.28);
              proj.onImpact?.();
            }
            const fp = (clamped - 0.62) / 0.38;
            proj.mesh.position.set(
              proj.targetPos.x,
              proj.targetPos.y + fp * 2.1,
              proj.targetPos.z,
            );
            proj.mesh.scale.setScalar(Math.max(0.05, 1.25 * (1 - fp)));
          }
        } else {
          const clamped = Math.max(0, rawT);
          if (clamped < 0.72) {
            const p = clamped / 0.72;
            proj.mesh.position.lerpVectors(proj.startPos, proj.targetPos, p);
            proj.mesh.position.y += Math.sin(p * Math.PI) * proj.arcHeight;
            if (proj.kind === 'slipper') {
              proj.mesh.rotation.y += dtSec * 28;
              proj.mesh.rotation.x = 0.25;
              proj.mesh.rotation.z = Math.sin(p * Math.PI * 3) * 0.35;
            } else if (proj.kind === 'pie' || proj.kind === 'plunger') {
              proj.mesh.lookAt(proj.targetPos);
              if (proj.kind === 'pie') proj.mesh.rotateX(Math.PI / 2);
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
            const bp = (clamped - 0.72) / 0.28;
            if (proj.kind === 'pie' || proj.kind === 'tomato' || proj.kind === 'plunger') {
              proj.mesh.scale.set(
                1 + bp * 0.6,
                Math.max(0.05, 1 - bp * 1.4),
                1 + bp * 0.6,
              );
            } else {
              const bounceDir = SCRATCH_BOUNCE_DIR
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

      // 3. Advance 3D Comic Impact Burst Particles, Confetti, Cash Bills & Rage Steam Puffs
      for (let i = particles.length - 1; i >= 0; i -= 1) {
        const pt = particles[i]!;
        pt.age += dtSec;
        if (pt.age >= pt.life) {
          particlesGroup.remove(pt.mesh);
          disposeParticleMatIfOwned(pt.mesh.material as THREE.Material);
          particles.splice(i, 1);
          continue;
        }
        pt.vel.y -= pt.gravity * dtSec;
        if (pt.flutter) {
          pt.vel.x += Math.sin(t * 9 + i) * 1.6 * dtSec;
          pt.vel.z += Math.cos(t * 7 + i) * 1.6 * dtSec;
          pt.vel.y = Math.max(pt.vel.y, -2.4);
        }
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
          pt.mesh.scale.setScalar(Math.max(0.02, pt.baseScale * (1 - progress * 0.85)));
        }
      }

      let shakeX = 0;
      let shakeY = 0;
      if (system.cameraShakeTime > 0) {
        system.cameraShakeTime = Math.max(0, system.cameraShakeTime - dtSec);
        const mag = system.cameraShakePower * Math.min(1, system.cameraShakeTime / 0.42);
        shakeX = (Math.random() * 2 - 1) * mag;
        shakeY = (Math.random() * 2 - 1) * mag;
      }

      let povLaunchY = 0;
      let povRollZ = 0;
      if (povLaunchTimer > 0) {
        povLaunchTimer = Math.max(0, povLaunchTimer - dtSec);
        const lp = 1 - povLaunchTimer / Math.max(0.1, povLaunchDuration);
        povLaunchY = Math.sin(lp * Math.PI) * 5.2 * povLaunchPower;
        povRollZ = Math.sin(lp * Math.PI * 2) * 0.14 * povLaunchPower;
      }

      let tableHopY = 0;
      if (tableHopTimer > 0) {
        tableHopTimer = Math.max(0, tableHopTimer - dtSec);
        const hp = 1 - tableHopTimer / Math.max(0.1, tableHopDuration);
        tableHopY = Math.max(0, Math.sin(Math.min(1, hp) * Math.PI) * (povFlipZeroG ? 0.36 : 0.24));
      }

      return { shakeX, shakeY, povLaunchY, povRollZ, tableHopY };
    },

    dispose() {
      system.clearActiveChaos();
      for (const pt of particles) {
        particlesGroup.remove(pt.mesh);
        disposeParticleMatIfOwned(pt.mesh.material as THREE.Material);
      }
      particles.length = 0;
      for (const mat of pooledParticleMats.values()) {
        mat.dispose();
      }
      pooledParticleMats.clear();
      sharedDropGeo.dispose();
      sharedStarGeo.dispose();
      sharedConfettiGeo.dispose();
      sharedMiniTileGeo.dispose();

      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        clearRantBubble(avatars[side]);
      }
      if (bangFlash) {
        const bangMat = bangFlash.material as THREE.SpriteMaterial;
        bangMat.map?.dispose();
        bangMat.dispose();
      }
      const disposedGeos = new Set<THREE.BufferGeometry>([
        sharedDropGeo,
        sharedStarGeo,
        sharedConfettiGeo,
        sharedMiniTileGeo,
      ]);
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

  return system;
}
