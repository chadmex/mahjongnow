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

function buildSkyFragmentShader(octaves: number, applyOutputColorSpace: boolean): string {
  return /* glsl */ `
#define CLOUD_OCTAVES ${octaves}
uniform float uTime;
uniform float uBlackout;
uniform float uHdrBoost;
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
  float y = dir.y;

  // Golden-hour Kowloon twilight palette (linear HDR)
  vec3 nadirCol = vec3(0.09, 0.045, 0.032);
  vec3 horizonCol = vec3(0.95, 0.36, 0.16);
  vec3 midSkyCol = vec3(0.11, 0.21, 0.31);
  vec3 zenithCol = vec3(0.032, 0.055, 0.125);

  vec3 skyCol;
  if (y < 0.0) {
    float t = clamp(-y * 2.6, 0.0, 1.0);
    skyCol = mix(horizonCol * 0.48, nadirCol, smoothstep(0.0, 1.0, t));
  } else {
    float hBand = smoothstep(0.0, 0.28, y);
    float zBand = smoothstep(0.18, 0.82, y);
    skyCol = mix(horizonCol, midSkyCol, hBand);
    skyCol = mix(skyCol, zenithCol, zBand);
  }

  // Sunset solar lobe & warm atmospheric scatter
  vec3 sunDir = normalize(vec3(-0.58, 0.16, -0.80));
  float sunDot = max(dot(dir, sunDir), 0.0);
  float sunHalo = pow(sunDot, 7.0) * 0.72 + pow(sunDot, 42.0) * 1.45;
  float sunCore = smoothstep(0.9965, 0.9994, sunDot) * 2.6;
  skyCol += vec3(1.0, 0.58, 0.24) * sunHalo + vec3(1.0, 0.88, 0.68) * sunCore;

  // Drifting warm-rimmed Kowloon twilight clouds across upper sky
  if (y > 0.015) {
    vec2 uv = dir.xz / (y + 0.24);
    vec2 drift = vec2(uTime * 0.012, uTime * 0.0045);
    float n = fbm(uv * 1.25 + drift);
    float cloudMask =
      smoothstep(0.46, 0.80, n) *
      smoothstep(0.015, 0.16, y) *
      (1.0 - smoothstep(0.42, 0.96, y));
    float rimLight = pow(sunDot, 3.0) * 0.85 + 0.18;
    vec3 cloudDark = vec3(0.13, 0.14, 0.21);
    vec3 cloudWarm = vec3(1.12, 0.56, 0.28);
    vec3 cloudCol = mix(cloudDark, cloudWarm, clamp(rimLight * (0.45 + 0.55 * n), 0.0, 1.0));
    skyCol = mix(skyCol, cloudCol, cloudMask * 0.68);
  }

  // Subtle Kowloon dusk city-glow & bokeh horizon band
  float horizonGlow = exp(-abs(y - 0.015) * 16.0);
  float azimuth = (abs(dir.x) + abs(dir.z) > 1e-4) ? atan(dir.x, dir.z) : 0.0;
  float bokehA = pow(0.5 + 0.5 * sin(azimuth * 19.0 + 0.7), 6.0);
  float bokehB = pow(0.5 + 0.5 * sin(azimuth * 31.0 - 1.3), 8.0);
  vec3 cityBokeh = vec3(1.0, 0.44, 0.18) * bokehA * 0.28 + vec3(0.18, 0.88, 0.62) * bokehB * 0.16;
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
 * Builds the Kowloon golden-hour HDRI Sky Dome + single-pass pre-Frame-1 PMREM environment.
 * - `high`: 3-octave sky dome + 256px PMREM bake (sigma = 0.04) + atmospheric FogExp2
 * - `balanced`: 2-octave sky dome + 256px PMREM bake (sigma = 0.0, zero spiral blur stall) + FogExp2
 * - `potato`: zero PMREM, zero sky shader, zero fog (instant startup)
 */
export function createParlorHdriEnvironment(
  renderer: THREE.WebGLRenderer,
  quality: ResolvedGraphicsTier,
): ParlorHdriRig {
  if (quality === 'potato') {
    return {
      envTarget: null,
      skyDome: null,
      fog: null,
      update: () => {},
      dispose: () => {},
    };
  }

  const isHigh = quality === 'high';
  const octaves = isHigh ? 3 : 2;

  // 1. Visible HDRI Sky Dome mounted in scene (tone-mapped with AgX on main pass)
  const skyUniforms = {
    uTime: { value: 0 },
    uBlackout: { value: 0 },
    uHdrBoost: { value: 1.0 },
  };
  const skyGeo = new THREE.SphereGeometry(56, 32, 20);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: buildSkyFragmentShader(octaves, true),
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const skyDome = new THREE.Mesh(skyGeo, skyMat);
  skyDome.frustumCulled = false;
  skyDome.renderOrder = -10;

  // 2. Single-pass synchronous pre-Frame-1 PMREM bake (temp envScene disposed immediately)
  let envTarget: THREE.WebGLRenderTarget | null = null;
  let pmrem: THREE.PMREMGenerator | undefined;
  const tempGeos: THREE.BufferGeometry[] = [];
  const tempMats: THREE.Material[] = [];

  try {
    const envScene = new THREE.Scene();

    // Cloned raw-linear HDRI dome for cubemap capture (uHdrBoost = 1.65)
    const bakeDomeGeo = new THREE.SphereGeometry(40, 24, 16);
    const bakeDomeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: buildSkyFragmentShader(octaves, false),
      uniforms: {
        uTime: { value: 0 },
        uBlackout: { value: 0 },
        uHdrBoost: { value: 1.65 },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    tempGeos.push(bakeDomeGeo);
    tempMats.push(bakeDomeMat);
    envScene.add(new THREE.Mesh(bakeDomeGeo, bakeDomeMat));

    // Softbox #1: Overhead Warm Pendant Softbox facing -Y
    const pendantGeo = new THREE.PlaneGeometry(7.5, 7.5);
    const pendantMat = makeLinearEmissiveMat(4.0, 2.9, 1.65);
    tempGeos.push(pendantGeo);
    tempMats.push(pendantMat);
    const pendant = new THREE.Mesh(pendantGeo, pendantMat);
    pendant.position.set(0, 11.5, 0.2);
    pendant.rotation.x = Math.PI / 2;
    envScene.add(pendant);

    // Softbox #2: Left & Right Warm Silk Lantern Orbs
    const lanternGeo = new THREE.SphereGeometry(1.8, 12, 8);
    const lanternMat = makeLinearEmissiveMat(2.8, 1.05, 0.45);
    tempGeos.push(lanternGeo);
    tempMats.push(lanternMat);
    const lanternL = new THREE.Mesh(lanternGeo, lanternMat);
    lanternL.position.set(-10, 6.0, -9.5);
    const lanternR = new THREE.Mesh(lanternGeo, lanternMat);
    lanternR.position.set(10, 6.0, -9.5);
    envScene.add(lanternL, lanternR);

    // Softbox #3: Cool Kowloon Clerestory Window Panel facing +X/+Z
    const windowGeo = new THREE.PlaneGeometry(10, 4.5);
    const windowMat = makeLinearEmissiveMat(0.95, 1.85, 2.35);
    tempGeos.push(windowGeo);
    tempMats.push(windowMat);
    const windowPanel = new THREE.Mesh(windowGeo, windowMat);
    windowPanel.position.set(-15, 7.5, -8);
    windowPanel.lookAt(0, 2, 0);
    envScene.add(windowPanel);

    // Softbox #4: Warm Mahogany Floor Bounce facing +Y
    const floorGeo = new THREE.PlaneGeometry(24, 24);
    const floorMat = makeLinearEmissiveMat(0.34, 0.17, 0.09);
    tempGeos.push(floorGeo);
    tempMats.push(floorMat);
    const floorBounce = new THREE.Mesh(floorGeo, floorMat);
    floorBounce.position.set(0, -6, 0);
    floorBounce.rotation.x = -Math.PI / 2;
    envScene.add(floorBounce);

    pmrem = new THREE.PMREMGenerator(renderer);
    envTarget = pmrem.fromScene(envScene, isHigh ? 0.04 : 0.0, 0.1, 100, { size: 256 });
  } catch {
    envTarget = null;
  } finally {
    for (const g of tempGeos) g.dispose();
    for (const m of tempMats) m.dispose();
    pmrem?.dispose();
  }

  const fog = new THREE.FogExp2(0x241a22, 0.0085);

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
