import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceParticipant } from '@mahjongnow/engine';
import type { ConnectionState, IncomingVoiceSignal, RoomMediaHandlers } from './useRoomSocket';
import { getIceServers, getIceServersSync } from './iceServers';
import { base64ToUlaw, decodeUlawToFloat, encodeFloatToUlaw, ulawToBase64 } from './ulawCodec';

export type VoicePeerState = 'connecting' | 'connected' | 'relay' | 'retrying';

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
  const [localMicLevel, setLocalMicLevel] = useState(0);
  const [speakingGuestIds, setSpeakingGuestIds] = useState<Set<string>>(() => new Set());
  const [mutedPeerIds, setMutedPeerIds] = useState<Set<string>>(() => new Set());
  const [peerStates, setPeerStates] = useState<Record<string, VoicePeerState>>({});

  const localStreamRef = useRef<MediaStream | null>(null);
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

  // Preload TURN/STUN servers from /api/ice-servers on mount
  useEffect(() => {
    void getIceServers().then((servers) => {
      iceServersRef.current = servers;
    });
  }, []);

  const ensureAudioCtx = useCallback((): AudioContext | null => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      audioCtxRef.current = new AudioCtx();
    }
    if (audioCtxRef.current.state === 'suspended') {
      void audioCtxRef.current.resume().catch(() => {});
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
    ensureAudioCtx();
    let anyStillPaused = false;
    for (const [peerId, entry] of peersRef.current.entries()) {
      entry.audioEl.muted = mutedPeerIdsRef.current.has(peerId);
      entry.audioEl.volume = 1.0;
      if (entry.hasRemoteTrack) {
        const p = entry.audioEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            anyStillPaused = true;
            setAudioBlocked(true);
          });
        }
      }
    }
    if (!anyStillPaused) {
      setAudioBlocked(false);
    }
  }, [ensureAudioCtx]);

  // Auto-unlock remote <audio> on the user's very next tap anywhere if browser blocked autoplay!
  useEffect(() => {
    if (!audioBlocked) return;
    const onGesture = () => unlockAudio();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [audioBlocked, unlockAudio]);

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
      };
      peersRef.current.set(remoteGuestId, entry);
      if (!peerFirstSeenAtRef.current.has(remoteGuestId)) {
        peerFirstSeenAtRef.current.set(remoteGuestId, Date.now());
      }
      setPeerState(remoteGuestId, 'connecting');

      // Attach local mic tracks
      if (localStreamRef.current) {
        for (const track of localStreamRef.current.getTracks()) {
          pc.addTrack(track, localStreamRef.current);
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
        const incomingStream = ev.streams[0];
        if (incomingStream) {
          for (const t of incomingStream.getTracks()) {
            if (!assembledStream.getTracks().some((e) => e.id === t.id)) {
              assembledStream.addTrack(t);
            }
          }
          audioEl.srcObject = incomingStream;
        } else {
          if (!assembledStream.getTracks().some((e) => e.id === ev.track.id)) {
            assembledStream.addTrack(ev.track);
          }
          audioEl.srcObject = assembledStream;
        }
        entry.hasRemoteTrack = true;
        audioEl.muted = mutedPeerIdsRef.current.has(remoteGuestId);
        audioEl.volume = 1.0;
        tryPlayAudio(audioEl);
      };

      const updateConnStatus = () => {
        if (peersRef.current.get(remoteGuestId) !== entry) return;
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        if (conn === 'connected' || ice === 'connected' || ice === 'completed') {
          setPeerState(remoteGuestId, 'connected');
          if (entry.hasRemoteTrack && audioEl.paused && !audioEl.muted) {
            tryPlayAudio(audioEl);
          }
        } else if (conn === 'failed' || ice === 'failed') {
          setPeerState(remoteGuestId, 'retrying');
        } else if (conn === 'closed') {
          closePeer(remoteGuestId);
        } else if (conn === 'disconnected' || ice === 'disconnected') {
          setPeerState(remoteGuestId, 'retrying');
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
        const offer = await entry.pc.createOffer({ offerToReceiveAudio: true });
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
      onVoicePeerLeft: (guestId) => {
        closePeer(guestId);
      },
      onVoiceAudio: ({ fromGuestId, data, sr }) => {
        if (!inVoiceRef.current) return;
        const myId = localGuestIdRef.current;
        if (!myId || fromGuestId === myId) return;
        if (mutedPeerIdsRef.current.has(fromGuestId)) return;

        // If direct WebRTC P2P is already live for this peer, skip WS relay packet to prevent double audio!
        const peer = peersRef.current.get(fromGuestId);
        if (peer) {
          const isP2pLive =
            peer.pc.connectionState === 'connected' ||
            peer.pc.iceConnectionState === 'connected' ||
            peer.pc.iceConnectionState === 'completed';
          if (isP2pLive) return;
        }

        const ctx = ensureAudioCtx();
        if (!ctx) return;
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => setAudioBlocked(true));
          if (ctx.state === 'suspended') {
            setAudioBlocked(true);
            return;
          }
        }

        try {
          const bytes = base64ToUlaw(data);
          const { samples, rms } = decodeUlawToFloat(bytes);
          if (samples.length === 0) return;

          setPeerState(fromGuestId, 'relay');
          if (rms > 0.014) {
            relaySpeakingUntilRef.current.set(fromGuestId, Date.now() + 300);
          }

          let slot = relayGainsRef.current.get(fromGuestId);
          if (!slot) {
            const gain = ctx.createGain();
            gain.gain.value = mutedPeerIdsRef.current.has(fromGuestId) ? 0 : 1.0;
            gain.connect(ctx.destination);
            slot = { gain, nextPlayAt: 0 };
            relayGainsRef.current.set(fromGuestId, slot);
          }

          const buffer = ctx.createBuffer(1, samples.length, sr || 16000);
          buffer.getChannelData(0).set(samples);
          const src = ctx.createBufferSource();
          src.buffer = buffer;
          src.connect(slot.gain);

          const now = ctx.currentTime;
          // 60ms jitter buffer snaps cleanly if stream just started or drifted > 450ms
          if (slot.nextPlayAt < now + 0.01 || slot.nextPlayAt > now + 0.45) {
            slot.nextPlayAt = now + 0.06;
          }
          src.start(slot.nextPlayAt);
          slot.nextPlayAt += buffer.duration;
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
                // fallback to clean peer reset
                closePeer(fromGuestId);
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

  // Automatically re-join server voice list if WS reconnected after a 4G drop!
  useEffect(() => {
    if (!inVoice || !localGuestId || connectionState !== 'connected') return;
    const serverKnowsUs = voiceParticipants.some((p) => p.guestId === localGuestId);
    if (!serverKnowsUs) {
      sendVoiceJoin(isMutedRef.current);
    }
  }, [connectionState, inVoice, localGuestId, sendVoiceJoin, voiceParticipants]);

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
          // If server relay is already delivering audio smoothly, keep relay live while retrying P2P gently!
          const hasActiveRelay = relayGainsRef.current.has(remoteId);
          if (!hasActiveRelay) {
            setPeerState(remoteId, 'retrying');
          }
          if (localGuestId < remoteId) {
            if (!hasActiveRelay || ageMs > 20000) {
              void sendFreshOffer(remoteId, true);
            }
          } else if (!hasActiveRelay || ageMs > 20000) {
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
      setLocalMicLevel(0);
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
            setLocalMicLevel(Math.min(1, rms * 5.2));
            if (rms > 0.02) {
              nextSpeaking.add(myId);
            }
          } else {
            setLocalMicLevel(0);
          }

          for (const [peerId, entry] of peersRef.current.entries()) {
            const pc = entry.pc;
            if (pc.connectionState === 'closed') continue;
            try {
              const stats = await pc.getStats();
              let peerAudioLevel = 0;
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

              if (activePairLocalCandId || activePairRemoteCandId) {
                const isRelay =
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

    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    setInVoice(false);
    setIsMuted(false);
    setAudioBlocked(false);
    setLocalMicLevel(0);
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
      // (zero local speaker echo via zeroGain; activates automatically if P2P ICE is blocked by 4G CGNAT!)
      const ctx = gestureCtx ?? ensureAudioCtx();
      joinedVoiceAtRef.current = Date.now();
      if (ctx) {
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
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
          // Buffer ~85ms chunks
          let pcmChunks: Float32Array[] = [];
          let totalSamples = 0;
          const targetChunkSamples = Math.max(1024, Math.round(ctx.sampleRate * 0.085));

          processor.onaudioprocess = (ev) => {
            if (!inVoiceRef.current || isMutedRef.current) {
              pcmChunks = [];
              totalSamples = 0;
              return;
            }

            const myId = localGuestIdRef.current;
            const remotes = voiceParticipantsRef.current.filter((p) => p.guestId !== myId);
            if (remotes.length === 0) return;

            // Give direct P2P WebRTC 2.5s on first sight; NEVER reset clock when watchdog retries P2P!
            const now = Date.now();
            const anyPeerNeedsRelay = remotes.some((vp) => {
              const entry = peersRef.current.get(vp.guestId);
              const firstSeen = peerFirstSeenAtRef.current.get(vp.guestId) ?? joinedVoiceAtRef.current;
              if (!entry) return now - firstSeen > 2500;
              const p2pLive =
                entry.pc.connectionState === 'connected' ||
                entry.pc.iceConnectionState === 'connected' ||
                entry.pc.iceConnectionState === 'completed';
              if (p2pLive) return false;
              return now - firstSeen > 2500;
            });

            if (!anyPeerNeedsRelay) {
              pcmChunks = [];
              totalSamples = 0;
              return;
            }

            const chan = ev.inputBuffer.getChannelData(0);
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
            if (rms > 0.0065) {
              lastLocalSpeechAtRef.current = now;
            }
            // Transmit only while speaking (plus 450ms natural hangover so words never clip!)
            if (now - lastLocalSpeechAtRef.current <= 450) {
              sendVoiceAudio(ulawToBase64(bytes), relayTargetSr);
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
      setAudioBlocked(false);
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
        entry.audioEl.muted = next.has(peerGuestId);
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

  /** Resets and renegotiates every active voice peer connection on demand */
  const reconnectVoicePeers = useCallback(() => {
    if (!inVoiceRef.current || !localGuestIdRef.current) return;
    unlockAudio();
    const myId = localGuestIdRef.current;
    sendVoiceJoin(isMutedRef.current);
    for (const vp of voiceParticipantsRef.current) {
      if (vp.guestId === myId) continue;
      setPeerState(vp.guestId, 'retrying');
      if (myId < vp.guestId) {
        void sendFreshOffer(vp.guestId, true);
      } else {
        closePeer(vp.guestId);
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

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  return {
    inVoice,
    isMuted,
    joining,
    voiceError,
    audioBlocked,
    localMicLevel,
    peerStates,
    clearVoiceError,
    speakingGuestIds,
    mutedPeerIds,
    joinVoice,
    leaveVoice,
    toggleMute,
    togglePeerLocalMute,
    unlockAudio,
    testSpeakers,
    reconnectVoicePeers,
  };
}
