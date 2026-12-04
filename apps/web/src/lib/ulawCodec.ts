/**
 * Ultra-lightweight ITU-T G.711 µ-law audio codec (16 kHz mono, 1 byte/sample = 16 KB/s while speaking)
 * for automatic WebSocket voice fallback across strict 4G CGNAT / Symmetric NAT networks.
 * Works identically on iOS Safari, Android Chrome, Desktop Chrome, Edge, and Firefox!
 */

const BIAS = 0x84;
const CLIP = 32635;

// Precomputed 256-entry µ-law -> Float32 lookup table for zero-overhead decoding
const DECODE_TABLE = new Float32Array(256);
for (let i = 0; i < 256; i += 1) {
  const mu = ~i & 0xff;
  const sign = mu & 0x80;
  const exponent = (mu >> 4) & 0x07;
  const mantissa = mu & 0x0f;
  let sample = ((mantissa << 3) + BIAS) << exponent;
  sample -= BIAS;
  const signed = sign ? -sample : sample;
  DECODE_TABLE[i] = Math.max(-1, Math.min(1, signed / 32768));
}

function linearToUlaw(pcm16: number): number {
  let sign = 0;
  let sample = pcm16;
  if (sample < 0) {
    sign = 0x80;
    sample = -sample;
  }
  if (sample > CLIP) sample = CLIP;
  sample += BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; exponent > 0 && (sample & expMask) === 0; exponent -= 1) {
    expMask >>= 1;
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

/** Downsamples mono Float32 PCM from `inputRate` to `targetRate` (default 16kHz) and encodes to µ-law bytes. */
export function encodeFloatToUlaw(
  input: Float32Array,
  inputRate: number,
  targetRate = 16000,
): { bytes: Uint8Array; rms: number } {
  const ratio = Math.max(1, inputRate / targetRate);
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const bytes = new Uint8Array(outLen);

  let sumSq = 0;
  for (let i = 0; i < outLen; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let acc = 0;
    for (let j = start; j < end; j += 1) {
      acc += input[j]!;
    }
    const avg = acc / (end - start);
    sumSq += avg * avg;
    const clamped = Math.max(-1, Math.min(1, avg));
    bytes[i] = linearToUlaw(Math.round(clamped * 32767));
  }

  return { bytes, rms: Math.sqrt(sumSq / outLen) };
}

/** Decodes µ-law bytes back to mono Float32 PCM samples. */
export function decodeUlawToFloat(bytes: Uint8Array): { samples: Float32Array; rms: number } {
  const samples = new Float32Array(bytes.length);
  let sumSq = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const v = DECODE_TABLE[bytes[i]!]!;
    samples[i] = v;
    sumSq += v * v;
  }
  return { samples, rms: bytes.length > 0 ? Math.sqrt(sumSq / bytes.length) : 0 };
}

export function ulawToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUlaw(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}
