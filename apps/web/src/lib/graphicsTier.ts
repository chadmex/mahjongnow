/**
 * 3-tier hardware & WebGL GPU capability classifier calibrated for UTMOST visual quality
 * on all real desktops/laptops while still keeping older hardware & phones snappy.
 *
 * - `high`: discrete GPUs, desktop Apple Silicon, modern AMD 680M/780M/890M, Intel Arc
 * - `balanced`: integrated desktop GPUs (Intel UHD/Iris, Radeon Vega), privacy-masked
 *   desktop browsers, and modern phones/tablets — keeps FULL Kowloon parlor room,
 *   visible HDRI sky + PMREM, soft event-driven shadows, shaders, roughness/AO & particles!
 * - `potato`: strictly software rasterizers (SwiftShader/WARP/llvmpipe) & pre-2015 legacy GPUs
 *   — STILL renders the full Kowloon parlor room & warm golden sky (never an empty void!).
 */

export type GraphicsQualityPref = 'auto' | 'high' | 'balanced' | 'potato';
export type ResolvedGraphicsTier = 'high' | 'balanced' | 'potato';

export interface GraphicsProbeResult {
  tier: ResolvedGraphicsTier;
  isSoftwareRenderer: boolean;
  rendererLabel: string;
}

const SOFTWARE_RENDERER_RE =
  /swiftshader|llvmpipe|softpipe|basic render driver|microsoft basic|software|warp|mesa offscreen|angle.*d3d11.*warp/i;

// Strictly ancient pre-2015 GPUs & legacy low-end mobile silicon ONLY
const POTATO_GPU_RE =
  /intel(?:\(r\))?\s*(?:hd\s*graphics\s*(?:2000|2500|3000|4000|4200|4400|4600|5000|5300|5500)\b|gma|bay\s*trail|cherry\s*trail)|mali-(?:4\d\d|t[678]\d\d|g31)|adreno(?:\(tm\))?\s*[34]\d\d|powervr\s*sgx|radeon(?:\(tm\))?\s*hd\s*[2-6]\d{3}|angle.*d3d9|vivante|tegra\s*[234]/i;

const HIGH_GPU_RE =
  /nvidia|geforce|rtx|gtx|quadro|titan|radeon\s*(?:rx|pro|vii|680m|780m|880m|890m)|intel.*arc|apple\s*m[1-9]|apple\s*gpu/i;

const INTEGRATED_OR_MOBILE_GPU_RE =
  /intel(?:\(r\))?\s*(?:iris|uhd|hd|graphics)|mesa\s*intel|radeon(?:\(tm\))?\s*(?:vega|graphics|r[5-9])|amd\s*radeon|mali-g|adreno/i;

let cachedGlProbe: GraphicsProbeResult | null = null;

/** Independent reduced-motion check so accessibility never strips the parlor visuals. */
export function isReducedMotionPreferred(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return Boolean(window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/** Fast pre-WebGL heuristic used before the live WebGL context probes the real GPU. */
export function estimateGraphicsTier(pref: GraphicsQualityPref = 'auto'): ResolvedGraphicsTier {
  if (pref !== 'auto') return pref;
  if (cachedGlProbe) return cachedGlProbe.tier;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'high';

  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency || 0;
  const tinyMobileHardware =
    coarse && ((memory !== undefined && memory <= 3) || (cores > 0 && cores <= 2));

  if (coarse) return tinyMobileHardware ? 'potato' : 'balanced';
  // Desktop browsers default optimistically to 'high' before the live WebGL probe refines it,
  // ensuring antialias + high-performance context creation on Frame 1.
  return 'high';
}

/** Authoritative GPU probe run once on the live WebGL context inside 3D tables. */
export function probeWebGLGraphicsTier(
  gl: WebGLRenderingContext | WebGL2RenderingContext,
): GraphicsProbeResult {
  if (cachedGlProbe) return cachedGlProbe;

  let rendererLabel = '';
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (ext) {
      rendererLabel = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    }
    if (!rendererLabel) {
      rendererLabel = String(gl.getParameter(gl.RENDERER) ?? '');
    }
  } catch {
    rendererLabel = '';
  }

  let maxTexSize = 4096;
  try {
    maxTexSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  } catch {
    maxTexSize = 4096;
  }

  const coarse =
    typeof window !== 'undefined' && Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency || 0;
  const tinyMobileHardware =
    coarse && ((memory !== undefined && memory <= 3) || (cores > 0 && cores <= 2));

  const isSoftwareRenderer = SOFTWARE_RENDERER_RE.test(rendererLabel) || maxTexSize <= 2048;

  let tier: ResolvedGraphicsTier;
  if (isSoftwareRenderer || POTATO_GPU_RE.test(rendererLabel)) {
    tier = 'potato';
  } else if (HIGH_GPU_RE.test(rendererLabel) && !coarse) {
    tier = 'high';
  } else if (coarse) {
    tier = tinyMobileHardware ? 'potato' : 'balanced';
  } else if (INTEGRATED_OR_MOBILE_GPU_RE.test(rendererLabel)) {
    tier = 'balanced';
  } else {
    // Privacy-masked desktop browser (Firefox/Safari/Brave): keep full cinema Balanced tier!
    tier = 'balanced';
  }

  cachedGlProbe = { tier, isSoftwareRenderer, rendererLabel };
  return cachedGlProbe;
}

export function getCachedGraphicsProbe(): GraphicsProbeResult | null {
  return cachedGlProbe;
}

export function resolveGraphicsTier(
  pref: GraphicsQualityPref,
  gl?: WebGLRenderingContext | WebGL2RenderingContext | null,
): GraphicsProbeResult {
  const probed = gl ? probeWebGLGraphicsTier(gl) : cachedGlProbe;
  if (pref !== 'auto') {
    return {
      tier: pref,
      isSoftwareRenderer: probed?.isSoftwareRenderer ?? false,
      rendererLabel: probed?.rendererLabel ?? '',
    };
  }
  if (probed) return probed;
  return {
    tier: estimateGraphicsTier('auto'),
    isSoftwareRenderer: false,
    rendererLabel: '',
  };
}

export function applyDocumentGraphicsTier(tier: ResolvedGraphicsTier): void {
  if (typeof document === 'undefined') return;
  if (document.documentElement.dataset.graphics !== tier) {
    document.documentElement.dataset.graphics = tier;
  }
}
