/**
 * Ultra-lean shared Web Audio core (~2 KB) for landing clicks, settings, and
 * seamless gesture-unlock handoff into the full in-game MahjongSoundEngine.
 */

class SoundCore {
  ctx: AudioContext | null = null;
  masterLimiter: DynamicsCompressorNode | null = null;
  noiseBuffer: AudioBuffer | null = null;
  enabled = true;
  gestureUnlocked = false;
  lowPowerAudio = false;
  private listenersAttached = false;

  constructor() {
    if (typeof window !== 'undefined') {
      const coarse =
        typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
      const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
      const cores = navigator.hardwareConcurrency || 8;
      this.lowPowerAudio = coarse || (mem !== undefined && mem <= 4) || cores <= 4;
      this.attachUnlockListeners();
    }
  }

  private attachUnlockListeners(): void {
    if (this.listenersAttached || typeof window === 'undefined') return;
    this.listenersAttached = true;
    const unlock = () => {
      this.gestureUnlocked = true;
      if (!this.enabled) return;
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          try {
            this.ctx = new AudioCtx();
          } catch {
            return;
          }
        }
      }
      // iOS Safari transitions AudioContext to non-standard 'interrupted' after app switch/calls.
      if (this.ctx && (this.ctx.state as string) !== 'running' && (this.ctx.state as string) !== 'closed') {
        void this.ctx.resume().catch(() => {});
      }
    };
    window.addEventListener('pointerdown', unlock, { capture: true, passive: true });
    window.addEventListener('keydown', unlock, { capture: true, passive: true });
    window.addEventListener('touchstart', unlock, { capture: true, passive: true });
  }

  setEnabled(value: boolean): void {
    this.enabled = value;
    if (!value && this.ctx && this.ctx.state === 'running') {
      void this.ctx.suspend().catch(() => {});
    }
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  haptic(ms: number | number[] = 8): void {
    if (!this.enabled || typeof navigator === 'undefined') return;
    try {
      if (typeof navigator.vibrate === 'function') {
        navigator.vibrate(ms);
      }
    } catch {
      // ignore unsupported browsers
    }
  }

  getContext(allowSuspended = false): AudioContext | null {
    if (!this.enabled || typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    const ctxState = this.ctx.state as string;
    if (ctxState === 'closed') return null;
    if (ctxState !== 'running') {
      void this.ctx.resume().catch(() => {});
      if (!allowSuspended && !this.gestureUnlocked) return null;
    }
    return this.ctx;
  }

  getOutputNode(ctx: AudioContext): AudioNode {
    if (!this.masterLimiter || this.masterLimiter.context !== ctx) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.setValueAtTime(-12, ctx.currentTime);
      comp.knee.setValueAtTime(16, ctx.currentTime);
      comp.ratio.setValueAtTime(6, ctx.currentTime);
      comp.attack.setValueAtTime(0.003, ctx.currentTime);
      comp.release.setValueAtTime(0.14, ctx.currentTime);
      comp.connect(ctx.destination);
      this.masterLimiter = comp;
    }
    return this.masterLimiter;
  }

  getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.25);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      d[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buf;
    return buf;
  }

  playSelect(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    const n = ctx.createBufferSource();
    n.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(3150, now);
    bp.Q.setValueAtTime(6.5, now);
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(0.15, now);
    ng.gain.exponentialRampToValueAtTime(0.0008, now + 0.012);
    n.connect(bp);
    bp.connect(ng);
    ng.connect(out);
    n.start(now, 0, 0.014);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1920, now);
    osc.frequency.exponentialRampToValueAtTime(840, now + 0.026);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.03);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.032);
  }

  playDiscard(skipHaptic = false): void {
    if (!skipHaptic) this.haptic(10);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;
    const buffer = this.getNoiseBuffer(ctx);

    const freqs = [2320 * pitchJitter, 4120 * pitchJitter];
    freqs.forEach((f, idx) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(f, now);
      bp.Q.setValueAtTime(idx === 0 ? 11 : 14, now);
      const g = ctx.createGain();
      g.gain.setValueAtTime((idx === 0 ? 0.34 : 0.22) * 1.05, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(now, idx * 0.04, 0.036);
    });

    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime(175 * pitchJitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(68 * pitchJitter, now + 0.058);
    bodyGain.gain.setValueAtTime(0.21, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.062);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(out);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.066);
  }
}

export const soundCore = new SoundCore();
