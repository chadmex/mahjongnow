import { useCallback, useEffect, useRef, useState } from 'react';
import type { VoiceParticipant } from '@mahjongnow/engine';
import type { IncomingVoiceSignal, RoomMediaHandlers } from './useRoomSocket';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export interface UseVoiceChatOptions {
  roomCode: string | null;
  localGuestId: string | null;
  voiceParticipants: VoiceParticipant[];
  sendVoiceJoin: (muted: boolean) => boolean;
  sendVoiceLeave: () => boolean;
  sendVoiceMute: (muted: boolean) => boolean;
  sendVoiceSignal: (toGuestId: string, signal: IncomingVoiceSignal['signal']) => boolean;
  setMediaHandlers: (handlers: RoomMediaHandlers) => void;
}

interface PeerEntry {
  pc: RTCPeerConnection;
  audioEl: HTMLAudioElement;
  analyser?: AnalyserNode;
  sourceNode?: MediaStreamAudioSourceNode;
  pendingIce: RTCIceCandidateInit[];
}

export function useVoiceChat({
  roomCode,
  localGuestId,
  voiceParticipants,
  sendVoiceJoin,
  sendVoiceLeave,
  sendVoiceMute,
  sendVoiceSignal,
  setMediaHandlers,
}: UseVoiceChatOptions) {
  const [inVoice, setInVoice] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [joining, setJoining] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [speakingGuestIds, setSpeakingGuestIds] = useState<Set<string>>(() => new Set());
  const [mutedPeerIds, setMutedPeerIds] = useState<Set<string>>(() => new Set());

  const localStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localAnalyserRef = useRef<AnalyserNode | null>(null);
  const peersRef = useRef<Map<string, PeerEntry>>(new Map());
  const inVoiceRef = useRef(false);
  const localGuestIdRef = useRef(localGuestId);
  const mutedPeerIdsRef = useRef(mutedPeerIds);

  inVoiceRef.current = inVoice;
  localGuestIdRef.current = localGuestId;
  mutedPeerIdsRef.current = mutedPeerIds;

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

  const closePeer = useCallback((remoteGuestId: string) => {
    const entry = peersRef.current.get(remoteGuestId);
    if (!entry) return;
    peersRef.current.delete(remoteGuestId);
    try {
      entry.sourceNode?.disconnect();
      entry.analyser?.disconnect();
    } catch {
      // ignore
    }
    try {
      entry.audioEl.pause();
      entry.audioEl.srcObject = null;
    } catch {
      // ignore
    }
    try {
      entry.pc.close();
    } catch {
      // ignore
    }
  }, []);

  const createPeerConnection = useCallback(
    (remoteGuestId: string): PeerEntry => {
      const existing = peersRef.current.get(remoteGuestId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      const audioEl = document.createElement('audio');
      audioEl.autoplay = true;
      audioEl.setAttribute('playsinline', 'true');
      audioEl.muted = mutedPeerIdsRef.current.has(remoteGuestId);

      const entry: PeerEntry = { pc, audioEl, pendingIce: [] };
      peersRef.current.set(remoteGuestId, entry);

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
        const stream = ev.streams[0];
        if (!stream) return;
        audioEl.srcObject = stream;
        void audioEl.play().catch(() => {});

        // Wire remote speaking activity analyser
        const ctx = ensureAudioCtx();
        if (ctx && !entry.analyser) {
          try {
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 256;
            source.connect(analyser);
            entry.sourceNode = source;
            entry.analyser = analyser;
          } catch {
            // ignore if audio context unavailable
          }
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          closePeer(remoteGuestId);
        }
      };

      return entry;
    },
    [closePeer, ensureAudioCtx, sendVoiceSignal],
  );

  // Register incoming WebRTC signaling handlers on the room WebSocket
  useEffect(() => {
    setMediaHandlers({
      onVoicePeerLeft: (guestId) => {
        closePeer(guestId);
      },
      onVoiceSignal: async ({ fromGuestId, signal }) => {
        if (!inVoiceRef.current) return;
        const entry = createPeerConnection(fromGuestId);
        const { pc } = entry;

        try {
          if (signal.kind === 'offer' && signal.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            for (const c of entry.pendingIce.splice(0)) {
              await pc.addIceCandidate(new RTCIceCandidate(c));
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendVoiceSignal(fromGuestId, { kind: 'answer', sdp: answer });
          } else if (signal.kind === 'answer' && signal.sdp) {
            if (pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              for (const c of entry.pendingIce.splice(0)) {
                await pc.addIceCandidate(new RTCIceCandidate(c));
              }
            }
          } else if (signal.kind === 'ice' && signal.candidate) {
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } else {
              entry.pendingIce.push(signal.candidate);
            }
          }
        } catch {
          // ignore transient renegotiation races
        }
      },
    });
  }, [closePeer, createPeerConnection, sendVoiceSignal, setMediaHandlers]);

  // Synchronize peer connections whenever room voiceParticipants list changes
  useEffect(() => {
    if (!inVoice || !localGuestId) return;
    const remoteIds = new Set(
      voiceParticipants.map((p) => p.guestId).filter((id) => id !== localGuestId),
    );

    // Close departed peers
    for (const peerId of Array.from(peersRef.current.keys())) {
      if (!remoteIds.has(peerId)) {
        closePeer(peerId);
      }
    }

    // Deterministic glare-free offer initiation: smaller guestId initiates offer
    for (const remoteId of remoteIds) {
      if (peersRef.current.has(remoteId)) continue;
      const entry = createPeerConnection(remoteId);
      if (localGuestId < remoteId) {
        void (async () => {
          try {
            const offer = await entry.pc.createOffer();
            await entry.pc.setLocalDescription(offer);
            sendVoiceSignal(remoteId, { kind: 'offer', sdp: offer });
          } catch {
            // ignore
          }
        })();
      }
    }
  }, [closePeer, createPeerConnection, inVoice, localGuestId, sendVoiceSignal, voiceParticipants]);

  // Real-time Voice Activity Detection (lights up speaking indicators on seats!)
  useEffect(() => {
    if (!inVoice) {
      setSpeakingGuestIds(new Set());
      return;
    }

    const buf = new Uint8Array(128);
    const computeLevel = (analyser: AnalyserNode): number => {
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i += 1) {
        const v = (buf[i]! - 128) / 128;
        sum += v * v;
      }
      return Math.sqrt(sum / buf.length);
    };

    const interval = window.setInterval(() => {
      const next = new Set<string>();
      const myId = localGuestIdRef.current;

      if (myId && localAnalyserRef.current && !isMuted) {
        if (computeLevel(localAnalyserRef.current) > 0.025) {
          next.add(myId);
        }
      }

      for (const [peerId, entry] of peersRef.current.entries()) {
        if (entry.analyser && !mutedPeerIdsRef.current.has(peerId)) {
          if (computeLevel(entry.analyser) > 0.025) {
            next.add(peerId);
          }
        }
      }

      setSpeakingGuestIds((prev) => {
        if (prev.size === next.size && Array.from(prev).every((id) => next.has(id))) {
          return prev;
        }
        return next;
      });
    }, 110);

    return () => window.clearInterval(interval);
  }, [inVoice, isMuted]);

  const leaveVoice = useCallback(() => {
    for (const peerId of Array.from(peersRef.current.keys())) {
      closePeer(peerId);
    }
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.stop();
      }
      localStreamRef.current = null;
    }
    localAnalyserRef.current = null;
    setInVoice(false);
    setIsMuted(false);
    setSpeakingGuestIds(new Set());
    sendVoiceLeave();
  }, [closePeer, sendVoiceLeave]);

  // Auto-leave voice cleanly when switching or exiting room
  useEffect(() => {
    return () => {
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

    setJoining(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });

      localStreamRef.current = stream;

      // Setup local speaking analyser
      const ctx = ensureAudioCtx();
      if (ctx) {
        try {
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          localAnalyserRef.current = analyser;
        } catch {
          // ignore
        }
      }

      setInVoice(true);
      setIsMuted(false);
      sendVoiceJoin(false);
    } catch (err: unknown) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission denied — allow mic access in your browser bar to join voice.'
          : 'Could not access your microphone. Check your audio input device.';
      setVoiceError(msg);
    } finally {
      setJoining(false);
    }
  }, [ensureAudioCtx, joining, sendVoiceJoin]);

  const toggleMute = useCallback(() => {
    if (!inVoiceRef.current || !localStreamRef.current) return;
    const nextMuted = !isMuted;
    for (const track of localStreamRef.current.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsMuted(nextMuted);
    sendVoiceMute(nextMuted);
  }, [isMuted, sendVoiceMute]);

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
      }
      return next;
    });
  }, []);

  const clearVoiceError = useCallback(() => setVoiceError(null), []);

  return {
    inVoice,
    isMuted,
    joining,
    voiceError,
    clearVoiceError,
    speakingGuestIds,
    mutedPeerIds,
    joinVoice,
    leaveVoice,
    toggleMute,
    togglePeerLocalMute,
  };
}
