import * as THREE from 'three';
import type { TileKind } from '@mahjongnow/engine';
import { getTileFaceTexture } from './tileTextures';

export type ChaosSide = 'top' | 'left' | 'right';

export interface VrAvatarRig {
  side: ChaosSide;
  root: THREE.Group;
  bodyGroup: THREE.Group;
  headPivot: THREE.Group;
  hatGroup: THREE.Group;
  propeller: THREE.Object3D | null;
  leftEye: THREE.Group;
  rightEye: THREE.Group;
  leftBrow: THREE.Mesh;
  rightBrow: THREE.Mesh;
  normalMouth: THREE.Mesh;
  shockMouth: THREE.Mesh;
  leftHand: THREE.Group;
  rightHand: THREE.Group;
  starsGroup: THREE.Group;
  hitTime: number;
  hitDir: number;
  jumpTime: number;
  phaseOffset: number;
  basePos: THREE.Vector3;
  baseRotY: number;
}

export interface ChaosProjectile {
  mesh: THREE.Object3D;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetSide: ChaosSide | 'bottom' | null;
  kind: 'slap' | 'tile_bonk' | 'duck' | 'boba';
  startTime: number;
  duration: number;
  arcHeight: number;
  impactFired: boolean;
  onImpact?: () => void;
}

export interface VrChaosSystem {
  group: THREE.Group;
  avatars: Record<ChaosSide, VrAvatarRig>;
  povHandsGroup: THREE.Group;
  projectilesGroup: THREE.Group;
  projectiles: ChaosProjectile[];
  cameraShakeTime: number;
  cameraShakePower: number;
  triggerHit: (side: ChaosSide, dir?: number) => void;
  triggerTableSlam: () => void;
  launchSlap: (
    fromSide: ChaosSide | 'bottom',
    targetSide: ChaosSide | 'bottom',
    onImpact?: () => void,
  ) => void;
  launchProp: (
    kind: 'tile_bonk' | 'duck' | 'boba',
    fromSide: ChaosSide | 'bottom',
    targetSide: ChaosSide | 'bottom',
    tileKind?: TileKind | null,
    onImpact?: () => void,
  ) => void;
  update: (
    nowMs: number,
    dtSec: number,
    activeSide: ChaosSide | 'bottom' | null,
  ) => {
    shakeX: number;
    shakeY: number;
  };
  dispose: () => void;
}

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

  g.scale.setScalar(1.12);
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

  return g;
}

function makeFlyingTileProp(tileKind?: TileKind | null): THREE.Group {
  const g = new THREE.Group();
  const ivory = new THREE.MeshStandardMaterial({ color: 0xfbf5e8, roughness: 0.36 });
  const back = new THREE.MeshStandardMaterial({ color: 0x1b6d52, roughness: 0.32 });

  const frontBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.24, 0.98), ivory);
  frontBox.position.y = 0.09;
  const backBox = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.2, 0.98), back);
  backBox.position.y = -0.13;
  g.add(frontBox, backBox);

  // Render the ACTUAL carved tile face on the flying tile!
  const faceKind: TileKind = tileKind ?? 'C';
  const faceTex = getTileFaceTexture(faceKind, true, 4);
  const faceMat = new THREE.MeshStandardMaterial({
    map: faceTex,
    roughness: 0.7,
    metalness: 0,
  });
  const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.92), faceMat);
  facePlane.rotation.x = -Math.PI / 2;
  facePlane.position.y = 0.215;
  g.add(facePlane);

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
    new THREE.SphereGeometry(1.75, 10, 10),
    new THREE.MeshBasicMaterial({ visible: false }),
  );
  hitSphere.position.set(0, 1.15, 0.2);
  headPivot.add(hitSphere);

  const earL = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), skinMat);
  earL.position.set(-1.02, 0.78, -0.02);
  const earR = earL.clone();
  earR.position.x = 1.02;
  headPivot.add(earL, earR);

  // Giant Bulging Googly Eyes!
  const makeEye = (x: number, pupilOffsetX: number) => {
    const eg = new THREE.Group();
    eg.position.set(x, 0.96, 0.86);
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 12), whiteMat);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.12, 10, 10), pupilMat);
    pupil.position.set(pupilOffsetX, 0, 0.2);
    eg.add(sclera, pupil);
    return eg;
  };
  const derp = cfg.style === 'chaos-gremlin' ? 0.06 : 0;
  const leftEye = makeEye(-0.36, derp);
  const rightEye = makeEye(0.36, -derp);
  headPivot.add(leftEye, rightEye);

  const browGeo = new THREE.BoxGeometry(0.42, 0.1, 0.1);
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
    leftEye,
    rightEye,
    leftBrow,
    rightBrow,
    normalMouth,
    shockMouth,
    leftHand,
    rightHand,
    starsGroup,
    hitTime: 0,
    hitDir: 1,
    jumpTime: 0,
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
  group.add(projectilesGroup);

  const system: VrChaosSystem = {
    group,
    avatars,
    povHandsGroup,
    projectilesGroup,
    projectiles: [],
    cameraShakeTime: 0,
    cameraShakePower: 0,

    triggerHit(side: ChaosSide, dir = 1) {
      const rig = avatars[side];
      rig.hitTime = 2.45;
      rig.hitDir = dir >= 0 ? 1 : -1;
      rig.starsGroup.visible = true;
      rig.shockMouth.visible = true;
      rig.normalMouth.visible = false;
    },

    triggerTableSlam() {
      system.cameraShakeTime = 0.38;
      system.cameraShakePower = 0.28;
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        avatars[side].jumpTime = 0.72;
      }
    },

    launchSlap(fromSide, targetSide, onImpact) {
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
      const mesh =
        kind === 'duck'
          ? makeRubberDuck()
          : kind === 'boba'
            ? makeBobaCup()
            : makeFlyingTileProp(tileKind);
      const startPos = getSideOriginPos(fromSide);
      const targetPos = getTargetFacePos(targetSide);
      mesh.position.copy(startPos);
      projectilesGroup.add(mesh);

      system.projectiles.push({
        mesh,
        startPos,
        targetPos,
        targetSide,
        kind,
        startTime: performance.now(),
        duration: kind === 'tile_bonk' ? 320 : 410,
        arcHeight: kind === 'tile_bonk' ? 1.55 : 2.35,
        impactFired: false,
        onImpact,
      });
    },

    update(nowMs, dtSec, activeSide) {
      const t = nowMs * 0.001;

      // Gentle idle bob on YOUR floating POV mittens!
      povLeft.position.y = 1.05 + Math.sin(t * 2.1) * 0.09;
      povRight.position.y = 1.05 + Math.cos(t * 2.1) * 0.09;

      // 1. Update 3 Goofy VR Avatars
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        const rig = avatars[side];
        const isTurn = activeSide === side;

        if (rig.propeller) {
          rig.propeller.rotation.y += dtSec * (rig.hitTime > 0 ? 24 : isTurn ? 11 : 5);
        }

        const blinkCycle = (t + rig.phaseOffset) % 4.0;
        const eyeScaleY = blinkCycle > 3.88 ? 0.12 : 1.0;
        rig.leftEye.scale.y = eyeScaleY;
        rig.rightEye.scale.y = eyeScaleY;

        const idleBob = Math.sin(t * 2.3 + rig.phaseOffset) * 0.09;
        let jumpOffset = 0;
        if (rig.jumpTime > 0) {
          rig.jumpTime = Math.max(0, rig.jumpTime - dtSec);
          const jp = 1 - rig.jumpTime / 0.72;
          jumpOffset = Math.sin(jp * Math.PI) * 1.05;
        }
        rig.bodyGroup.position.y = idleBob + jumpOffset;

        if (rig.hitTime > 0) {
          rig.hitTime = Math.max(0, rig.hitTime - dtSec);
          const elapsed = 2.45 - rig.hitTime;

          const decay = Math.exp(-elapsed * 3.6);
          const wobble = Math.sin(elapsed * 26) * decay;
          rig.headPivot.rotation.z = wobble * 0.65 * rig.hitDir;
          rig.headPivot.rotation.x = -Math.abs(Math.sin(elapsed * 14)) * decay * 0.58;
          rig.headPivot.rotation.y = Math.sin(elapsed * 18) * decay * 0.58 * rig.hitDir;

          rig.leftBrow.rotation.z = -0.42;
          rig.rightBrow.rotation.z = 0.42;

          if (elapsed < 1.15) {
            const hp = elapsed / 1.15;
            rig.hatGroup.position.y = 1.64 + Math.sin(hp * Math.PI) * 2.25;
            rig.hatGroup.rotation.z = hp * Math.PI * 2 * rig.hitDir;
            rig.hatGroup.rotation.x = Math.sin(hp * Math.PI) * 0.65;
          } else {
            rig.hatGroup.position.y = 1.64;
            rig.hatGroup.rotation.set(0, 0, 0);
          }

          rig.starsGroup.visible = true;
          rig.starsGroup.rotation.y = elapsed * 6.8;

          rig.leftHand.position.y = 1.95 + Math.sin(elapsed * 28) * 0.45;
          rig.rightHand.position.y = 1.95 + Math.cos(elapsed * 28) * 0.45;
        } else {
          rig.headPivot.rotation.x *= 0.85;
          rig.headPivot.rotation.z *= 0.85;
          rig.headPivot.rotation.y = Math.sin(t * 1.15 + rig.phaseOffset) * 0.16;
          rig.hatGroup.position.y = 1.64;
          rig.hatGroup.rotation.set(0, 0, 0);
          rig.starsGroup.visible = false;
          rig.shockMouth.visible = false;
          rig.normalMouth.visible = true;
          rig.leftBrow.rotation.z = isTurn ? -0.15 : 0;
          rig.rightBrow.rotation.z = isTurn ? 0.15 : 0;

          const handLift = isTurn ? 0.34 : 0;
          rig.leftHand.position.y = 1.32 + handLift + Math.sin(t * 2.7 + rig.phaseOffset) * 0.11;
          rig.rightHand.position.y =
            1.32 + handLift + Math.cos(t * 2.7 + rig.phaseOffset) * 0.11;
        }
      }

      // 2. Advance Chaos Projectiles (Slap hand, rubber duck, boba, yeeted Mahjong tile!)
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
                system.triggerHit(proj.targetSide, 1);
              }
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.18);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.14);
              proj.onImpact?.();
            }
            const fp = (clamped - 0.55) / 0.45;
            proj.mesh.position.x = proj.targetPos.x - fp * 2.4;
            proj.mesh.position.y = proj.targetPos.y + fp * 0.6;
            proj.mesh.rotation.y += dtSec * 8;
            proj.mesh.scale.setScalar(Math.max(0.05, 1.12 * (1 - fp)));
          }
        } else {
          if (rawT < 0.72) {
            const p = rawT / 0.72;
            proj.mesh.position.lerpVectors(proj.startPos, proj.targetPos, p);
            proj.mesh.position.y += Math.sin(p * Math.PI) * proj.arcHeight;
            proj.mesh.rotation.x += dtSec * 14;
            proj.mesh.rotation.y += dtSec * 10;
            proj.mesh.rotation.z += dtSec * 8;
          } else {
            if (!proj.impactFired) {
              proj.impactFired = true;
              if (proj.targetSide && proj.targetSide !== 'bottom') {
                system.triggerHit(proj.targetSide, -1);
              }
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.16);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.12);
              proj.onImpact?.();
            }
            const bp = (rawT - 0.72) / 0.28;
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

      let shakeX = 0;
      let shakeY = 0;
      if (system.cameraShakeTime > 0) {
        system.cameraShakeTime = Math.max(0, system.cameraShakeTime - dtSec);
        const mag = system.cameraShakePower * (system.cameraShakeTime / 0.38);
        shakeX = (Math.random() * 2 - 1) * mag;
        shakeY = (Math.random() * 2 - 1) * mag;
      }

      return { shakeX, shakeY };
    },

    dispose() {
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

  return system;
}
