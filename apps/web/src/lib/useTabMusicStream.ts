import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RoomMusicState } from '@mahjongnow/engine';
import type { ConnectionState, IncomingMusicSignal, RoomMediaHandlers } from './useRoomSocket';
import { getIceServers, getIceServersSync } from './iceServers';

export interface UseTabMusicStreamOptions {
  roomCode: string | null;
  connectionState: ConnectionState;
  localGuestId: string | null;
  music: RoomMusicState | null;
  sendMusicSet: (input: { source?: 'tab_stream'; title?: string }) => void;
  sendMusicControl: (command: 'stop') => void;
  sendMusicStreamRequest: () => boolean;
  sendMusicSignal: (toGuestId: string, signal: IncomingMusicSignal['signal']) => boolean;
  setMediaHandlers: (handlers: Partial<RoomMediaHandlers>) => void;
}

interface DjPeerSlot {
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
}

function getOrCreateMediaAudioRack(): HTMLElement | null {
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

/**
 * 1-to-many WebRTC Tab Audio DJ streamer.
 * Includes ICE candidate buffering, safe host confirmation, and automatic listener retry.
 */
export function useTabMusicStream({
  roomCode,
  connectionState,
  localGuestId,
  music,
  sendMusicSet,
  sendMusicControl,
  sendMusicStreamRequest,
  sendMusicSignal,
  setMediaHandlers,
}: UseTabMusicStreamOptions) {
  const [isDj, setIsDj] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [needsAudioUnlock, setNeedsAudioUnlock] = useState(false);

  const djStreamRef = useRef<MediaStream | null>(null);
  const djTitleRef = useRef<string | undefined>(undefined);
  const djConfirmedByRoomRef = useRef(false);
  const djPeersRef = useRef<Map<string, DjPeerSlot>>(new Map());
  const listenerPcRef = useRef<RTCPeerConnection | null>(null);
  const listenerPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const listenerAudioRef = useRef<HTMLAudioElement | null>(null);
  const listenerOfferStartedAtRef = useRef<number>(0);
  const iceServersRef = useRef<RTCIceServer[]>(getIceServersSync());

  const tabStreamActive = isDj || music?.source === 'tab_stream';
  useEffect(() => {
    if (!roomCode || !tabStreamActive) return;
    void getIceServers().then((servers) => {
      iceServersRef.current = servers;
    });
  }, [roomCode, tabStreamActive]);
  const isListeningRef = useRef(false);
  const volumeRef = useRef<{ vol: number; muted: boolean }>({ vol: 0.55, muted: false });

  isListeningRef.current = isListening;

  const cleanupListener = useCallback(() => {
    if (listenerPcRef.current) {
      try {
        listenerPcRef.current.close();
      } catch {
        // ignore
      }
      listenerPcRef.current = null;
    }
    listenerPendingIceRef.current = [];
    if (listenerAudioRef.current) {
      try {
        listenerAudioRef.current.pause();
        listenerAudioRef.current.srcObject = null;
        listenerAudioRef.current.remove();
      } catch {
        // ignore
      }
      listenerAudioRef.current = null;
    }
    setIsListening(false);
    setNeedsAudioUnlock(false);
  }, []);

  const cleanupDj = useCallback(
    (notifyRoom: boolean) => {
      for (const slot of djPeersRef.current.values()) {
        try {
          slot.pc.close();
        } catch {
          // ignore
        }
      }
      djPeersRef.current.clear();

      if (djStreamRef.current) {
        for (const track of djStreamRef.current.getTracks()) {
          track.stop();
        }
        djStreamRef.current = null;
      }
      djConfirmedByRoomRef.current = false;
      setIsDj(false);
      if (notifyRoom) {
        sendMusicControl('stop');
      }
    },
    [sendMusicControl],
  );

  const setListenerVolume = useCallback((vol: number, muted: boolean) => {
    volumeRef.current = { vol: Math.max(0, Math.min(1, vol)), muted };
    if (listenerAudioRef.current) {
      listenerAudioRef.current.volume = volumeRef.current.vol;
      listenerAudioRef.current.muted = muted;
    }
  }, []);

  const unlockListenerAudio = useCallback(() => {
    if (listenerAudioRef.current) {
      listenerAudioRef.current.volume = volumeRef.current.vol;
      listenerAudioRef.current.muted = volumeRef.current.muted;
      void listenerAudioRef.current
        .play()
        .then(() => setNeedsAudioUnlock(false))
        .catch(() => {});
    }
  }, []);

  // Auto-unlock Tab DJ audio on the listener's very next tap anywhere if mobile browser blocked autoplay!
  useEffect(() => {
    if (!needsAudioUnlock) return;
    const onGesture = () => unlockListenerAudio();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    window.addEventListener('touchstart', onGesture, { passive: true });
    window.addEventListener('keydown', onGesture, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onGesture);
      window.removeEventListener('touchstart', onGesture);
      window.removeEventListener('keydown', onGesture);
    };
  }, [needsAudioUnlock, unlockListenerAudio]);

  const sendOfferToListener = useCallback(
    async (listenerGuestId: string) => {
      const stream = djStreamRef.current;
      if (!stream) return;

      const existing = djPeersRef.current.get(listenerGuestId);
      if (existing) {
        try {
          existing.pc.close();
        } catch {
          // ignore
        }
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current, iceCandidatePoolSize: 4 });
      const slot: DjPeerSlot = { pc, pendingIce: [] };
      djPeersRef.current.set(listenerGuestId, slot);

      for (const track of stream.getAudioTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendMusicSignal(listenerGuestId, { kind: 'ice', candidate: ev.candidate.toJSON() });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          if (djPeersRef.current.get(listenerGuestId)?.pc === pc) {
            djPeersRef.current.delete(listenerGuestId);
          }
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendMusicSignal(listenerGuestId, { kind: 'offer', sdp: offer });
      } catch {
        if (djPeersRef.current.get(listenerGuestId)?.pc === pc) {
          djPeersRef.current.delete(listenerGuestId);
        }
      }
    },
    [sendMusicSignal],
  );

  useEffect(() => {
    setMediaHandlers({
      onMusicError: (err) => {
        if (djStreamRef.current && !djConfirmedByRoomRef.current) {
          setStreamError(err);
          cleanupDj(false);
        }
      },
      onMusicSignal: async ({ fromGuestId, signal }) => {
        if (signal.kind === 'request_stream') {
          if (djStreamRef.current) {
            await sendOfferToListener(fromGuestId);
          }
          return;
        }

        if (signal.kind === 'answer' && signal.sdp) {
          const slot = djPeersRef.current.get(fromGuestId);
          if (slot && slot.pc.signalingState === 'have-local-offer') {
            try {
              await slot.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              for (const c of slot.pendingIce.splice(0)) {
                try {
                  await slot.pc.addIceCandidate(new RTCIceCandidate(c));
                } catch {
                  // ignore stale candidate
                }
              }
            } catch {
              // ignore
            }
          }
          return;
        }

        if (signal.kind === 'ice' && signal.candidate) {
          const djSlot = djPeersRef.current.get(fromGuestId);
          if (djSlot) {
            if (djSlot.pc.remoteDescription) {
              try {
                await djSlot.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
              } catch {
                // ignore
              }
            } else {
              djSlot.pendingIce.push(signal.candidate);
            }
            return;
          }
          const listenerPc = listenerPcRef.current;
          if (listenerPc) {
            if (listenerPc.remoteDescription) {
              try {
                await listenerPc.addIceCandidate(new RTCIceCandidate(signal.candidate));
              } catch {
                // ignore
              }
            } else {
              listenerPendingIceRef.current.push(signal.candidate);
            }
          }
          return;
        }

        if (signal.kind === 'offer' && signal.sdp) {
          cleanupListener();
          listenerOfferStartedAtRef.current = Date.now();
          const pc = new RTCPeerConnection({ iceServers: iceServersRef.current, iceCandidatePoolSize: 4 });
          listenerPcRef.current = pc;
          listenerPendingIceRef.current = [];

          const audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          audioEl.setAttribute('webkit-playsinline', 'true');
          audioEl.volume = volumeRef.current.vol;
          audioEl.muted = volumeRef.current.muted;
          getOrCreateMediaAudioRack()?.appendChild(audioEl);
          listenerAudioRef.current = audioEl;

          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              sendMusicSignal(fromGuestId, { kind: 'ice', candidate: ev.candidate.toJSON() });
            }
          };

          pc.ontrack = (ev) => {
            if (listenerPcRef.current !== pc) return;
            const remoteStream = ev.streams[0] ?? new MediaStream([ev.track]);
            audioEl.srcObject = remoteStream;
            void audioEl
              .play()
              .then(() => setNeedsAudioUnlock(false))
              .catch(() => {
                setNeedsAudioUnlock(true);
              });
          };

          const updateListenerState = () => {
            if (listenerPcRef.current !== pc) return;
            const connected =
              pc.connectionState === 'connected' ||
              pc.iceConnectionState === 'connected' ||
              pc.iceConnectionState === 'completed';
            const failed =
              pc.connectionState === 'failed' ||
              pc.connectionState === 'closed' ||
              pc.iceConnectionState === 'failed';
            if (connected) {
              setIsListening(true);
              if (audioEl.srcObject && audioEl.paused && !audioEl.muted) {
                void audioEl
                  .play()
                  .then(() => setNeedsAudioUnlock(false))
                  .catch(() => setNeedsAudioUnlock(true));
              }
            } else if (failed) {
              setIsListening(false);
              sendMusicStreamRequest();
            }
          };
          pc.onconnectionstatechange = updateListenerState;
          pc.oniceconnectionstatechange = updateListenerState;

          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            for (const c of listenerPendingIceRef.current.splice(0)) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(c));
              } catch {
                // ignore stale candidate
              }
            }
            if (listenerPcRef.current !== pc) return;
            const answer = await pc.createAnswer();
            if (listenerPcRef.current !== pc) return;
            await pc.setLocalDescription(answer);
            sendMusicSignal(fromGuestId, { kind: 'answer', sdp: answer });
          } catch {
            if (listenerPcRef.current === pc) {
              cleanupListener();
            }
          }
        }
      },
    });
  }, [cleanupListener, sendMusicSignal, sendMusicStreamRequest, sendOfferToListener, setMediaHandlers]);

  useEffect(() => {
    const isRoomTabStream = music?.source === 'tab_stream' && Boolean(music.djGuestId);

    if (isRoomTabStream && localGuestId && music?.djGuestId === localGuestId) {
      if (djStreamRef.current) {
        djConfirmedByRoomRef.current = true;
      } else if (connectionState === 'connected') {
        // Reloaded within 7s grace without local capture stream -> clear stale server DJ!
        sendMusicControl('stop');
      }
      return;
    }

    if (djStreamRef.current) {
      const anotherDjTookOver =
        isRoomTabStream && localGuestId && music?.djGuestId !== localGuestId;
      if (!isRoomTabStream && djConfirmedByRoomRef.current) {
        cleanupDj(false);
      } else if (anotherDjTookOver) {
        cleanupDj(false);
      } else if (!isRoomTabStream && !djConfirmedByRoomRef.current && connectionState === 'connected') {
        sendMusicSet({ source: 'tab_stream', title: djTitleRef.current });
      }
    }

    if (!isRoomTabStream) {
      cleanupListener();
      return;
    }

    if (localGuestId && music?.djGuestId !== localGuestId && connectionState === 'connected') {
      const existingPc = listenerPcRef.current;
      const alreadyLive =
        existingPc &&
        (existingPc.connectionState === 'connected' ||
          existingPc.iceConnectionState === 'connected' ||
          existingPc.iceConnectionState === 'completed');
      if (!alreadyLive) {
        sendMusicStreamRequest();
      }
      const retryTimer = window.setInterval(() => {
        const pc = listenerPcRef.current;
        if (!pc) {
          sendMusicStreamRequest();
          return;
        }
        const connected =
          pc.connectionState === 'connected' ||
          pc.iceConnectionState === 'connected' ||
          pc.iceConnectionState === 'completed';
        if (connected) return;
        const failed =
          pc.connectionState === 'failed' ||
          pc.connectionState === 'closed' ||
          pc.iceConnectionState === 'failed';
        const stalled = Date.now() - listenerOfferStartedAtRef.current > 9000;
        if (failed || stalled) {
          sendMusicStreamRequest();
        }
      }, 3200);
      return () => window.clearInterval(retryTimer);
    }
  }, [
    cleanupDj,
    cleanupListener,
    connectionState,
    localGuestId,
    music?.source,
    music?.djGuestId,
    music?.version,
    sendMusicControl,
    sendMusicSet,
    sendMusicStreamRequest,
  ]);

  useEffect(() => {
    return () => {
      cleanupListener();
      if (djStreamRef.current) {
        cleanupDj(false);
      }
    };
  }, [roomCode, cleanupDj, cleanupListener]);

  const startTabShare = useCallback(async () => {
    setStreamError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setStreamError('Tab audio streaming is supported in Chrome / Edge desktop browsers.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        } as MediaTrackConstraints,
      });

      for (const vTrack of displayStream.getVideoTracks()) {
        vTrack.stop();
        displayStream.removeTrack(vTrack);
      }

      const audioTracks = displayStream.getAudioTracks();
      if (audioTracks.length === 0) {
        setStreamError(
          'No audio was shared — pick a Spotify/YouTube tab and make sure "Also share tab audio" is turned ON.',
        );
        return;
      }

      const audioTrack = audioTracks[0]!;
      const label = audioTrack.label?.trim();
      if (djStreamRef.current) {
        for (const t of djStreamRef.current.getTracks()) t.stop();
      }
      djConfirmedByRoomRef.current = false;
      djStreamRef.current = displayStream;
      djTitleRef.current = label ? `Live Tab · ${label.slice(0, 40)}` : undefined;
      setIsDj(true);

      audioTrack.onended = () => {
        cleanupDj(true);
      };

      sendMusicSet({
        source: 'tab_stream',
        title: djTitleRef.current,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        return;
      }
      setStreamError('Could not start tab audio capture. Try Chrome or Edge and share a browser tab.');
    }
  }, [cleanupDj, sendMusicSet]);

  const stopTabShare = useCallback(() => {
    cleanupDj(true);
  }, [cleanupDj]);

  const clearStreamError = useCallback(() => setStreamError(null), []);

  return useMemo(
    () => ({
      isDj,
      isListening,
      streamError,
      needsAudioUnlock,
      startTabShare,
      stopTabShare,
      setListenerVolume,
      unlockListenerAudio,
      clearStreamError,
    }),
    [
      isDj,
      isListening,
      streamError,
      needsAudioUnlock,
      startTabShare,
      stopTabShare,
      setListenerVolume,
      unlockListenerAudio,
      clearStreamError,
    ],
  );
}
