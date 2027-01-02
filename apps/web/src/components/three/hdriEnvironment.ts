import * as THREE from 'three';
import type { ResolvedGraphicsTier } from '../../lib/graphicsTier';

export interface ParlorHdriRig {
  envTarget: THREE.WebGLRenderTarget | null;
  skyDome: THREE.Mesh | null;
  fog: THREE.FogExp2 | null;
  update: (timeSec: number, blackoutFactor: number) => void;
  dispose: () => void;
}

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function buildSkyFragmentShader(
  octaves: number,
  includeSkyline: boolean,
  applyOutputColorSpace: boolean,
): string {
  return /* glsl */ `
#define CLOUD_OCTAVES ${octaves}
uniform float uTime;
uniform float uBlackout;
uniform float uHdrBoost;
uniform float uHorizonShift;
varying vec3 vDir;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < CLOUD_OCTAVES; i++) {
    value += amp * vnoise(p);
    p = rot * p * 2.04 + vec2(1.7, 9.2);
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec3 dir = normalize(vDir);
  // Shift horizon slightly upward on the visible parlor dome so seated players looking out
  // the 6th-floor Kowloon veranda windows see the luminous golden sunset & harbour skyline!
  float y = clamp(dir.y + uHorizonShift, -1.0, 1.0);

  // Realistic Deep Midnight Skyscraper Penthouse Sky (ZERO purple horizon band!)
  vec3 nadirCol = vec3(0.005, 0.009, 0.018);
  vec3 horizonCol = vec3(0.024, 0.042, 0.082);
  vec3 midSkyCol = vec3(0.016, 0.032, 0.072);
  vec3 zenithCol = vec3(0.004, 0.008, 0.022);

  vec3 skyCol;
  if (y < 0.0) {
    float t = clamp(-y * 2.8, 0.0, 1.0);
    skyCol = mix(horizonCol * 0.55, nadirCol, smoothstep(0.0, 1.0, t));
  } else {
    float hBand = smoothstep(0.0, 0.24, y);
    float zBand = smoothstep(0.16, 0.78, y);
    skyCol = mix(horizonCol, midSkyCol, hBand);
    skyCol = mix(skyCol, zenithCol, zBand);
  }

  // Luminous Midnight Harvest Moon shining through the panoramic veranda window
  vec3 moonDir = normalize(vec3(-0.46, 0.24 - uHorizonShift * 0.35, -0.85));
  float moonDot = max(dot(dir, moonDir), 0.0);
  float moonHalo = pow(moonDot, 8.0) * 0.22 + pow(moonDot, 48.0) * 0.65;
  float moonCore = smoothstep(0.9965, 0.9988, moonDot) * 2.1;
  skyCol += vec3(0.62, 0.78, 1.0) * moonHalo + vec3(1.0, 0.96, 0.86) * moonCore;

  // Crisp twinkling night stars across upper midnight sky
  if (y > 0.14) {
    vec2 starCell = floor(dir.xz / (y + 0.18) * 34.0);
    float starRnd = hash21(starCell);
    if (starRnd > 0.965) {
      vec2 starLocal = fract(dir.xz / (y + 0.18) * 34.0) - 0.5;
      float d = length(starLocal);
      float twinkle = 0.6 + 0.4 * sin(uTime * (2.2 + starRnd * 5.0) + starRnd * 40.0);
      float starMask = smoothstep(0.16, 0.02, d) * smoothstep(0.14, 0.35, y) * twinkle;
      skyCol += vec3(0.85, 0.92, 1.0) * starMask * 1.15;
    }
  }

  // Drifting moonlit night clouds across upper sky
  if (y > 0.04) {
    vec2 uv = dir.xz / (y + 0.26);
    vec2 drift = vec2(uTime * 0.008, uTime * 0.003);
    float n = fbm(uv * 1.2 + drift);
    float cloudMask =
      smoothstep(0.48, 0.80, n) *
      smoothstep(0.04, 0.20, y) *
      (1.0 - smoothstep(0.50, 0.95, y));
    float rimLight = pow(moonDot, 3.0) * 0.75 + 0.15;
    vec3 cloudDark = vec3(0.03, 0.045, 0.09);
    vec3 cloudLit = vec3(0.28, 0.34, 0.54);
    vec3 cloudCol = mix(cloudDark, cloudLit, clamp(rimLight * (0.4 + 0.6 * n), 0.0, 1.0));
    skyCol = mix(skyCol, cloudCol, cloudMask * 0.52);
  }

  float azimuth = (abs(dir.x) + abs(dir.z) > 1e-4) ? atan(dir.x, dir.z) : 0.0;

  ${
    includeSkyline
      ? `// 3-Layer Panoramic Illuminated Night Skyscraper Skyline (Hong Kong / Marina Bay Penthouse View!)
  // Layer 1 (Far Megatowers + Glowing Spires)
  float farCol = floor((azimuth + 3.14159) * 10.5);
  float farSeed = hash21(vec2(farCol, 1.3));
  float farH = 0.08 + farSeed * 0.22;
  float farMask = (1.0 - smoothstep(farH - 0.003, farH + 0.003, y)) * smoothstep(-0.24, -0.04, y);
  vec2 farWin = floor(vec2((azimuth + 3.14159) * 126.0, (y + 0.24) * 175.0));
  float farLit = step(0.66, hash21(farWin + farCol * 7.1)) * smoothstep(0.003, 0.015, farH - y);
  float farTint = hash21(farWin + 19.3);
  vec3 farWinCol = mix(vec3(1.0, 0.72, 0.32), vec3(0.35, 0.85, 1.0), step(0.62, farTint));
  vec3 farTowerCol = mix(vec3(0.025, 0.036, 0.075), farWinCol, farLit * 0.75);
  // Subtle rooftop neon crown band
  float roofBand = smoothstep(0.012, 0.0, abs(y - (farH - 0.008))) * step(0.55, farSeed);
  farTowerCol += mix(vec3(0.18, 0.92, 0.82), vec3(1.0, 0.32, 0.45), step(0.75, farSeed)) * roofBand * 0.85;
  skyCol = mix(skyCol, farTowerCol, farMask * 0.88);

  // Blinking red aviation beacons atop the tallest megatowers
  float colCenter = (farCol + 0.5) / 10.5 - 3.14159;
  float spireDist = length(vec2((azimuth - colCenter) * 4.8, (y - (farH + 0.018)) * 5.2));
  float blink = 0.35 + 0.65 * smoothstep(0.2, 0.8, sin(uTime * 2.6 + farCol * 1.9));
  float beacon = smoothstep(0.06, 0.01, spireDist) * step(0.62, farSeed) * blink;
  skyCol += vec3(1.0, 0.16, 0.12) * beacon * 1.6;

  // Layer 2 (Closer Iconic Glass Skyscrapers with Warm Gold, Jade & Cyan Penthouse Windows)
  float midCol = floor((azimuth + 3.14159) * 15.0);
  float midSeed = hash21(vec2(midCol, 8.9));
  float midH = 0.03 + midSeed * 0.155;
  float midMask = (1.0 - smoothstep(midH - 0.0025, midH + 0.0025, y)) * smoothstep(-0.26, -0.05, y);
  vec2 midWin = floor(vec2((azimuth + 3.14159) * 180.0, (y + 0.26) * 210.0));
  float midLit = step(0.62, hash21(midWin + midCol * 3.7)) * smoothstep(0.002, 0.012, midH - y);
  float midTint = hash21(midWin + 41.2);
  vec3 midWinCol = midTint > 0.72
    ? vec3(0.25, 0.90, 0.95)
    : midTint > 0.38
      ? vec3(1.0, 0.78, 0.40)
      : vec3(1.0, 0.52, 0.24);
  vec3 midTowerCol = mix(vec3(0.016, 0.022, 0.048), midWinCol, midLit * 0.92);
  // Crisp vertical glass skyscraper edge highlight
  float edgeX = fract((azimuth + 3.14159) * 15.0);
  float edgeGlow = smoothstep(0.06, 0.0, min(edgeX, 1.0 - edgeX)) * step(0.4, midSeed);
  midTowerCol += vec3(0.18, 0.42, 0.65) * edgeGlow * 0.35;
  skyCol = mix(skyCol, midTowerCol, midMask * 0.94);

  // Shimmering Harbour City Reflections below the skyline horizon
  if (y < -0.02) {
    float ripple = sin(azimuth * 65.0 + uTime * 1.4) * sin(y * 140.0 - uTime * 2.1);
    float reflMask = smoothstep(-0.22, -0.02, y) * (0.55 + 0.45 * ripple);
    vec3 reflCol = mix(vec3(0.95, 0.52, 0.18), vec3(0.22, 0.78, 0.88), 0.5 + 0.5 * sin(azimuth * 17.0));
    skyCol += reflCol * reflMask * 0.22;
  }`
      : ''
  }

  // Luminous Kowloon / Marina Bay neon city-glow & bokeh horizon band
  float horizonGlow = exp(-abs(y - 0.02) * 11.0);
  float bokehA = pow(0.5 + 0.5 * sin(azimuth * 19.0 + 0.7), 6.0);
  float bokehB = pow(0.5 + 0.5 * sin(azimuth * 31.0 - 1.3), 8.0);
  vec3 cityBokeh = vec3(1.0, 0.56, 0.22) * bokehA * 0.34 + vec3(0.20, 0.86, 0.82) * bokehB * 0.26;
  skyCol += cityBokeh * horizonGlow;

  // Smooth blackout dimming + HDR PMREM radiance boost
  skyCol *= mix(1.0, 0.14, clamp(uBlackout, 0.0, 1.0));
  skyCol *= uHdrBoost;

  gl_FragColor = vec4(skyCol, 1.0);
  ${applyOutputColorSpace ? '#include <tonemapping_fragment>\n  #include <colorspace_fragment>' : ''}
}
`;
}

function makeLinearEmissiveMat(r: number, g: number, b: number): THREE.MeshBasicMaterial {
  const color = new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
  return new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.DoubleSide });
}

/**
 * Builds the luminous Kowloon golden-hour HDRI Sky Dome + single-pass pre-Frame-1 PMREM environment.
 * - `high`: 3-octave sky + skyline dome + 256px PMREM bake (sigma = 0.04) + warm twilight FogExp2
 * - `balanced`: 2-octave sky + skyline dome + 128px PMREM bake (sigma = 0.0, <4ms) + FogExp2
 * - `potato`: 1-octave golden-hour sky dome (zero PMREM stall, never an empty black/brown void!)
 */
export function createParlorHdriEnvironment(
  renderer: THREE.WebGLRenderer,
  quality: ResolvedGraphicsTier,
): ParlorHdriRig {
  const isHigh = quality === 'high';
  const isPotato = quality === 'potato';
  const octaves = isHigh ? 3 : isPotato ? 1 : 2;

  // 1. Visible HDRI Sky Dome mounted in scene (calibrated for ACESFilmicToneMapping 0.92)
  const skyUniforms = {
    uTime: { value: 0 },
    uBlackout: { value: 0 },
    uHdrBoost: { value: 0.88 },
    uHorizonShift: { value: 0.22 },
  };
  const skyGeo = new THREE.SphereGeometry(56, isPotato ? 18 : 32, isPotato ? 12 : 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: buildSkyFragmentShader(octaves, !isPotato, true),
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;

  if (isPotato) {
    return {
      envTarget: null,
      skyDome,
      fog: null,
      update(timeSec: number, blackoutFactor: number) {
        skyUniforms.uTime.value = timeSec;
        skyUniforms.uBlackout.value = blackoutFactor;
      },
      dispose() {
        skyGeo.dispose();
        skyMat.dispose();
      },
    };
  }

  // 2. Single-pass synchronous pre-Frame-1 PMREM bake (temp envScene disposed immediately)
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let pmrem: THREE.PMREMGenerator | undefined;
  const tempGeos: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  try {
    const envScene = new THREE.Scene();

    // Cloned raw-linear HDRI dome for cubemap capture (subdued interior IBL surround)
    const bakeDomeGeo = new THREE.SphereGeometry(40, 24, 16);
    const bakeDomeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: buildSkyFragmentShader(octaves, false, false),
      uniforms: {
        uTime: { value: 0 },
        uBlackout: { value: 0 },
        uHdrBoost: { value: 0.42 },
        uHorizonShift: { value: 0.04 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    tempGeos.push(bakeDomeGeo);
    tempMats.push(bakeDomeMat);
    envScene.add(new THREE.Mesh(bakeDomeGeo, bakeDomeMat));

    // Dark Espresso Timber Ceiling Canopy (blocks zenith sky washout on flat tiles/cards)
    const ceilingGeo = new THREE.PlaneGeometry(36, 36);
    const ceilingMat = makeLinearEmissiveMat(0.06, 0.042, 0.032);
    tempGeos.push(ceilingGeo);
    tempMats.push(ceilingMat);
    const ceilingCanopy = new THREE.Mesh(ceilingGeo, ceilingMat);
    ceilingCanopy.position.set(0, 12.4, 0);
    ceilingCanopy.rotation.x = Math.PI / 2;
    envScene.add(ceilingCanopy);

    // Softbox #1: Compact Warm Tungsten Pendant facing -Y (crisp specular highlights)
    const pendantGeo = new THREE.PlaneGeometry(4.4, 4.4);
    const pendantMat = makeLinearEmissiveMat(3.4, 2.35, 1.35);
    tempGeos.push(pendantGeo);
    tempMats.push(pendantMat);
    const pendant = new THREE.Mesh(pendantGeo, pendantMat);
    pendant.position.set(0, 11.5, 0.2);
    pendant.rotation.x = Math.PI / 2;
    envScene.add(pendant);

    // Softbox #2: Left & Right Warm Vermilion Silk Lantern Orbs (synced to lowered lantern coordinates)
    const lanternGeo = new THREE.SphereGeometry(1.45, 12, 8);
    const lanternMat = makeLinearEmissiveMat(2.4, 0.72, 0.22);
    tempGeos.push(lanternGeo);
    tempMats.push(lanternMat);
    const lanternL = new THREE.Mesh(lanternGeo, lanternMat);
    lanternL.position.set(-8.4, 3.2, -11.6);
    const lanternR = new THREE.Mesh(lanternGeo, lanternMat);
    lanternR.position.set(8.4, 3.2, -11.6);
    envScene.add(lanternL, lanternR);

    // Softbox #3A: Golden-Hour Back-Left Veranda Window
    const windowWarmGeo = new THREE.PlaneGeometry(10.5, 4.6);
    const windowWarmMat = makeLinearEmissiveMat(1.85, 0.95, 0.42);
    tempGeos.push(windowWarmGeo);
    tempMats.push(windowWarmMat);
    const windowWarmPanel = new THREE.Mesh(windowWarmGeo, windowWarmMat);
    windowWarmPanel.position.set(-14.5, 5.2, -9.0);
    windowWarmPanel.lookAt(0, 2, 0);
    envScene.add(windowWarmPanel);

    // Softbox #3B: Cool Twilight Right Harbour Window (cool-vs-warm specular contrast)
    const windowCoolGeo = new THREE.PlaneGeometry(9.5, 4.2);
    const windowCoolMat = makeLinearEmissiveMat(0.48, 0.85, 1.25);
    tempGeos.push(windowCoolGeo);
    tempMats.push(windowCoolMat);
    const windowCoolPanel = new THREE.Mesh(windowCoolGeo, windowCoolMat);
    windowCoolPanel.position.set(15.0, 5.4, -7.5);
    windowCoolPanel.lookAt(0, 2, 0);
    envScene.add(windowCoolPanel);

    // Softbox #4: Deep Mahogany Floor Bounce facing +Y
    const floorGeo = new THREE.PlaneGeometry(28, 28);
    const floorMat = makeLinearEmissiveMat(0.16, 0.095, 0.06);
    tempGeos.push(floorGeo);
    tempMats.push(floorMat);
    const floorBounce = new THREE.Mesh(floorGeo, floorMat);
    floorBounce.position.set(0, -6, 0);
    floorBounce.rotation.x = -Math.PI / 2;
    envScene.add(floorBounce);

    pmrem = new THREE.PMREMGenerator(renderer);
    envTarget = pmrem.fromScene(envScene, isHigh ? 0.04 : 0.0, 0.1, 100, {
      size: isHigh ? 256 : 128,
    });
  } catch {
    envTarget = null;
  } finally {
    for (const g of tempGeos) g.dispose();
    for (const m of tempMats) m.dispose();
    pmrem?.dispose();
  }

  const fog = new THREE.FogExp2(0x1a110e, 0.0032);

  return {
    envTarget,
    skyDome,
    fog,
    update(timeSec: number, blackoutFactor: number) {
      skyUniforms.uTime.value = timeSec;
      skyUniforms.uBlackout.value = blackoutFactor;
    },
    dispose() {
      skyGeo.dispose();
      skyMat.dispose();
      envTarget?.dispose();
    },
  };
}
