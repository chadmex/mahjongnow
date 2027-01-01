import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AmbientPresetId,
  MusicSource,
  RoomMusicState,
  RoomWatchState,
  VoiceParticipant,
} from '@mahjongnow/engine';
import { AMBIENT_STATIONS } from '../lib/ambientRadio';
import type { VoicePeerState } from '../lib/useVoiceChat';

const TableWatchPanel = lazy(() =>
  import('./TableWatchPanel').then((m) => ({ default: m.TableWatchPanel })),
);
const TableMusicPanel = lazy(() =>
  import('./TableMusicPanel').then((m) => ({ default: m.TableMusicPanel })),
);
const TableVoicePanel = lazy(() =>
  import('./TableVoicePanel').then((m) => ({ default: m.TableVoicePanel })),
);
const AvatarVideoBubble = lazy(() =>
  import('./AvatarVideoBubble').then((m) => ({ default: m.AvatarVideoBubble })),
);

export interface PokerParlorMediaDockProps {
  playerName: string;
}

const LOCAL_GUEST_ID = 'poker-local-player';

function detectMusicSource(rawUrl: string): MusicSource {
  try {
    const parsed = new URL(rawUrl);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtu.be')) return 'youtube';
    if (host.includes('spotify.com')) {
      return parsed.pathname.includes('/jam/') ? 'spotify_jam' : 'spotify';
    }
    if (host.includes('soundcloud.com')) return 'soundcloud';
  } catch {
    // fallback below
  }
  return 'youtube';
}

function getLivePos(state: { isPlaying: boolean; positionSec: number; startedAt: number }): number {
  if (!state.isPlaying) return Math.max(0, state.positionSec);
  return Math.max(0, state.positionSec + (Date.now() - state.startedAt) / 1000);
}

/**
 * Brings the exact same Watch Together, Table Music (Mandopop / YouTube / Spotify /
 * SoundCloud / Ambient Radio / Tab DJ), Voice Chat, and Live Camera features from
 * Mahjong into the Kowloon 3D VR Poker Parlor!
 */
export function PokerParlorMediaDock({ playerName }: PokerParlorMediaDockProps) {
  // ── 1. Table Music State ───────────────────────────────────────────────────
  const [music, setMusic] = useState<RoomMusicState>({
    source: 'none',
    url: '',
    title: '',
    isPlaying: false,
    positionSec: 0,
    startedAt: Date.now(),
    updatedBy: playerName,
    version: 1,
  });
  const [musicError, setMusicError] = useState<string | null>(null);
  const [isDj, setIsDj] = useState(false);
  const [djStreamError, setDjStreamError] = useState<string | null>(null);
  const djStreamRef = useRef<MediaStream | null>(null);

  const stopTabShare = useCallback(() => {
    if (djStreamRef.current) {
      for (const track of djStreamRef.current.getTracks()) track.stop();
      djStreamRef.current = null;
    }
    setIsDj(false);
    setMusic((prev) =>
      prev.source === 'tab_stream'
        ? { ...prev, source: 'none', url: '', title: '', isPlaying: false, version: prev.version + 1 }
        : prev,
    );
  }, []);

  const startTabShare = useCallback(async () => {
    setDjStreamError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setDjStreamError('Tab audio sharing is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        for (const t of stream.getTracks()) t.stop();
        setDjStreamError('No audio track detected — check "Share tab audio" in the browser picker.');
        return;
      }
      // Keep audio alive, drop video track to save CPU
      for (const vt of stream.getVideoTracks()) vt.stop();
      djStreamRef.current = stream;
      audioTracks[0]!.onended = () => stopTabShare();
      setIsDj(true);
      setMusic((prev) => ({
        source: 'tab_stream',
        url: '',
        title: `${playerName}’s Live Tab DJ`,
        djGuestId: LOCAL_GUEST_ID,
        isPlaying: true,
        positionSec: 0,
        startedAt: Date.now(),
        updatedBy: playerName,
        version: prev.version + 1,
      }));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Tab share cancelled.';
      setDjStreamError(msg);
    }
  }, [playerName, stopTabShare]);

  const handleSetMusic = useCallback(
    (input: { url?: string; presetId?: AmbientPresetId; title?: string; source?: 'tab_stream' }) => {
      setMusicError(null);
      if (input.presetId) {
        const station = AMBIENT_STATIONS.find((s) => s.id === input.presetId);
        setMusic((prev) => ({
          source: 'ambient',
          url: '',
          presetId: input.presetId,
          title: input.title || station?.title || 'Parlor Radio',
          isPlaying: true,
          positionSec: 0,
          startedAt: Date.now(),
          updatedBy: playerName,
          version: prev.version + 1,
        }));
        return;
      }
      if (input.url) {
        const trimmed = input.url.trim();
        const source = detectMusicSource(trimmed);
        setMusic((prev) => ({
          source,
          url: trimmed,
          title: input.title || trimmed,
          isPlaying: true,
          positionSec: 0,
          startedAt: Date.now(),
          updatedBy: playerName,
          version: prev.version + 1,
        }));
      }
    },
    [playerName],
  );

  const handleControlMusic = useCallback(
    (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => {
      if (command === 'stop') {
        stopTabShare();
        setMusic((prev) => ({
          ...prev,
          source: 'none',
          url: '',
          title: '',
          presetId: undefined,
          isPlaying: false,
          positionSec: 0,
          startedAt: Date.now(),
          version: prev.version + 1,
        }));
        return;
      }
      setMusic((prev) => {
        const live = getLivePos(prev);
        if (command === 'play') {
          return {
            ...prev,
            isPlaying: true,
            positionSec: positionSec ?? live,
            startedAt: Date.now(),
            version: prev.version + 1,
          };
        }
        if (command === 'pause') {
          return {
            ...prev,
            isPlaying: false,
            positionSec: positionSec ?? live,
            startedAt: Date.now(),
            version: prev.version + 1,
          };
        }
        return {
          ...prev,
          positionSec: Math.max(0, positionSec ?? 0),
          startedAt: Date.now(),
          version: prev.version + 1,
        };
      });
    },
    [stopTabShare],
  );

  const tabDj = useMemo(
    () => ({
      isDj,
      isListening: false,
      streamError: djStreamError,
      needsAudioUnlock: false,
      startTabShare,
      stopTabShare,
      setListenerVolume: () => {},
      unlockListenerAudio: () => {},
      clearStreamError: () => setDjStreamError(null),
    }),
    [djStreamError, isDj, startTabShare, stopTabShare],
  );

  // ── 2. Watch Together State ────────────────────────────────────────────────
  const [watch, setWatch] = useState<RoomWatchState>({
    source: 'none',
    url: '',
    title: '',
    isPlaying: false,
    positionSec: 0,
    startedAt: Date.now(),
    updatedBy: playerName,
    version: 1,
  });
  const [watchError, setWatchError] = useState<string | null>(null);
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);

  const stopScreenShare = useCallback(() => {
    if (screenStreamRef.current) {
      for (const t of screenStreamRef.current.getTracks()) t.stop();
      screenStreamRef.current = null;
    }
    setScreenStream(null);
    setWatch((prev) =>
      prev.source === 'screen_share'
        ? { ...prev, source: 'none', url: '', title: '', isPlaying: false, version: prev.version + 1 }
        : prev,
    );
  }, []);

  const startScreenShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      screenStreamRef.current = stream;
      const vt = stream.getVideoTracks()[0];
      if (vt) vt.onended = () => stopScreenShare();
      setScreenStream(stream);
      setWatch((prev) => ({
        source: 'screen_share',
        url: '',
        title: `${playerName}’s Screen`,
        hostGuestId: LOCAL_GUEST_ID,
        isPlaying: true,
        positionSec: 0,
        startedAt: Date.now(),
        updatedBy: playerName,
        version: prev.version + 1,
      }));
    } catch (err) {
      setScreenError(err instanceof Error ? err.message : 'Screen share cancelled.');
    }
  }, [playerName, stopScreenShare]);

  const handleSetWatch = useCallback(
    (input: { url?: string; source?: 'screen_share'; title?: string }) => {
      setWatchError(null);
      if (input.source === 'screen_share') {
        void startScreenShare();
        return;
      }
      if (!input.url) return;
      const trimmed = input.url.trim();
      setWatch((prev) => ({
        source: 'youtube',
        url: trimmed,
        title: input.title || 'YouTube Watch Together',
        isPlaying: true,
        positionSec: 0,
        startedAt: Date.now(),
        updatedBy: playerName,
        version: prev.version + 1,
      }));
    },
    [playerName, startScreenShare],
  );

  const handleControlWatch = useCallback(
    (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => {
      if (command === 'stop') {
        stopScreenShare();
        setWatch((prev) => ({
          ...prev,
          source: 'none',
          url: '',
          title: '',
          isPlaying: false,
          positionSec: 0,
          startedAt: Date.now(),
          version: prev.version + 1,
        }));
        return;
      }
      setWatch((prev) => {
        const live = getLivePos(prev);
        if (command === 'play') {
          return {
            ...prev,
            isPlaying: true,
            positionSec: positionSec ?? live,
            startedAt: Date.now(),
            version: prev.version + 1,
          };
        }
        if (command === 'pause') {
          return {
            ...prev,
            isPlaying: false,
            positionSec: positionSec ?? live,
            startedAt: Date.now(),
            version: prev.version + 1,
          };
        }
        return {
          ...prev,
          positionSec: Math.max(0, positionSec ?? 0),
          startedAt: Date.now(),
          version: prev.version + 1,
        };
      });
    },
    [stopScreenShare],
  );

  const screenShare = useMemo(
    () => ({
      isHostingScreen: Boolean(screenStream),
      localStream: screenStream,
      remoteStream: null as MediaStream | null,
      viewerStatus: (screenStream ? 'live' : 'idle') as 'idle' | 'requesting' | 'connecting' | 'live',
      screenError,
      startScreenShare,
      stopScreenShare,
      reconnectScreen: () => {},
      clearScreenError: () => setScreenError(null),
    }),
    [screenError, screenStream, startScreenShare, stopScreenShare],
  );

  // ── 3. Voice Chat & Live Camera State ──────────────────────────────────────
  const [inVoice, setInVoice] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [joiningVoice, setJoiningVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [loopbackTesting, setLoopbackTesting] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [mutedPeerIds, setMutedPeerIds] = useState<Set<string>>(() => new Set());

  const micStreamRef = useRef<MediaStream | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number>(0);
  const micListenersRef = useRef<Set<(level: number) => void>>(new Set());
  const loopbackGainRef = useRef<GainNode | null>(null);
  const isMutedRef = useRef(false);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  const subscribeMicLevel = useCallback((listener: (level: number) => void) => {
    micListenersRef.current.add(listener);
    return () => {
      micListenersRef.current.delete(listener);
    };
  }, []);

  const stopMicMeter = useCallback(() => {
    if (micRafRef.current) {
      window.cancelAnimationFrame(micRafRef.current);
      micRafRef.current = 0;
    }
    if (loopbackGainRef.current) {
      try {
        loopbackGainRef.current.disconnect();
      } catch {
        // ignore
      }
      loopbackGainRef.current = null;
    }
    setLoopbackTesting(false);
    if (micCtxRef.current) {
      void micCtxRef.current.close().catch(() => {});
      micCtxRef.current = null;
    }
    setSpeaking(false);
    for (const cb of micListenersRef.current) cb(0);
  }, []);

  const leaveVoice = useCallback(() => {
    stopMicMeter();
    if (micStreamRef.current) {
      for (const t of micStreamRef.current.getTracks()) t.stop();
      micStreamRef.current = null;
    }
    setInVoice(false);
    setIsMuted(false);
  }, [stopMicMeter]);

  const joinVoice = useCallback(async () => {
    if (joiningVoice || inVoice) return;
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone access is not supported in this browser.');
      return;
    }
    setJoiningVoice(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      micStreamRef.current = stream;
      setInVoice(true);
      setIsMuted(false);

      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        micCtxRef.current = ctx;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);

        const lbGain = ctx.createGain();
        lbGain.gain.value = 0;
        src.connect(lbGain);
        lbGain.connect(ctx.destination);
        loopbackGainRef.current = lbGain;

        const bins = new Uint8Array(analyser.frequencyBinCount);
        const poll = () => {
          analyser.getByteTimeDomainData(bins);
          let sum = 0;
          for (let i = 0; i < bins.length; i += 1) {
            const v = (bins[i]! - 128) / 128;
            sum += v * v;
          }
          const rms = isMutedRef.current ? 0 : Math.min(1, Math.sqrt(sum / bins.length) * 3.4);
          setSpeaking(rms > 0.14);
          for (const cb of micListenersRef.current) cb(rms);
          micRafRef.current = window.requestAnimationFrame(poll);
        };
        micRafRef.current = window.requestAnimationFrame(poll);
      }
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Microphone permission denied.');
    } finally {
      setJoiningVoice(false);
    }
  }, [inVoice, joiningVoice]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (micStreamRef.current) {
        for (const t of micStreamRef.current.getAudioTracks()) t.enabled = !next;
      }
      return next;
    });
  }, []);

  const toggleCamera = useCallback(async () => {
    if (cameraBusy) return;
    setVoiceError(null);
    if (camStreamRef.current) {
      for (const t of camStreamRef.current.getTracks()) t.stop();
      camStreamRef.current = null;
      setLocalVideoStream(null);
      setIsCameraOn(false);
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Camera is not supported in this browser.');
      return;
    }
    setCameraBusy(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
      });
      camStreamRef.current = stream;
      setLocalVideoStream(stream);
      setIsCameraOn(true);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : 'Camera permission denied.');
    } finally {
      setCameraBusy(false);
    }
  }, [cameraBusy]);

  const testSpeakers = useCallback(() => {
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, ctx.currentTime);
      osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.12, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.34);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.36);
      window.setTimeout(() => void ctx.close().catch(() => {}), 450);
    } catch {
      // ignore audio context errors
    }
  }, []);

  const testMicLoopback = useCallback(() => {
    const g = loopbackGainRef.current;
    const ctx = micCtxRef.current;
    if (!g || !ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    setLoopbackTesting((prev) => {
      const next = !prev;
      g.gain.setTargetAtTime(next ? 0.85 : 0, ctx.currentTime, 0.02);
      return next;
    });
  }, []);

  // Cleanup all streams/contexts on unmount
  useEffect(() => {
    return () => {
      stopMicMeter();
      if (micStreamRef.current) {
        for (const t of micStreamRef.current.getTracks()) t.stop();
        micStreamRef.current = null;
      }
      if (camStreamRef.current) {
        for (const t of camStreamRef.current.getTracks()) t.stop();
        camStreamRef.current = null;
      }
      if (djStreamRef.current) {
        for (const t of djStreamRef.current.getTracks()) t.stop();
        djStreamRef.current = null;
      }
      if (screenStreamRef.current) {
        for (const t of screenStreamRef.current.getTracks()) t.stop();
        screenStreamRef.current = null;
      }
    };
  }, [stopMicMeter]);

  const voiceParticipants = useMemo<VoiceParticipant[]>(
    () =>
      inVoice
        ? [{ guestId: LOCAL_GUEST_ID, name: playerName, seat: 0, muted: isMuted }]
        : [],
    [inVoice, isMuted, playerName],
  );

  const speakingGuestIds = useMemo(
    () => (speaking ? new Set([LOCAL_GUEST_ID]) : new Set<string>()),
    [speaking],
  );

  const peerStates = useMemo<Record<string, VoicePeerState>>(() => ({}), []);

  return (
    <Suspense fallback={null}>
      <TableWatchPanel
        watch={watch}
        watchError={watchError}
        onClearWatchError={() => setWatchError(null)}
        onSetWatch={handleSetWatch}
        onControlWatch={handleControlWatch}
        screenShare={screenShare}
      />
      <TableMusicPanel
        music={music}
        musicError={musicError}
        onClearMusicError={() => setMusicError(null)}
        onSetMusic={handleSetMusic}
        onControlMusic={handleControlMusic}
        tabDj={tabDj}
      />
      <TableVoicePanel
        localGuestId={LOCAL_GUEST_ID}
        voiceParticipants={voiceParticipants}
        inVoice={inVoice}
        isMuted={isMuted}
        isCameraOn={isCameraOn}
        cameraBusy={cameraBusy}
        joining={joiningVoice}
        voiceError={voiceError}
        audioBlocked={false}
        subscribeMicLevel={subscribeMicLevel}
        peerStates={peerStates}
        loopbackTesting={loopbackTesting}
        speakingGuestIds={speakingGuestIds}
        mutedPeerIds={mutedPeerIds}
        onJoinVoice={() => void joinVoice()}
        onLeaveVoice={leaveVoice}
        onToggleMute={toggleMute}
        onToggleCamera={() => void toggleCamera()}
        onTogglePeerLocalMute={(gid) => {
          setMutedPeerIds((prev) => {
            const next = new Set(prev);
            if (next.has(gid)) next.delete(gid);
            else next.add(gid);
            return next;
          });
        }}
        onUnlockAudio={() => {
          if (micCtxRef.current?.state === 'suspended') {
            void micCtxRef.current.resume();
          }
        }}
        onTestSpeakers={testSpeakers}
        onTestMicLoopback={testMicLoopback}
        onReconnectVoice={() => {}}
        onClearVoiceError={() => setVoiceError(null)}
      />
      {localVideoStream && (
        <div className="pk-self-cam-bubble">
          <AvatarVideoBubble
            stream={localVideoStream}
            name={playerName}
            isSelf
            isSpeaking={speaking}
            isMuted={isMuted}
            position="bottom"
          />
        </div>
      )}
    </Suspense>
  );
}
