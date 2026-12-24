import { useCallback, useEffect, useRef, useState } from 'react';
import type { RoomWatchState } from '@mahjongnow/engine';
import type { ConnectionState, IncomingMusicSignal, RoomMediaHandlers } from './useRoomSocket';
import { getIceServers, getIceServersSync } from './iceServers';

export interface UseWatchTogetherOptions {
  roomCode: string | null;
  connectionState: ConnectionState;
  localGuestId: string | null;
  watch: RoomWatchState | null;
  sendWatchSet: (input: { source?: 'screen_share'; title?: string }) => void;
  sendWatchControl: (command: 'stop') => void;
  sendWatchStreamRequest: () => boolean;
  sendWatchSignal: (toGuestId: string, signal: IncomingMusicSignal['signal']) => boolean;
  setMediaHandlers: (handlers: Partial<RoomMediaHandlers>) => void;
}

interface HostPeerSlot {
  pc: RTCPeerConnection;
  pendingIce: RTCIceCandidateInit[];
}

/**
 * 1-to-many WebRTC Live Screen / Tab Video + Audio broadcaster for Watch Together.
 * Includes ICE candidate buffering, automatic retry when WS connects, and safe host lifecycle.
 */
export function useWatchTogether({
  roomCode,
  connectionState,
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
  const [viewerStatus, setViewerStatus] = useState<'idle' | 'requesting' | 'connecting' | 'live'>(
    'idle',
  );

  const hostStreamRef = useRef<MediaStream | null>(null);
  const hostTitleRef = useRef<string | undefined>(undefined);
  const hostConfirmedByRoomRef = useRef(false);
  const hostPeersRef = useRef<Map<string, HostPeerSlot>>(new Map());
  const viewerPcRef = useRef<RTCPeerConnection | null>(null);
  const viewerPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const viewerMediaStreamRef = useRef<MediaStream | null>(null);
  const viewerOfferStartedAtRef = useRef<number>(0);
  const iceServersRef = useRef<RTCIceServer[]>(getIceServersSync());

  const screenShareActive = isHostingScreen || watch?.source === 'screen_share';
  useEffect(() => {
    if (!roomCode || !screenShareActive) return;
    void getIceServers().then((servers) => {
      iceServersRef.current = servers;
    });
  }, [roomCode, screenShareActive]);

  const cleanupViewer = useCallback(() => {
    if (viewerPcRef.current) {
      try {
        viewerPcRef.current.close();
      } catch {
        // ignore
      }
      viewerPcRef.current = null;
    }
    viewerPendingIceRef.current = [];
    viewerMediaStreamRef.current = null;
    setRemoteStream(null);
    setViewerStatus('idle');
  }, []);

  const cleanupHost = useCallback(
    (notifyRoom: boolean) => {
      for (const slot of hostPeersRef.current.values()) {
        try {
          slot.pc.close();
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
      hostConfirmedByRoomRef.current = false;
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
          existing.pc.close();
        } catch {
          // ignore
        }
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current, iceCandidatePoolSize: 4 });
      const slot: HostPeerSlot = { pc, pendingIce: [] };
      hostPeersRef.current.set(viewerGuestId, slot);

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
          if (hostPeersRef.current.get(viewerGuestId)?.pc === pc) {
            hostPeersRef.current.delete(viewerGuestId);
          }
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendWatchSignal(viewerGuestId, { kind: 'offer', sdp: offer });
      } catch {
        if (hostPeersRef.current.get(viewerGuestId)?.pc === pc) {
          hostPeersRef.current.delete(viewerGuestId);
        }
      }
    },
    [sendWatchSignal],
  );

  useEffect(() => {
    setMediaHandlers({
      onWatchError: (err) => {
        if (hostStreamRef.current && !hostConfirmedByRoomRef.current) {
          setScreenError(err);
          cleanupHost(false);
        }
      },
      onWatchSignal: async ({ fromGuestId, signal }) => {
        if (signal.kind === 'request_stream') {
          if (hostStreamRef.current) {
            await sendOfferToViewer(fromGuestId);
          }
          return;
        }

        if (signal.kind === 'answer' && signal.sdp) {
          const slot = hostPeersRef.current.get(fromGuestId);
          if (slot && slot.pc.signalingState === 'have-local-offer') {
            try {
              await slot.pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
              for (const c of slot.pendingIce.splice(0)) {
                try {
                  await slot.pc.addIceCandidate(new RTCIceCandidate(c));
                } catch {
                  // ignore individual stale candidates
                }
              }
            } catch {
              // ignore transient renegotiation errors
            }
          }
          return;
        }

        if (signal.kind === 'ice' && signal.candidate) {
          const hostSlot = hostPeersRef.current.get(fromGuestId);
          if (hostSlot) {
            if (hostSlot.pc.remoteDescription) {
              try {
                await hostSlot.pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
              } catch {
                // ignore
              }
            } else {
              hostSlot.pendingIce.push(signal.candidate);
            }
            return;
          }

          const viewerPc = viewerPcRef.current;
          if (viewerPc) {
            if (viewerPc.remoteDescription) {
              try {
                await viewerPc.addIceCandidate(new RTCIceCandidate(signal.candidate));
              } catch {
                // ignore
              }
            } else {
              viewerPendingIceRef.current.push(signal.candidate);
            }
          }
          return;
        }

        if (signal.kind === 'offer' && signal.sdp) {
          cleanupViewer();
          setViewerStatus('connecting');
          viewerOfferStartedAtRef.current = Date.now();
          const pc = new RTCPeerConnection({ iceServers: iceServersRef.current, iceCandidatePoolSize: 4 });
          const assembledStream = new MediaStream();
          viewerPcRef.current = pc;
          viewerMediaStreamRef.current = assembledStream;
          viewerPendingIceRef.current = [];

          pc.onicecandidate = (ev) => {
            if (ev.candidate) {
              sendWatchSignal(fromGuestId, { kind: 'ice', candidate: ev.candidate.toJSON() });
            }
          };

          pc.ontrack = (ev) => {
            const incomingStream = ev.streams[0];
            if (incomingStream) {
              for (const t of incomingStream.getTracks()) {
                if (!assembledStream.getTracks().some((existing) => existing.id === t.id)) {
                  assembledStream.addTrack(t);
                }
              }
            } else if (!assembledStream.getTracks().some((existing) => existing.id === ev.track.id)) {
              assembledStream.addTrack(ev.track);
            }
            // Clone into fresh MediaStream reference so React & <video> always re-bind cleanly!
            setRemoteStream(new MediaStream(assembledStream.getTracks()));
          };

          pc.oniceconnectionstatechange = () => {
            if (viewerPcRef.current !== pc) return;
            if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
              setViewerStatus('live');
            } else if (pc.iceConnectionState === 'failed') {
              setViewerStatus('requesting');
              sendWatchStreamRequest();
            }
          };

          pc.onconnectionstatechange = () => {
            if (viewerPcRef.current !== pc) return;
            if (pc.connectionState === 'connected') {
              setViewerStatus('live');
            } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
              setViewerStatus('requesting');
            }
          };

          try {
            await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
            for (const c of viewerPendingIceRef.current.splice(0)) {
              try {
                await pc.addIceCandidate(new RTCIceCandidate(c));
              } catch {
                // ignore stale candidate
              }
            }
            if (viewerPcRef.current !== pc) return;
            const answer = await pc.createAnswer();
            if (viewerPcRef.current !== pc) return;
            await pc.setLocalDescription(answer);
            sendWatchSignal(fromGuestId, { kind: 'answer', sdp: answer });
          } catch {
            if (viewerPcRef.current === pc) {
              cleanupViewer();
            }
          }
        }
      },
    });
  }, [cleanupViewer, sendOfferToViewer, sendWatchSignal, sendWatchStreamRequest, setMediaHandlers]);

  // Synchronize host & viewer lifecycle cleanly WITHOUT murdering a newly started local stream!
  useEffect(() => {
    const isRoomSharing = watch?.source === 'screen_share' && Boolean(watch.hostGuestId);

    // If room thinks WE are the active host:
    // - If we have a live capture stream -> mark confirmed!
    // - If we reloaded the page within 7s grace and have NO stream -> immediately stop orphaned server share!
    if (isRoomSharing && localGuestId && watch?.hostGuestId === localGuestId) {
      if (hostStreamRef.current) {
        hostConfirmedByRoomRef.current = true;
      } else if (connectionState === 'connected') {
        sendWatchControl('stop');
      }
      return;
    }

    // Only tear down our local host stream if the room previously confirmed us OR another host took over
    if (hostStreamRef.current) {
      const anotherHostTookOver =
        isRoomSharing && localGuestId && watch?.hostGuestId !== localGuestId;
      if (!isRoomSharing && hostConfirmedByRoomRef.current) {
        cleanupHost(false);
      } else if (anotherHostTookOver) {
        cleanupHost(false);
      } else if (!isRoomSharing && !hostConfirmedByRoomRef.current && connectionState === 'connected') {
        // If WS reconnected right as host started capturing, re-announce screen_share to the room
        sendWatchSet({ source: 'screen_share', title: hostTitleRef.current });
      }
    }

    if (!isRoomSharing) {
      cleanupViewer();
      return;
    }

    // Viewer path: wait until WebSocket is actually connected, then request + retry safely if stalled/failed!
    if (localGuestId && watch?.hostGuestId !== localGuestId && connectionState === 'connected') {
      const curPc = viewerPcRef.current;
      const alreadyLive =
        curPc &&
        (curPc.connectionState === 'connected' ||
          curPc.iceConnectionState === 'connected' ||
          curPc.iceConnectionState === 'completed');
      if (!alreadyLive) {
        setViewerStatus((prev) => (prev === 'live' ? prev : 'requesting'));
        sendWatchStreamRequest();
      }

      const retryTimer = window.setInterval(() => {
        const pc = viewerPcRef.current;
        if (!pc) {
          sendWatchStreamRequest();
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
        const stalled = Date.now() - viewerOfferStartedAtRef.current > 9000;
        if (failed || stalled) {
          sendWatchStreamRequest();
        }
      }, 3000);

      return () => window.clearInterval(retryTimer);
    }
  }, [
    cleanupHost,
    cleanupViewer,
    connectionState,
    localGuestId,
    sendWatchControl,
    sendWatchSet,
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

      // Clean up any previous local stream without stopping the new one
      if (hostStreamRef.current) {
        for (const t of hostStreamRef.current.getTracks()) t.stop();
      }
      hostConfirmedByRoomRef.current = false;
      hostStreamRef.current = stream;
      setLocalStream(stream);
      setIsHostingScreen(true);

      videoTrack.onended = () => {
        cleanupHost(true);
      };

      const label = videoTrack.label?.trim();
      const title = label ? `Live Screen · ${label.slice(0, 38)}` : undefined;
      hostTitleRef.current = title;
      sendWatchSet({
        source: 'screen_share',
        title,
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

  const reconnectScreen = useCallback(() => {
    if (watch?.source === 'screen_share' && localGuestId && watch.hostGuestId !== localGuestId) {
      cleanupViewer();
      setViewerStatus('requesting');
      sendWatchStreamRequest();
    }
  }, [cleanupViewer, localGuestId, sendWatchStreamRequest, watch?.hostGuestId, watch?.source]);

  const clearScreenError = useCallback(() => setScreenError(null), []);

  return {
    isHostingScreen,
    localStream,
    remoteStream,
    viewerStatus,
    screenError,
    startScreenShare,
    stopScreenShare,
    reconnectScreen,
    clearScreenError,
  };
}
