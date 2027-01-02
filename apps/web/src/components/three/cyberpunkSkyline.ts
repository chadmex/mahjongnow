import * as THREE from 'three';

export interface CyberpunkSkylineRig {
  group: THREE.Group;
  update: (nowSec: number, blackoutAlpha: number) => void;
  dispose: () => void;
}

interface CarAgent {
  axis: 'x' | 'z';
  laneCoord: number;
  pos: number;
  dir: 1 | -1;
  speed: number;
  minPos: number;
  maxPos: number;
  length: number;
  width: number;
  height: number;
  isTaxi: boolean;
}

interface WalkerAgent {
  axis: 'x' | 'z';
  laneCoord: number;
  pos: number;
  dir: 1 | -1;
  speed: number;
  minPos: number;
  maxPos: number;
  phase: number;
  scale: number;
  hasPhoneGlow: boolean;
}

interface SkyCraftAgent {
  radius: number;
  y: number;
  angle: number;
  angSpeed: number;
  blinkPhase: number;
}

function createRoadTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Wet dark midnight asphalt
  ctx.fillStyle = '#0e1118';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle asphalt grain + damp reflection sheen
  for (let i = 0; i < 1600; i += 1) {
    const x = (i * 73) % 512;
    const y = (i * 139) % 512;
    const v = 14 + (i % 14);
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 12}, 0.22)`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Curb edges
  ctx.fillStyle = '#242a36';
  ctx.fillRect(0, 0, 512, 18);
  ctx.fillRect(0, 494, 512, 18);

  // Double amber center divider
  ctx.fillStyle = 'rgba(235, 178, 72, 0.72)';
  ctx.fillRect(0, 248, 512, 5);
  ctx.fillRect(0, 259, 512, 5);

  // Dashed white lane dividers
  ctx.fillStyle = 'rgba(220, 228, 242, 0.55)';
  for (let x = 16; x < 512; x += 64) {
    ctx.fillRect(x, 128, 30, 4);
    ctx.fillRect(x, 380, 30, 4);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(10, 1);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createSidewalkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1a1f2b';
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(120, 138, 168, 0.14)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 2);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createHarborWaterTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(256, 256, 30, 256, 256, 256);
  grad.addColorStop(0, '#070c16');
  grad.addColorStop(0.65, '#050912');
  grad.addColorStop(1, '#03060c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  // Shimmering midnight city reflections on dark harbor ripples
  for (let i = 0; i < 420; i += 1) {
    const x = (i * 97) % 512;
    const y = (i * 53) % 512;
    const w = 10 + (i % 26);
    const warm = i % 3 === 0;
    ctx.fillStyle = warm ? 'rgba(255, 194, 110, 0.055)' : 'rgba(130, 185, 255, 0.055)';
    ctx.fillRect(x, y, w, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function createSoftGlowTexture(rgbaInner: string, rgbaOuter: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
  g.addColorStop(0, rgbaInner);
  g.addColorStop(0.45, rgbaOuter);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Seamless 360° Photorealistic Midnight Skyscraper Panorama + Live 3D City World:
 * - MirroredRepeatWrapping kills all vertical texture seams (zero cutoff down the middle)
 * - Smooth top alpha-fade merges skyscrapers into the starry midnight sky dome overhead
 * - Dark midnight harbor + wet city avenues extend below the windows (zero purple gap!)
 * - Instanced live moving 3D cars with headlights/taillights & walking 3D pedestrians on lit sidewalks
 * - Distant blinking skyscraper aviation beacons & cruising night aircraft
 */
export function createCyberpunkSkyline(
  parent: THREE.Group,
  quality: 'potato' | 'balanced' | 'high',
): CyberpunkSkylineRig {
  const group = new THREE.Group();
  parent.add(group);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  // 1. Seamless 360° Skyscraper Panorama Cylinder (MirroredRepeatWrapping = ZERO vertical seam!)
  const loader = new THREE.TextureLoader();
  const skylineTex = trackTex(loader.load('/skyline-night.jpg'));
  skylineTex.colorSpace = THREE.SRGBColorSpace;
  skylineTex.wrapS = THREE.MirroredRepeatWrapping;
  skylineTex.wrapT = THREE.ClampToEdgeWrapping;
  skylineTex.minFilter = THREE.LinearMipmapLinearFilter;
  skylineTex.magFilter = THREE.LinearFilter;
  skylineTex.anisotropy = quality === 'potato' ? 4 : 16;
  skylineTex.repeat.set(4, 1);
  skylineTex.offset.set(0.06, 0);

  // Soft vertical alpha mask so the top of the panorama melts seamlessly into the starry sky dome
  const alphaCanvas = document.createElement('canvas');
  alphaCanvas.width = 4;
  alphaCanvas.height = 256;
  const aCtx = alphaCanvas.getContext('2d')!;
  const aGrad = aCtx.createLinearGradient(0, 0, 0, 256);
  aGrad.addColorStop(0.0, '#000000'); // transparent at very top -> starry night sky & moon shine through!
  aGrad.addColorStop(0.14, '#ffffff');
  aGrad.addColorStop(1.0, '#ffffff'); // solid down to the water/ground plane
  aCtx.fillStyle = aGrad;
  aCtx.fillRect(0, 0, 4, 256);
  const panoAlphaTex = trackTex(new THREE.CanvasTexture(alphaCanvas));
  panoAlphaTex.wrapS = THREE.ClampToEdgeWrapping;
  panoAlphaTex.wrapT = THREE.ClampToEdgeWrapping;
  panoAlphaTex.needsUpdate = true;

  // Tall cylinder extending from y = -18 (well below the street/harbor) up to y = +22
  const panoGeo = trackGeo(new THREE.CylinderGeometry(52, 52, 40, 72, 1, true));
  const panoMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: skylineTex,
      alphaMap: panoAlphaTex,
      transparent: true,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    }),
  );
  const panoMesh = new THREE.Mesh(panoGeo, panoMat);
  panoMesh.position.y = 2.0;
  panoMesh.renderOrder = -3;
  panoMesh.matrixAutoUpdate = false;
  panoMesh.updateMatrix();
  group.add(panoMesh);

  // 2. Full-Horizon Dark Midnight Harbor Water Plane (y = -11.0, radius 96m -> ZERO purple gap at bottom!)
  const waterTex = trackTex(createHarborWaterTexture());
  const waterGeo = trackGeo(new THREE.CircleGeometry(96, 48));
  const waterMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: waterTex,
      color: 0xd8e4ff,
      fog: false,
    }),
  );
  const waterMesh = new THREE.Mesh(waterGeo, waterMat);
  waterMesh.rotation.x = -Math.PI / 2;
  waterMesh.position.y = -11.0;
  waterMesh.renderOrder = -2;
  group.add(waterMesh);

  // 3. Exterior Penthouse Balcony Parapet Ledge right outside the glass (grounds the high-rise perspective!)
  const ledgeMat = trackMat(
    new THREE.MeshStandardMaterial({
      color: 0x1c2028,
      roughness: 0.72,
      metalness: 0.25,
    }),
  );
  const ledgeBack = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(40.5, 0.48, 1.35)), ledgeMat);
  ledgeBack.position.set(0, -0.05, -16.45);
  const ledgeLeft = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.35, 0.48, 37.5)), ledgeMat);
  ledgeLeft.position.set(-19.55, -0.05, 1.5);
  const ledgeRight = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.35, 0.48, 37.5)), ledgeMat);
  ledgeRight.position.set(19.55, -0.05, 1.5);
  group.add(ledgeBack, ledgeLeft, ledgeRight);

  // 4. Live 3D City Avenues & Waterfront Sidewalks Below the Penthouse (y = -10.75)
  const STREET_Y = -10.75;
  const roadTex = trackTex(createRoadTexture());
  const sidewalkTex = trackTex(createSidewalkTexture());

  const roadMat = trackMat(new THREE.MeshBasicMaterial({ map: roadTex, fog: false }));
  const sidewalkMat = trackMat(new THREE.MeshBasicMaterial({ map: sidewalkTex, fog: false }));

  // North main boulevard (directly outside the panoramic back windows!)
  const northRoad = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(108, 8.2)), roadMat);
  northRoad.rotation.x = -Math.PI / 2;
  northRoad.position.set(0, STREET_Y, -25.2);
  group.add(northRoad);

  // Sidewalks flanking the north boulevard (where pedestrians stroll!)
  const northWalkNear = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(108, 3.8)), sidewalkMat);
  northWalkNear.rotation.x = -Math.PI / 2;
  northWalkNear.position.set(0, STREET_Y + 0.03, -19.2);
  const northWalkFar = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(108, 3.4)), sidewalkMat);
  northWalkFar.rotation.x = -Math.PI / 2;
  northWalkFar.position.set(0, STREET_Y + 0.03, -31.0);
  group.add(northWalkNear, northWalkFar);

  // West & East side avenues (outside the left & right glass galleries!)
  const westRoad = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(86, 7.2)), roadMat);
  westRoad.rotation.x = -Math.PI / 2;
  westRoad.rotation.z = Math.PI / 2;
  westRoad.position.set(-28.0, STREET_Y - 0.01, 2.0);

  const eastRoad = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(86, 7.2)), roadMat);
  eastRoad.rotation.x = -Math.PI / 2;
  eastRoad.rotation.z = Math.PI / 2;
  eastRoad.position.set(28.0, STREET_Y - 0.01, 2.0);

  const westWalk = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(86, 3.2)), sidewalkMat);
  westWalk.rotation.x = -Math.PI / 2;
  westWalk.rotation.z = Math.PI / 2;
  westWalk.position.set(-22.8, STREET_Y + 0.02, 2.0);

  const eastWalk = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(86, 3.2)), sidewalkMat);
  eastWalk.rotation.x = -Math.PI / 2;
  eastWalk.rotation.z = Math.PI / 2;
  eastWalk.position.set(22.8, STREET_Y + 0.02, 2.0);
  group.add(westRoad, eastRoad, westWalk, eastWalk);

  // 5. Warm Amber Streetlamps + Ground Light Pools along the avenues (InstancedMesh = 2 draw calls!)
  const lampPositions: Array<[number, number]> = [];
  for (let x = -42; x <= 42; x += 10.5) {
    lampPositions.push([x, -20.8]);
    lampPositions.push([x, -29.5]);
  }
  for (let z = -12; z <= 32; z += 11) {
    lampPositions.push([-24.0, z]);
    lampPositions.push([24.0, z]);
  }

  const poleGeo = trackGeo(new THREE.CylinderGeometry(0.08, 0.11, 3.2, 6));
  const poleMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x2a303d, fog: false }));
  const lampBulbGeo = trackGeo(new THREE.SphereGeometry(0.24, 8, 6));
  const lampBulbMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffd28a, fog: false }));
  const poolTex = trackTex(createSoftGlowTexture('rgba(255, 198, 112, 0.42)', 'rgba(255, 168, 72, 0.14)'));
  const poolGeo = trackGeo(new THREE.PlaneGeometry(6.8, 6.8));
  const poolMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: poolTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );

  const polesInst = new THREE.InstancedMesh(poleGeo, poleMat, lampPositions.length);
  const bulbsInst = new THREE.InstancedMesh(lampBulbGeo, lampBulbMat, lampPositions.length);
  const poolsInst = new THREE.InstancedMesh(poolGeo, poolMat, lampPositions.length);
  const dummy = new THREE.Object3D();

  lampPositions.forEach(([lx, lz], i) => {
    dummy.position.set(lx, STREET_Y + 1.6, lz);
    dummy.rotation.set(0, 0, 0);
    dummy.scale.set(1, 1, 1);
    dummy.updateMatrix();
    polesInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, STREET_Y + 3.25, lz);
    dummy.updateMatrix();
    bulbsInst.setMatrixAt(i, dummy.matrix);

    dummy.position.set(lx, STREET_Y + 0.06, lz);
    dummy.rotation.set(-Math.PI / 2, 0, 0);
    dummy.updateMatrix();
    poolsInst.setMatrixAt(i, dummy.matrix);
  });
  polesInst.instanceMatrix.needsUpdate = true;
  bulbsInst.instanceMatrix.needsUpdate = true;
  poolsInst.instanceMatrix.needsUpdate = true;
  group.add(polesInst, bulbsInst, poolsInst);

  // 6. LIVE MOVING 3D CARS & TRAFFIC (InstancedMesh: body + cabin + headlights + taillights!)
  const cars: CarAgent[] = [];
  const carCount = quality === 'potato' ? 18 : 38;
  const carColors = [
    new THREE.Color('#c81e2b'), // HK Taxi red
    new THREE.Color('#1d2638'), // midnight navy sedan
    new THREE.Color('#2c3340'), // gunmetal coupe
    new THREE.Color('#d8dde6'), // pearl white
    new THREE.Color('#181b22'), // obsidian black
    new THREE.Color('#3b4e6b'), // steel blue
    new THREE.Color('#8a2d3c'), // wine metallic
  ];

  // 4 lanes on North Avenue + 2 lanes each on West & East Avenues
  const lanes: Array<{ axis: 'x' | 'z'; coord: number; dir: 1 | -1; min: number; max: number }> = [
    { axis: 'x', coord: -22.5, dir: 1, min: -52, max: 52 },
    { axis: 'x', coord: -24.1, dir: 1, min: -52, max: 52 },
    { axis: 'x', coord: -26.3, dir: -1, min: -52, max: 52 },
    { axis: 'x', coord: -27.9, dir: -1, min: -52, max: 52 },
    { axis: 'z', coord: -26.4, dir: 1, min: -42, max: 42 },
    { axis: 'z', coord: -29.6, dir: -1, min: -42, max: 42 },
    { axis: 'z', coord: 26.4, dir: -1, min: -42, max: 42 },
    { axis: 'z', coord: 29.6, dir: 1, min: -42, max: 42 },
  ];

  for (let i = 0; i < carCount; i += 1) {
    const lane = lanes[i % lanes.length]!;
    const span = lane.max - lane.min;
    const isTaxi = i % 5 === 0;
    const isVan = i % 7 === 0;
    cars.push({
      axis: lane.axis,
      laneCoord: lane.coord,
      pos: lane.min + ((i * 19.7 + (i % 4) * 7.3) % span),
      dir: lane.dir,
      speed: 4.8 + (i % 6) * 1.15,
      minPos: lane.min,
      maxPos: lane.max,
      length: isVan ? 2.8 : 2.15 + (i % 3) * 0.18,
      width: isVan ? 1.05 : 0.96,
      height: isVan ? 0.95 : 0.56,
      isTaxi,
    });
  }

  const carBodyGeo = trackGeo(new THREE.BoxGeometry(1, 1, 1));
  const carBodyMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  const carBodyInst = new THREE.InstancedMesh(carBodyGeo, carBodyMat, cars.length);

  const carCabinGeo = trackGeo(new THREE.BoxGeometry(0.56, 0.65, 0.84));
  const carCabinMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x121926, fog: false }));
  const carCabinInst = new THREE.InstancedMesh(carCabinGeo, carCabinMat, cars.length);

  const headLightGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.18, 0.78));
  const headLightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xfff4d6, fog: false }));
  const headLightInst = new THREE.InstancedMesh(headLightGeo, headLightMat, cars.length);

  const tailLightGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.16, 0.78));
  const tailLightMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2936, fog: false }));
  const tailLightInst = new THREE.InstancedMesh(tailLightGeo, tailLightMat, cars.length);

  const beamTex = trackTex(createSoftGlowTexture('rgba(255, 244, 210, 0.34)', 'rgba(200, 224, 255, 0.08)'));
  const beamGeo = trackGeo(new THREE.PlaneGeometry(4.4, 1.8));
  const beamMat = trackMat(
    new THREE.MeshBasicMaterial({
      map: beamTex,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  const beamInst = new THREE.InstancedMesh(beamGeo, beamMat, cars.length);

  cars.forEach((car, i) => {
    carBodyInst.setColorAt(i, car.isTaxi ? carColors[0]! : carColors[1 + (i % (carColors.length - 1))]!);
  });
  if (carBodyInst.instanceColor) carBodyInst.instanceColor.needsUpdate = true;

  group.add(carBodyInst, carCabinInst, headLightInst, tailLightInst, beamInst);

  // 7. LIVE WALKING 3D HUMANS (PEDESTRIANS) strolling along the lit sidewalks below!
  const walkers: WalkerAgent[] = [];
  const walkerCount = quality === 'potato' ? 22 : 52;
  const coatColors = [
    new THREE.Color('#d4d8e2'),
    new THREE.Color('#28344a'),
    new THREE.Color('#8f3440'),
    new THREE.Color('#c9975b'),
    new THREE.Color('#35584c'),
    new THREE.Color('#5a4b78'),
    new THREE.Color('#383e4a'),
    new THREE.Color('#d97c4a'),
  ];
  const walkLanes: Array<{ axis: 'x' | 'z'; coord: number; min: number; max: number }> = [
    { axis: 'x', coord: -18.8, min: -46, max: 46 },
    { axis: 'x', coord: -19.8, min: -46, max: 46 },
    { axis: 'x', coord: -30.6, min: -46, max: 46 },
    { axis: 'x', coord: -31.5, min: -46, max: 46 },
    { axis: 'z', coord: -22.5, min: -36, max: 36 },
    { axis: 'z', coord: 22.5, min: -36, max: 36 },
  ];

  for (let i = 0; i < walkerCount; i += 1) {
    const wl = walkLanes[i % walkLanes.length]!;
    const span = wl.max - wl.min;
    walkers.push({
      axis: wl.axis,
      laneCoord: wl.coord + ((i % 3) - 1) * 0.25,
      pos: wl.min + ((i * 11.3) % span),
      dir: i % 2 === 0 ? 1 : -1,
      speed: 0.72 + (i % 5) * 0.16,
      minPos: wl.min,
      maxPos: wl.max,
      phase: i * 1.37,
      scale: 0.88 + (i % 4) * 0.08,
      hasPhoneGlow: i % 4 === 0,
    });
  }

  const walkerBodyGeo = trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 0.92, 6));
  const walkerBodyMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  const walkerBodyInst = new THREE.InstancedMesh(walkerBodyGeo, walkerBodyMat, walkers.length);

  const walkerHeadGeo = trackGeo(new THREE.SphereGeometry(0.17, 7, 6));
  const walkerHeadMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xe6c4a4, fog: false }));
  const walkerHeadInst = new THREE.InstancedMesh(walkerHeadGeo, walkerHeadMat, walkers.length);

  const walkerGlowGeo = trackGeo(new THREE.SphereGeometry(0.08, 6, 5));
  const walkerGlowMat = trackMat(new THREE.MeshBasicMaterial({ color: 0x9be7ff, fog: false }));
  const walkerGlowInst = new THREE.InstancedMesh(walkerGlowGeo, walkerGlowMat, walkers.length);

  walkers.forEach((_, i) => {
    walkerBodyInst.setColorAt(i, coatColors[i % coatColors.length]!);
  });
  if (walkerBodyInst.instanceColor) walkerBodyInst.instanceColor.needsUpdate = true;
  group.add(walkerBodyInst, walkerHeadInst, walkerGlowInst);

  // 8. Distant Blinking Red Aviation Beacons on Skyscraper Roofs + Cruising Night Aircraft!
  const beaconCount = 14;
  const beaconGeo = trackGeo(new THREE.SphereGeometry(0.26, 7, 6));
  const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xff2b38, fog: false }));
  const beaconInst = new THREE.InstancedMesh(beaconGeo, beaconMat, beaconCount);
  const beaconSpecs = Array.from({ length: beaconCount }, (_, i) => {
    const ang = (i / beaconCount) * Math.PI * 2 + 0.18;
    const y = 7.5 + (i % 5) * 2.1;
    return { x: Math.cos(ang) * 49.5, y, z: Math.sin(ang) * 49.5, phase: i * 0.9 };
  });
  group.add(beaconInst);

  const skyCrafts: SkyCraftAgent[] = [
    { radius: 46, y: 17.5, angle: 0.4, angSpeed: 0.032, blinkPhase: 0.0 },
    { radius: 44, y: 21.0, angle: 2.5, angSpeed: -0.024, blinkPhase: 1.7 },
    { radius: 47, y: 15.2, angle: 4.3, angSpeed: 0.028, blinkPhase: 3.1 },
  ];
  const craftStrobeGeo = trackGeo(new THREE.SphereGeometry(0.22, 6, 5));
  const craftStrobeMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false }));
  const craftInst = new THREE.InstancedMesh(craftStrobeGeo, craftStrobeMat, skyCrafts.length);
  group.add(craftInst);

  let lastSec = -1;

  return {
    group,
    update(nowSec: number, blackoutAlpha: number) {
      const dt = lastSec < 0 ? 0.016 : Math.min(0.1, Math.max(0, nowSec - lastSec));
      lastSec = nowSec;

      // Slightly brighten skyline during parlor blackout so the city shines outside!
      const boost = 1.0 + blackoutAlpha * 0.22;
      panoMat.color.setRGB(boost, boost, boost);

      // Gentle harbor water shimmer drift
      waterTex.offset.x = (nowSec * 0.004) % 1;
      waterTex.offset.y = (nowSec * 0.002) % 1;

      // Animate live 3D cars & traffic lights
      for (let i = 0; i < cars.length; i += 1) {
        const car = cars[i]!;
        car.pos += car.dir * car.speed * dt;
        if (car.dir > 0 && car.pos > car.maxPos) car.pos = car.minPos;
        else if (car.dir < 0 && car.pos < car.minPos) car.pos = car.maxPos;

        const cx = car.axis === 'x' ? car.pos : car.laneCoord;
        const cz = car.axis === 'z' ? car.pos : car.laneCoord;
        const yaw = car.axis === 'x' ? (car.dir > 0 ? 0 : Math.PI) : car.dir > 0 ? -Math.PI / 2 : Math.PI / 2;
        const fx = Math.cos(yaw);
        const fz = -Math.sin(yaw);

        // Car body
        dummy.position.set(cx, STREET_Y + car.height * 0.5 + 0.08, cz);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(car.length, car.height, car.width);
        dummy.updateMatrix();
        carBodyInst.setMatrixAt(i, dummy.matrix);

        // Car cabin
        dummy.position.set(cx - fx * car.length * 0.08, STREET_Y + car.height + 0.22, cz - fz * car.length * 0.08);
        dummy.scale.set(car.length, car.height, car.width);
        dummy.updateMatrix();
        carCabinInst.setMatrixAt(i, dummy.matrix);

        // Front headlights
        dummy.position.set(cx + fx * (car.length * 0.5 + 0.04), STREET_Y + 0.34, cz + fz * (car.length * 0.5 + 0.04));
        dummy.scale.set(1, 1, car.width);
        dummy.updateMatrix();
        headLightInst.setMatrixAt(i, dummy.matrix);

        // Rear crimson taillights
        dummy.position.set(cx - fx * (car.length * 0.5 + 0.04), STREET_Y + 0.34, cz - fz * (car.length * 0.5 + 0.04));
        dummy.scale.set(1, 1, car.width);
        dummy.updateMatrix();
        tailLightInst.setMatrixAt(i, dummy.matrix);

        // Forward headlight glow on wet asphalt
        dummy.position.set(cx + fx * (car.length * 0.5 + 2.0), STREET_Y + 0.08, cz + fz * (car.length * 0.5 + 2.0));
        dummy.rotation.set(-Math.PI / 2, 0, yaw);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        beamInst.setMatrixAt(i, dummy.matrix);
      }
      carBodyInst.instanceMatrix.needsUpdate = true;
      carCabinInst.instanceMatrix.needsUpdate = true;
      headLightInst.instanceMatrix.needsUpdate = true;
      tailLightInst.instanceMatrix.needsUpdate = true;
      beamInst.instanceMatrix.needsUpdate = true;

      // Animate live walking 3D pedestrians
      for (let i = 0; i < walkers.length; i += 1) {
        const w = walkers[i]!;
        w.pos += w.dir * w.speed * dt;
        if (w.dir > 0 && w.pos > w.maxPos) w.pos = w.minPos;
        else if (w.dir < 0 && w.pos < w.minPos) w.pos = w.maxPos;

        const wx = w.axis === 'x' ? w.pos : w.laneCoord;
        const wz = w.axis === 'z' ? w.pos : w.laneCoord;
        const bob = Math.abs(Math.sin(nowSec * (4.4 + w.speed) + w.phase)) * 0.09;
        const sway = Math.sin(nowSec * (4.4 + w.speed) + w.phase) * 0.08;
        const s = w.scale;

        dummy.position.set(wx, STREET_Y + 0.48 * s + bob, wz);
        dummy.rotation.set(0, 0, sway);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        walkerBodyInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(wx, STREET_Y + 1.08 * s + bob, wz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        walkerHeadInst.setMatrixAt(i, dummy.matrix);

        if (w.hasPhoneGlow) {
          const glowOffset = w.dir * 0.24;
          dummy.position.set(
            w.axis === 'x' ? wx + glowOffset : wx,
            STREET_Y + 0.78 * s + bob,
            w.axis === 'z' ? wz + glowOffset : wz,
          );
          dummy.scale.set(1, 1, 1);
        } else {
          dummy.position.set(0, -100, 0);
          dummy.scale.set(0.001, 0.001, 0.001);
        }
        dummy.updateMatrix();
        walkerGlowInst.setMatrixAt(i, dummy.matrix);
      }
      walkerBodyInst.instanceMatrix.needsUpdate = true;
      walkerHeadInst.instanceMatrix.needsUpdate = true;
      walkerGlowInst.instanceMatrix.needsUpdate = true;

      // Animate blinking skyscraper rooftop aviation beacons
      for (let i = 0; i < beaconSpecs.length; i += 1) {
        const b = beaconSpecs[i]!;
        const pulse = Math.sin(nowSec * 2.4 + b.phase) > 0.35 ? 1.0 : 0.001;
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(pulse, pulse, pulse);
        dummy.updateMatrix();
        beaconInst.setMatrixAt(i, dummy.matrix);
      }
      beaconInst.instanceMatrix.needsUpdate = true;

      // Animate distant cruising night aircraft strobes across the starry sky
      for (let i = 0; i < skyCrafts.length; i += 1) {
        const craft = skyCrafts[i]!;
        craft.angle += craft.angSpeed * dt;
        const cx = Math.cos(craft.angle) * craft.radius;
        const cz = Math.sin(craft.angle) * craft.radius;
        const blink = Math.sin(nowSec * 5.2 + craft.blinkPhase) > 0.5 ? 1.15 : 0.35;
        dummy.position.set(cx, craft.y, cz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(blink, blink, blink);
        dummy.updateMatrix();
        craftInst.setMatrixAt(i, dummy.matrix);
      }
      craftInst.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      parent.remove(group);
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      texs.forEach((t) => t.dispose());
    },
  };
}
