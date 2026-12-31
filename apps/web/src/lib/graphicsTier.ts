/**
 * 3-tier hardware & WebGL GPU capability classifier so MahjongNOW opens fast
 * and runs smoothly from high-end desktops down to old integrated-GPU laptops,
 * Chromebooks, phones, and software rasterizers (SwiftShader / WARP).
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

const POTATO_GPU_RE =
  /intel(?:\(r\))?\s*(?:hd\s*graphics\s*(?:[2-6]\d{2,3}|400|405|500|505|510|515|520|530|610|615|620|630|5500|4600|4400|4000|3000|2500|2000)?\b|uhd\s*graphics\s*(?:600|605|610|615|617|620|630)\b|gma|bay\s*trail|cherry|apollo|gemini|jasper|celeron|pentium)|mali-(?:4\d\d|t\d+|g3\d|g5[127])|adreno(?:\(tm\))?\s*[345]\d\d|adreno(?:\(tm\))?\s*61\d|powervr|radeon(?:\(tm\))?\s*(?:r[2-7]\b|vega\s*[23]\b)|angle.*d3d9|vivante|tegra\s*[234]/i;

const INTEGRATED_OR_MOBILE_GPU_RE =
  /intel(?:\(r\))?\s*(?:uhd|iris|hd|graphics)|mesa\s*intel|radeon(?:\(tm\))?\s*(?:vega\s*[3678]|graphics\b)|amd\s*radeon\s*graphics|mali-g|adreno|apple\s*gpu/i;

const DISCRETE_GPU_RE =
  /nvidia|geforce|rtx\s*\d|gtx\s*\d|quadro|radeon\s*rx|radeon\s*pro|intel.*arc\s*a\d/i;

let cachedGlProbe: GraphicsProbeResult | null = null;

/** Fast pre-WebGL heuristic used on Landing and before the 3D canvas mounts. */
export function estimateGraphicsTier(pref: GraphicsQualityPref = 'auto'): ResolvedGraphicsTier {
  if (pref !== 'auto') return pref;
  if (cachedGlProbe) return cachedGlProbe.tier;
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return 'balanced';

  const reducedMotion = Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const coarse = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const cores = navigator.hardwareConcurrency || 0;

  if (reducedMotion) return 'potato';
  if ((memory !== undefined && memory <= 4) || (cores > 0 && cores <= 4)) {
    return 'potato';
  }
  if (coarse) return 'balanced';
  // Conservative default until the WebGL context reveals the real GPU string:
  // avoids blinding 6-blur / clearcoat stalls on 8GB integrated-GPU laptops.
  return 'balanced';
}

/** Authoritative GPU probe run once on the live WebGL context inside MahjongTable3D. */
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
  const lowHardware = (memory !== undefined && memory <= 4) || (cores > 0 && cores <= 4);

  const isSoftwareRenderer = SOFTWARE_RENDERER_RE.test(rendererLabel) || maxTexSize <= 2048;

  let tier: ResolvedGraphicsTier;
  if (isSoftwareRenderer || POTATO_GPU_RE.test(rendererLabel)) {
    tier = 'potato';
  } else if (DISCRETE_GPU_RE.test(rendererLabel) && !coarse) {
    tier = lowHardware ? 'balanced' : 'high';
  } else if (/apple\s*m[1-9]|apple\s*gpu/i.test(rendererLabel) && !coarse) {
    // Desktop Apple Silicon (macOS) handles high easily; iOS Safari reports coarse=true -> balanced.
    tier = 'high';
  } else if (INTEGRATED_OR_MOBILE_GPU_RE.test(rendererLabel) || coarse) {
    tier = lowHardware ? 'potato' : 'balanced';
  } else {
    // Privacy-masked renderer (Firefox/Safari without debug info): err on snappy side.
    tier = lowHardware ? 'potato' : 'balanced';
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
