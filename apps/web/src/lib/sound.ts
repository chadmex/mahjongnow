import { soundCore } from './soundCore';

/**
 * Procedural Web Audio synthesizer for authentic physical Mahjong tile acoustics
 * plus slapstick VR Chaos sound effects. Zero external audio assets needed.
 */

class MahjongSoundEngine {
  private parlorReverb: ConvolverNode | null = null;
  private reverbSend: GainNode | null = null;
  private spatialBuses = new Map<string, AudioNode>();
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private duckListener: ((depth: number, holdMs: number) => void) | null = null;
  private voiceCalloutsEnabled = false;

  setEnabled(value: boolean): void {
    soundCore.setEnabled(value);
  }

  isEnabled(): boolean {
    return soundCore.isEnabled();
  }

  setVoiceCalloutsEnabled(value: boolean): void {
    this.voiceCalloutsEnabled = value;
  }

  isVoiceCalloutsEnabled(): boolean {
    return this.voiceCalloutsEnabled;
  }

  /** Optional Cantonese/English dramatic callouts ("PENG!", "CHI!", "RIICHI!", "HU!") */
  speakCallout(call: 'pong' | 'chow' | 'kong' | 'riichi' | 'win'): void {
    if (!soundCore.enabled || !this.voiceCalloutsEnabled || typeof window === 'undefined') return;
    if (!('speechSynthesis' in window)) return;
    try {
      const phrases: Record<typeof call, string> = {
        pong: 'Pong!',
        chow: 'Chi!',
        kong: 'Kong!',
        riichi: 'Riichi!',
        win: 'Mahjong! Hu!',
      };
      const utter = new SpeechSynthesisUtterance(phrases[call]);
      utter.rate = 1.18;
      utter.pitch = call === 'win' ? 1.15 : 1.02;
      utter.volume = 0.72;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(utter);
    } catch {
      // ignore unsupported synthesis
    }
  }

  /** Subtle mobile haptic pulse where supported */
  haptic(ms: number | number[] = 8): void {
    soundCore.haptic(ms);
  }

  /** Returns a live MediaStream of all synthesized game audio for the 9:16 15s Clip Recorder! */
  getCaptureAudioStream(): MediaStream | null {
    const ctx = this.getContext(true);
    if (!ctx) return null;
    const out = this.getOutputNode(ctx);
    if (!this.recordDest && typeof ctx.createMediaStreamDestination === 'function') {
      this.recordDest = ctx.createMediaStreamDestination();
      out.connect(this.recordDest);
    }
    return this.recordDest?.stream ?? null;
  }

  /** Share single AudioContext + sidechain ducking hook with AmbientRadioEngine */
  getSharedContext(): AudioContext | null {
    return this.getContext(true);
  }

  registerBgmDuckHook(fn: ((depth: number, holdMs: number) => void) | null): void {
    this.duckListener = fn;
  }

  duckBgm(depth = 0.25, holdMs = 850): void {
    this.duckListener?.(depth, holdMs);
  }

  private getOutputNode(ctx: AudioContext): AudioNode {
    return soundCore.getOutputNode(ctx);
  }

  private reverbInitializing = false;

  /** Procedural 190ms exponentially-decayed stereo Kowloon parlor room impulse response (deferred to idle so first click never stutters!) */
  private getParlorReverbSend(ctx: AudioContext): AudioNode | null {
    if (soundCore.lowPowerAudio) return null;
    if (this.reverbSend) return this.reverbSend;
    if (!this.reverbInitializing) {
      this.reverbInitializing = true;
      const buildReverb = () => {
        if (this.reverbSend || soundCore.ctx !== ctx) return;
        try {
          const convolver = ctx.createConvolver();
          const length = Math.floor(ctx.sampleRate * 0.19);
          const ir = ctx.createBuffer(2, length, ctx.sampleRate);
          for (let ch = 0; ch < 2; ch += 1) {
            const data = ir.getChannelData(ch);
            for (let i = 0; i < length; i += 1) {
              const decay = Math.pow(1 - i / length, 3.2);
              data[i] = (Math.random() * 2 - 1) * decay * 0.45;
            }
          }
          convolver.buffer = ir;

          const send = ctx.createGain();
          send.gain.value = 0.16;
          send.connect(convolver);
          convolver.connect(this.getOutputNode(ctx));
          this.parlorReverb = convolver;
          this.reverbSend = send;
        } catch {
          // fallback to dry audio
        }
      };
      if (typeof window !== 'undefined' && 'requestIdleCallback' in window) {
        (window as unknown as { requestIdleCallback: (cb: () => void, opts?: { timeout: number }) => void }).requestIdleCallback(
          buildReverb,
          { timeout: 600 },
        );
      } else {
        setTimeout(buildReverb, 180);
      }
    }
    return null;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    return soundCore.getNoiseBuffer(ctx);
  }

  private routeSpatial(ctx: AudioContext, pan: number, withReverb = true): AudioNode {
    const out = this.getOutputNode(ctx);
    const rev = withReverb ? this.getParlorReverbSend(ctx) : null;
    const clampedPan = Math.abs(pan) > 0.01 ? Math.round(Math.max(-0.85, Math.min(0.85, pan)) * 10) / 10 : 0;
    const key = `${clampedPan}:${rev ? 1 : 0}`;
    const cached = this.spatialBuses.get(key);
    if (cached && cached.context === ctx) return cached;
    if (this.spatialBuses.size > 0) {
      const first = this.spatialBuses.values().next().value;
      if (first && first.context !== ctx) this.spatialBuses.clear();
    }
    const dest: AudioNode =
      typeof ctx.createStereoPanner === 'function' && clampedPan !== 0
        ? (() => {
            const p = ctx.createStereoPanner();
            p.pan.setValueAtTime(clampedPan, ctx.currentTime);
            p.connect(out);
            if (rev) p.connect(rev);
            return p;
          })()
        : (() => {
            const g = ctx.createGain();
            g.gain.value = 1;
            g.connect(out);
            if (rev) g.connect(rev);
            return g;
          })();
    this.spatialBuses.set(key, dest);
    return dest;
  }

  private getContext(allowSuspended = false): AudioContext | null {
    return soundCore.getContext(allowSuspended);
  }

  /** Crisp carved-ivory fingernail tap when selecting a tile */
  playSelect(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, 0, false);

    // 12ms fingernail transient (reusing shared noise buffer — zero per-tap allocation)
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

    // Short resonant bone body ring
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

  /** Ultra-quiet pitch-stepped ivory brush tick as cursor glides across hand tiles */
  playRackHoverTick(index: number, total: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const ratio = total > 1 ? index / (total - 1) : 0.5;
    const pan = (ratio - 0.5) * 0.5;
    const out = this.routeSpatial(ctx, pan, false);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const baseFreq = 1650 + ratio * 520;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 0.72, now + 0.012);
    gain.gain.setValueAtTime(0.022, now);
    gain.gain.exponentialRampToValueAtTime(0.0006, now + 0.014);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.016);
  }

  /** Crisp magnetic detent snap when upward flick crosses commit threshold */
  playDetentTick(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(2420, now + 0.018);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.024);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.026);
  }

  /**
   * Dual-mode ceramic modal synth + baize-on-wood punch + 14ms neighbor micro-clink
   * with spatial stereo panning per table seat and subtle 190ms parlor room reverb.
   */
  playDiscardAtSeat(
    side: 'bottom' | 'left' | 'top' | 'right',
    opts?: { isRiichi?: boolean; hasNeighbor?: boolean; skipHaptic?: boolean },
  ): void {
    if (!opts?.skipHaptic && side === 'bottom') this.haptic(opts?.isRiichi ? 18 : 10);
    const ctx = this.getContext();
    if (!ctx) return;
    const pan = side === 'left' ? -0.62 : side === 'right' ? 0.62 : 0;
    const out = this.routeSpatial(ctx, pan, true);
    const now = ctx.currentTime;
    const pitchJitter = 0.94 + Math.random() * 0.12;
    const power = opts?.isRiichi ? 1.32 : side === 'bottom' ? 1.05 : 0.88;

    // 1. Sharp ceramic impact transient through 2 resonant modal filters (2.3kHz + 4.1kHz)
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
      g.gain.setValueAtTime((idx === 0 ? 0.34 : 0.22) * power, now);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.032);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(now, idx * 0.04, 0.036);
    });

    // 2. Baize-on-rosewood table body thump (175 -> 68Hz)
    const bodyOsc = ctx.createOscillator();
    const bodyGain = ctx.createGain();
    bodyOsc.type = 'sine';
    bodyOsc.frequency.setValueAtTime((opts?.isRiichi ? 195 : 175) * pitchJitter, now);
    bodyOsc.frequency.exponentialRampToValueAtTime(68 * pitchJitter, now + 0.058);
    bodyGain.gain.setValueAtTime(0.2 * power, now);
    bodyGain.gain.exponentialRampToValueAtTime(0.001, now + 0.062);
    bodyOsc.connect(bodyGain);
    bodyGain.connect(out);
    bodyOsc.start(now);
    bodyOsc.stop(now + 0.066);

    // 3. Optional 14ms delayed micro-clink against adjacent river tile
    if (opts?.hasNeighbor) {
      const clinkT = now + 0.014;
      const cOsc = ctx.createOscillator();
      const cGain = ctx.createGain();
      cOsc.type = 'triangle';
      cOsc.frequency.setValueAtTime(3620 * pitchJitter, clinkT);
      cOsc.frequency.exponentialRampToValueAtTime(2480 * pitchJitter, clinkT + 0.015);
      cGain.gain.setValueAtTime(0.045 * power, clinkT);
      cGain.gain.exponentialRampToValueAtTime(0.0008, clinkT + 0.018);
      cOsc.connect(cGain);
      cGain.connect(out);
      cOsc.start(clinkT);
      cOsc.stop(clinkT + 0.02);
    }
  }

  /** Authentic sharp pitch-shifted ceramic Mahjong tile clack landing on baize felt */
  playDiscard(skipHaptic = false): void {
    this.playDiscardAtSeat('bottom', { skipHaptic, hasNeighbor: true });
  }

  /** Subtle brushed draw sound */
  playDraw(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    filter.Q.setValueAtTime(2.0, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.06, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.05);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    noise.start(now, 0, 0.055);
  }

  /** Crisp triple tile clatter for Chow / Pong / Kong calls */
  playClaim(): void {
    this.haptic([12, 30, 12]);
    this.duckBgm(0.42, 420);
    this.playDiscard(true);
    window.setTimeout(() => this.playDiscard(true), 65);
    window.setTimeout(() => this.playSelect(), 125);
  }

  /** Dramatic Riichi stick drop + bright tension chime with BGM sidechain duck */
  playRiichi(): void {
    this.haptic([18, 24, 18]);
    this.duckBgm(0.22, 950);
    this.playDiscardAtSeat('bottom', { isRiichi: true, skipHaptic: true });
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [440, 659.25, 880, 1318.5];
    notes.forEach((freq, i) => {
      const t = now + 0.04 + i * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.42);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }

  /** Warm celebratory parlor chime on a winning hand */
  playWin(): void {
    this.haptic([20, 40, 20, 40, 35]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, i) => {
      const t = now + i * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t);

      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(0.11, t + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.55);

      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }

  /** VR Chaos: Crisp slapstick comic palm SLAP! (pitch rises slightly with combo streaks!) */
  playSlap(comboBoost = 1): void {
    this.haptic([25, 18, 15]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitch = comboBoost * (0.94 + Math.random() * 0.12);

    // Sharp wide-band slap crack
    const bufferSize = Math.floor(ctx.sampleRate * 0.11);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const t = i / bufferSize;
      const env = Math.pow(1 - t, 2.4);
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1700 * pitch, now);
    filter.Q.setValueAtTime(1.1, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    noise.start(now);

    // Punchy low palm thump
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(75 * pitch, now + 0.085);
    oscGain.gain.setValueAtTime(0.28, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(oscGain);
    oscGain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.095);
  }

  /** VR Chaos: Classic hollow cartoon coconut/wood BONK! */
  playBonk(comboBoost = 1): void {
    this.haptic(20);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pitch = comboBoost * (0.94 + Math.random() * 0.12);

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(490 * pitch, now);
    osc.frequency.exponentialRampToValueAtTime(175 * pitch, now + 0.055);
    osc.frequency.exponentialRampToValueAtTime(320 * pitch, now + 0.13);

    gain.gain.setValueAtTime(0.32, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** VR Chaos: Squeaky rubber duck honk! */
  playDuckSqueak(): void {
    this.haptic(15);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(980, now);
    osc.frequency.exponentialRampToValueAtTime(1450, now + 0.06);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.15);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1300, now);
    filter.Q.setValueAtTime(4.5, now);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /** VR Chaos: Comic throw whoosh */
  playYeet(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.12);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** Rooftop Skydive / Defenestration: Classic cartoon Doppler falling whistle + optional distant car alarm! */
  playCartoonFallWhistle(withCarAlarm = false): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    // Classic descending Looney-Tunes falling slide whistle
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1180, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.35);
    osc.frequency.exponentialRampToValueAtTime(185, now + 1.55);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.08);
    gain.gain.setValueAtTime(0.11, now + 1.15);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.62);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 1.65);

    if (withCarAlarm) {
      // Distant thud + hilarious Kowloon taxi car alarm double-honk!
      const thudAt = now + 1.62;
      const thud = ctx.createOscillator();
      const tGain = ctx.createGain();
      thud.type = 'triangle';
      thud.frequency.setValueAtTime(110, thudAt);
      thud.frequency.exponentialRampToValueAtTime(38, thudAt + 0.18);
      tGain.gain.setValueAtTime(0.24, thudAt);
      tGain.gain.exponentialRampToValueAtTime(0.001, thudAt + 0.22);
      thud.connect(tGain);
      tGain.connect(out);
      thud.start(thudAt);
      thud.stop(thudAt + 0.24);

      for (let b = 0; b < 3; b += 1) {
        const beepAt = thudAt + 0.22 + b * 0.28;
        const horn1 = ctx.createOscillator();
        const horn2 = ctx.createOscillator();
        const hGain = ctx.createGain();
        horn1.type = 'sawtooth';
        horn2.type = 'sawtooth';
        horn1.frequency.setValueAtTime(440, beepAt);
        horn2.frequency.setValueAtTime(554, beepAt);
        hGain.gain.setValueAtTime(0.001, beepAt);
        hGain.gain.linearRampToValueAtTime(0.045, beepAt + 0.015);
        hGain.gain.setValueAtTime(0.042, beepAt + 0.13);
        hGain.gain.exponentialRampToValueAtTime(0.001, beepAt + 0.17);
        horn1.connect(hGain);
        horn2.connect(hGain);
        hGain.connect(out);
        horn1.start(beepAt);
        horn2.start(beepAt);
        horn1.stop(beepAt + 0.18);
        horn2.stop(beepAt + 0.18);
      }
    }
  }

  /** VR Chaos: Shattering panoramic penthouse glass window + tinkling shards + falling whistle! */
  playWindowShatterYeet(): void {
    this.haptic([40, 20, 55, 25, 30]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.getOutputNode(ctx);

    // 1. Heavy glass-smash impact crash (high-pass + bandpass noise burst)
    const bufferSize = Math.floor(ctx.sampleRate * 0.42);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const t = i / bufferSize;
      const env = Math.pow(1 - t, 1.55);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2100, now);

    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.55, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(out);
    noise.start(now);

    // 2. Low punchy body-through-glass thump
    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(160, now);
    thump.frequency.exponentialRampToValueAtTime(42, now + 0.18);
    thumpGain.gain.setValueAtTime(0.38, now);
    thumpGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    thump.connect(thumpGain);
    thumpGain.connect(out);
    thump.start(now);
    thump.stop(now + 0.22);

    // 3. Staggered crystalline glass shard tinkles (10 sparkling high chimes)
    const shardFreqs = [2480, 3120, 3760, 4280, 5100, 2890, 4620, 5840, 3410, 6120];
    for (let i = 0; i < shardFreqs.length; i += 1) {
      const startAt = now + 0.015 + i * 0.032 + Math.random() * 0.025;
      const osc = ctx.createOscillator();
      const sGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(shardFreqs[i]! * (0.94 + Math.random() * 0.12), startAt);
      sGain.gain.setValueAtTime(0.075, startAt);
      sGain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.14 + Math.random() * 0.1);
      osc.connect(sGain);
      sGain.connect(out);
      osc.start(startAt);
      osc.stop(startAt + 0.26);
    }

    // 4. Cartoon Doppler falling whistle + distant Kowloon taxi car alarm!
    window.setTimeout(() => {
      this.playCartoonFallWhistle(true);
    }, 240);
  }

  /** VR Chaos: Wet cartoon tomato/cream-pie SPLAT! */
  playSplat(): void {
    this.haptic([18, 12, 22]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const bufferSize = Math.floor(ctx.sampleRate * 0.16);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const t = i / bufferSize;
      const env = Math.pow(1 - t, 1.8) * (0.65 + 0.35 * Math.sin(t * 70));
      data[i] = (Math.random() * 2 - 1) * env;
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1250, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.15);
    filter.Q.setValueAtTime(1.8, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    noise.start(now);

    const squelch = ctx.createOscillator();
    const sGain = ctx.createGain();
    squelch.type = 'sawtooth';
    squelch.frequency.setValueAtTime(220, now);
    squelch.frequency.exponentialRampToValueAtTime(62, now + 0.13);
    sGain.gain.setValueAtTime(0.16, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    squelch.connect(sGain);
    sGain.connect(this.getOutputNode(ctx));
    squelch.start(now);
    squelch.stop(now + 0.15);
  }

  /** VR Chaos: Asian Mom Flying Slipper (拖鞋) boomerang WHACK! */
  playSlipperWhack(): void {
    this.haptic([30, 15, 25]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Crisp rubber sandal slap crack
    const bufferSize = Math.floor(ctx.sampleRate * 0.09);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i += 1) {
      const env = Math.pow(1 - i / bufferSize, 2.8);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.setValueAtTime(2200, now);
    hp.Q.setValueAtTime(1.4, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.62, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    noise.start(now);

    // Rubber recoil twang
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(420, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.12);
    oGain.gain.setValueAtTime(0.32, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(oGain);
    oGain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.14);
  }

  /** VR Chaos: Heavy cartoon table slam + tile rattle */
  playTableSlam(): void {
    this.haptic([35, 25, 20]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.22);
    gain.gain.setValueAtTime(0.45, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.25);

    window.setTimeout(() => this.playSelect(), 45);
    window.setTimeout(() => this.playSelect(), 95);
    window.setTimeout(() => this.playSelect(), 150);
  }

  /** VR Chaos: CHI Boxing Glove UPPERCUT CRUNCH! */
  playBoxingPunch(): void {
    this.haptic([35, 16, 40]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Heavy leather punch bass boom
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    gain.gain.setValueAtTime(0.55, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.19);

    // Comic crunch noise burst
    const bufSize = Math.floor(ctx.sampleRate * 0.12);
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i += 1) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 2.2);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1200, now);
    bp.Q.setValueAtTime(1.2, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.45, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(this.getOutputNode(ctx));
    noise.start(now);

    // Comic KO bell ping
    const bell = ctx.createOscillator();
    const bGain = ctx.createGain();
    bell.type = 'triangle';
    bell.frequency.setValueAtTime(1180, now + 0.03);
    bGain.gain.setValueAtTime(0.14, now + 0.03);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    bell.connect(bGain);
    bGain.connect(this.getOutputNode(ctx));
    bell.start(now + 0.03);
    bell.stop(now + 0.3);
  }

  /** VR Chaos: PENG Sky-Launch cartoon rising slide-whistle + crash landing thud! */
  playSkyLaunch(mega = false): void {
    this.haptic(mega ? [40, 20, 40, 20, 50] : [30, 15, 35]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // Launching pop!
    const pop = ctx.createOscillator();
    const pGain = ctx.createGain();
    pop.type = 'sine';
    pop.frequency.setValueAtTime(mega ? 120 : 160, now);
    pop.frequency.exponentialRampToValueAtTime(48, now + 0.15);
    pGain.gain.setValueAtTime(mega ? 0.5 : 0.38, now);
    pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    pop.connect(pGain);
    pGain.connect(this.getOutputNode(ctx));
    pop.start(now);
    pop.stop(now + 0.17);

    // Classic rising cartoon slide-whistle into orbit!
    const whistle = ctx.createOscillator();
    const wGain = ctx.createGain();
    whistle.type = 'sine';
    whistle.frequency.setValueAtTime(290, now + 0.03);
    whistle.frequency.exponentialRampToValueAtTime(mega ? 2450 : 1980, now + 0.52);
    whistle.frequency.exponentialRampToValueAtTime(340, now + 1.15);
    wGain.gain.setValueAtTime(0.001, now + 0.03);
    wGain.gain.linearRampToValueAtTime(0.22, now + 0.08);
    wGain.gain.setValueAtTime(0.18, now + 0.95);
    wGain.gain.exponentialRampToValueAtTime(0.001, now + 1.18);
    whistle.connect(wGain);
    wGain.connect(this.getOutputNode(ctx));
    whistle.start(now + 0.03);
    whistle.stop(now + 1.2);

    // Crash landing THUD synced tightly with both normal (1.18s) and mega (1.48s) launch arcs!
    const landAt = now + (mega ? 1.48 : 1.18);
    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(140, landAt);
    thud.frequency.exponentialRampToValueAtTime(36, landAt + 0.22);
    tGain.gain.setValueAtTime(0.45, landAt);
    tGain.gain.exponentialRampToValueAtTime(0.001, landAt + 0.24);
    thud.connect(tGain);
    tGain.connect(this.getOutputNode(ctx));
    thud.start(landAt);
    thud.stop(landAt + 0.26);
  }

  /** VR Chaos: Hot Coffee Sizzle & Splash! */
  playCoffeeSizzle(): void {
    this.playSplat();
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime + 0.04;
    const bufSize = Math.floor(ctx.sampleRate * 0.28);
    const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < bufSize; i += 1) {
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 1.3);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(3600, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    noise.connect(hp);
    hp.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    noise.start(now);
  }

  /** VR Chaos: Bubbly Boba Tapioca Splash! */
  playBobaSplash(): void {
    this.haptic([12, 16, 12]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const pops = [0, 0.045, 0.095, 0.145];
    pops.forEach((delay, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      const base = 360 + idx * 120;
      osc.frequency.setValueAtTime(base, now + delay);
      osc.frequency.exponentialRampToValueAtTime(base * 2.1, now + delay + 0.05);
      gain.gain.setValueAtTime(0.18, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.06);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now + delay);
      osc.stop(now + delay + 0.065);
    });
  }

  /** VR Chaos: Plunger suction SCHLUCK-POP on forehead! */
  playPlungerSchluck(): void {
    this.haptic([20, 20, 15]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(520, now + 0.09);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.16);
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /** VR Chaos: Iconic screaming rubber chicken BAAAWWK! */
  playRubberChicken(): void {
    this.haptic([18, 22, 18]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const bp = ctx.createBiquadFilter();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.linearRampToValueAtTime(920, now + 0.07);
    osc.frequency.exponentialRampToValueAtTime(280, now + 0.42);
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1150, now);
    bp.Q.setValueAtTime(3.2, now);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    osc.connect(bp);
    bp.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.46);
  }

  /** VR Chaos: Cash Cannon flutter + Ka-Ching! */
  playCashCannon(): void {
    this.haptic([15, 25, 20]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [1318.5, 1975.5].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.07;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.22, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.34);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.36);
    });
  }

  /** VR Chaos: Hold-to-FLIP THE TABLE crash + cascading tile clatter! */
  playTableFlipCrash(): void {
    this.haptic([50, 25, 45, 25, 35]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(115, now);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.36);
    bGain.gain.setValueAtTime(0.45, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    boom.connect(bGain);
    bGain.connect(this.getOutputNode(ctx));
    boom.start(now);
    boom.stop(now + 0.4);

    // Cascading Mahjong tiles raining back onto the felt (preserving haptic pattern!)
    [70, 120, 175, 240, 310, 390, 480].forEach((ms) => {
      window.setTimeout(() => this.playDiscard(true), ms);
    });
  }

  /** Clickable 3D Ivory Dice tumble clatter */
  playDiceRoll(): void {
    this.haptic([10, 22, 10]);
    [0, 55, 115, 190, 275].forEach((ms) => {
      window.setTimeout(() => this.playSelect(), ms);
    });
  }

  /** Firecracker string rapid pops! */
  playFirecracker(): void {
    this.haptic([25, 15, 25, 15, 25]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    for (let p = 0; p < 9; p += 1) {
      const t = now + p * 0.055 + Math.random() * 0.02;
      const bufSize = Math.floor(ctx.sampleRate * 0.032);
      const buf = ctx.createBuffer(1, bufSize, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < bufSize; i += 1) {
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / bufSize, 3.0);
      }
      const noise = ctx.createBufferSource();
      noise.buffer = buf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1800 + Math.random() * 1400, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.42, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.032);
      noise.connect(bp);
      bp.connect(g);
      g.connect(out);
      noise.start(t);
    }
  }

  /** Dramatic VHS tape rewind zwooop SFX for 1× Zero-G Table Flip reset! */
  playVhsRewind(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(260, now);
    osc.frequency.exponentialRampToValueAtTime(1950, now + 0.45);
    osc.frequency.exponentialRampToValueAtTime(380, now + 0.65);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1100, now);
    bp.Q.setValueAtTime(2.0, now);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    osc.connect(bp);
    bp.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.7);
  }

  /** Wall light switch crisp mechanical snap + power hum */
  playLightSwitch(): void {
    this.haptic(14);
    this.playSelect();
  }

  /** Lucky Cat golden bell chime */
  playLuckyCatBell(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    [1567.98, 2093].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.08);
      g.gain.setValueAtTime(0.16, now + idx * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.35);
      osc.connect(g);
      g.connect(out);
      osc.start(now + idx * 0.08);
      osc.stop(now + idx * 0.08 + 0.38);
    });
  }

  /** VR Chaos: Mid-Air SWAT BACK Parry CRACK! */
  playParryCrack(): void {
    this.haptic([30, 15, 30]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    [880, 1320, 1760].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      const t = now + idx * 0.03;
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.24, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** VR Chaos: Brief comical wee-woo police siren for ×10 combos! */
  playPoliceSiren(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, now);
    osc.frequency.setValueAtTime(640, now);
    osc.frequency.linearRampToValueAtTime(980, now + 0.22);
    osc.frequency.linearRampToValueAtTime(640, now + 0.44);
    osc.frequency.linearRampToValueAtTime(980, now + 0.66);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.getOutputNode(ctx));
    osc.start(now);
    osc.stop(now + 0.77);
  }

  /** VR Chaos: 1-Tap Meme Soundboard Stingers! */
  playStinger(id: 'airhorn' | 'trombone' | 'crickets' | 'gong'): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    if (id === 'airhorn') {
      const bursts: [number, number][] = [
        [0, 0.12],
        [0.16, 0.12],
        [0.32, 0.45],
      ];
      for (const [start, dur] of bursts) {
        [440, 554.37, 659.25].forEach((freq) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sawtooth';
          osc.frequency.setValueAtTime(freq, now + start);
          gain.gain.setValueAtTime(0.11, now + start);
          gain.gain.exponentialRampToValueAtTime(0.001, now + start + dur);
          osc.connect(gain);
          gain.connect(this.getOutputNode(ctx));
          osc.start(now + start);
          osc.stop(now + start + dur + 0.02);
        });
      }
      return;
    }

    if (id === 'trombone') {
      const notes: [number, number, number][] = [
        [311.13, 0, 0.24],
        [293.66, 0.26, 0.24],
        [277.18, 0.52, 0.24],
        [261.63, 0.78, 0.6],
      ];
      notes.forEach(([freq, offset, dur], idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        const lp = ctx.createBiquadFilter();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + offset);
        if (idx === 3) {
          osc.frequency.linearRampToValueAtTime(freq * 0.91, now + offset + dur);
        }
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(950, now + offset);
        gain.gain.setValueAtTime(0.18, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
        osc.connect(lp);
        lp.connect(gain);
        gain.connect(this.getOutputNode(ctx));
        osc.start(now + offset);
        osc.stop(now + offset + dur + 0.03);
      });
      return;
    }

    if (id === 'crickets') {
      [0, 0.24, 0.52].forEach((chirpAt) => {
        for (let p = 0; p < 3; p += 1) {
          const t = now + chirpAt + p * 0.045;
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(4200, t);
          gain.gain.setValueAtTime(0.09, t);
          gain.gain.exponentialRampToValueAtTime(0.001, t + 0.035);
          osc.connect(gain);
          gain.connect(this.getOutputNode(ctx));
          osc.start(t);
          osc.stop(t + 0.04);
        }
      });
      return;
    }

    // Resonant Chinese Parlor Gong!
    [130.8, 196, 277.2, 392].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 ? 'sine' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, now + 1.25);
      gain.gain.setValueAtTime(idx === 0 ? 0.28 : 0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.3);
      osc.connect(gain);
      gain.connect(this.getOutputNode(ctx));
      osc.start(now);
      osc.stop(now + 1.35);
    });
  }

  /** Viral Cantonese/Singlish/Gen-Z Soundboard (F1-F6 & 1-tap Wheel!) */
  playViralSoundboard(
    id: 'huat' | 'allin' | 'scammer' | 'vine_boom' | 'airhorn' | 'emotional_damage',
  ): void {
    this.haptic([24, 14, 30]);
    const speak = (phrase: string, pitch = 1.08, rate = 1.16) => {
      if (!soundCore.enabled || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      try {
        const u = new SpeechSynthesisUtterance(phrase);
        u.pitch = pitch;
        u.rate = rate;
        u.volume = 0.85;
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      } catch {
        // ignore unsupported speech synthesis
      }
    };

    if (id === 'airhorn') {
      this.playStinger('airhorn');
      return;
    }

    if (id === 'vine_boom') {
      const ctx = this.getContext();
      if (!ctx) return;
      const out = this.getOutputNode(ctx);
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(112, now);
      osc.frequency.exponentialRampToValueAtTime(34, now + 0.58);
      gain.gain.setValueAtTime(0.75, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.75);
      return;
    }

    if (id === 'huat') {
      this.playStinger('gong');
      speak('Huat ah!', 1.2, 1.18);
      return;
    }

    if (id === 'allin') {
      this.playChipShove(0);
      speak('All in lah!', 1.12, 1.22);
      return;
    }

    if (id === 'scammer') {
      this.playStinger('trombone');
      speak('Scammer! Rigged deck!', 1.05, 1.18);
      return;
    }

    // emotional_damage
    this.playViralSoundboard('vine_boom');
    speak('Emotional damage!', 0.92, 1.05);
  }

  /** VR Chaos 4.0: Chunky Cartoon Parlor Revolver BANG! (arcade pop-gun blast + brass ricochet!) */
  playCartoonGunshot(): void {
    this.haptic([45, 22, 30]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    // 1. Sharp wide-band cannon crack
    const crackLen = Math.floor(ctx.sampleRate * 0.24);
    const crackBuf = ctx.createBuffer(1, crackLen, ctx.sampleRate);
    const data = crackBuf.getChannelData(0);
    for (let i = 0; i < crackLen; i += 1) {
      const t = i / crackLen;
      const env = Math.pow(1 - t, 2.2);
      data[i] = (Math.random() * 2 - 1) * env;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = crackBuf;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(360, now + 0.22);
    bp.Q.setValueAtTime(0.9, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.72, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(out);
    noise.start(now);

    // 2. Heavy punchy arcade bass kick
    const kick = ctx.createOscillator();
    const kGain = ctx.createGain();
    kick.type = 'sine';
    kick.frequency.setValueAtTime(210, now);
    kick.frequency.exponentialRampToValueAtTime(42, now + 0.16);
    kGain.gain.setValueAtTime(0.62, now);
    kGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    kick.connect(kGain);
    kGain.connect(out);
    kick.start(now);
    kick.stop(now + 0.19);

    // 3. Cartoon Western ricochet "pew-zing!" tail
    const zing = ctx.createOscillator();
    const zGain = ctx.createGain();
    zing.type = 'triangle';
    zing.frequency.setValueAtTime(1950, now + 0.04);
    zing.frequency.exponentialRampToValueAtTime(520, now + 0.22);
    zGain.gain.setValueAtTime(0.11, now + 0.04);
    zGain.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    zing.connect(zGain);
    zGain.connect(out);
    zing.start(now + 0.04);
    zing.stop(now + 0.24);
  }

  /** VR Chaos 4.0: Angry Megaphone Vulgarity Rant with unmistakable 1000Hz TV Censor-Bleeps! */
  playCensorScold(): void {
    this.haptic([18, 26, 40, 20, 35]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    // Angry nasal megaphone gibberish bursts between bleeps
    const babbleOffsets = [0, 0.08, 0.44, 0.52, 0.86];
    babbleOffsets.forEach((off, idx) => {
      const osc = ctx.createOscillator();
      const bp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      const base = 230 + (idx % 3) * 65 + Math.random() * 45;
      osc.frequency.setValueAtTime(base, now + off);
      osc.frequency.linearRampToValueAtTime(base * (idx % 2 === 0 ? 1.28 : 0.82), now + off + 0.068);
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, now + off);
      bp.Q.setValueAtTime(3.2, now + off);
      gain.gain.setValueAtTime(0.16, now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + 0.072);
      osc.connect(bp);
      bp.connect(gain);
      gain.connect(out);
      osc.start(now + off);
      osc.stop(now + off + 0.075);
    });

    // Two unmistakable pure 1000Hz TV censor-bleeps!
    const bleeps: [number, number][] = [
      [0.16, 0.24],
      [0.61, 0.22],
    ];
    for (const [start, dur] of bleeps) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1000, now + start);
      gain.gain.setValueAtTime(0.001, now + start);
      gain.gain.linearRampToValueAtTime(0.24, now + start + 0.008);
      gain.gain.setValueAtTime(0.24, now + start + dur - 0.012);
      gain.gain.linearRampToValueAtTime(0.0008, now + start + dur);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.01);
    }
  }

  /** VR Chaos 4.0: Crisp Sugar-Glass Beer Bottle SHATTER + tinkling shard cascade! */
  playBottleSmash(): void {
    this.haptic([28, 12, 18, 10, 14]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    // Initial high-pass glass crunch
    const len = Math.floor(ctx.sampleRate * 0.14);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.3);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.42, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    noise.connect(hp);
    hp.connect(nGain);
    nGain.connect(out);
    noise.start(now);

    // 8 shimmering glass shard tinkles
    for (let i = 0; i < 8; i += 1) {
      const t = now + 0.02 + i * 0.032 + Math.random() * 0.018;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(2600 + Math.random() * 3600, t);
      gain.gain.setValueAtTime(0.095 * (1 - i / 10), t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.11);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.12);
    }
  }

  /** VR Chaos 4.0: Folding Chair Metallic CLANG + clatter! */
  playChairCrash(): void {
    this.haptic([35, 18, 25]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    // Metallic WWE folding-chair ring
    [320, 488, 742, 1180].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx % 2 === 0 ? 'square' : 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.88, now + 0.28);
      gain.gain.setValueAtTime(idx === 0 ? 0.18 : 0.09, now);
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.3);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.32);
    });

    // Heavy thud
    const thud = ctx.createOscillator();
    const tGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(140, now);
    thud.frequency.exponentialRampToValueAtTime(38, now + 0.18);
    tGain.gain.setValueAtTime(0.42, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    thud.connect(tGain);
    tGain.connect(out);
    thud.start(now);
    thud.stop(now + 0.21);
  }

  /** VR Chaos 4.0: Subtle freeroam footstep tap on parlor tile floor */
  playFootstep(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    const pitch = 115 + Math.random() * 38;
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.045);
    gain.gain.setValueAtTime(0.065, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.05);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  /** Mario Kart Item Box: ascending pentatonic roulette tick! */
  playItemRouletteTick(step: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const freq = notes[step % notes.length]!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** Mario Kart Item Box: crisp lock-in arpeggio when an item lands! */
  playItemRouletteLand(rarity: 'common' | 'rare' | 'jackpot'): void {
    this.haptic(rarity === 'jackpot' ? [35, 20, 45] : 25);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const chord =
      rarity === 'jackpot'
        ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
        : rarity === 'rare'
          ? [523.25, 659.25, 783.99, 1046.5]
          : [440, 554.37, 659.25];
    chord.forEach((freq, i) => {
      const t = now + i * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = rarity === 'jackpot' ? 'sawtooth' : 'triangle';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2800, t);
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(rarity === 'jackpot' ? 0.14 : 0.18, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.3);
    });
  }

  /** Mario Kart Spiny Blue Shell: diving Doppler siren + cyan boom! */
  playBlueShellStrike(): void {
    this.haptic([45, 25, 70]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    const siren = ctx.createOscillator();
    const sGain = ctx.createGain();
    siren.type = 'sawtooth';
    siren.frequency.setValueAtTime(920, now);
    siren.frequency.exponentialRampToValueAtTime(240, now + 0.42);
    sGain.gain.setValueAtTime(0.16, now);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    siren.connect(sGain);
    sGain.connect(out);
    siren.start(now);
    siren.stop(now + 0.46);

    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(160, now + 0.32);
    boom.frequency.exponentialRampToValueAtTime(36, now + 0.68);
    bGain.gain.setValueAtTime(0.42, now + 0.32);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
    boom.connect(bGain);
    bGain.connect(out);
    boom.start(now + 0.32);
    boom.stop(now + 0.72);
  }

  /** Mario Kart Lightning Shrink: thunderbolt crack + descending chibi-shrink whistle! */
  playLightningShrink(): void {
    this.haptic([55, 20, 35]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;

    const crack = ctx.createOscillator();
    const cGain = ctx.createGain();
    crack.type = 'sawtooth';
    crack.frequency.setValueAtTime(1850, now);
    crack.frequency.exponentialRampToValueAtTime(120, now + 0.22);
    cGain.gain.setValueAtTime(0.24, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    crack.connect(cGain);
    cGain.connect(out);
    crack.start(now);
    crack.stop(now + 0.26);

    // Classic shrinking pitch slide
    const shrink = ctx.createOscillator();
    const sGain = ctx.createGain();
    shrink.type = 'triangle';
    shrink.frequency.setValueAtTime(1200, now + 0.14);
    shrink.frequency.exponentialRampToValueAtTime(420, now + 0.36);
    shrink.frequency.exponentialRampToValueAtTime(1680, now + 0.56);
    sGain.gain.setValueAtTime(0.18, now + 0.14);
    sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
    shrink.connect(sGain);
    sGain.connect(out);
    shrink.start(now + 0.14);
    shrink.stop(now + 0.6);
  }

  /** Mario Kart Rainbow Star Shield: sparkling chiptune invincibility jingle! */
  playStarPower(): void {
    this.haptic([20, 20, 20]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const riff = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
    riff.forEach((f, idx) => {
      const t = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.085);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.09);
    });
  }

  /** Buckshot / Liar's Bar Parlor Roulette: metallic revolver cylinder spin! */
  playCylinderSpin(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    for (let i = 0; i < 6; i += 1) {
      const t = now + i * (0.042 + i * 0.009);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(1350 + i * 60, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.025);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.03);
    }
  }

  /** Buckshot / Liar's Bar: tense dry hammer *CLICK!* + survival chime */
  playDryClick(): void {
    this.haptic(18);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const click = ctx.createOscillator();
    const cGain = ctx.createGain();
    click.type = 'square';
    click.frequency.setValueAtTime(2100, now);
    click.frequency.exponentialRampToValueAtTime(420, now + 0.035);
    cGain.gain.setValueAtTime(0.24, now);
    cGain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    click.connect(cGain);
    cGain.connect(out);
    click.start(now);
    click.stop(now + 0.05);

    const ding = ctx.createOscillator();
    const dGain = ctx.createGain();
    ding.type = 'triangle';
    ding.frequency.setValueAtTime(784, now + 0.09);
    dGain.gain.setValueAtTime(0.14, now + 0.09);
    dGain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    ding.connect(dGain);
    dGain.connect(out);
    ding.start(now + 0.09);
    ding.stop(now + 0.3);
  }

  /** Fall Guys Hot Potato Bomb: ticking fuse beep that pitches up with urgency (0..1)! */
  playBombTick(urgency: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(700 + Math.min(1, Math.max(0, urgency)) * 750, now);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  /** Fall Guys Hot Potato Bomb: chunky cartoon KABOOM!! */
  playBombExplosion(): void {
    this.haptic([70, 30, 90]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const boom = ctx.createOscillator();
    const bGain = ctx.createGain();
    boom.type = 'sawtooth';
    boom.frequency.setValueAtTime(145, now);
    boom.frequency.exponentialRampToValueAtTime(28, now + 0.55);
    bGain.gain.setValueAtTime(0.42, now);
    bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);
    boom.connect(bGain);
    bGain.connect(out);
    boom.start(now);
    boom.stop(now + 0.62);
  }

  /** Mario Kart Final Lap: iconic 4-note rising brassy fanfare when <= 16 tiles left! */
  playFinalLapFanfare(): void {
    this.haptic([25, 25, 45]);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const seq: [number, number, number][] = [
      [587.33, 0, 0.11],
      [659.25, 0.11, 0.11],
      [739.99, 0.22, 0.11],
      [880.0, 0.34, 0.38],
    ];
    for (const [freq, off, dur] of seq) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const lp = ctx.createBiquadFilter();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now + off);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, now + off);
      gain.gain.setValueAtTime(0.14, now + off);
      gain.gain.exponentialRampToValueAtTime(0.001, now + off + dur);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(out);
      osc.start(now + off);
      osc.stop(now + off + dur + 0.03);
    }
  }

  /** Balatro-style semitone pitch escalation for each Fan/Yaku score row reveal! */
  playScoreTick(step: number): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const freq = 420 * Math.pow(1.05946, Math.min(step, 14));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  /** Balatro-style jackpot finish chord when total hand points land! */
  playScoreJackpot(isBigHand: boolean): void {
    this.haptic(isBigHand ? [45, 25, 55] : 25);
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const chord = isBigHand
      ? [261.63, 392.0, 523.25, 659.25, 783.99, 1174.66]
      : [392.0, 523.25, 659.25, 783.99];
    chord.forEach((f, idx) => {
      const t = now + idx * 0.025;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = idx === 0 && isBigHand ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(isBigHand ? 0.14 : 0.12, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + (isBigHand ? 0.62 : 0.36));
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.65);
    });
  }

  /** Mario Kart / Fall Guys rank climb / crown takeover chime! */
  playRankChange(dir: 'up' | 'down', newRank: 1 | 2 | 3 | 4): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const notes =
      dir === 'up' && newRank === 1
        ? [523.25, 659.25, 783.99, 1046.5]
        : dir === 'up'
          ? [440, 587.33, 783.99]
          : [440, 349.23, 293.66];
    notes.forEach((f, idx) => {
      const t = now + idx * 0.055;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  /** Fall Guys snappy round-start deal gong! */
  playRoundStartGong(): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    [329.63, 493.88, 659.25].forEach((f, i) => {
      const t = now + i * 0.05;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.13, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
      osc.connect(gain);
      gain.connect(out);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  /** Urgent claim countdown woodblock tick (final 3 seconds) */
  playCountdownTick(urgent: boolean): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const out = this.getOutputNode(ctx);
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(urgent ? 1180 : 880, now);
    gain.gain.setValueAtTime(urgent ? 0.16 : 0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  // ============================================================================
  // Casino Poker Procedural Web Audio Synths (Linen Cards & Clay-Composite Chips)
  // ============================================================================

  /** Internal helper: single clay-composite casino chip ceramic clink + woody knock */
  private scheduleClayChipHit(
    ctx: AudioContext,
    out: AudioNode,
    startTime: number,
    power = 1,
    pitchScale = 1,
  ): void {
    const jitter = (0.95 + Math.random() * 0.10) * pitchScale;

    // 1. Dual inharmonic clay-ceramic modal partials (3.2kHz–5.4kHz)
    const modeFreqs: [number, number, number][] = [
      [(3320 + Math.random() * 680) * jitter, 0.088 * power, 0.032],
      [(4520 + Math.random() * 880) * jitter, 0.062 * power, 0.024],
    ];
    for (const [freq, amp, dur] of modeFreqs) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startTime);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.96, startTime + dur);
      gain.gain.setValueAtTime(0.0008, startTime);
      gain.gain.linearRampToValueAtTime(amp, startTime + 0.0015);
      gain.gain.exponentialRampToValueAtTime(0.0006, startTime + dur);
      osc.connect(gain);
      gain.connect(out);
      osc.start(startTime);
      osc.stop(startTime + dur + 0.004);
    }

    // 2. Crisp ceramic rim-contact transient (reuses shared noise buffer)
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(4250 * jitter, startTime);
    bp.Q.setValueAtTime(8.5, startTime);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.22 * power, startTime);
    nGain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.015);
    noise.connect(bp);
    bp.connect(nGain);
    nGain.connect(out);
    const noiseOffset = (Math.random() * 0.14);
    noise.start(startTime, noiseOffset, 0.018);

    // 3. Dense clay-composite woody body thump
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(410 * jitter, startTime);
    thump.frequency.exponentialRampToValueAtTime(160 * jitter, startTime + 0.022);
    tGain.gain.setValueAtTime(0.082 * power, startTime);
    tGain.gain.exponentialRampToValueAtTime(0.0008, startTime + 0.025);
    thump.connect(tGain);
    tGain.connect(out);
    thump.start(startTime);
    thump.stop(startTime + 0.028);
  }

  /** Crisp linen card flick + soft baize slide (~70ms) */
  playCardDeal(pan = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, pan, true);
    const jitter = 0.94 + Math.random() * 0.12;

    // Bandpassed noise burst sweeping 2.4kHz -> 4.2kHz for linen card glide
    const slide = ctx.createBufferSource();
    slide.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2400 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(4200 * jitter, now + 0.064);
    bp.Q.setValueAtTime(1.85, now);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.001, now);
    sGain.gain.linearRampToValueAtTime(0.18, now + 0.008);
    sGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.070);
    slide.connect(bp);
    bp.connect(sGain);
    sGain.connect(out);
    slide.start(now, Math.random() * 0.12, 0.074);

    // Short dry linen snap transient at release
    const snap = ctx.createBufferSource();
    snap.buffer = this.getNoiseBuffer(ctx);
    const snapBp = ctx.createBiquadFilter();
    snapBp.type = 'bandpass';
    snapBp.frequency.setValueAtTime(3950 * jitter, now);
    snapBp.Q.setValueAtTime(4.2, now);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.14, now);
    snapGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.015);
    snap.connect(snapBp);
    snapBp.connect(snapGain);
    snapGain.connect(out);
    snap.start(now, 0.05 + Math.random() * 0.1, 0.018);

    // Subtle card-stock body tick
    const tick = ctx.createOscillator();
    const tickGain = ctx.createGain();
    tick.type = 'triangle';
    tick.frequency.setValueAtTime(920 * jitter, now);
    tick.frequency.exponentialRampToValueAtTime(360 * jitter, now + 0.018);
    tickGain.gain.setValueAtTime(0.032, now);
    tickGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.020);
    tick.connect(tickGain);
    tickGain.connect(out);
    tick.start(now);
    tick.stop(now + 0.022);
  }

  /** Brisk paper whip-snap for Flop/Turn/River & Showdown reveal (~95ms) */
  playCardFlip(pan = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, pan, true);
    const jitter = 0.94 + Math.random() * 0.12;

    // 1. Air-curl paper whoosh
    const whip = ctx.createBufferSource();
    whip.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1350 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(3650 * jitter, now + 0.034);
    bp.frequency.exponentialRampToValueAtTime(2100 * jitter, now + 0.092);
    bp.Q.setValueAtTime(2.1, now);
    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.001, now);
    wGain.gain.linearRampToValueAtTime(0.21, now + 0.022);
    wGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.095);
    whip.connect(bp);
    bp.connect(wGain);
    wGain.connect(out);
    whip.start(now, Math.random() * 0.10, 0.098);

    // 2. Crisp midpoint paper snap-crack as card turns face-up
    const snapT = now + 0.026;
    const snap = ctx.createBufferSource();
    snap.buffer = this.getNoiseBuffer(ctx);
    const sBp = ctx.createBiquadFilter();
    sBp.type = 'bandpass';
    sBp.frequency.setValueAtTime(4600 * jitter, snapT);
    sBp.Q.setValueAtTime(4.8, snapT);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.24, snapT);
    sGain.gain.exponentialRampToValueAtTime(0.0008, snapT + 0.022);
    snap.connect(sBp);
    sBp.connect(sGain);
    sGain.connect(out);
    snap.start(snapT, 0.04 + Math.random() * 0.1, 0.025);

    // 3. Soft card slap on baize
    const slap = ctx.createOscillator();
    const slapGain = ctx.createGain();
    slap.type = 'triangle';
    slap.frequency.setValueAtTime(640 * jitter, snapT);
    slap.frequency.exponentialRampToValueAtTime(190 * jitter, snapT + 0.028);
    slapGain.gain.setValueAtTime(0.055, snapT);
    slapGain.gain.exponentialRampToValueAtTime(0.0008, snapT + 0.032);
    slap.connect(slapGain);
    slapGain.connect(out);
    slap.start(snapT);
    slap.stop(snapT + 0.035);
  }

  /** Authentic clay-composite casino chip cascade (1–4 staggered ceramic pings) */
  playChipClink(count = 2, pan = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, pan, true);
    const chips = Math.max(1, Math.min(4, Math.round(count)));

    let offset = 0;
    for (let i = 0; i < chips; i += 1) {
      const power = 1.0 - i * 0.10;
      const pitchScale = 0.96 + i * 0.035;
      this.scheduleClayChipHit(ctx, out, now + offset, power, pitchScale);
      offset += 0.032 + Math.random() * 0.016;
    }
  }

  /** Dramatic All-In multi-chip stack slide + low mahogany rail thump + 5-chip scatter */
  playChipShove(pan = 0): void {
    this.haptic([16, 22, 14]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, pan, true);

    // 1. Heavy baize chip-stack push slide
    const slide = ctx.createBufferSource();
    slide.buffer = this.getNoiseBuffer(ctx);
    slide.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(860, now);
    bp.frequency.exponentialRampToValueAtTime(1980, now + 0.065);
    bp.frequency.exponentialRampToValueAtTime(1180, now + 0.19);
    bp.Q.setValueAtTime(1.6, now);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.001, now);
    sGain.gain.linearRampToValueAtTime(0.20, now + 0.036);
    sGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.195);
    slide.connect(bp);
    bp.connect(sGain);
    sGain.connect(out);
    slide.start(now);
    slide.stop(now + 0.205);

    // 2. Low mahogany rail/table thump giving physical stack weight
    const thumpT = now + 0.042;
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(158, thumpT);
    thump.frequency.exponentialRampToValueAtTime(52, thumpT + 0.11);
    tGain.gain.setValueAtTime(0.28, thumpT);
    tGain.gain.exponentialRampToValueAtTime(0.001, thumpT + 0.12);
    thump.connect(tGain);
    tGain.connect(out);
    thump.start(thumpT);
    thump.stop(thumpT + 0.13);

    // 3. 5-chip ceramic scatter cascade
    const scatterOffsets = [0.032, 0.070, 0.108, 0.154, 0.206];
    scatterOffsets.forEach((baseOff, idx) => {
      const t = now + baseOff + Math.random() * 0.012;
      const power = idx === 0 ? 1.05 : 0.96 - idx * 0.11;
      const pitchScale = 0.94 + idx * 0.032;
      this.scheduleClayChipHit(ctx, out, t, power, pitchScale);
    });
  }

  /** Classic casino double knuckle tap on felt/wood (tap-tap, 105ms apart, 165Hz–260Hz wood thud) */
  playCheckTap(pan = 0): void {
    if (Math.abs(pan) < 0.15) this.haptic([8, 90, 8]);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, pan, true);

    const taps: [number, number, number][] = [
      [0, 0.96, 1.0],
      [0.105, 1.06, 1.05],
    ];
    for (const [offset, power, pitch] of taps) {
      const t = now + offset;
      const jitter = (0.97 + Math.random() * 0.06) * pitch;

      // Primary warm mahogany resonance (250Hz -> 165Hz)
      const wood = ctx.createOscillator();
      const wGain = ctx.createGain();
      wood.type = 'sine';
      wood.frequency.setValueAtTime(252 * jitter, t);
      wood.frequency.exponentialRampToValueAtTime(165 * jitter, t + 0.052);
      wGain.gain.setValueAtTime(0.001, t);
      wGain.gain.linearRampToValueAtTime(0.26 * power, t + 0.003);
      wGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.060);
      wood.connect(wGain);
      wGain.connect(out);
      wood.start(t);
      wood.stop(t + 0.065);

      // Subtle low table body warmth
      const sub = ctx.createOscillator();
      const subGain = ctx.createGain();
      sub.type = 'triangle';
      sub.frequency.setValueAtTime(182 * jitter, t);
      sub.frequency.exponentialRampToValueAtTime(94 * jitter, t + 0.044);
      subGain.gain.setValueAtTime(0.10 * power, t);
      subGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.048);
      sub.connect(subGain);
      subGain.connect(out);
      sub.start(t);
      sub.stop(t + 0.052);

      // Felt-damped knuckle attack transient
      const knock = ctx.createBufferSource();
      knock.buffer = this.getNoiseBuffer(ctx);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(780 * jitter, t);
      bp.Q.setValueAtTime(2.4, t);
      const kGain = ctx.createGain();
      kGain.gain.setValueAtTime(0.14 * power, t);
      kGain.gain.exponentialRampToValueAtTime(0.0008, t + 0.018);
      knock.connect(bp);
      bp.connect(kGain);
      kGain.connect(out);
      knock.start(t, Math.random() * 0.14, 0.022);
    }
  }

  /** Soft downward muted paper whoosh into the muck (~85ms) */
  playCardFold(pan = 0): void {
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const out = this.routeSpatial(ctx, pan, true);
    const jitter = 0.94 + Math.random() * 0.12;

    // Downward muted paper air-whoosh
    const whoosh = ctx.createBufferSource();
    whoosh.buffer = this.getNoiseBuffer(ctx);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(2150 * jitter, now);
    bp.frequency.exponentialRampToValueAtTime(620 * jitter, now + 0.082);
    bp.Q.setValueAtTime(1.5, now);
    const wGain = ctx.createGain();
    wGain.gain.setValueAtTime(0.001, now);
    wGain.gain.linearRampToValueAtTime(0.14, now + 0.012);
    wGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
    whoosh.connect(bp);
    bp.connect(wGain);
    wGain.connect(out);
    whoosh.start(now, Math.random() * 0.12, 0.090);

    // Gentle damped felt brush settling into the muck
    const brush = ctx.createBufferSource();
    brush.buffer = this.getNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(820 * jitter, now);
    const bGain = ctx.createGain();
    bGain.gain.setValueAtTime(0.001, now + 0.010);
    bGain.gain.linearRampToValueAtTime(0.055, now + 0.024);
    bGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.085);
    brush.connect(lp);
    lp.connect(bGain);
    bGain.connect(out);
    brush.start(now + 0.010, 0.06 + Math.random() * 0.08, 0.080);
  }

  /** Celebratory cascading clay-chip rake sweep + subtle warm brass chime on Showdown pot win */
  playPotSweep(): void {
    this.haptic([16, 26, 16, 24, 28]);
    this.duckBgm(0.32, 850);
    const ctx = this.getContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const centerOut = this.routeSpatial(ctx, 0, true);

    // 1. Felt chip-rake sweep noise across the baize
    const rake = ctx.createBufferSource();
    rake.buffer = this.getNoiseBuffer(ctx);
    rake.loop = true;
    const rakeBp = ctx.createBiquadFilter();
    rakeBp.type = 'bandpass';
    rakeBp.frequency.setValueAtTime(1120, now);
    rakeBp.frequency.exponentialRampToValueAtTime(2650, now + 0.14);
    rakeBp.frequency.exponentialRampToValueAtTime(1400, now + 0.34);
    rakeBp.Q.setValueAtTime(1.7, now);
    const rGain = ctx.createGain();
    rGain.gain.setValueAtTime(0.001, now);
    rGain.gain.linearRampToValueAtTime(0.15, now + 0.065);
    rGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.35);
    rake.connect(rakeBp);
    rakeBp.connect(rGain);
    rGain.connect(centerOut);
    rake.start(now);
    rake.stop(now + 0.36);

    // 2. 7-chip stereo cascading rake sweep across the pot
    for (let i = 0; i < 7; i += 1) {
      const pan = -0.36 + (i / 6) * 0.72;
      const chipOut = this.routeSpatial(ctx, pan, true);
      const t = now + 0.020 + i * 0.044 + Math.random() * 0.010;
      const power = 0.78 + Math.sin((i / 6) * Math.PI) * 0.28;
      const pitchScale = 0.94 + i * 0.030;
      this.scheduleClayChipHit(ctx, chipOut, t, power, pitchScale);
    }

    // 3. Subtle warm parlor brass victory chime (C5-E5-G5-D6 major-9th shimmer)
    const chimeNotes = [523.25, 659.25, 783.99, 1174.66];
    chimeNotes.forEach((freq, idx) => {
      const t = now + 0.14 + idx * 0.065;
      const osc = ctx.createOscillator();
      const lp = ctx.createBiquadFilter();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2200, t);
      lp.frequency.exponentialRampToValueAtTime(980, t + 0.52);
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.linearRampToValueAtTime(idx === 3 ? 0.072 : 0.088, t + 0.016);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.56);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(centerOut);
      osc.start(t);
      osc.stop(t + 0.58);
    });
  }
}

export const soundEngine = new MahjongSoundEngine();
