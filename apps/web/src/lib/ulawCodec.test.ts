import { describe, expect, it } from 'vitest';
import {
  base64ToUlaw,
  decodeUlawToFloat,
  encodeFloatToUlaw,
  ulawToBase64,
} from './ulawCodec';

describe('ITU-T G.711 µ-law Voice Relay Codec', () => {
  it('downsamples 48kHz audio to 16kHz, round-trips through base64, and preserves speech waveform', () => {
    const inputRate = 48000;
    const durationSec = 0.085;
    const sampleCount = Math.round(inputRate * durationSec);
    const input = new Float32Array(sampleCount);

    // 440Hz sine wave speech-like signal
    for (let i = 0; i < sampleCount; i += 1) {
      input[i] = Math.sin((2 * Math.PI * 440 * i) / inputRate) * 0.6;
    }

    const encoded = encodeFloatToUlaw(input, inputRate, 16000);
    expect(encoded.bytes.length).toBe(Math.floor(sampleCount / 3));
    expect(encoded.rms).toBeGreaterThan(0.35);

    const b64 = ulawToBase64(encoded.bytes);
    const restoredBytes = base64ToUlaw(b64);
    expect(restoredBytes.length).toBe(encoded.bytes.length);

    const decoded = decodeUlawToFloat(restoredBytes);
    expect(decoded.samples.length).toBe(encoded.bytes.length);
    expect(decoded.rms).toBeGreaterThan(0.35);
    expect(Math.abs(decoded.rms - encoded.rms)).toBeLessThan(0.05);
  });

  it('encodes silence cleanly near zero RMS', () => {
    const silence = new Float32Array(2048);
    const encoded = encodeFloatToUlaw(silence, 48000, 16000);
    const decoded = decodeUlawToFloat(encoded.bytes);
    expect(encoded.rms).toBe(0);
    expect(decoded.rms).toBeLessThan(0.005);
  });
});
