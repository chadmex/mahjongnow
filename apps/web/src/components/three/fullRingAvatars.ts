import * as THREE from 'three';

export interface FullRingExtraAvatars {
  group: THREE.Group;
  setSeatCount: (seatCount: number) => void;
  pulseHype: () => void;
  update: (nowSec: number, activeSeat: number | null) => void;
  dispose: () => void;
}

interface ExtraAvatarNode {
  root: THREE.Group;
  headPivot: THREE.Group;
  baseY: number;
  baseRotY: number;
  phase: number;
  seatFor6: number | null;
  seatFor8: number;
}

const EXTRA_PALETTES = [
  { shirt: 0x7b2cbf, skin: 0xf0c29e, hat: 0xffd166, shades: true },  // Brother Fai (Purple VIP + Gold Cap)
  { shirt: 0x0ea5a4, skin: 0xf5cfb0, hat: 0xf43f5e, shades: false }, // Siu Ling (Jade Teal + Coral Beret)
  { shirt: 0xea580c, skin: 0xe3b18a, hat: 0x1e293b, shades: true },  // Ah Keung (Sunset Orange + Bucket Hat)
  { shirt: 0x334155, skin: 0xedc09c, hat: 0xd4a653, shades: true },  // Boss Wong (Tuxedo Slate + Gold Crown)
];

/**
 * Adds 4 extra stylized 3D Kowloon parlor avatars seated at the diagonal oval positions
 * so 6-Max (5 opponents) and 8-Max Full-Ring (7 opponents) fill the entire 3D table!
 */
export function createFullRingExtraAvatars(scene: THREE.Scene): FullRingExtraAvatars {
  const group = new THREE.Group();
  scene.add(group);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };

  const bodyGeo = trackGeo(new THREE.CapsuleGeometry(0.54, 0.72, 6, 12));
  const headGeo = trackGeo(new THREE.SphereGeometry(0.56, 16, 14));
  const eyeGeo = trackGeo(new THREE.SphereGeometry(0.085, 10, 8));
  const pupilGeo = trackGeo(new THREE.SphereGeometry(0.045, 8, 8));
  const handGeo = trackGeo(new THREE.SphereGeometry(0.18, 10, 10));
  const hatGeo = trackGeo(new THREE.CylinderGeometry(0.46, 0.54, 0.24, 14));
  const shadesGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.16, 0.12));

  const whiteMat = trackMat(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.2 }));
  const blackMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.25 }));

  // 4 diagonal oval seats around the poker table (right-front, right-back, left-back, left-front)
  const slots: Array<{ x: number; z: number; seatFor6: number | null; seatFor8: number }> = [
    { x: 5.55, z: 2.35, seatFor6: null, seatFor8: 1 },
    { x: 4.55, z: -3.25, seatFor6: 2, seatFor8: 3 },
    { x: -4.55, z: -3.25, seatFor6: 4, seatFor8: 5 },
    { x: -5.55, z: 2.35, seatFor6: null, seatFor8: 7 },
  ];

  const nodes: ExtraAvatarNode[] = slots.map((slot, idx) => {
    const pal = EXTRA_PALETTES[idx % EXTRA_PALETTES.length]!;
    const root = new THREE.Group();
    const baseY = 0.78;
    root.position.set(slot.x, baseY, slot.z);
    const baseRotY = Math.atan2(-slot.x, -slot.z);
    root.rotation.y = baseRotY;

    const shirtMat = trackMat(new THREE.MeshStandardMaterial({ color: pal.shirt, roughness: 0.65 }));
    const skinMat = trackMat(new THREE.MeshStandardMaterial({ color: pal.skin, roughness: 0.55 }));
    const hatMat = trackMat(new THREE.MeshStandardMaterial({ color: pal.hat, roughness: 0.4, metalness: 0.18 }));

    const body = new THREE.Mesh(bodyGeo, shirtMat);
    body.position.y = 0.25;
    root.add(body);

    const headPivot = new THREE.Group();
    headPivot.position.set(0, 1.12, 0);
    root.add(headPivot);

    const head = new THREE.Mesh(headGeo, skinMat);
    headPivot.add(head);

    // Eyes
    [-0.18, 0.18].forEach((ex) => {
      const eye = new THREE.Mesh(eyeGeo, whiteMat);
      eye.position.set(ex, 0.08, 0.48);
      headPivot.add(eye);
      const pupil = new THREE.Mesh(pupilGeo, blackMat);
      pupil.position.set(ex, 0.08, 0.545);
      headPivot.add(pupil);
    });

    if (pal.shades) {
      const shades = new THREE.Mesh(shadesGeo, blackMat);
      shades.position.set(0, 0.1, 0.52);
      headPivot.add(shades);
    }

    const hat = new THREE.Mesh(hatGeo, hatMat);
    hat.position.set(0, 0.5, 0);
    headPivot.add(hat);

    // Hands resting near table rail
    [-0.55, 0.55].forEach((hx) => {
      const hand = new THREE.Mesh(handGeo, whiteMat);
      hand.position.set(hx, 0.28, 0.52);
      root.add(hand);
    });

    root.visible = false;
    group.add(root);

    return {
      root,
      headPivot,
      baseY,
      baseRotY,
      phase: idx * 1.65,
      seatFor6: slot.seatFor6,
      seatFor8: slot.seatFor8,
    };
  });

  let currentSeatCount = 4;
  let hypeUntilSec = 0;

  const setSeatCount = (seatCount: number) => {
    currentSeatCount = seatCount;
    for (const n of nodes) {
      if (seatCount >= 7) {
        n.root.visible = true;
      } else if (seatCount >= 5) {
        n.root.visible = n.seatFor6 !== null;
      } else {
        n.root.visible = false;
      }
    }
  };

  return {
    group,
    setSeatCount,
    pulseHype() {
      hypeUntilSec = performance.now() / 1000 + 1.8;
    },
    update(nowSec: number, activeSeat: number | null) {
      const hyped = nowSec < hypeUntilSec;
      for (const n of nodes) {
        if (!n.root.visible) continue;
        const mySeat = currentSeatCount >= 7 ? n.seatFor8 : n.seatFor6;
        const isActing = activeSeat !== null && mySeat === activeSeat;
        const bobAmp = hyped ? 0.14 : isActing ? 0.06 : 0.025;
        const bobSpeed = hyped ? 12 : isActing ? 5.2 : 2.1;
        n.root.position.y = n.baseY + Math.abs(Math.sin(nowSec * bobSpeed + n.phase)) * bobAmp;
        n.headPivot.rotation.y = Math.sin(nowSec * 1.4 + n.phase) * 0.18;
        n.headPivot.rotation.x = isActing ? -0.14 : Math.sin(nowSec * 1.1 + n.phase) * 0.05;
      }
    },
    dispose() {
      scene.remove(group);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}
