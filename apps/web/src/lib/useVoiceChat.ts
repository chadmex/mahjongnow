import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceParticipant } from '@mahjongnow/engine';
import type { ConnectionState, IncomingVoiceSignal, RoomMediaHandlers } from './useRoomSocket';
import { getIceServers, getIceServersSync } from './iceServers';
import { base64ToUlaw, decodeUlawToFloat, encodeFloatToUlaw, ulawToBase64 } from './ulawCodec';

export type VoicePeerState = 'connecting' | 'connected' | 'relay' | 'retrying';
export type VoiceFilterEffect = 'normal' | 'helium' | 'demon';

export interface UseVoiceChatOptions {
  roomCode: string | null;
  connectionState: ConnectionState;
  localGuestId: string | null;
  voiceParticipants: VoiceParticipant[];
  sendVoiceJoin: (muted: boolean) => boolean;
  sendVoiceLeave: () => boolean;
  sendVoiceMute: (muted: boolean) => boolean;
  sendVoiceSignal: (toGuestId: string, signal: IncomingVoiceSignal['signal']) => boolean;
  sendVoiceAudio: (data: string, sr?: number) => boolean;
  setMediaHandlers: (handlers: Partial<RoomMediaHandlers>) => void;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  assembledStream: MediaStream;
  pendingIce: RTCIceCandidateInit[];
  createdAt: number;
  makingOffer: boolean;
  hasRemoteTrack: boolean;
  retryCount: number;
  lastRetryAt: number;
  lastBytesReceived: number;
  p2pAudioConfirmed: boolean;
}

function getOrCreateAudioRack(): HTMLElement | null {
  if (typeof document === 'undefined' || !document.body) return null;
  let rack = document.getElementById('mj-voice-audio-rack');
  if (!rack) {
    rack = document.createElement('div');
    rack.id = 'mj-voice-audio-rack';
    rack.setAttribute('aria-hidden', 'true');
    rack.style.position = 'fixed';
    rack.style.width = '0';
    rack.style.height = '0';
    rack.style.overflow = 'hidden';
    rack.style.opacity = '0';
    rack.style.pointerEvents = 'none';
    document.body.appendChild(rack);
  }
  return rack;
}

export function useVoiceChat({
  roomCode,
  connectionState,
  localGuestId,
  voiceParticipants,
  sendVoiceJoin,
  sendVoiceLeave,
  sendVoiceMute,
  sendVoiceSignal,
  sendVoiceAudio,
  setMediaHandlers,
}: UseVoiceChatOptions) {
  const [inVoice, setInVoice] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [joining, setJoining] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const localMicLevelRef = useRef(0);
  const micLevelListenersRef = useRef<Set<(level: number) => void>>(new Set());
  const publishMicLevel = useCallback((next: number) => {
    if (Math.abs(localMicLevelRef.current - next) < 0.04 && next !== 0) return;
    if (localMicLevelRef.current === next) return;
    localMicLevelRef.current = next;
    for (const fn of micLevelListenersRef.current) fn(next);
  }, []);
  const subscribeMicLevel = useCallback((fn: (level: number) => void) => {
    micLevelListenersRef.current.add(fn);
    fn(localMicLevelRef.current);
    return () => {
      micLevelListenersRef.current.delete(fn);
    };
  }, []);
  const [speakingGuestIds, setSpeakingGuestIds] = useState<Set<string>>(() => new Set());
  const [mutedPeerIds, setMutedPeerIds] = useState<Set<string>>(() => new Set());
  const [peerStates, setPeerStates] = useState<Record<string, VoicePeerState>>({});
  const [forceRelay, setForceRelay] = useState(false);
  const [txPackets, setTxPackets] = useState(0);
  const [rxPackets, setRxPackets] = useState(0);
  const [loopbackTesting, setLoopbackTesting] = useState(false);
  const [voiceEffect, setVoiceEffect] = useState<VoiceFilterEffect>('normal');
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [cameraBusy, setCameraBusy] = useState(false);
  const [localVideoStream, setLocalVideoStream] = useState<MediaStream | null>(null);
  const [remoteVideoStreams, setRemoteVideoStreams] = useState<Record<string, MediaStream>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoTrackRef = useRef<MediaStreamTrack | null>(null);
  const peerVideoSendersRef = useRef<Map<string, RTCRtpSender>>(new Map());
  const isCameraOnRef = useRef(false);
  isCameraOnRef.current = isCameraOn;
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const localSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const localProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const localZeroGainRef = useRef<GainNode | null>(null);
  const relayGainsRef = useRef<Map<string, { gain: GainNode; nextPlayAt: number }>>(new Map());
  const relaySpeakingUntilRef = useRef<Map<string, number>>(new Map());
  const peerFirstSeenAtRef = useRef<Map<string, number>>(new Map());
  const joinedVoiceAtRef = useRef<number>(0);
  const joinSeqRef = useRef<number>(0);
  const unmountedRef = useRef<boolean>(false);
  const lastLocalSpeechAtRef = useRef<number>(0);
  const loopbackBufferRef = useRef<Float32Array[] | null>(null);
  const loopbackTimerRef = useRef<number | null>(null);
  const voiceEffectRef = useRef<VoiceFilterEffect>('normal');
  const voiceEffectTimerRef = useRef<number | null>(null);
  const forceRelayRef = useRef(false);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>(getIceServersSync());
  const inVoiceRef = useRef(false);
  const isMutedRef = useRef(false);
  const localGuestIdRef = useRef(localGuestId);
  const mutedPeerIdsRef = useRef(mutedPeerIds);
  const voiceParticipantsRef = useRef(voiceParticipants);

  inVoiceRef.current = inVoice;
  isMutedRef.current = isMuted;
  localGuestIdRef.current = localGuestId;
  mutedPeerIdsRef.current = mutedPeerIds;
  voiceParticipantsRef.current = voiceParticipants;
  forceRelayRef.current = forceRelay;
  voiceEffectRef.current = voiceEffect;

  // Fetch TURN/STUN servers lazily only when voice is active or peers are present (never on quiet solo entry!)
  const hasVoiceActivity = inVoice || voiceParticipants.length > 0;
  useEffect(() => {
    if (!roomCode || !hasVoiceActivity) return;
    void getIceServers().then((servers) => {
      iceServersRef.current = servers;
    });
  }, [roomCode, hasVoiceActivity]);

  const ensureAudioCtx = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      const ctx = new AudioCtx();
      ctx.onstatechange = () => {
        if (ctx.state === 'running') {
          setAudioBlocked(false);
        } else if (inVoiceRef.current) {
          setAudioBlocked(true);
        }
      };
      audioCtxRef.current = ctx;
    }
    if (audioCtxRef.current.state !== 'running') {
      void audioCtxRef.current
        .resume()
        .then(() => {
          if (audioCtxRef.current?.state === 'running') {
            setAudioBlocked(false);
          }
        })
        .catch(() => {
          if (inVoiceRef.current) setAudioBlocked(true);
        });
    }
    return audioCtxRef.current;
  }, []);

  const setPeerState = useCallback((remoteGuestId: string, state: VoicePeerState | null) => {
    setPeerStates((prev) => {
      if (state === null) {
        if (!(remoteGuestId in prev)) return prev;
        const next = { ...prev };
        delete next[remoteGuestId];
        return next;
      }
      if (prev[remoteGuestId] === state) return prev;
      return { ...prev, [remoteGuestId]: state };
    });
  }, []);

  const tryPlayAudio = useCallback((audioEl: HTMLAudioElement) => {
    const p = audioEl.play();
    if (p && typeof p.then === 'function') {
      p.then(() => {
        setAudioBlocked((prev) => {
          if (!prev) return false;
          // Clear blocked banner once every active unmuted peer audio is playing
          for (const entry of peersRef.current.values()) {
            if (entry.hasRemoteTrack && entry.audioEl.paused && !entry.audioEl.muted) {
              return true;
            }
          }
          return false;
        });
      }).catch(() => {
        setAudioBlocked(true);
      });
    }
  }, []);

  const unlockAudio = useCallback(() => {
    const ctx = ensureAudioCtx();
    if (ctx && ctx.state !== 'running') {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') setAudioBlocked(false);
        })
        .catch(() => setAudioBlocked(true));
    }
    let anyStillPaused = false;
    for (const [peerId, entry] of peersRef.current.entries()) {
      entry.audioEl.muted = forceRelayRef.current || mutedPeerIdsRef.current.has(peerId);
      entry.audioEl.volume = 1.0;
      if (entry.hasRemoteTrack && !entry.audioEl.muted) {
        const p = entry.audioEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            anyStillPaused = true;
            setAudioBlocked(true);
          });
        }
      }
    }
    if (!anyStillPaused && (!ctx || ctx.state === 'running')) {
      setAudioBlocked(false);
    }
  }, [ensureAudioCtx]);

  // ALWAYS attach a lightweight gesture auto-resume while inVoice so iOS Safari's AudioContext
  // wakes up on the VERY FIRST tap after the OS microphone permission dialog (never stuck silent)!
  useEffect(() => {
    if (!inVoice && !audioBlocked) return;
    const onGesture = () => {
      const ctx = audioCtxRef.current;
      const needsCtxWake = Boolean(ctx && ctx.state !== 'running');
      const needsElWake = Array.from(peersRef.current.values()).some(
        (e) => e.hasRemoteTrack && e.audioEl.paused && !e.audioEl.muted,
      );
      if (needsCtxWake || needsElWake || audioBlocked) {
        unlockAudio();
      }
    };
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('click', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('click', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [inVoice, audioBlocked, unlockAudio]);

  const closePeer = useCallback(
    (remoteGuestId: string, keepRelay = false) => {
      if (!keepRelay) {
        const relaySlot = relayGainsRef.current.get(remoteGuestId);
        if (relaySlot) {
          try {
            relaySlot.gain.disconnect();
          } catch {
            // ignore
          }
          relayGainsRef.current.delete(remoteGuestId);
        }
        relaySpeakingUntilRef.current.delete(remoteGuestId);
        peerFirstSeenAtRef.current.delete(remoteGuestId);
      }

      const entry = peersRef.current.get(remoteGuestId);
      if (!entry) return;
      peersRef.current.delete(remoteGuestId);
      peerVideoSendersRef.current.delete(remoteGuestId);
      setRemoteVideoStreams((prev) => {
        if (!(remoteGuestId in prev)) return prev;
        const next = { ...prev };
        delete next[remoteGuestId];
        return next;
      });
      if (!keepRelay) {
        setPeerState(remoteGuestId, null);
      }
      try {
        entry.audioEl.pause();
        entry.audioEl.srcObject = null;
        entry.audioEl.remove();
      } catch {
        // ignore
      }
      try {
        entry.pc.close();
      } catch {
        // ignore
      }
    },
    [setPeerState],
  );

  const createPeerConnection = useCallback(
    (remoteGuestId: string): PeerEntry => {
      const existing = peersRef.current.get(remoteGuestId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });

      // Mount <audio> inside the live DOM so iOS Safari & mobile Chrome NEVER silence/GC it!
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.setAttribute('webkit-playsinline', 'true');
      audioEl.volume = 1.0;
      audioEl.muted = mutedPeerIdsRef.current.has(remoteGuestId);
      getOrCreateAudioRack()?.appendChild(audioEl);

      const assembledStream = new MediaStream();
      const entry: PeerEntry = {
        pc,
        audioEl,
        assembledStream,
        pendingIce: [],
        createdAt: Date.now(),
        makingOffer: false,
        hasRemoteTrack: false,
        retryCount: 0,
        lastRetryAt: 0,
        lastBytesReceived: 0,
        p2pAudioConfirmed: false,
      };
      peersRef.current.set(remoteGuestId, entry);
      if (!peerFirstSeenAtRef.current.has(remoteGuestId)) {
        peerFirstSeenAtRef.current.set(remoteGuestId, Date.now());
      }
      // Preserve live 'relay' indicator if server WS relay is already streaming cleanly!
      if (!relayGainsRef.current.has(remoteGuestId)) {
        setPeerState(remoteGuestId, 'connecting');
      }

      // Attach local mic (and active webcam video!) tracks
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          const sender = pc.addTrack(track, localStreamRef.current);
          if (track.kind === 'video') {
            peerVideoSendersRef.current.set(remoteGuestId, sender);
          }
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendVoiceSignal(remoteGuestId, {
            kind: 'ice',
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (ev) => {
        if (ev.track.kind === 'video') {
          const vStream = new MediaStream([ev.track]);
          setRemoteVideoStreams((prev) => ({ ...prev, [remoteGuestId]: vStream }));
          const clearVideo = () => {
            setRemoteVideoStreams((prev) => {
              const cur = prev[remoteGuestId];
              if (!cur || !cur.getVideoTracks().some((t) => t.id === ev.track.id)) return prev;
              const next = { ...prev };
              delete next[remoteGuestId];
              return next;
            });
          };
          ev.track.onended = clearVideo;
          ev.track.onmute = clearVideo;
          ev.track.onunmute = () => {
            if (ev.track.readyState === 'live') {
              setRemoteVideoStreams((prev) => ({
                ...prev,
                [remoteGuestId]: new MediaStream([ev.track]),
              }));
            }
          };
          return;
        }

        const incomingStream = ev.streams[0];
        if (incomingStream) {
          for (const t of incomingStream.getAudioTracks()) {
            if (!assembledStream.getAudioTracks().some((e) => e.id === t.id)) {
              assembledStream.addTrack(t);
            }
          }
          audioEl.srcObject = assembledStream;
        } else {
          if (!assembledStream.getAudioTracks().some((e) => e.id === ev.track.id)) {
            assembledStream.addTrack(ev.track);
          }
          audioEl.srcObject = assembledStream;
        }
        entry.hasRemoteTrack = true;
        audioEl.muted = forceRelayRef.current || mutedPeerIdsRef.current.has(remoteGuestId);
        audioEl.volume = 1.0;
        if (!audioEl.muted) {
          tryPlayAudio(audioEl);
        }
      };

      const updateConnStatus = () => {
        if (peersRef.current.get(remoteGuestId) !== entry) return;
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        const hasRelay = relayGainsRef.current.has(remoteGuestId);
        if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
          if (!forceRelayRef.current) {
            setPeerState(remoteGuestId, 'connected');
          }
          if (entry.hasRemoteTrack && audioEl.paused && !audioEl.muted) {
            tryPlayAudio(audioEl);
          }
        } else if (conn === 'failed' || ice === 'failed') {
          entry.p2pAudioConfirmed = false;
          if (!hasRelay) setPeerState(remoteGuestId, 'retrying');
        } else if (conn === 'closed') {
          closePeer(remoteGuestId, hasRelay);
        } else if (conn === 'disconnected' || ice === 'disconnected') {
          entry.p2pAudioConfirmed = false;
          if (!hasRelay) setPeerState(remoteGuestId, 'retrying');
        }
      };

      pc.onconnectionstatechange = updateConnStatus;
      pc.oniceconnectionstatechange = updateConnStatus;

      return entry;
    },
    [closePeer, sendVoiceSignal, setPeerState, tryPlayAudio],
  );

  const sendFreshOffer = useCallback(
    async (remoteGuestId: string, resetExisting = false) => {
      if (!inVoiceRef.current) return;
      if (resetExisting) {
        closePeer(remoteGuestId, true);
      }
      const entry = createPeerConnection(remoteGuestId);
      if (entry.makingOffer) return;
      entry.makingOffer = true;
      try {
        const offer = await entry.pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: true,
        });
        if (peersRef.current.get(remoteGuestId) !== entry) return;
        await entry.pc.setLocalDescription(offer);
        sendVoiceSignal(remoteGuestId, { kind: 'offer', sdp: offer });
      } catch {
        // watchdog will retry if needed
      } finally {
        entry.makingOffer = false;
      }
    },
    [closePeer, createPeerConnection, sendVoiceSignal],
  );

  // Register incoming WebRTC signaling & automatic WebSocket voice relay audio handlers!
  useEffect(() => {
    setMediaHandlers({
      onVoiceError: (err) => {
        setVoiceError(err);
      },
      onVoicePeerLeft: (guestId) => {
        closePeer(guestId);
      },
      onVoiceAudio: ({ fromGuestId, data, sr }) => {
        if (!inVoiceRef.current) return;
        const myId = localGuestIdRef.current;
        if (!myId || fromGuestId === myId) return;
        if (mutedPeerIdsRef.current.has(fromGuestId)) return;

        // Only skip WS relay packet when direct WebRTC P2P is CONFIRMED receiving audio bytes & unpaused (prevents silent one-way P2P!)
        const peer = peersRef.current.get(fromGuestId);
        if (!forceRelayRef.current && peer) {
          const isP2pLive =
            (peer.pc.connectionState === 'connected' ||
              peer.pc.iceConnectionState === 'connected' ||
              peer.pc.iceConnectionState === 'completed') &&
            peer.p2pAudioConfirmed &&
            peer.hasRemoteTrack &&
            !peer.audioEl.paused;
          if (isP2pLive) return;
        }

        const ctx = ensureAudioCtx();
        if (!ctx) return;
        if (ctx.state !== 'running') {
          setAudioBlocked(true);
          void ctx
            .resume()
            .then(() => {
              if (ctx.state === 'running') setAudioBlocked(false);
            })
            .catch(() => {});
          return;
        }

        try {
          const bytes = base64ToUlaw(data);
          const { samples, rms } = decodeUlawToFloat(bytes);
          if (samples.length === 0) return;

          setPeerState(fromGuestId, 'relay');
          setRxPackets((n) => n + 1);
          if (rms > 0.008) {
            relaySpeakingUntilRef.current.set(fromGuestId, Date.now() + 360);
          }

          let slot = relayGainsRef.current.get(fromGuestId);
          if (!slot) {
            const gain = ctx.createGain();
            gain.gain.value = mutedPeerIdsRef.current.has(fromGuestId) ? 0 : 1.15;
            gain.connect(ctx.destination);
            slot = { gain, nextPlayAt: 0 };
            relayGainsRef.current.set(fromGuestId, slot);
          }

          const now = ctx.currentTime;
          // Drop stale burst frames on 4G jitter spikes instead of rewinding on top of playing audio!
          if (slot.nextPlayAt > now + 0.55) {
            return;
          }
          if (slot.nextPlayAt < now + 0.008) {
            slot.nextPlayAt = now + 0.045;
          }

          const buffer = ctx.createBuffer(1, samples.length, sr || 16000);
          buffer.getChannelData(0).set(samples);
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          // Fun VR Chaos voice filters: Helium (rubber chicken/duck hit!) or Demon (Tenpai/Riichi!)
          const fx = voiceEffectRef.current;
          if (fx === 'helium') {
            src.playbackRate.value = 1.38;
          } else if (fx === 'demon') {
            src.playbackRate.value = 0.78;
          }
          src.connect(slot.gain);

          src.start(slot.nextPlayAt);
          slot.nextPlayAt += buffer.duration / src.playbackRate.value;
        } catch {
          // ignore malformed audio frame
        }
      },
      onVoiceSignal: async ({ fromGuestId, signal }) => {
        if (!inVoiceRef.current) return;
        const myId = localGuestIdRef.current;
        if (!myId || fromGuestId === myId) return;

        if (signal.kind === 'nudge') {
          // Polite peer asked us (initiator) for a fresh offer because theirs stalled/missed
          if (myId < fromGuestId) {
            await sendFreshOffer(fromGuestId, true);
          }
          return;
        }

        const entry = createPeerConnection(fromGuestId);
        const { pc } = entry;
        const polite = myId > fromGuestId;

        try {
          if (signal.kind === 'offer' && signal.sdp) {
            const offerCollision = entry.makingOffer || pc.signalingState !== 'stable';
            if (offerCollision && !polite) {
              // Impolite peer wins glare; polite peer will accept our offer
              return;
            }
            if (offerCollision && polite) {
              try {
                await pc.setLocalDescription({ type: 'rollback' });
              } catch {
                // fallback to clean peer reset (keeping live WS relay uninterrupted!)
                closePeer(fromGuestId, true);
                const fresh = createPeerConnection(fromGuestId);
                await fresh.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
                const answer = await fresh.pc.createAnswer();
                await fresh.pc.setLocalDescription(answer);
                sendVoiceSignal(fromGuestId, { kind: 'answer', sdp: answer });
                return;
              }
            }

            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            for (const c of entry.pendingIce.splice(0)) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(c));
              } catch {
                // ignore stale candidates
              }
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendVoiceSignal(fromGuestId, { kind: 'answer', sdp: answer });
          } else if (signal.kind === 'answer' && signal.sdp) {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              for (const c of entry.pendingIce.splice(0)) {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(c));
                } catch {
                  // ignore
                }
              }
            }
          } else if (signal.kind === 'ice' && signal.candidate) {
            if (pc.remoteDescription && pc.remoteDescription.type) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
              } catch {
                // ignore
              }
            } else {
              entry.pendingIce.push(signal.candidate);
            }
          }
        } catch {
          // watchdog recovers cleanly on next tick
        }
      },
    });
  }, [
    closePeer,
    createPeerConnection,
    ensureAudioCtx,
    sendFreshOffer,
    sendVoiceSignal,
    setMediaHandlers,
    setPeerState,
  ]);

  // Automatically re-join server voice list if WS reconnected after a 4G drop (and clear zombie peers)!
  useEffect(() => {
    if (!inVoice || !localGuestId || connectionState !== 'connected') return;
    const serverKnowsUs = voiceParticipants.some((p) => p.guestId === localGuestId);
    if (!serverKnowsUs) {
      for (const peerId of Array.from(peersRef.current.keys())) {
        closePeer(peerId, true);
      }
      sendVoiceJoin(isMutedRef.current);
    }
  }, [closePeer, connectionState, inVoice, localGuestId, sendVoiceJoin, voiceParticipants]);

  // Synchronize peer connections once server confirms our presence in voiceParticipants!
  useEffect(() => {
    if (!inVoice || !localGuestId || connectionState !== 'connected') return;
    const serverConfirmedUs = voiceParticipants.some((p) => p.guestId === localGuestId);
    if (!serverConfirmedUs) return;

    const remoteIds = new Set(
      voiceParticipants.map((p) => p.guestId).filter((id) => id !== localGuestId),
    );

    // Close departed peers
    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!remoteIds.has(peerId)) {
        closePeer(peerId);
      }
    }

    // Deterministic glare-free initiation: smaller guestId initiates offer
    for (const remoteId of remoteIds) {
      if (peersRef.current.has(remoteId)) continue;
      if (localGuestId < remoteId) {
        void sendFreshOffer(remoteId, false);
      } else {
        createPeerConnection(remoteId);
      }
    }
  }, [
    closePeer,
    connectionState,
    createPeerConnection,
    inVoice,
    localGuestId,
    sendFreshOffer,
    voiceParticipants,
  ]);

  // Peer Health Watchdog: auto-recovers missed offers, dropped ICE, or stalled NAT handshakes!
  useEffect(() => {
    if (!inVoice || !localGuestId || connectionState !== 'connected') return;

    const timer = window.setInterval(() => {
      const participants = voiceParticipantsRef.current;
      if (!participants.some((p) => p.guestId === localGuestId)) {
        sendVoiceJoin(isMutedRef.current);
        return;
      }

      const now = Date.now();
      for (const vp of participants) {
        const remoteId = vp.guestId;
        if (remoteId === localGuestId) continue;

        const entry = peersRef.current.get(remoteId);
        if (!entry) {
          if (localGuestId < remoteId) {
            void sendFreshOffer(remoteId, false);
          } else {
            createPeerConnection(remoteId);
            sendVoiceSignal(remoteId, { kind: 'nudge' });
          }
          continue;
        }

        const { pc } = entry;
        const isLive =
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed';
        if (isLive) continue;

        const isFailed =
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.iceConnectionState === 'failed';
        const ageMs = now - entry.createdAt;
        const politeWaitingNoOffer =
          localGuestId > remoteId && !pc.remoteDescription && ageMs > 2500;
        const stalled = ageMs > 8500;

        if (isFailed || politeWaitingNoOffer || stalled) {
          // Exponential backoff (10s -> 30s -> 60s) so 4G relay stays silky smooth without spamming ICE retries!
          const hasActiveRelay = relayGainsRef.current.has(remoteId);
          const backoffMs = entry.retryCount === 0 ? 10000 : entry.retryCount === 1 ? 30000 : 60000;
          if (entry.lastRetryAt > 0 && now - entry.lastRetryAt < backoffMs) continue;
          entry.retryCount += 1;
          entry.lastRetryAt = now;

          if (!hasActiveRelay) {
            setPeerState(remoteId, 'retrying');
          }
          if (localGuestId < remoteId) {
            if (!hasActiveRelay || ageMs > backoffMs) {
              void sendFreshOffer(remoteId, true);
            }
          } else if (!hasActiveRelay || ageMs > backoffMs) {
            closePeer(remoteId, true);
            createPeerConnection(remoteId);
            sendVoiceSignal(remoteId, { kind: 'nudge' });
          }
        }
      }
    }, 3200);

    return () => window.clearInterval(timer);
  }, [
    closePeer,
    connectionState,
    createPeerConnection,
    inVoice,
    localGuestId,
    sendFreshOffer,
    sendVoiceJoin,
    sendVoiceSignal,
    setPeerState,
  ]);

  // Real-Time Voice Activity Detection (Local Analyser + Remote pc.getStats() — ZERO iOS WebAudio conflict!)
  useEffect(() => {
    if (!inVoice) {
      setSpeakingGuestIds(new Set());
      publishMicLevel(0);
      return;
    }

    const buf = new Uint8Array(128);
    const computeLocalLevel = (analyser: AnalyserNode): number => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) {
        const v = (buf[i]! - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / buf.length);
    };

    let polling = false;
    const interval = window.setInterval(() => {
      if (polling) return;
      polling = true;

      void (async () => {
        try {
          const nextSpeaking = new Set<string>();
          const myId = localGuestIdRef.current;

          if (myId && localAnalyserRef.current && !isMutedRef.current) {
            const rms = computeLocalLevel(localAnalyserRef.current);
            const nextLevel = Math.round(Math.min(1, rms * 5.2) * 20) / 20;
            publishMicLevel(nextLevel);
            if (rms > 0.02) {
              nextSpeaking.add(myId);
            }
          } else {
            publishMicLevel(0);
          }

          for (const [peerId, entry] of peersRef.current.entries()) {
            const pc = entry.pc;
            if (pc.connectionState === 'closed') continue;
            try {
              const stats = await pc.getStats();
              let peerAudioLevel = 0;
              let inboundBytes = 0;
              let activePairRemoteCandId: string | null = null;
              let activePairLocalCandId: string | null = null;
              const candTypes = new Map<string, string>();

              stats.forEach((report) => {
                if (report.type === 'inbound-rtp' && report.kind === 'audio') {
                  const lvl =
                    typeof (report as { audioLevel?: unknown }).audioLevel === 'number'
                      ? (report as { audioLevel: number }).audioLevel
                      : 0;
                  if (lvl > peerAudioLevel) peerAudioLevel = lvl;
                  const bytes =
                    typeof (report as { bytesReceived?: unknown }).bytesReceived === 'number'
                      ? (report as { bytesReceived: number }).bytesReceived
                      : 0;
                  if (bytes > inboundBytes) inboundBytes = bytes;
                } else if (
                  report.type === 'candidate-pair' &&
                  (report as { state?: string }).state === 'succeeded' &&
                  ((report as { nominated?: boolean }).nominated ||
                    (report as { selected?: boolean }).selected)
                ) {
                  activePairLocalCandId =
                    (report as { localCandidateId?: string }).localCandidateId ?? null;
                  activePairRemoteCandId =
                    (report as { remoteCandidateId?: string }).remoteCandidateId ?? null;
                } else if (
                  report.type === 'local-candidate' ||
                  report.type === 'remote-candidate'
                ) {
                  const ct = (report as { candidateType?: string }).candidateType;
                  if (ct) candTypes.set(report.id, ct);
                }
              });

              if (inboundBytes > entry.lastBytesReceived) {
                entry.lastBytesReceived = inboundBytes;
                entry.p2pAudioConfirmed = true;
              }
              if (activePairLocalCandId || activePairRemoteCandId) {
                const isRelay =
                  forceRelayRef.current ||
                  (activePairLocalCandId && candTypes.get(activePairLocalCandId) === 'relay') ||
                  (activePairRemoteCandId && candTypes.get(activePairRemoteCandId) === 'relay');
                setPeerState(peerId, isRelay ? 'relay' : 'connected');
              }

              if (peerAudioLevel > 0.015 && !mutedPeerIdsRef.current.has(peerId)) {
                nextSpeaking.add(peerId);
              }
            } catch {
              // ignore transient stats error
            }
          }

          // Include peers currently speaking over automatic WebSocket Voice Relay!
          const nowMs = Date.now();
          for (const [peerId, until] of relaySpeakingUntilRef.current.entries()) {
            if (until > nowMs && !mutedPeerIdsRef.current.has(peerId)) {
              nextSpeaking.add(peerId);
            }
          }

          setSpeakingGuestIds((prev) => {
            if (prev.size === nextSpeaking.size && Array.from(prev).every((id) => nextSpeaking.has(id))) {
              return prev;
            }
            return nextSpeaking;
          });
        } finally {
          polling = false;
        }
      })();
    }, 180);

    return () => window.clearInterval(interval);
  }, [inVoice, setPeerState]);

  const leaveVoice = useCallback(() => {
    joinSeqRef.current += 1;
    inVoiceRef.current = false;
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeer(peerId);
    }
    peerFirstSeenAtRef.current.clear();
    try {
      localProcessorRef.current?.disconnect();
      localZeroGainRef.current?.disconnect();
      localSourceRef.current?.disconnect();
      localAnalyserRef.current?.disconnect();
    } catch {
      // ignore
    }
    if (localProcessorRef.current) {
      localProcessorRef.current.onaudioprocess = null;
    }
    localProcessorRef.current = null;
    localZeroGainRef.current = null;
    localSourceRef.current = null;
    localAnalyserRef.current = null;

    for (const slot of relayGainsRef.current.values()) {
      try {
        slot.gain.disconnect();
      } catch {
        // ignore
      }
    }
    relayGainsRef.current.clear();
    relaySpeakingUntilRef.current.clear();

    if (localVideoTrackRef.current) {
      try {
        localVideoTrackRef.current.stop();
      } catch {
        // ignore
      }
      localVideoTrackRef.current = null;
    }
    peerVideoSendersRef.current.clear();
    isCameraOnRef.current = false;
    setIsCameraOn(false);
    setLocalVideoStream(null);
    setRemoteVideoStreams({});

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    if (loopbackTimerRef.current) {
      window.clearTimeout(loopbackTimerRef.current);
      loopbackTimerRef.current = null;
    }
    loopbackBufferRef.current = null;
    setLoopbackTesting(false);
    if (voiceEffectTimerRef.current) {
      window.clearTimeout(voiceEffectTimerRef.current);
      voiceEffectTimerRef.current = null;
    }
    voiceEffectRef.current = 'normal';
    setVoiceEffect('normal');
    setInVoice(false);
    setIsMuted(false);
    setAudioBlocked(false);
    publishMicLevel(0);
    setTxPackets(0);
    setRxPackets(0);
    setSpeakingGuestIds(new Set());
    setPeerStates({});
    sendVoiceLeave();
  }, [closePeer, sendVoiceLeave]);

  // Auto-leave voice cleanly when switching or exiting room or unmounting
  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      joinSeqRef.current += 1;
      if (loopbackTimerRef.current) {
        window.clearTimeout(loopbackTimerRef.current);
        loopbackTimerRef.current = null;
      }
      if (voiceEffectTimerRef.current) {
        window.clearTimeout(voiceEffectTimerRef.current);
        voiceEffectTimerRef.current = null;
      }
      if (inVoiceRef.current) {
        leaveVoice();
      }
    };
  }, [roomCode, leaveVoice]);

  const joinVoice = useCallback(async () => {
    if (inVoiceRef.current || joining) return;
    setVoiceError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Microphone access requires HTTPS or localhost in a modern browser.');
      return;
    }

    // Unlock AudioContext SYNCHRONOUSLY inside the user's tap gesture (critical on iOS Safari!)
    const gestureCtx = ensureAudioCtx();
    const myJoinSeq = ++joinSeqRef.current;

    setJoining(true);
    try {
      // Ensure TURN/STUN servers are freshly loaded before creating peers
      const [servers, stream] = await Promise.all([
        getIceServers(),
        navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
          video: false,
        }),
      ]);

      // Guard against component unmount or room switch while permission dialog was open
      if (unmountedRef.current || myJoinSeq !== joinSeqRef.current) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }

      iceServersRef.current = servers;
      localStreamRef.current = stream;

      // Detect Bluetooth disconnect / OS mic revocation cleanly instead of silent dead mic
      for (const track of stream.getAudioTracks()) {
        track.onended = () => {
          if (localStreamRef.current === stream && inVoiceRef.current) {
            setVoiceError('Microphone disconnected (Bluetooth or OS revoked input). Tap Voice to rejoin.');
            leaveVoice();
          }
        };
      }

      // Setup local speaking analyser + automatic µ-law WebSocket Voice Relay fallback
      // (zero local speaker echo via zeroGain; activates automatically if P2P ICE is blocked or one-way on 4G!)
      const ctx = gestureCtx ?? ensureAudioCtx();
      joinedVoiceAtRef.current = Date.now();
      let ctxStillBlocked = false;
      if (ctx) {
        if (ctx.state !== 'running') {
          try {
            await ctx.resume();
          } catch {
            // iOS Safari may block async resume after OS mic prompt -> surface Tap to Enable Audio!
          }
          if ((ctx.state as AudioContextState) !== 'running') {
            ctxStillBlocked = true;
          }
        }
        try {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          localSourceRef.current = src;
          localAnalyserRef.current = analyser;

          const processor = ctx.createScriptProcessor(2048, 1, 1);
          const zeroGain = ctx.createGain();
          zeroGain.gain.value = 0;

          // Respect hardware sample rate (e.g. 8kHz Bluetooth HFP) so we NEVER upsample/chipmunk audio!
          const relayTargetSr = Math.min(16000, Math.max(8000, Math.round(ctx.sampleRate)));
          // Buffer ~75ms chunks for snappy conversation feel
          let pcmChunks: Float32Array[] = [];
          let totalSamples = 0;
          const targetChunkSamples = Math.max(1024, Math.round(ctx.sampleRate * 0.075));
          let sentInitialHello = false;

          processor.onaudioprocess = (ev) => {
            const chan = ev.inputBuffer.getChannelData(0);

            // Capture loopback self-test samples if user tapped "Test Mic Loopback"
            if (loopbackBufferRef.current) {
              const copyLb = new Float32Array(chan.length);
              copyLb.set(chan);
              loopbackBufferRef.current.push(copyLb);
            }

            if (!inVoiceRef.current || isMutedRef.current) {
              pcmChunks = [];
              totalSamples = 0;
              return;
            }

            const myId = localGuestIdRef.current;
            const remotes = voiceParticipantsRef.current.filter((p) => p.guestId !== myId);
            if (remotes.length === 0) return;

            // Give direct P2P WebRTC 1.5s to confirm ACTUAL incoming audio bytes; otherwise stream seamlessly over 4G WS Relay!
            const now = Date.now();
            const anyPeerNeedsRelay =
              forceRelayRef.current ||
              remotes.some((vp) => {
                const entry = peersRef.current.get(vp.guestId);
                const firstSeen = peerFirstSeenAtRef.current.get(vp.guestId) ?? joinedVoiceAtRef.current;
                if (!entry) return now - firstSeen > 1500;
                const p2pLiveAndAudible =
                  (entry.pc.connectionState === 'connected' ||
                    entry.pc.iceConnectionState === 'connected' ||
                    entry.pc.iceConnectionState === 'completed') &&
                  entry.p2pAudioConfirmed;
                if (p2pLiveAndAudible) return false;
                return now - firstSeen > 1500;
              });

            if (!anyPeerNeedsRelay) {
              pcmChunks = [];
              totalSamples = 0;
              return;
            }

            const copy = new Float32Array(chan.length);
            copy.set(chan);
            pcmChunks.push(copy);
            totalSamples += copy.length;

            if (totalSamples < targetChunkSamples) return;

            const merged = new Float32Array(totalSamples);
            let offset = 0;
            for (const c of pcmChunks) {
              merged.set(c, offset);
              offset += c.length;
            }
            pcmChunks = [];
            totalSamples = 0;

            const { bytes, rms } = encodeFloatToUlaw(merged, ctx.sampleRate, relayTargetSr);
            if (rms > 0.002) {
              lastLocalSpeechAtRef.current = now;
            }
            // Transmit while speaking (plus 700ms natural hangover so quiet endings NEVER clip!) + 1 initial probe
            if (!sentInitialHello || now - lastLocalSpeechAtRef.current <= 700) {
              sentInitialHello = true;
              if (sendVoiceAudio(ulawToBase64(bytes), relayTargetSr)) {
                setTxPackets((n) => n + 1);
              }
            }
          };

          src.connect(processor);
          processor.connect(zeroGain);
          zeroGain.connect(ctx.destination);
          localProcessorRef.current = processor;
          localZeroGainRef.current = zeroGain;
        } catch {
          // ignore if script processor unavailable
        }
      }

      // Update ref synchronously BEFORE sendVoiceJoin so incoming offers never race React render!
      inVoiceRef.current = true;
      isMutedRef.current = false;
      setInVoice(true);
      setIsMuted(false);
      setAudioBlocked(ctxStillBlocked);
      sendVoiceJoin(false);
    } catch (err: unknown) {
      if (unmountedRef.current || myJoinSeq !== joinSeqRef.current) return;
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied — allow mic access in your browser settings to join voice.'
          : 'Could not access your microphone. Check your audio input device.';
      setVoiceError(msg);
    } finally {
      if (!unmountedRef.current) {
        setJoining(false);
      }
    }
  }, [ensureAudioCtx, joining, leaveVoice, sendVoiceAudio, sendVoiceJoin]);

  const toggleMute = useCallback(() => {
    if (!inVoiceRef.current || !localStreamRef.current) return;
    const nextMuted = !isMutedRef.current;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    isMutedRef.current = nextMuted;
    setIsMuted(nextMuted);
    sendVoiceMute(nextMuted);
  }, [sendVoiceMute]);

  const togglePeerLocalMute = useCallback((peerGuestId: string) => {
    setMutedPeerIds((prev) => {
      const next = new Set(prev);
      if (next.has(peerGuestId)) {
        next.delete(peerGuestId);
      } else {
        next.add(peerGuestId);
      }
      const entry = peersRef.current.get(peerGuestId);
      if (entry) {
        entry.audioEl.muted = forceRelayRef.current || next.has(peerGuestId);
        if (!entry.audioEl.muted && entry.hasRemoteTrack) {
          void entry.audioEl.play().catch(() => setAudioBlocked(true));
        }
      }
      const relaySlot = relayGainsRef.current.get(peerGuestId);
      if (relaySlot) {
        relaySlot.gain.gain.value = next.has(peerGuestId) ? 0 : 1.0;
      }
      return next;
    });
  }, []);

  /** Plays a pleasant chime & retries playback on all peer audio elements so players can verify speakers! */
  const testSpeakers = useCallback(() => {
    unlockAudio();
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    try {
      const now = ctx.currentTime;
      const notes = [523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.12);
        gain.gain.setValueAtTime(0.001, now + idx * 0.12);
        gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.12 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.12 + 0.24);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.12);
        osc.stop(now + idx * 0.12 + 0.26);
      });
    } catch {
      // ignore
    }
  }, [ensureAudioCtx, unlockAudio]);

  /** Resets and renegotiates every active voice peer connection on demand (keeping live relay!) */
  const reconnectVoicePeers = useCallback(() => {
    if (!inVoiceRef.current || !localGuestIdRef.current) return;
    unlockAudio();
    const myId = localGuestIdRef.current;
    sendVoiceJoin(isMutedRef.current);
    for (const vp of voiceParticipantsRef.current) {
      if (vp.guestId === myId) continue;
      if (!relayGainsRef.current.has(vp.guestId)) {
        setPeerState(vp.guestId, 'retrying');
      }
      if (myId < vp.guestId) {
        void sendFreshOffer(vp.guestId, true);
      } else {
        closePeer(vp.guestId, true);
        createPeerConnection(vp.guestId);
        sendVoiceSignal(vp.guestId, { kind: 'nudge' });
      }
    }
  }, [
    closePeer,
    createPeerConnection,
    sendFreshOffer,
    sendVoiceJoin,
    sendVoiceSignal,
    setPeerState,
    unlockAudio,
  ]);

  /** Toggle 4G Server Relay Mode directly (bypasses flaky mobile P2P NATs immediately!) */
  const toggleForceRelay = useCallback(() => {
    setForceRelay((prev) => {
      const next = !prev;
      forceRelayRef.current = next;
      for (const [peerId, entry] of peersRef.current.entries()) {
        entry.audioEl.muted = next || mutedPeerIdsRef.current.has(peerId);
      }
      return next;
    });
    unlockAudio();
  }, [unlockAudio]);

  /** 1.4-second Mic + µ-law Codec + Speaker Loopback Self-Test so players can verify their audio end-to-end! */
  const testMicLoopback = useCallback(() => {
    if (!inVoiceRef.current || loopbackTesting) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    unlockAudio();
    setLoopbackTesting(true);
    loopbackBufferRef.current = [];
    if (loopbackTimerRef.current) {
      window.clearTimeout(loopbackTimerRef.current);
    }
    loopbackTimerRef.current = window.setTimeout(() => {
      loopbackTimerRef.current = null;
      const chunks = loopbackBufferRef.current;
      loopbackBufferRef.current = null;
      if (unmountedRef.current) return;
      setLoopbackTesting(false);
      if (!chunks || chunks.length === 0) return;
      const total = chunks.reduce((s, c) => s + c.length, 0);
      const merged = new Float32Array(total);
      let off = 0;
      for (const c of chunks) {
        merged.set(c, off);
        off += c.length;
      }
      try {
        const targetSr = Math.min(16000, Math.max(8000, Math.round(ctx.sampleRate)));
        const { bytes } = encodeFloatToUlaw(merged, ctx.sampleRate, targetSr);
        const { samples } = decodeUlawToFloat(base64ToUlaw(ulawToBase64(bytes)));
        const buf = ctx.createBuffer(1, samples.length, targetSr);
        buf.getChannelData(0).set(samples);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        gain.gain.value = 1.15;
        src.connect(gain);
        gain.connect(ctx.destination);
        src.start();
      } catch {
        // ignore
      }
    }, 1400);
  }, [ensureAudioCtx, loopbackTesting, unlockAudio]);

  /** Trigger a temporary VR Chaos voice filter effect (e.g. Helium on Duck/Chicken hit, Demon on Tenpai!) */
  const triggerVoiceEffect = useCallback((effect: VoiceFilterEffect, durationMs = 8000) => {
    if (voiceEffectTimerRef.current) {
      window.clearTimeout(voiceEffectTimerRef.current);
      voiceEffectTimerRef.current = null;
    }
    setVoiceEffect(effect);
    voiceEffectRef.current = effect;
    if (effect !== 'normal' && durationMs > 0) {
      voiceEffectTimerRef.current = window.setTimeout(() => {
        setVoiceEffect('normal');
        voiceEffectRef.current = 'normal';
        voiceEffectTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  /** Toggle live webcam bubble floating above your avatar (auto-joins Voice Call if not yet connected!) */
  const toggleCamera = useCallback(async () => {
    if (cameraBusy) return;
    setVoiceError(null);

    // Turn OFF active webcam cleanly across all peers
    if (isCameraOnRef.current && localVideoTrackRef.current) {
      const oldTrack = localVideoTrackRef.current;
      localVideoTrackRef.current = null;
      isCameraOnRef.current = false;
      setIsCameraOn(false);
      setLocalVideoStream(null);
      try {
        localStreamRef.current?.removeTrack(oldTrack);
      } catch {
        // ignore
      }
      try {
        oldTrack.stop();
      } catch {
        // ignore
      }
      for (const [peerId, entry] of peersRef.current.entries()) {
        const sender = peerVideoSendersRef.current.get(peerId);
        if (sender) {
          try {
            await sender.replaceTrack(null);
          } catch {
            try {
              entry.pc.removeTrack(sender);
              peerVideoSendersRef.current.delete(peerId);
            } catch {
              // ignore
            }
          }
          void sendFreshOffer(peerId, false);
        }
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setVoiceError('Camera access requires HTTPS or localhost in a modern browser.');
      return;
    }

    setCameraBusy(true);
    try {
      if (!inVoiceRef.current) {
        await joinVoice();
        if (!inVoiceRef.current) return;
      }

      const camStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320, max: 480 },
          height: { ideal: 240, max: 360 },
          frameRate: { ideal: 20, max: 24 },
          facingMode: 'user',
        },
        audio: false,
      });

      const videoTrack = camStream.getVideoTracks()[0];
      if (!videoTrack) {
        setVoiceError('No camera track available.');
        return;
      }
      if (unmountedRef.current || !inVoiceRef.current) {
        videoTrack.stop();
        return;
      }

      localVideoTrackRef.current = videoTrack;
      if (localStreamRef.current) {
        localStreamRef.current.addTrack(videoTrack);
      }
      videoTrack.onended = () => {
        if (localVideoTrackRef.current === videoTrack) {
          localVideoTrackRef.current = null;
          isCameraOnRef.current = false;
          setIsCameraOn(false);
          setLocalVideoStream(null);
        }
      };

      isCameraOnRef.current = true;
      setIsCameraOn(true);
      setLocalVideoStream(new MediaStream([videoTrack]));

      // Attach webcam track to every active WebRTC peer & renegotiate cleanly!
      for (const [peerId, entry] of peersRef.current.entries()) {
        const existingSender = peerVideoSendersRef.current.get(peerId);
        if (existingSender) {
          try {
            await existingSender.replaceTrack(videoTrack);
          } catch {
            if (localStreamRef.current) {
              const s = entry.pc.addTrack(videoTrack, localStreamRef.current);
              peerVideoSendersRef.current.set(peerId, s);
            }
          }
        } else if (localStreamRef.current) {
          const sender = entry.pc.addTrack(videoTrack, localStreamRef.current);
          peerVideoSendersRef.current.set(peerId, sender);
        }
        void sendFreshOffer(peerId, false);
      }
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Camera permission denied — allow webcam access in your browser settings.'
          : 'Could not start camera. Make sure no other app is locking your webcam.';
      setVoiceError(msg);
    } finally {
      if (!unmountedRef.current) {
        setCameraBusy(false);
      }
    }
  }, [cameraBusy, joinVoice, sendFreshOffer]);

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  return {
    inVoice,
    isMuted,
    isCameraOn,
    cameraBusy,
    localVideoStream,
    remoteVideoStreams,
    joining,
    voiceError,
    audioBlocked,
    subscribeMicLevel,
    peerStates,
    txPackets,
    rxPackets,
    forceRelay,
    loopbackTesting,
    voiceEffect,
    clearVoiceError,
    speakingGuestIds,
    mutedPeerIds,
    joinVoice,
    leaveVoice,
    toggleMute,
    toggleCamera,
    togglePeerLocalMute,
    toggleForceRelay,
    unlockAudio,
    testSpeakers,
    testMicLoopback,
    triggerVoiceEffect,
    reconnectVoicePeers,
  };
}
