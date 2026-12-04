import * as THREE from 'three';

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
  hitTime: number; // remaining seconds of dizzy/hit reaction
  hitDir: number; // -1 or +1 slap direction
  jumpTime: number; // remaining seconds of startled jump
  phaseOffset: number;
  basePos: THREE.Vector3;
  baseRotY: number;
}

export interface ChaosProjectile {
  mesh: THREE.Object3D;
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  targetSide: ChaosSide | null;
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
  projectilesGroup: THREE.Group;
  projectiles: ChaosProjectile[];
  cameraShakeTime: number;
  cameraShakePower: number;
  triggerHit: (side: ChaosSide, dir?: number) => void;
  triggerTableSlam: () => void;
  launchSlap: (fromSide: ChaosSide | 'bottom', targetSide: ChaosSide, onImpact?: () => void) => void;
  launchProp: (
    kind: 'tile_bonk' | 'duck' | 'boba',
    fromSide: ChaosSide | 'bottom',
    targetSide: ChaosSide,
    onImpact?: () => void,
  ) => void;
  update: (nowMs: number, dtSec: number, activeSide: ChaosSide | 'bottom' | null) => {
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
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.05 });
  const cuffMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.6 });

  const palm = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), mat);
  palm.scale.set(1.0, 0.72, 1.12);
  g.add(palm);

  const thumb = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), mat);
  thumb.position.set(0.28, 0.03, 0.08);
  thumb.scale.set(1.2, 0.8, 0.8);
  g.add(thumb);

  const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.16, 12), cuffMat);
  cuff.rotation.x = Math.PI / 2;
  cuff.position.set(0, 0, -0.34);
  g.add(cuff);

  return g;
}

function makeGiantSlapHand(): THREE.Group {
  const g = new THREE.Group();
  const gloveMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.38,
    metalness: 0.04,
  });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.5 });

  // Oversized cartoon palm
  const palm = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.05, 0.34), gloveMat);
  g.add(palm);

  // 4 chunky splayed fingers
  for (let i = 0; i < 4; i += 1) {
    const finger = new THREE.Mesh(new THREE.CapsuleGeometry(0.12, 0.52, 6, 10), gloveMat);
    finger.position.set(-0.39 + i * 0.26, 0.76 + (i === 1 || i === 2 ? 0.08 : 0), 0);
    g.add(finger);
  }

  // Big cartoon thumb sticking out
  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.42, 6, 10), gloveMat);
  thumb.position.set(-0.72, 0.05, 0.05);
  thumb.rotation.z = 0.72;
  g.add(thumb);

  // Red cuff band
  const cuff = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.22, 0.38), stripeMat);
  cuff.position.set(0, -0.58, 0);
  g.add(cuff);

  g.scale.setScalar(1.05);
  return g;
}

function makeRubberDuck(): THREE.Group {
  const g = new THREE.Group();
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffd426, roughness: 0.32 });
  const orange = new THREE.MeshStandardMaterial({ color: 0xf46b1a, roughness: 0.35 });
  const black = new THREE.MeshStandardMaterial({ color: 0x161616, roughness: 0.2 });

  const body = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 12), yellow);
  body.scale.set(1.0, 0.78, 1.25);
  g.add(body);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), yellow);
  head.position.set(0, 0.36, 0.28);
  g.add(head);

  const bill = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.28, 10), orange);
  bill.rotation.x = Math.PI / 2;
  bill.position.set(0, 0.33, 0.58);
  g.add(bill);

  const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 8), black);
  eyeL.position.set(-0.14, 0.44, 0.49);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.14;
  g.add(eyeL, eyeR);

  return g;
}

function makeBobaCup(): THREE.Group {
  const g = new THREE.Group();
  const teaMat = new THREE.MeshStandardMaterial({ color: 0xd9a875, roughness: 0.3 });
  const pearlMat = new THREE.MeshStandardMaterial({ color: 0x201510, roughness: 0.25 });
  const lidMat = new THREE.MeshStandardMaterial({ color: 0xfff8f0, roughness: 0.22 });
  const strawMat = new THREE.MeshStandardMaterial({ color: 0xff4d88, roughness: 0.3 });

  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.24, 0.78, 14), teaMat);
  g.add(cup);

  const pearls = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.23, 0.2, 14), pearlMat);
  pearls.position.y = -0.28;
  g.add(pearls);

  const lid = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), lidMat);
  lid.position.y = 0.38;
  g.add(lid);

  const straw = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.65, 10), strawMat);
  straw.position.set(0.06, 0.64, 0);
  straw.rotation.z = -0.18;
  g.add(straw);

  return g;
}

function makeFlyingTileProp(): THREE.Group {
  const g = new THREE.Group();
  const ivory = new THREE.MeshStandardMaterial({ color: 0xfbf5e8, roughness: 0.4 });
  const back = new THREE.MeshStandardMaterial({ color: 0x1b6d52, roughness: 0.35 });
  const red = new THREE.MeshStandardMaterial({ color: 0xc92c22, roughness: 0.4 });

  const frontBox = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.22, 0.88), ivory);
  frontBox.position.y = 0.08;
  const backBox = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.18, 0.88), back);
  backBox.position.y = -0.11;
  // Carved Red Dragon glyph bar so it's unmistakable mid-flight
  const glyphV = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.52), red);
  glyphV.position.y = 0.2;
  const glyphH = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.03, 0.22), red);
  glyphH.position.y = 0.2;
  g.add(frontBox, backBox, glyphV, glyphH);
  return g;
}

function buildAvatar(side: ChaosSide): VrAvatarRig {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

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
      pos: new THREE.Vector3(0, 0, -7.15),
      rotY: 0,
      skin: 0xffcfa8,
      shirt: 0xd9483b,
      style: 'shades-boss',
      phase: 0.2,
    },
    left: {
      pos: new THREE.Vector3(-7.15, 0, 0),
      rotY: Math.PI / 2,
      skin: 0xf0ba8d,
      shirt: 0x1d8a67,
      style: 'batam-uncle',
      phase: 2.1,
    },
    right: {
      pos: new THREE.Vector3(7.15, 0, 0),
      rotY: -Math.PI / 2,
      skin: 0xffe0c4,
      shirt: 0x6f42c1,
      style: 'chaos-gremlin',
      phase: 4.3,
    },
  };

  const cfg = configs[side];
  root.position.copy(cfg.pos);
  root.rotation.y = cfg.rotY;

  const skinMat = new THREE.MeshStandardMaterial({ color: cfg.skin, roughness: 0.58 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: cfg.shirt, roughness: 0.65 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.22 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x121215, roughness: 0.15 });
  const browMat = new THREE.MeshStandardMaterial({ color: 0x221b17, roughness: 0.65 });
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x3b1212, roughness: 0.6 });

  // Torso / Shoulders (classic VR half-body bust hovering cleanly behind the table!)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.82, 0.72, 8, 16), shirtMat);
  torso.position.y = 0.75;
  torso.scale.set(1.18, 1.0, 0.78);
  torso.castShadow = true;
  bodyGroup.add(torso);

  // Gold chain for Batam Uncle!
  if (cfg.style === 'batam-uncle') {
    const chain = new THREE.Mesh(
      new THREE.TorusGeometry(0.55, 0.07, 8, 20, Math.PI),
      new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.22, metalness: 0.85 }),
    );
    chain.position.set(0, 1.32, 0.55);
    chain.rotation.x = 0.55;
    chain.rotation.z = Math.PI;
    bodyGroup.add(chain);
  }

  // Springy Bobble-Head Pivot
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.72, 0);
  bodyGroup.add(headPivot);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.95, 20, 18), skinMat);
  head.position.y = 0.78;
  head.scale.set(1.04, 1.0, 0.96);
  head.castShadow = true;
  headPivot.add(head);

  // Funny Goofy Ears
  const earL = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), skinMat);
  earL.position.set(-0.96, 0.74, -0.02);
  const earR = earL.clone();
  earR.position.x = 0.96;
  headPivot.add(earL, earR);

  // Big Expressive Googly Eyes!
  const makeEye = (x: number, pupilOffsetX: number) => {
    const eg = new THREE.Group();
    eg.position.set(x, 0.9, 0.82);
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 12), whiteMat);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 10), pupilMat);
    pupil.position.set(pupilOffsetX, 0, 0.18);
    eg.add(sclera, pupil);
    return eg;
  };
  const derp = cfg.style === 'chaos-gremlin' ? 0.05 : 0;
  const leftEye = makeEye(-0.34, derp);
  const rightEye = makeEye(0.34, -derp);
  headPivot.add(leftEye, rightEye);

  // Expressive Eyebrows
  const browGeo = new THREE.BoxGeometry(0.38, 0.09, 0.1);
  const leftBrow = new THREE.Mesh(browGeo, browMat);
  leftBrow.position.set(-0.34, 1.24, 0.86);
  const rightBrow = new THREE.Mesh(browGeo, browMat);
  rightBrow.position.set(0.34, 1.24, 0.86);
  headPivot.add(leftBrow, rightBrow);

  // Funny Nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 10), skinMat);
  nose.position.set(0, 0.68, 0.95);
  headPivot.add(nose);

  // Normal grin mouth + Shock "O" mouth when slapped!
  const normalMouth = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.1, 0.08), mouthMat);
  normalMouth.position.set(0, 0.36, 0.86);
  const shockMouth = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.06, 8, 16), mouthMat);
  shockMouth.position.set(0, 0.36, 0.9);
  shockMouth.visible = false;
  headPivot.add(normalMouth, shockMouth);

  // Mustache for Batam Uncle
  if (cfg.style === 'batam-uncle') {
    const stache = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.13, 0.12), browMat);
    stache.position.set(0, 0.52, 0.92);
    headPivot.add(stache);
  }

  // Removable Hat / Accessory Group (flies off when slapped!)
  const hatGroup = new THREE.Group();
  hatGroup.position.set(0, 1.56, 0);
  headPivot.add(hatGroup);
  let propeller: THREE.Object3D | null = null;

  if (cfg.style === 'shades-boss') {
    // Chunky Deal-With-It Shades sitting on face + Propeller Cap on top!
    const shadesMat = new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.18, metalness: 0.4 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.24, 0.14), shadesMat);
    frame.position.set(0, -0.66, 0.96);
    hatGroup.add(frame);

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.94, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.55 }),
    );
    cap.position.y = -0.68;
    hatGroup.add(cap);

    const propPivot = new THREE.Group();
    propPivot.position.set(0, 0.34, 0);
    const blade1 = new THREE.Mesh(
      new THREE.BoxGeometry(0.88, 0.04, 0.14),
      new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 }),
    );
    const blade2 = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.04, 0.88),
      new THREE.MeshStandardMaterial({ color: 0xef4444, roughness: 0.35 }),
    );
    propPivot.add(blade1, blade2);
    hatGroup.add(propPivot);
    propeller = propPivot;
  } else if (cfg.style === 'batam-uncle') {
    // Oversized Bright Yellow Bucket Hat!
    const hatMat = new THREE.MeshStandardMaterial({ color: 0xf5b82e, roughness: 0.6 });
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(1.32, 1.46, 0.14, 18), hatMat);
    brim.position.y = -0.02;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.98, 0.62, 16), hatMat);
    crown.position.y = 0.32;
    hatGroup.add(brim, crown);
  } else {
    // Tall Wizard / Party Cone Hat + Magenta Pom-Pom!
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(0.92, 1.55, 16),
      new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.5 }),
    );
    cone.position.y = 0.62;
    const pom = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xf43f5e, roughness: 0.4 }),
    );
    pom.position.y = 1.42;
    hatGroup.add(cone, pom);
  }

  // Orbiting Golden Cartoon Dizzy Stars Halo (hidden until bonked!)
  const starsGroup = new THREE.Group();
  starsGroup.position.set(0, 2.02, 0);
  starsGroup.visible = false;
  const starMat = new THREE.MeshStandardMaterial({
    color: 0xffde3b,
    emissive: 0x996b00,
    emissiveIntensity: 0.5,
    roughness: 0.25,
  });
  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2;
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), starMat);
    star.position.set(Math.cos(angle) * 1.15, 0, Math.sin(angle) * 1.15);
    starsGroup.add(star);
  }
  headPivot.add(starsGroup);

  // Floating PokerStars-VR style Mittens
  const leftHand = makeVrMitten();
  leftHand.position.set(-1.35, 1.28, 0.9);
  const rightHand = makeVrMitten();
  rightHand.position.set(1.35, 1.28, 0.9);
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
  if (side === 'bottom') return new THREE.Vector3(0.4, 2.5, 6.2);
  if (side === 'top') return new THREE.Vector3(0, 2.4, -6.2);
  if (side === 'left') return new THREE.Vector3(-6.2, 2.4, 0);
  return new THREE.Vector3(6.2, 2.4, 0);
}

function getAvatarFacePos(side: ChaosSide): THREE.Vector3 {
  if (side === 'top') return new THREE.Vector3(0, 2.5, -6.3);
  if (side === 'left') return new THREE.Vector3(-6.3, 2.5, 0);
  return new THREE.Vector3(6.3, 2.5, 0);
}

export function createVrChaosSystem(): VrChaosSystem {
  const group = new THREE.Group();
  const avatars: Record<ChaosSide, VrAvatarRig> = {
    top: buildAvatar('top'),
    left: buildAvatar('left'),
    right: buildAvatar('right'),
  };
  group.add(avatars.top.root, avatars.left.root, avatars.right.root);

  const projectilesGroup = new THREE.Group();
  group.add(projectilesGroup);

  const system: VrChaosSystem = {
    group,
    avatars,
    projectilesGroup,
    projectiles: [],
    cameraShakeTime: 0,
    cameraShakePower: 0,

    triggerHit(side: ChaosSide, dir = 1) {
      const rig = avatars[side];
      rig.hitTime = 2.4;
      rig.hitDir = dir >= 0 ? 1 : -1;
      rig.starsGroup.visible = true;
      rig.shockMouth.visible = true;
      rig.normalMouth.visible = false;
    },

    triggerTableSlam() {
      system.cameraShakeTime = 0.36;
      system.cameraShakePower = 0.24;
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        avatars[side].jumpTime = 0.72;
      }
    },

    launchSlap(fromSide, targetSide, onImpact) {
      const hand = makeGiantSlapHand();
      const startPos = getSideOriginPos(fromSide);
      if (fromSide === 'bottom') {
        startPos.set(2.4, 2.6, 5.4);
      }
      const targetPos = getAvatarFacePos(targetSide);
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

    launchProp(kind, fromSide, targetSide, onImpact) {
      const mesh =
        kind === 'duck'
          ? makeRubberDuck()
          : kind === 'boba'
            ? makeBobaCup()
            : makeFlyingTileProp();
      const startPos = getSideOriginPos(fromSide);
      const targetPos = getAvatarFacePos(targetSide);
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
        arcHeight: kind === 'tile_bonk' ? 1.5 : 2.3,
        impactFired: false,
        onImpact,
      });
    },

    update(nowMs, dtSec, activeSide) {
      const t = nowMs * 0.001;

      // 1. Update 3 Goofy VR Avatars (Idle bobbing + blinking + hit ragdoll + hat launch + dizzy stars!)
      for (const side of ['top', 'left', 'right'] as ChaosSide[]) {
        const rig = avatars[side];
        const isTurn = activeSide === side;

        // Spinning propeller cap!
        if (rig.propeller) {
          rig.propeller.rotation.y += dtSec * (rig.hitTime > 0 ? 22 : isTurn ? 10 : 4.5);
        }

        // Periodic cartoon eye blink
        const blinkCycle = (t + rig.phaseOffset) % 4.2;
        const eyeScaleY = blinkCycle > 4.08 ? 0.12 : 1.0;
        rig.leftEye.scale.y = eyeScaleY;
        rig.rightEye.scale.y = eyeScaleY;

        // Idle gentle breathing bob & hand hovering
        const idleBob = Math.sin(t * 2.2 + rig.phaseOffset) * 0.08;
        let jumpOffset = 0;
        if (rig.jumpTime > 0) {
          rig.jumpTime = Math.max(0, rig.jumpTime - dtSec);
          const jp = 1 - rig.jumpTime / 0.72;
          jumpOffset = Math.sin(jp * Math.PI) * 0.95;
        }
        rig.bodyGroup.position.y = idleBob + jumpOffset;

        if (rig.hitTime > 0) {
          rig.hitTime = Math.max(0, rig.hitTime - dtSec);
          const elapsed = 2.4 - rig.hitTime;

          // Exaggerated spring-damped cartoon head whiplash!
          const decay = Math.exp(-elapsed * 3.8);
          const wobble = Math.sin(elapsed * 26) * decay;
          rig.headPivot.rotation.z = wobble * 0.62 * rig.hitDir;
          rig.headPivot.rotation.x = -Math.abs(Math.sin(elapsed * 14)) * decay * 0.55;
          rig.headPivot.rotation.y = Math.sin(elapsed * 18) * decay * 0.55 * rig.hitDir;

          // Angry / dazed eyebrows
          rig.leftBrow.rotation.z = -0.38;
          rig.rightBrow.rotation.z = 0.38;

          // Hat launches up and spins wildly during first 1.1s, then lands back!
          if (elapsed < 1.1) {
            const hp = elapsed / 1.1;
            rig.hatGroup.position.y = 1.56 + Math.sin(hp * Math.PI) * 2.15;
            rig.hatGroup.rotation.z = hp * Math.PI * 2 * rig.hitDir;
            rig.hatGroup.rotation.x = Math.sin(hp * Math.PI) * 0.6;
          } else {
            rig.hatGroup.position.y = 1.56;
            rig.hatGroup.rotation.set(0, 0, 0);
          }

          // Orbit dizzy stars!
          rig.starsGroup.visible = true;
          rig.starsGroup.rotation.y = elapsed * 6.5;

          // Flailing panicked VR mittens!
          rig.leftHand.position.y = 1.85 + Math.sin(elapsed * 28) * 0.42;
          rig.rightHand.position.y = 1.85 + Math.cos(elapsed * 28) * 0.42;
        } else {
          // Smooth return to idle pose
          rig.headPivot.rotation.x *= 0.85;
          rig.headPivot.rotation.z *= 0.85;
          rig.headPivot.rotation.y = Math.sin(t * 1.1 + rig.phaseOffset) * 0.14;
          rig.hatGroup.position.y = 1.56;
          rig.hatGroup.rotation.set(0, 0, 0);
          rig.starsGroup.visible = false;
          rig.shockMouth.visible = false;
          rig.normalMouth.visible = true;
          rig.leftBrow.rotation.z = isTurn ? -0.15 : 0;
          rig.rightBrow.rotation.z = isTurn ? 0.15 : 0;

          const handLift = isTurn ? 0.32 : 0;
          rig.leftHand.position.y = 1.28 + handLift + Math.sin(t * 2.6 + rig.phaseOffset) * 0.1;
          rig.rightHand.position.y =
            1.28 + handLift + Math.cos(t * 2.6 + rig.phaseOffset) * 0.1;
        }
      }

      // 2. Advance Chaos Projectiles (Slap hand swoop, flying ducks, boba cups, yeeted tiles!)
      for (let i = system.projectiles.length - 1; i >= 0; i -= 1) {
        const proj = system.projectiles[i]!;
        const rawT = (nowMs - proj.startTime) / proj.duration;

        if (proj.kind === 'slap') {
          // Swoops across target's face from side-to-side like a PokerStars VR backhand slap!
          const clamped = Math.min(1, Math.max(0, rawT));
          if (clamped < 0.55) {
            const p = clamped / 0.55;
            const eased = p * p;
            proj.mesh.position.lerpVectors(proj.startPos, proj.targetPos, eased);
            proj.mesh.position.y += Math.sin(p * Math.PI) * 0.8;
            proj.mesh.rotation.set(0.3, -1.2 + p * 2.8, -0.5 + p * 1.3);
          } else {
            if (!proj.impactFired) {
              proj.impactFired = true;
              if (proj.targetSide) system.triggerHit(proj.targetSide, 1);
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.16);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.12);
              proj.onImpact?.();
            }
            // Follow-through swipe past their cheek and fade/shrink away
            const fp = (clamped - 0.55) / 0.45;
            proj.mesh.position.x = proj.targetPos.x - fp * 2.2;
            proj.mesh.position.y = proj.targetPos.y + fp * 0.6;
            proj.mesh.rotation.y += dtSec * 8;
            proj.mesh.scale.setScalar(Math.max(0.05, 1.05 * (1 - fp)));
          }
        } else {
          // High comic arc into target's forehead, then brief rebound bounce!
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
              if (proj.targetSide) system.triggerHit(proj.targetSide, -1);
              system.cameraShakeTime = Math.max(system.cameraShakeTime, 0.14);
              system.cameraShakePower = Math.max(system.cameraShakePower, 0.1);
              proj.onImpact?.();
            }
            // Comic bonk bounce backward off their forehead!
            const bp = (rawT - 0.72) / 0.28;
            const bounceDir = new THREE.Vector3()
              .subVectors(proj.startPos, proj.targetPos)
              .normalize();
            proj.mesh.position.copy(proj.targetPos).addScaledVector(bounceDir, bp * 2.1);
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

      // 3. Optional brief comic shake ONLY during slap/bonk/table slam impacts!
      let shakeX = 0;
      let shakeY = 0;
      if (system.cameraShakeTime > 0) {
        system.cameraShakeTime = Math.max(0, system.cameraShakeTime - dtSec);
        const mag = system.cameraShakePower * (system.cameraShakeTime / 0.36);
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
