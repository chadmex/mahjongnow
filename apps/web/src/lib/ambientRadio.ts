import type { AmbientPresetId } from '@mahjongnow/engine';
import { soundEngine } from './sound';

export interface AmbientStationMeta {
  id: AmbientPresetId;
  title: string;
  subtitle: string;
}

export const AMBIENT_STATIONS: AmbientStationMeta[] = [
  {
    id: 'hk-lofi',
    title: 'Bing Chilling HK Lo-Fi',
    subtitle: 'Midnight skyscraper Rhodes & mellow vinyl',
  },
  {
    id: 'teahouse-rain',
    title: 'Chill Chinese Guzheng Lo-Fi',
    subtitle: 'Pentatonic plucked chimes & soft night rain',
  },
  {
    id: 'midnight-jazz',
    title: 'Midnight Penthouse Jazz',
    subtitle: 'Warm seventh voicings & late-night swing',
  },
];

const CHORDS: Record<AmbientPresetId, number[][]> = {
  // Lush warm Major7 / Minor9 lo-fi chords
  'hk-lofi': [
    [220.0, 261.63, 329.63, 392.0], // Am7
    [174.61, 220.0, 261.63, 329.63], // Fmaj7
    [196.0, 246.94, 293.66, 392.0], // G6
    [164.81, 196.0, 246.94, 293.66], // Em7
  ],
  // Pentatonic guqin-inspired tea house voicings
  'teahouse-rain': [
    [261.63, 293.66, 392.0, 440.0],
    [220.0, 261.63, 329.63, 392.0],
    [196.0, 261.63, 293.66, 392.0],
    [293.66, 329.66, 440.0, 523.25],
  ],
  // Warm jazz parlor ii-V-I-vi
  'midnight-jazz': [
    [146.83, 220.0, 261.63, 329.63], // Dm9
    [196.0, 246.94, 329.63, 349.23], // G13
    [130.81, 196.0, 246.94, 329.63], // Cmaj7
    [164.81, 220.0, 261.63, 392.0], // Am7/E
  ],
};

/**
 * Zero-dependency Web Audio procedural ambient parlor radio.
 * Gives every table instant royalty-free music that works locally & offline!
 */
class AmbientRadioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private duckGain: GainNode | null = null;
  private toneFilter: BiquadFilterNode | null = null;
  private rainNode: AudioBufferSourceNode | null = null;
  private stepTimer: ReturnType<typeof setInterval> | null = null;
  private currentPreset: AmbientPresetId | null = null;
  private stepIndex = 0;
  private volume = 0.45;
  private muted = false;
  private tensionActive = false;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const shared = soundEngine.getSharedContext();
      if (!shared) return null;
      this.ctx = shared;
      this.toneFilter = this.ctx.createBiquadFilter();
      this.toneFilter.type = 'lowpass';
      this.toneFilter.frequency.value = this.tensionActive ? 2200 : 1150;

      this.duckGain = this.ctx.createGain();
      this.duckGain.gain.value = 1;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume * 0.35;

      this.masterGain.connect(this.toneFilter);
      this.toneFilter.connect(this.duckGain);
      this.duckGain.connect(this.ctx.destination);

      soundEngine.registerBgmDuckHook((depth, holdMs) => this.duck(depth, holdMs));
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  /** Sidechain-ducks BGM smoothly during Riichi, claims, and victories */
  duck(depth = 0.24, holdMs = 850): void {
    if (!this.ctx || !this.duckGain) return;
    const now = this.ctx.currentTime;
    const g = this.duckGain.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(Math.max(0.1, Math.min(1, depth)), now + 0.035);
    g.setValueAtTime(Math.max(0.1, Math.min(1, depth)), now + holdMs / 1000);
    g.linearRampToValueAtTime(1, now + holdMs / 1000 + 0.6);
  }

  /** Shifts BGM harmonic brightness during Riichi or Sea-Bottom (Last 16 tiles) */
  setTension(active: boolean): void {
    this.tensionActive = active;
    if (this.ctx && this.toneFilter) {
      this.toneFilter.frequency.setTargetAtTime(active ? 2200 : 1150, this.ctx.currentTime, 0.35);
    }
  }

  /** Synchronously unlock WebAudio inside a click/tap gesture (critical for Safari/Chrome autoplay) */
  unlock(): void {
    this.ensureContext();
  }

  setVolume(vol: number, muted: boolean): void {
    this.volume = Math.max(0, Math.min(1, vol));
    this.muted = muted;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.volume * 0.35,
        this.ctx.currentTime,
        0.08,
      );
    }
  }

  start(preset: AmbientPresetId, startStep = 0): void {
    if (this.currentPreset === preset && this.stepTimer !== null) {
      this.ensureContext();
      return;
    }
    this.stop();
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;

    this.currentPreset = preset;
    this.stepIndex = Math.max(0, Math.floor(startStep));

    // Gentle filtered rain / vinyl noise bed
    const noiseLen = ctx.sampleRate * 3;
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const ch = noiseBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < noiseLen; i += 1) {
      const white = Math.random() * 2 - 1;
      ch[i] = (lastOut + 0.025 * white) / 1.025;
      lastOut = ch[i]!;
      ch[i]! *= preset === 'teahouse-rain' ? 0.32 : 0.14;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = preset === 'teahouse-rain' ? 1100 : 750;

    const bedGain = ctx.createGain();
    bedGain.gain.value = preset === 'teahouse-rain' ? 0.42 : 0.18;

    noiseSrc.connect(filter);
    filter.connect(bedGain);
    bedGain.connect(this.masterGain);
    noiseSrc.start();
    this.rainNode = noiseSrc;

    const playChordStep = () => {
      if (!this.ctx || !this.masterGain || !this.currentPreset) return;
      const now = this.ctx.currentTime;
      const prog = CHORDS[this.currentPreset];
      const notes = prog[this.stepIndex % prog.length]!;
      this.stepIndex += 1;

      const isPluck = this.currentPreset === 'teahouse-rain';

      notes.forEach((freq, idx) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        const noteGain = this.ctx.createGain();
        const lp = this.ctx.createBiquadFilter();

        osc.type = isPluck ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * (isPluck ? 0.16 : 0.04));

        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(isPluck ? 1400 : 900, now);

        const t0 = now + idx * (isPluck ? 0.16 : 0.04);
        const dur = isPluck ? 2.4 : 3.2;
        noteGain.gain.setValueAtTime(0.0001, t0);
        noteGain.gain.linearRampToValueAtTime(isPluck ? 0.14 : 0.12, t0 + (isPluck ? 0.03 : 0.35));
        noteGain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur);

        osc.connect(lp);
        lp.connect(noteGain);
        noteGain.connect(this.masterGain);
        osc.start(t0);
        osc.stop(t0 + dur + 0.05);
      });
    };

    playChordStep();
    const intervalMs = preset === 'midnight-jazz' ? 2800 : 3400;
    this.stepTimer = setInterval(playChordStep, intervalMs);
  }

  stop(): void {
    if (this.stepTimer !== null) {
      clearInterval(this.stepTimer);
      this.stepTimer = null;
    }
    if (this.rainNode) {
      try {
        this.rainNode.stop();
        this.rainNode.disconnect();
      } catch {
        // ignore
      }
      this.rainNode = null;
    }
    this.currentPreset = null;
  }
}

export const ambientRadio = new AmbientRadioEngine();
