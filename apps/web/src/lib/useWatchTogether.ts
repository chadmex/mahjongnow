import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomWatchState } from '@mahjongnow/engine';
import type { IncomingMusicSignal, RoomMediaHandlers } from './useRoomSocket';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

export interface UseWatchTogetherOptions {
  roomCode: string | null;
  localGuestId: string | null;
  watch: RoomWatchState | null;
  sendWatchSet: (input: { source?: 'screen_share'; title?: string }) => void;
  sendWatchControl: (command: 'stop') => void;
  sendWatchStreamRequest: () => boolean;
  sendWatchSignal: (toGuestId: string, signal: IncomingMusicSignal['signal']) => boolean;
  setMediaHandlers: (handlers: Partial<RoomMediaHandlers>) => void;
}

/**
 * 1-to-many WebRTC Live Screen / Tab Video + Audio broadcaster for Watch Together.
 */
export function useWatchTogether({
  roomCode,
  localGuestId,
  watch,
  sendWatchSet,
  sendWatchControl,
  sendWatchStreamRequest,
  sendWatchSignal,
  setMediaHandlers,
}: UseWatchTogetherOptions) {
  const [isHostingScreen, setIsHostingScreen] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [screenError, setScreenError] = useState<string | null>(null);

  const hostStreamRef = useRef<MediaStream | null>(null);
  const hostPeersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);

  const cleanupViewer = useCallback(() => {
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.close();
      } catch {
        // ignore
      }
      viewerPcRef.current = null;
    }
    setRemoteStream(null);
  }, []);

  const cleanupHost = useCallback(
    (notifyRoom: boolean) => {
      for (const pc of hostPeersRef.current.values()) {
        try {
          pc.close();
        } catch {
          // ignore
        }
      }
      hostPeersRef.current.clear();

      if (hostStreamRef.current) {
        for (const track of hostStreamRef.current.getTracks()) {
          track.stop();
        }
        hostStreamRef.current = null;
      }
      setLocalStream(null);
      setIsHostingScreen(false);
      if (notifyRoom) {
        sendWatchControl('stop');
      }
    },
    [sendWatchControl],
  );

  const sendOfferToViewer = useCallback(
    async (viewerGuestId: string) => {
      const stream = hostStreamRef.current;
      if (!stream) return;

      const existing = hostPeersRef.current.get(viewerGuestId);
      if (existing) {
        try {
          existing.close();
        } catch {
          // ignore
        }
      }

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      hostPeersRef.current.set(viewerGuestId, pc);

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendWatchSignal(viewerGuestId, { kind: 'ice', candidate: ev.candidate.toJSON() });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          hostPeersRef.current.delete(viewerGuestId);
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWatchSignal(viewerGuestId, { kind: 'offer', sdp: offer });
      } catch {
        hostPeersRef.current.delete(viewerGuestId);
      }
    },
    [sendWatchSignal],
  );

  useEffect(() => {
    setMediaHandlers({
      onWatchSignal: async ({ fromGuestId, signal }) => {
        if (signal.kind === 'request_stream') {
          if (hostStreamRef.current) {
            await sendOfferToViewer(fromGuestId);
          }
          return;
        }

        if (signal.kind === 'answer' && signal.sdp) {
          const pc = hostPeersRef.current.get(fromGuestId);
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
          const hostPc = hostPeersRef.current.get(fromGuestId);
          if (hostPc) {
            try {
              await hostPc.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } catch {
              // ignore
            }
            return;
          }
          if (viewerPcRef.current) {
            try {
              await viewerPcRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate));
            } catch {
              // ignore
            }
          }
          return;
        }

        if (signal.kind === 'offer' && signal.sdp) {
          cleanupViewer();
          const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
          viewerPcRef.current = pc;

          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              sendWatchSignal(fromGuestId, { kind: 'ice', candidate: ev.candidate.toJSON() });
            }
          };

          pc.ontrack = (ev) => {
            const incoming = ev.streams[0];
            if (incoming) {
              setRemoteStream(incoming);
            }
          };

          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendWatchSignal(fromGuestId, { kind: 'answer', sdp: answer });
          } catch {
            cleanupViewer();
          }
        }
      },
    });
  }, [cleanupViewer, sendOfferToViewer, sendWatchSignal, setMediaHandlers]);

  // Automatically request screen stream when another player starts screen sharing
  useEffect(() => {
    if (!watch || watch.source !== 'screen_share' || !watch.hostGuestId) {
      cleanupViewer();
      if (isHostingScreen) {
        cleanupHost(false);
      }
      return;
    }

    if (localGuestId && watch.hostGuestId !== localGuestId) {
      sendWatchStreamRequest();
    }
  }, [
    cleanupHost,
    cleanupViewer,
    isHostingScreen,
    localGuestId,
    sendWatchStreamRequest,
    watch?.source,
    watch?.hostGuestId,
    watch?.version,
  ]);

  useEffect(() => {
    return () => {
      cleanupViewer();
      if (hostStreamRef.current) {
        cleanupHost(false);
      }
    };
  }, [roomCode, cleanupHost, cleanupViewer]);

  const startScreenShare = useCallback(async () => {
    setScreenError(null);
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenError('Screen sharing requires a desktop browser (Chrome, Edge, or Firefox).');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 24, max: 30 },
          width: { ideal: 1280, max: 1920 },
        },
        audio: true,
      });

      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        setScreenError('No video track selected.');
        return;
      }

      hostStreamRef.current = stream;
      setLocalStream(stream);
      setIsHostingScreen(true);

      videoTrack.onended = () => {
        cleanupHost(true);
      };

      const label = videoTrack.label?.trim();
      sendWatchSet({
        source: 'screen_share',
        title: label ? `Live Screen · ${label.slice(0, 38)}` : undefined,
      });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'NotAllowedError') {
        return;
      }
      setScreenError('Could not start screen share. Please try again.');
    }
  }, [cleanupHost, sendWatchSet]);

  const stopScreenShare = useCallback(() => {
    cleanupHost(true);
  }, [cleanupHost]);

  const clearScreenError = useCallback(() => setScreenError(null), []);

  return {
    isHostingScreen,
    localStream,
    remoteStream,
    screenError,
    startScreenShare,
    stopScreenShare,
    clearScreenError,
  };
}
