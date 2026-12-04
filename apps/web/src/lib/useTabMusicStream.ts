import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomMusicState } from '@mahjongnow/engine';
import type { IncomingMusicSignal, RoomMediaHandlers } from './useRoomSocket';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export interface UseTabMusicStreamOptions {
  roomCode: string | null;
  localGuestId: string | null;
  music: RoomMusicState | null;
  sendMusicSet: (input: { source?: 'tab_stream'; title?: string }) => void;
  sendMusicControl: (command: 'stop') => void;
  sendMusicStreamRequest: () => boolean;
  sendMusicSignal: (toGuestId: string, signal: IncomingMusicSignal['signal']) => boolean;
  setMediaHandlers: (handlers: Partial<RoomMediaHandlers>) => void;
}

/**
 * 1-to-many WebRTC Tab Audio DJ streamer.
 * Lets any player share their Spotify Web, YouTube, Apple Music, or SoundCloud browser tab audio
 * directly to everyone at the table in real-time stereo — zero copyright embed blocks!
 */
export function useTabMusicStream({
  roomCode,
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
  const djPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const listenerPcRef = useRef<RTCPeerConnection | null>(null);
  const listenerAudioRef = useRef<HTMLAudioElement | null>(null);
  const volumeRef = useRef<{ vol: number; muted: boolean }>({ vol: 0.55, muted: false });

  const cleanupListener = useCallback(() => {
    if (listenerPcRef.current) {
      try {
        listenerPcRef.current.close();
      } catch {
        // ignore
      }
      listenerPcRef.current = null;
    }
    if (listenerAudioRef.current) {
      try {
        listenerAudioRef.current.pause();
        listenerAudioRef.current.srcObject = null;
      } catch {
        // ignore
      }
      listenerAudioRef.current = null;
    }
    setIsListening(false);
    setNeedsAudioUnlock(false);
  }, []);

  const cleanupDj = useCallback((notifyRoom: boolean) => {
    for (const pc of djPeersRef.current.values()) {
      try {
        pc.close();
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
    setIsDj(false);
    if (notifyRoom) {
      sendMusicControl('stop');
    }
  }, [sendMusicControl]);

  const setListenerVolume = useCallback((vol: number, muted: boolean) => {
    volumeRef.current = { vol: Math.max(0, Math.min(1, vol)), muted };
    if (listenerAudioRef.current) {
      listenerAudioRef.current.volume = volumeRef.current.vol;
      listenerAudioRef.current.muted = muted;
    }
  }, []);

  const unlockListenerAudio = useCallback(() => {
    if (listenerAudioRef.current) {
      void listenerAudioRef.current
        .play()
        .then(() => setNeedsAudioUnlock(false))
        .catch(() => {});
    }
  }, []);

  // Create DJ -> Listener WebRTC offer when a listener requests the stream
  const sendOfferToListener = useCallback(
    async (listenerGuestId: string) => {
      const stream = djStreamRef.current;
      if (!stream) return;

      const existing = djPeersRef.current.get(listenerGuestId);
      if (existing) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      djPeersRef.current.set(listenerGuestId, pc);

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
          djPeersRef.current.delete(listenerGuestId);
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendMusicSignal(listenerGuestId, { kind: 'offer', sdp: offer });
      } catch {
        djPeersRef.current.delete(listenerGuestId);
      }
    },
    [sendMusicSignal],
  );

  // Handle incoming music_signal WebRTC messages
  useEffect(() => {
    setMediaHandlers({
      onMusicSignal: async ({ fromGuestId, signal }) => {
        // DJ receives stream request / answer / ICE from a listener
        if (signal.kind === 'request_stream') {
          if (djStreamRef.current) {
            await sendOfferToListener(fromGuestId);
          }
          return;
        }

        if (signal.kind === 'answer' && signal.sdp) {
          const pc = djPeersRef.current.get(fromGuestId);
          if (pc && pc.signalingState === 'have-local-offer') {
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            } catch {
              // ignore
            }
          }
          return;
        }

        if (signal.kind === 'ice' && signal.candidate) {
          const djPc = djPeersRef.current.get(fromGuestId);
          if (djPc) {
            try {
              await djPc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } catch {
              // ignore
            }
            return;
          }
          if (listenerPcRef.current) {
            try {
              await listenerPcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } catch {
              // ignore
            }
          }
          return;
        }

        // Listener receives offer from the active DJ
        if (signal.kind === 'offer' && signal.sdp) {
          cleanupListener();
          const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
          listenerPcRef.current = pc;

          const audioEl = document.createElement('audio');
          audioEl.autoplay = true;
          audioEl.setAttribute('playsinline', 'true');
          audioEl.volume = volumeRef.current.vol;
          audioEl.muted = volumeRef.current.muted;
          listenerAudioRef.current = audioEl;

          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              sendMusicSignal(fromGuestId, { kind: 'ice', candidate: ev.candidate.toJSON() });
            }
          };

          pc.ontrack = (ev) => {
            const remoteStream = ev.streams[0];
            if (!remoteStream) return;
            audioEl.srcObject = remoteStream;
            setIsListening(true);
            void audioEl.play().catch(() => {
              setNeedsAudioUnlock(true);
            });
          };

          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendMusicSignal(fromGuestId, { kind: 'answer', sdp: answer });
          } catch {
            cleanupListener();
          }
        }
      },
    });
  }, [cleanupListener, sendMusicSignal, sendOfferToListener, setMediaHandlers]);

  // Whenever room music switches to/from tab_stream, automatically request stream or clean up
  useEffect(() => {
    if (!music || music.source !== 'tab_stream' || !music.djGuestId) {
      cleanupListener();
      if (isDj) {
        cleanupDj(false);
      }
      return;
    }

    if (localGuestId && music.djGuestId !== localGuestId) {
      // Request live stereo audio stream from the active DJ
      sendMusicStreamRequest();
    }
  }, [
    cleanupDj,
    cleanupListener,
    isDj,
    localGuestId,
    music?.source,
    music?.djGuestId,
    music?.version,
    sendMusicStreamRequest,
  ]);

  // Clean up on room change / unmount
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

      // Immediately stop video track so we ONLY stream lightweight stereo audio!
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
      djStreamRef.current = displayStream;
      setIsDj(true);

      audioTrack.onended = () => {
        cleanupDj(true);
      };

      sendMusicSet({
        source: 'tab_stream',
        title: label ? `Live Tab · ${label.slice(0, 40)}` : undefined,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        // User cancelled browser picker cleanly
        return;
      }
      setStreamError('Could not start tab audio capture. Try Chrome or Edge and share a browser tab.');
    }
  }, [cleanupDj, sendMusicSet]);

  const stopTabShare = useCallback(() => {
    cleanupDj(true);
  }, [cleanupDj]);

  const clearStreamError = useCallback(() => setStreamError(null), []);

  return {
    isDj,
    isListening,
    streamError,
    needsAudioUnlock,
    startTabShare,
    stopTabShare,
    setListenerVolume,
    unlockListenerAudio,
    clearStreamError,
  };
}
