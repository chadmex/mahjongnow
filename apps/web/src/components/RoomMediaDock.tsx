import React, { Suspense, lazy, useEffect, useMemo } from 'react';
import type { ClientRoomState } from '@mahjongnow/engine';
import type { ConnectionState, useRoomConnection } from '../lib/useRoomSocket';
import { useVoiceChat } from '../lib/useVoiceChat';
import { useTabMusicStream } from '../lib/useTabMusicStream';
import { useWatchTogether } from '../lib/useWatchTogether';

const TableWatchPanel = lazy(() =>
  import('./TableWatchPanel').then((m) => ({ default: m.TableWatchPanel })),
);
const TableMusicPanel = lazy(() =>
  import('./TableMusicPanel').then((m) => ({ default: m.TableMusicPanel })),
);
const TableVoicePanel = lazy(() =>
  import('./TableVoicePanel').then((m) => ({ default: m.TableVoicePanel })),
);

export interface RoomVoiceBridge {
  speakingGuestIds: Set<string>;
  videoStreamsByGuestId: Record<string, MediaStream>;
  inVoice: boolean;
  toggleMute: () => void;
  triggerVoiceEffect: (effect: 'normal' | 'helium' | 'demon', durationMs?: number) => void;
}

type RoomConn = ReturnType<typeof useRoomConnection>;

export interface RoomMediaDockProps {
  roomCode: string;
  roomState: ClientRoomState;
  connectionState: ConnectionState;
  musicError: RoomConn['musicError'];
  clearMusicError: RoomConn['clearMusicError'];
  watchError: RoomConn['watchError'];
  clearWatchError: RoomConn['clearWatchError'];
  sendMusicSet: RoomConn['sendMusicSet'];
  sendMusicControl: RoomConn['sendMusicControl'];
  sendMusicStreamRequest: RoomConn['sendMusicStreamRequest'];
  sendMusicSignal: RoomConn['sendMusicSignal'];
  sendWatchSet: RoomConn['sendWatchSet'];
  sendWatchControl: RoomConn['sendWatchControl'];
  sendWatchStreamRequest: RoomConn['sendWatchStreamRequest'];
  sendWatchSignal: RoomConn['sendWatchSignal'];
  sendVoiceJoin: RoomConn['sendVoiceJoin'];
  sendVoiceLeave: RoomConn['sendVoiceLeave'];
  sendVoiceMute: RoomConn['sendVoiceMute'];
  sendVoiceSignal: RoomConn['sendVoiceSignal'];
  sendVoiceAudio: RoomConn['sendVoiceAudio'];
  setMediaHandlers: RoomConn['setMediaHandlers'];
  onVoiceBridgeChange: (bridge: RoomVoiceBridge) => void;
  autoOpenTrigger?: 'music' | 'watch' | 'cam' | null;
  onAutoOpenConsumed?: () => void;
}

export function RoomMediaDock({
  roomCode,
  roomState,
  connectionState,
  musicError,
  clearMusicError,
  watchError,
  clearWatchError,
  sendMusicSet,
  sendMusicControl,
  sendMusicStreamRequest,
  sendMusicSignal,
  sendWatchSet,
  sendWatchControl,
  sendWatchStreamRequest,
  sendWatchSignal,
  sendVoiceJoin,
  sendVoiceLeave,
  sendVoiceMute,
  sendVoiceSignal,
  sendVoiceAudio,
  setMediaHandlers,
  onVoiceBridgeChange,
  autoOpenTrigger,
  onAutoOpenConsumed,
}: RoomMediaDockProps) {
  const voice = useVoiceChat({
    roomCode,
    connectionState,
    localGuestId: roomState.viewerGuestId,
    voiceParticipants: roomState.voiceParticipants,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceMute,
    sendVoiceSignal,
    sendVoiceAudio,
    setMediaHandlers,
  });

  const tabDj = useTabMusicStream({
    roomCode,
    connectionState,
    localGuestId: roomState.viewerGuestId,
    music: roomState.music,
    sendMusicSet,
    sendMusicControl,
    sendMusicStreamRequest,
    sendMusicSignal,
    setMediaHandlers,
  });

  const screenShare = useWatchTogether({
    roomCode,
    connectionState,
    localGuestId: roomState.viewerGuestId,
    watch: roomState.watch,
    sendWatchSet,
    sendWatchControl,
    sendWatchStreamRequest,
    sendWatchSignal,
    setMediaHandlers,
  });

  const videoStreamsByGuestId = useMemo(() => {
    const map: Record<string, MediaStream> = { ...voice.remoteVideoStreams };
    if (voice.localVideoStream && roomState.viewerGuestId) {
      map[roomState.viewerGuestId] = voice.localVideoStream;
    }
    return map;
  }, [voice.remoteVideoStreams, voice.localVideoStream, roomState.viewerGuestId]);

  useEffect(() => {
    onVoiceBridgeChange({
      speakingGuestIds: voice.speakingGuestIds,
      videoStreamsByGuestId,
      inVoice: voice.inVoice,
      toggleMute: voice.toggleMute,
      triggerVoiceEffect: voice.triggerVoiceEffect,
    });
  }, [
    onVoiceBridgeChange,
    voice.speakingGuestIds,
    videoStreamsByGuestId,
    voice.inVoice,
    voice.toggleMute,
    voice.triggerVoiceEffect,
  ]);

  // If the solo user tapped a stub trigger (e.g. Music), click the real button once the lazy chunk mounts!
  useEffect(() => {
    if (!autoOpenTrigger) return;
    let attempts = 0;
    let timer = 0;
    const tryClick = () => {
      const btn = document.querySelector<HTMLButtonElement>(
        `[data-media-trigger="${autoOpenTrigger}"]:not([data-media-stub])`,
      );
      if (btn) {
        btn.click();
        onAutoOpenConsumed?.();
        return;
      }
      if (attempts < 12) {
        attempts += 1;
        timer = window.setTimeout(tryClick, 80);
      } else {
        onAutoOpenConsumed?.();
      }
    };
    timer = window.setTimeout(tryClick, 40);
    return () => window.clearTimeout(timer);
  }, [autoOpenTrigger, onAutoOpenConsumed]);

  return (
    <Suspense fallback={null}>
      <TableWatchPanel
        watch={roomState.watch}
        watchError={watchError}
        onClearWatchError={clearWatchError}
        onSetWatch={sendWatchSet}
        onControlWatch={sendWatchControl}
        screenShare={screenShare}
      />
      <TableMusicPanel
        music={roomState.music}
        musicError={musicError}
        onClearMusicError={clearMusicError}
        onSetMusic={sendMusicSet}
        onControlMusic={sendMusicControl}
        tabDj={tabDj}
      />
      <TableVoicePanel
        localGuestId={roomState.viewerGuestId}
        voiceParticipants={roomState.voiceParticipants}
        inVoice={voice.inVoice}
        isMuted={voice.isMuted}
        isCameraOn={voice.isCameraOn}
        cameraBusy={voice.cameraBusy}
        joining={voice.joining}
        voiceError={voice.voiceError}
        audioBlocked={voice.audioBlocked}
        subscribeMicLevel={voice.subscribeMicLevel}
        peerStates={voice.peerStates}
        txPackets={voice.txPackets}
        rxPackets={voice.rxPackets}
        forceRelay={voice.forceRelay}
        loopbackTesting={voice.loopbackTesting}
        voiceEffect={voice.voiceEffect}
        speakingGuestIds={voice.speakingGuestIds}
        mutedPeerIds={voice.mutedPeerIds}
        onJoinVoice={() => void voice.joinVoice()}
        onLeaveVoice={voice.leaveVoice}
        onToggleMute={voice.toggleMute}
        onToggleCamera={() => void voice.toggleCamera()}
        onTogglePeerLocalMute={voice.togglePeerLocalMute}
        onToggleForceRelay={voice.toggleForceRelay}
        onUnlockAudio={voice.unlockAudio}
        onTestSpeakers={voice.testSpeakers}
        onTestMicLoopback={voice.testMicLoopback}
        onReconnectVoice={voice.reconnectVoicePeers}
        onClearVoiceError={voice.clearVoiceError}
      />
    </Suspense>
  );
}
