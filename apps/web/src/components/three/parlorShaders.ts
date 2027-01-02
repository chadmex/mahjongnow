import * as THREE from 'three';
import { isReducedMotionPreferred, type ResolvedGraphicsTier } from '../../lib/graphicsTier';

// ============================================================================
// 1. Overhead Volumetric Lamp Cone (Single Draw Call, Additive Fresnel Haze)
// ============================================================================

export interface VolumetricLightCone {
  mesh: THREE.Mesh;
  update: (timeSec: number, blackoutFactor: number) => void;
  dispose: () => void;
}

const CONE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  vec4 mvPos = viewMatrix * worldPos;
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const CONE_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBlackout;
uniform float uIntensity;
uniform vec3 uColor;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
varying vec3 vWorldPos;

void main() {
  // Soft Fresnel edge falloff so cone silhouette never shows hard cylinder edges
  float ndv = abs(dot(normalize(vNormalView), normalize(vViewDir)));
  float edgeFade = pow(clamp(ndv, 0.0, 1.0), 1.65);

  // Vertical profile: soft lamp throat fade at top (vUv.y = 1) & smooth fade well above felt/tiles (vUv.y = 0)
  float topFade = 1.0 - smoothstep(0.80, 1.0, vUv.y);
  float bottomFade = smoothstep(0.0, 0.48, vUv.y);
  float verticalProfile = topFade * bottomFade * (0.52 + 0.48 * vUv.y);

  // Slow drifting warm incense haze wisps (trig-only, zero texture lookups)
  float wispA = 0.5 + 0.5 * sin(vWorldPos.x * 0.55 + vWorldPos.y * 0.42 - uTime * 0.34);
  float wispB = 0.5 + 0.5 * cos(vWorldPos.z * 0.62 - vWorldPos.y * 0.31 + uTime * 0.25);
  float haze = 0.78 + 0.28 * (wispA * wispB);

  float alpha = edgeFade * verticalProfile * haze * uIntensity * mix(1.0, 0.28, clamp(uBlackout, 0.0, 1.0));
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;

export function createVolumetricLightCone(quality: ResolvedGraphicsTier): VolumetricLightCone | null {
  if (quality === 'potato') return null;

  const isHigh = quality === 'high';
  const uniforms = {
    uTime: { value: 0 },
    uBlackout: { value: 0 },
    uIntensity: { value: isHigh ? 0.042 : 0.032 },
    uColor: { value: new THREE.Color(0xffb454) },
  };
  const geo = new THREE.CylinderGeometry(0.95, 5.2, 10.2, isHigh ? 32 : 24, 1, true);
  const mat = new THREE.ShaderMaterial({
    vertexShader: CONE_VERT,
    fragmentShader: CONE_FRAG,
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.FrontSide,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(0, 7.6, 0.25);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  return {
    mesh,
    update(timeSec: number, blackoutFactor: number) {
      uniforms.uTime.value = timeSec;
      uniforms.uBlackout.value = blackoutFactor;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// 2. Optical Lantern Halation Glow Sprites (All 3 Tiers, Additive Bloom Halo)
// ============================================================================

export interface LanternGlowHalos {
  group: THREE.Group;
  update: (timeSec: number, blackoutFactor: number) => void;
  dispose: () => void;
}

const HALO_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  // Camera-aligned billboard around each sprite's origin
  vec4 mvCenter = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mvCenter.xy += position.xy;
  gl_Position = projectionMatrix * mvCenter;
}
`;

const HALO_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBlackout;
uniform float uIntensity;
uniform float uPhase;
varying vec2 vUv;

void main() {
  vec2 p = (vUv - 0.5) * 2.0;
  float r2 = dot(p, p);
  if (r2 > 1.0) discard;
  float core = exp(-r2 * 10.5) * 0.62;
  float halo = exp(-r2 * 2.8) * 0.36;
  float edge = 1.0 - smoothstep(0.65, 1.0, r2);
  float pulse = 0.93 + 0.07 * sin(uTime * 2.1 + uPhase);
  vec3 col = mix(vec3(0.95, 0.18, 0.06), vec3(1.0, 0.68, 0.28), clamp(core * 1.5, 0.0, 1.0));
  float a = (core + halo) * edge * pulse * uIntensity * mix(1.0, 0.12, clamp(uBlackout, 0.0, 1.0));
  gl_FragColor = vec4(col * a, a);
}
`;

export function createLanternGlowHalos(quality: ResolvedGraphicsTier): LanternGlowHalos {
  const group = new THREE.Group();
  const baseIntensity = quality === 'high' ? 0.58 : quality === 'balanced' ? 0.50 : 0.42;
  const quadGeo = new THREE.PlaneGeometry(4.4, 4.4);
  const mats: THREE.ShaderMaterial[] = [];

  const positions: [number, number, number, number][] = [
    [-8.4, 2.95, -11.6, 0.0],
    [8.4, 2.95, -11.6, 2.4],
  ];

  for (const [x, y, z, phase] of positions) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uBlackout: { value: 0 },
        uIntensity: { value: baseIntensity },
        uPhase: { value: phase },
      },
      transparent: true,
      premultipliedAlpha: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(quadGeo, mat);
    mesh.position.set(x, y, z);
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    group.add(mesh);
  }

  return {
    group,
    update(timeSec: number, blackoutFactor: number) {
      for (const m of mats) {
        m.uniforms.uTime!.value = timeSec;
        m.uniforms.uBlackout!.value = blackoutFactor;
      }
    },
    dispose() {
      quadGeo.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

// ============================================================================
// 3. Golden-Hour Veranda Sunbeam God-Rays (1 Draw Call, High & Balanced)
// ============================================================================

export interface ClerestorySunbeams {
  mesh: THREE.Mesh;
  update: (timeSec: number, blackoutFactor: number) => void;
  dispose: () => void;
}

const SUNBEAM_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;
void main() {
  vUv = uv;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  vNormalView = normalize(normalMatrix * normal);
  vViewDir = normalize(-mvPos.xyz);
  gl_Position = projectionMatrix * mvPos;
}
`;

const SUNBEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uBlackout;
uniform float uIntensity;
varying vec2 vUv;
varying vec3 vNormalView;
varying vec3 vViewDir;

void main() {
  float fres = pow(clamp(abs(dot(normalize(vNormalView), normalize(vViewDir))), 0.0, 1.0), 1.35);
  float envX = smoothstep(0.0, 0.34, vUv.x) * (1.0 - smoothstep(0.66, 1.0, vUv.x));
  float envY = smoothstep(0.0, 0.28, vUv.y) * (1.0 - smoothstep(0.58, 1.0, vUv.y));
  float ray = 0.80 + 0.20 * sin(vUv.x * 16.0 + uTime * 0.24) * cos(vUv.y * 7.5 - uTime * 0.16);
  vec3 col = vec3(1.0, 0.64, 0.26);
  float a = fres * envX * envY * ray * uIntensity * mix(1.0, 0.08, clamp(uBlackout, 0.0, 1.0));
  gl_FragColor = vec4(col * a, a);
}
`;

export function createClerestorySunbeams(quality: ResolvedGraphicsTier): ClerestorySunbeams | null {
  if (quality === 'potato') return null;

  // Merge 3 slanted golden-hour light shafts pouring from the back-left veranda window into 1 draw call
  const specs: Array<{ x: number; y: number; z: number; rx: number; ry: number; rz: number }> = [
    { x: -13.6, y: 3.4, z: -13.8, rx: 0.18, ry: 0.28, rz: -0.44 },
    { x: -10.2, y: 3.2, z: -13.6, rx: 0.18, ry: 0.26, rz: -0.42 },
    { x: -7.0, y: 3.1, z: -13.4, rx: 0.18, ry: 0.24, rz: -0.40 },
  ];

  const basePlane = new THREE.PlaneGeometry(4.4, 12.6);
  const basePos = basePlane.attributes.position as THREE.BufferAttribute;
  const baseNorm = basePlane.attributes.normal as THREE.BufferAttribute;
  const baseUv = basePlane.attributes.uv as THREE.BufferAttribute;
  const baseIdx = basePlane.index!;

  const vertPerQuad = basePos.count;
  const idxPerQuad = baseIdx.count;
  const positions = new Float32Array(specs.length * vertPerQuad * 3);
  const normals = new Float32Array(specs.length * vertPerQuad * 3);
  const uvs = new Float32Array(specs.length * vertPerQuad * 2);
  const indices = new Uint16Array(specs.length * idxPerQuad);

  const m4 = new THREE.Matrix4();
  const n3 = new THREE.Matrix3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const tPos = new THREE.Vector3();
  const oneScale = new THREE.Vector3(1, 1, 1);

  specs.forEach((s, qi) => {
    e.set(s.rx, s.ry, s.rz, 'YXZ');
    q.setFromEuler(e);
    tPos.set(s.x, s.y, s.z);
    m4.compose(tPos, q, oneScale);
    n3.getNormalMatrix(m4);

    const vOff = qi * vertPerQuad;
    for (let i = 0; i < vertPerQuad; i += 1) {
      v.fromBufferAttribute(basePos, i).applyMatrix4(m4);
      positions[(vOff + i) * 3] = v.x;
      positions[(vOff + i) * 3 + 1] = v.y;
      positions[(vOff + i) * 3 + 2] = v.z;

      v.fromBufferAttribute(baseNorm, i).applyMatrix3(n3).normalize();
      normals[(vOff + i) * 3] = v.x;
      normals[(vOff + i) * 3 + 1] = v.y;
      normals[(vOff + i) * 3 + 2] = v.z;

      uvs[(vOff + i) * 2] = baseUv.getX(i);
      uvs[(vOff + i) * 2 + 1] = baseUv.getY(i);
    }

    const iOff = qi * idxPerQuad;
    for (let j = 0; j < idxPerQuad; j += 1) {
      indices[iOff + j] = baseIdx.getX(j) + vOff;
    }
  });
  basePlane.dispose();

  const mergedGeo = new THREE.BufferGeometry();
  mergedGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  mergedGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  mergedGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  mergedGeo.setIndex(new THREE.BufferAttribute(indices, 1));

  const uniforms = {
    uTime: { value: 0 },
    uBlackout: { value: 0 },
    uIntensity: { value: quality === 'high' ? 0.055 : 0.040 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: SUNBEAM_VERT,
    fragmentShader: SUNBEAM_FRAG,
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });

  const mesh = new THREE.Mesh(mergedGeo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;

  return {
    mesh,
    update(timeSec: number, blackoutFactor: number) {
      uniforms.uTime.value = timeSec;
      uniforms.uBlackout.value = blackoutFactor;
    },
    dispose() {
      mergedGeo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// 4. Custom Felt Velvet Micro-Weave & Pendant Pool Shader (0 Extra Draw Calls)
// ============================================================================

export interface FeltVelvetShaderHandle {
  update: (blackoutFactor: number) => void;
}

export function enhanceFeltMaterialWithVelvetShader(
  mat: THREE.MeshPhysicalMaterial,
  options?: { railHalfExtent?: number; railRx?: number; railRz?: number; poolSpread?: number },
): FeltVelvetShaderHandle {
  const railHalf = Math.max(0.25, options?.railHalfExtent ?? 5.58);
  const railInner = Math.min(railHalf - 0.05, Math.max(0.5, railHalf - 0.53));
  const railRx = options?.railRx;
  const railRz = options?.railRz;
  const isElliptical = typeof railRx === 'number' && typeof railRz === 'number';
  const poolSpread = options?.poolSpread ?? 0.024;
  const uFeltBlackout = { value: 0 };

  const rimExpr = isElliptical
    ? `smoothstep(0.84, 1.0, length(vec2(vFeltWorldPos.x / ${Math.max(0.01, railRx).toFixed(2)}, vFeltWorldPos.z / ${Math.max(0.01, railRz).toFixed(2)})))`
    : `smoothstep(${railInner.toFixed(2)}, ${railHalf.toFixed(2)}, max(abs(vFeltWorldPos.x), abs(vFeltWorldPos.z)))`;

  mat.customProgramCacheKey = () =>
    `parlor-felt-velvet-v4-${isElliptical ? `ell-${railRx.toFixed(2)}x${railRz.toFixed(2)}` : `sq-${railHalf.toFixed(2)}`}-${poolSpread.toFixed(4)}`;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFeltBlackout = uFeltBlackout;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vFeltWorldPos;`,
      )
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
vFeltWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uFeltBlackout;
varying vec3 vFeltWorldPos;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  // Multi-scale casino wool baize weave + subtle brushed nap grain (0 texture fetches)
  vec2 fCoord = vFeltWorldPos.xz * 48.0;
  float twill = sin(fCoord.x + fCoord.y) * cos(fCoord.x - fCoord.y * 0.85);
  float crossWeave = sin(fCoord.x * 2.9 - fCoord.y * 2.1) * cos(fCoord.x * 1.4 + fCoord.y * 3.1);
  float brushStroke = sin(vFeltWorldPos.x * 3.8 + sin(vFeltWorldPos.z * 2.2) * 0.7) * 0.5;
  diffuseColor.rgb *= (1.0 + twill * 0.034 + crossWeave * 0.018 + brushStroke * 0.014);

  // Warm overhead pendant pool grading into rich shadowed emerald towards the rails
  vec2 dPool = vFeltWorldPos.xz - vec2(0.0, 0.2);
  float r2 = dot(dPool, dPool);
  float pool = exp(-r2 * ${poolSpread.toFixed(4)}) * (1.0 - clamp(uFeltBlackout, 0.0, 1.0));
  float innerHotspot = exp(-r2 * ${(poolSpread * 2.6).toFixed(4)}) * (1.0 - clamp(uFeltBlackout, 0.0, 1.0));
  vec3 tint = mix(vec3(0.70, 0.69, 0.74), vec3(1.04, 1.00, 0.92), pool);
  tint += vec3(0.055, 0.042, 0.016) * innerHotspot;
  diffuseColor.rgb *= tint;
}`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
{
  float ndv = clamp(dot(normalize(normal), normalize(geometryViewDir)), 0.0, 1.0);
  float feltFres = pow(1.0 - ndv, 2.7);
  float railCrevice = ${rimExpr};
  // Deep physical contact shadow tucked under the lacquered rail & leather armrest
  reflectedLight.directDiffuse *= (1.0 - railCrevice * 0.34);
  reflectedLight.indirectDiffuse *= (1.0 - railCrevice * 0.42);
  // Warm wool-velvet grazing sheen (diminishes smoothly into the rail crevice)
  float sheenAmt = feltFres * (1.0 - railCrevice * 0.65) * 0.068;
  reflectedLight.directDiffuse += diffuseColor.rgb * sheenAmt * vec3(1.08, 0.98, 0.82);
}`,
      );
  };
  mat.needsUpdate = true;

  return {
    update(blackoutFactor: number) {
      uFeltBlackout.value = blackoutFactor;
    },
  };
}

// ============================================================================
// 5. Floating Parlor Dust Motes (Single GPU Points Draw Call, 0 CPU Frame Loop)
// ============================================================================

export interface ParlorDustMotes {
  points: THREE.Points;
  update: (timeSec: number, blackoutFactor: number) => void;
  setPixelRatio: (dpr: number) => void;
  dispose: () => void;
}

const DUST_VERT = /* glsl */ `
attribute vec3 aSeed;
attribute float aWarmth;
uniform float uTime;
uniform float uPixelRatio;
uniform float uBlackout;
varying float vAlpha;
varying vec3 vColor;

void main() {
  // Pure-GPU gentle upward convection wrapped in y in [0.4, 9.4]
  float ySpan = 9.0;
  float yOffset = mod((position.y - 0.4) + uTime * (0.09 + aSeed.x * 0.12), ySpan);
  float py = 0.4 + yOffset;
  float swayX = sin(uTime * (0.35 + aSeed.y * 0.45) + aSeed.z * 6.2831) * (0.28 + aSeed.x * 0.35);
  float swayZ = cos(uTime * (0.31 + aSeed.x * 0.40) + aSeed.y * 6.2831) * (0.28 + aSeed.z * 0.35);
  vec3 pos = vec3(position.x + swayX, py, position.z + swayZ);

  // Overhead lamp beam illumination boost
  float coneRadius = mix(6.2, 1.5, clamp((py - 0.4) / ySpan, 0.0, 1.0));
  float radialDist = length(pos.xz - vec2(0.0, 0.25));
  float inBeam = 1.0 - smoothstep(coneRadius * 0.52, coneRadius * 1.15, radialDist);

  // Gentle vertical edge fade & soft twinkle
  float yFade = smoothstep(0.4, 1.35, py) * (1.0 - smoothstep(8.1, 9.4, py));
  float twinkle = 0.60 + 0.40 * sin(uTime * (1.2 + aSeed.y * 1.9) + aSeed.z * 12.0);
  vAlpha = yFade * twinkle * mix(0.08, 0.38, inBeam) * mix(1.0, 0.25, clamp(uBlackout, 0.0, 1.0));

  vec3 warmCol = vec3(1.0, 0.80, 0.44);
  vec3 coolCol = vec3(0.58, 0.74, 0.86);
  vColor = mix(coolCol, warmCol, clamp(aWarmth * 0.65 + inBeam * 0.55, 0.0, 1.0));

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;
  float basePx = mix(14.0, 26.0, aSeed.x) * (0.85 + 0.35 * inBeam);
  gl_PointSize = clamp((basePx * uPixelRatio) / max(1.5, -mvPos.z), 1.4, 6.5);
}
`;

const DUST_FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float glow = 1.0 - smoothstep(0.0, 0.25, r2);
  float core = 1.0 - smoothstep(0.0, 0.06, r2);
  float a = (glow * 0.65 + core * 0.55) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`;

export function createParlorDustMotes(
  quality: ResolvedGraphicsTier,
  pixelRatio: number,
): ParlorDustMotes | null {
  if (isReducedMotionPreferred() || quality === 'potato') return null;

  const count = quality === 'high' ? 190 : 110;
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 3);
  const warmth = new Float32Array(count);

  let rng = 2463534242;
  const nextRand = () => {
    rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
    return rng / 4294967296;
  };

  for (let i = 0; i < count; i += 1) {
    const r = Math.sqrt(nextRand()) * 7.6;
    const ang = nextRand() * Math.PI * 2;
    const y = 0.4 + nextRand() * 9.0;
    positions[i * 3] = Math.cos(ang) * r;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = Math.sin(ang) * r;

    seeds[i * 3] = nextRand();
    seeds[i * 3 + 1] = nextRand();
    seeds[i * 3 + 2] = nextRand();
    warmth[i] = 0.35 + nextRand() * 0.65;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3));
  geo.setAttribute('aWarmth', new THREE.BufferAttribute(warmth, 1));

  const uniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: pixelRatio },
    uBlackout: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: DUST_VERT,
    fragmentShader: DUST_FRAG,
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 3;

  return {
    points,
    update(timeSec: number, blackoutFactor: number) {
      uniforms.uTime.value = timeSec;
      uniforms.uBlackout.value = blackoutFactor;
    },
    setPixelRatio(dpr: number) {
      uniforms.uPixelRatio.value = dpr;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}

// ============================================================================
// 6. Gameplay Particle Burst Ring Buffer (Tile Slams, Calls, Poker All-In / Win)
// ============================================================================

export type BurstStyle = 'slam' | 'call' | 'bonus';

export interface GameplayBurstSystem {
  points: THREE.Points;
  spawnBurst: (pos: THREE.Vector3, colorHex: number, count: number, style?: BurstStyle) => void;
  update: (timeSec: number) => void;
  hasActive: (timeSec: number) => boolean;
  setPixelRatio: (dpr: number) => void;
  dispose: () => void;
}

const BURST_VERT = /* glsl */ `
attribute vec3 aOrigin;
attribute vec3 aVelocity;
attribute vec3 aColor;
attribute vec2 aBirthLife;
attribute float aSize;
uniform float uTime;
uniform float uPixelRatio;
varying vec3 vColor;
varying float vAlpha;

void main() {
  float age = uTime - aBirthLife.x;
  float life = aBirthLife.y;
  if (life <= 0.0 || age < 0.0 || age > life) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vAlpha = 0.0;
    vColor = vec3(0.0);
    return;
  }

  float u = age / life;
  float dragT = (1.0 - exp(-2.2 * age)) / 2.2;
  vec3 pos = aOrigin + aVelocity * dragT;
  pos.y -= 0.5 * 8.6 * age * age;
  if (pos.y < 0.04) {
    pos.y = 0.04 + abs(pos.y - 0.04) * 0.42;
  }

  vColor = aColor;
  float fadeIn = smoothstep(0.0, 0.09, u);
  float fadeOut = pow(1.0 - u, 1.65);
  vAlpha = fadeIn * fadeOut;

  vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
  gl_Position = projectionMatrix * mvPos;
  gl_PointSize = clamp((aSize * (1.0 - u * 0.45) * uPixelRatio) / max(1.2, -mvPos.z), 2.0, 18.0);
}
`;

const BURST_FRAG = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  if (vAlpha <= 0.005) discard;
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float halo = 1.0 - smoothstep(0.0, 0.25, r2);
  float core = 1.0 - smoothstep(0.0, 0.07, r2);
  vec3 col = mix(vColor, vec3(1.0, 0.97, 0.88), core * 0.72);
  float a = (halo * 0.62 + core * 0.48) * vAlpha;
  gl_FragColor = vec4(col * a, a);
}
`;

export function createGameplayBurstSystem(
  quality: ResolvedGraphicsTier,
  pixelRatio: number,
): GameplayBurstSystem {
  const capacity = quality === 'high' ? 240 : quality === 'balanced' ? 120 : 48;
  const countScale = quality === 'high' ? 1.0 : quality === 'balanced' ? 0.75 : 0.45;

  const positions = new Float32Array(capacity * 3);
  const origins = new Float32Array(capacity * 3);
  const velocities = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 3);
  const birthLives = new Float32Array(capacity * 2);
  const sizes = new Float32Array(capacity);

  const posAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const originAttr = new THREE.BufferAttribute(origins, 3).setUsage(THREE.DynamicDrawUsage);
  const velAttr = new THREE.BufferAttribute(velocities, 3).setUsage(THREE.DynamicDrawUsage);
  const colorAttr = new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage);
  const birthAttr = new THREE.BufferAttribute(birthLives, 2).setUsage(THREE.DynamicDrawUsage);
  const sizeAttr = new THREE.BufferAttribute(sizes, 1).setUsage(THREE.DynamicDrawUsage);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', posAttr);
  geo.setAttribute('aOrigin', originAttr);
  geo.setAttribute('aVelocity', velAttr);
  geo.setAttribute('aColor', colorAttr);
  geo.setAttribute('aBirthLife', birthAttr);
  geo.setAttribute('aSize', sizeAttr);

  const uniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: pixelRatio },
  };
  const mat = new THREE.ShaderMaterial({
    vertexShader: BURST_VERT,
    fragmentShader: BURST_FRAG,
    uniforms,
    transparent: true,
    premultipliedAlpha: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fog: false,
  });

  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = 4;

  let cursor = 0;
  let currentTimeSec = 0;
  let lastExpireSec = 0;
  const scratchColor = new THREE.Color();

  return {
    points,
    spawnBurst(pos: THREE.Vector3, colorHex: number, rawCount: number, style: BurstStyle = 'slam') {
      if (isReducedMotionPreferred()) return;
      const n = Math.max(3, Math.min(capacity, Math.round(rawCount * countScale)));
      scratchColor.setHex(colorHex);
      const nowSec = currentTimeSec;

      for (let i = 0; i < n; i += 1) {
        const idx = cursor;
        cursor = (cursor + 1) % capacity;

        const ang = (i / n) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
        let speedXZ = 1.6 + Math.random() * 1.9;
        let vy = 1.4 + Math.random() * 1.8;
        let life = 0.46 + Math.random() * 0.28;
        let size = 34 + Math.random() * 24;
        let startY = Math.max(0.06, pos.y + 0.06);

        if (style === 'call') {
          speedXZ = 1.8 + Math.random() * 2.4;
          vy = 2.8 + Math.random() * 2.8;
          life = 0.62 + Math.random() * 0.36;
          size = 44 + Math.random() * 28;
          startY = Math.max(0.14, pos.y + 0.14);
        } else if (style === 'bonus') {
          speedXZ = 1.2 + Math.random() * 1.9;
          vy = 2.2 + Math.random() * 2.4;
          life = 0.72 + Math.random() * 0.42;
          size = 42 + Math.random() * 26;
          startY = Math.max(0.12, pos.y + 0.12);
        }

        const i3 = idx * 3;
        positions[i3] = pos.x;
        positions[i3 + 1] = startY;
        positions[i3 + 2] = pos.z;

        origins[i3] = pos.x + (Math.random() - 0.5) * 0.12;
        origins[i3 + 1] = startY;
        origins[i3 + 2] = pos.z + (Math.random() - 0.5) * 0.12;

        velocities[i3] = Math.cos(ang) * speedXZ;
        velocities[i3 + 1] = vy;
        velocities[i3 + 2] = Math.sin(ang) * speedXZ;

        const shade = 0.85 + Math.random() * 0.3;
        colors[i3] = Math.min(1.3, scratchColor.r * shade);
        colors[i3 + 1] = Math.min(1.3, scratchColor.g * shade);
        colors[i3 + 2] = Math.min(1.3, scratchColor.b * shade);

        const i2 = idx * 2;
        birthLives[i2] = nowSec;
        birthLives[i2 + 1] = life;
        sizes[idx] = size;

        if (nowSec + life > lastExpireSec) {
          lastExpireSec = nowSec + life;
        }
      }

      posAttr.needsUpdate = true;
      originAttr.needsUpdate = true;
      velAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;
      birthAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
    },
    update(timeSec: number) {
      currentTimeSec = timeSec;
      uniforms.uTime.value = timeSec;
    },
    hasActive(timeSec: number) {
      return timeSec <= lastExpireSec + 0.05;
    },
    setPixelRatio(dpr: number) {
      uniforms.uPixelRatio.value = dpr;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
