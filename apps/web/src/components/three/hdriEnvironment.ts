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

  // Rich Wong Kar-wai golden-hour Kowloon twilight palette (linear HDR, calibrated for ACESFilmic 0.92)
  vec3 nadirCol = vec3(0.08, 0.045, 0.032);
  vec3 horizonCol = vec3(1.05, 0.42, 0.16);
  vec3 midSkyCol = vec3(0.14, 0.25, 0.42);
  vec3 zenithCol = vec3(0.035, 0.068, 0.16);

  vec3 skyCol;
  if (y < 0.0) {
    float t = clamp(-y * 2.6, 0.0, 1.0);
    skyCol = mix(horizonCol * 0.56, nadirCol, smoothstep(0.0, 1.0, t));
  } else {
    float hBand = smoothstep(0.0, 0.28, y);
    float zBand = smoothstep(0.18, 0.82, y);
    skyCol = mix(horizonCol, midSkyCol, hBand);
    skyCol = mix(skyCol, zenithCol, zBand);
  }

  // Sunset solar lobe shining directly through the back-left panoramic veranda window
  vec3 sunDir = normalize(vec3(-0.52, 0.11 - uHorizonShift * 0.5, -0.85));
  float sunDot = max(dot(dir, sunDir), 0.0);
  float sunHalo = pow(sunDot, 5.0) * 0.55 + pow(sunDot, 32.0) * 1.15;
  float sunCore = smoothstep(0.994, 0.999, sunDot) * 2.2;
  skyCol += vec3(1.0, 0.62, 0.28) * sunHalo + vec3(1.0, 0.90, 0.72) * sunCore;

  // Drifting warm-rimmed Kowloon twilight clouds across upper sky
  if (y > 0.015) {
    vec2 uv = dir.xz / (y + 0.24);
    vec2 drift = vec2(uTime * 0.012, uTime * 0.0045);
    float n = fbm(uv * 1.25 + drift);
    float cloudMask =
      smoothstep(0.44, 0.78, n) *
      smoothstep(0.015, 0.16, y) *
      (1.0 - smoothstep(0.44, 0.96, y));
    float rimLight = pow(sunDot, 3.0) * 0.85 + 0.22;
    vec3 cloudDark = vec3(0.11, 0.12, 0.20);
    vec3 cloudWarm = vec3(0.92, 0.44, 0.20);
    vec3 cloudCol = mix(cloudDark, cloudWarm, clamp(rimLight * (0.45 + 0.55 * n), 0.0, 1.0));
    skyCol = mix(skyCol, cloudCol, cloudMask * 0.66);
  }

  float azimuth = (abs(dir.x) + abs(dir.z) > 1e-4) ? atan(dir.x, dir.z) : 0.0;

  ${
    includeSkyline
      ? `// Distant Victoria Harbour skyline silhouette & warm lit tower windows (pure ALU, 0 fetches)
  float bCol = floor((azimuth + 3.14159) * 14.0);
  float bH = 0.015 + hash21(vec2(bCol, 3.7)) * 0.075;
  float bMask = (1.0 - smoothstep(bH - 0.004, bH + 0.004, y)) * smoothstep(-0.18, -0.02, y);
  vec2 winGrid = floor(vec2((azimuth + 3.14159) * 112.0, (y + 0.18) * 130.0));
  float winLit = step(0.76, hash21(winGrid)) * smoothstep(0.0, 0.012, bH - y);
  vec3 towerCol = mix(vec3(0.06, 0.04, 0.08), vec3(0.95, 0.54, 0.22), winLit * 0.65);
  skyCol = mix(skyCol, towerCol, bMask * 0.62);`
      : ''
  }

  // Subtle Kowloon dusk city-glow & harbour bokeh band
  float horizonGlow = exp(-abs(y - 0.015) * 15.0);
  float bokehA = pow(0.5 + 0.5 * sin(azimuth * 19.0 + 0.7), 6.0);
  float bokehB = pow(0.5 + 0.5 * sin(azimuth * 31.0 - 1.3), 8.0);
  vec3 cityBokeh = vec3(0.95, 0.44, 0.16) * bokehA * 0.26 + vec3(0.18, 0.78, 0.58) * bokehB * 0.16;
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
