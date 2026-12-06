import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { isValidRulesetId } from '@mahjongnow/engine';
import type { BotSpeedMode, RulesetId, SeatIndex, SeatPresence, VrAvatarStyle } from '@mahjongnow/engine';
import {
  ApiError,
  createRoom,
  fetchSession,
  joinRoom,
  startNextHand,
  startPrivateRoom,
  takeOverBotSeat,
  updateRoomRuleset,
  updateSessionAvatar,
  updateSessionName,
} from './lib/api';
import { useRoomConnection } from './lib/useRoomSocket';
import type { IncomingChaosEvent, IncomingTableReaction } from './lib/useRoomSocket';
import { useVoiceChat } from './lib/useVoiceChat';
import { useTabMusicStream } from './lib/useTabMusicStream';
import { useWatchTogether } from './lib/useWatchTogether';
import { ThemeProvider } from './theme/ThemeContext';
import { LandingView } from './components/LandingView';
import { LobbyView } from './components/LobbyView';
import { GameTable } from './components/GameTable';
import { LearnModal } from './components/LearnModal';
import { TableSettingsModal } from './components/TableSettingsModal';
import { DailyNanikiruModal } from './components/DailyNanikiruModal';
import { TableMusicPanel } from './components/TableMusicPanel';
import { TableVoicePanel } from './components/TableVoicePanel';
import { TableWatchPanel } from './components/TableWatchPanel';

function parseRoomCodeFromPath(pathname: string): string | null {
  const match = /^\/room\/([A-Za-z0-9_-]{3,16})\/?$/.exec(pathname);
  return match ? match[1]!.toUpperCase() : null;
}

function parseInitialSeedParams(): { seed: string | null; ruleset: RulesetId | null } {
  try {
    const params = new URLSearchParams(window.location.search);
    const rawSeed = params.get('seed')?.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '') ?? '';
    const rawRuleset = params.get('ruleset');
    return {
      seed: rawSeed.length >= 3 && rawSeed.length <= 24 ? rawSeed : null,
      ruleset: isValidRulesetId(rawRuleset) ? rawRuleset : null,
    };
  } catch {
    return { seed: null, ruleset: null };
  }
}

const RULESET_STORAGE_KEY = 'mahjongnow:ruleset-v1';

function readInitialRuleset(): RulesetId {
  const fromUrl = parseInitialSeedParams().ruleset;
  if (fromUrl) return fromUrl;
  try {
    const raw = window.localStorage.getItem(RULESET_STORAGE_KEY);
    if (isValidRulesetId(raw)) return raw;
  } catch {
    // ignore
  }
  return 'hk-136-v1';
}

function MahjongNowApp() {
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    parseRoomCodeFromPath(window.location.pathname),
  );
  const [initialSeed, setInitialSeed] = useState<string | null>(() => parseInitialSeedParams().seed);
  const [selectedRuleset, setSelectedRulesetState] = useState<RulesetId>(readInitialRuleset);
  const [guestName, setGuestName] = useState<string>('');
  const [avatarStyle, setAvatarStyle] = useState<VrAvatarStyle>({
    hat: 'propeller',
    face: 'shades',
    shirtHex: '#c0392b',
  });
  const [learnOpen, setLearnOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dailyPuzzleOpen, setDailyPuzzleOpen] = useState(false);
  const [busyMode, setBusyMode] = useState<'solo' | 'private' | 'cage' | null>(null);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  const [roomActionErr, setRoomActionErr] = useState<string | null>(null);
  const [loadingNext, setLoadingNext] = useState(false);
  const [seatReactions, setSeatReactions] = useState<Record<string, IncomingTableReaction>>({});
  const [seatPresences, setSeatPresences] = useState<Record<string, SeatPresence>>({});
  const [chaosEvents, setChaosEvents] = useState<IncomingChaosEvent[]>([]);

  const setSelectedRuleset = useCallback((id: RulesetId) => {
    setSelectedRulesetState(id);
    try {
      window.localStorage.setItem(RULESET_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, []);

  const {
    roomState,
    setRoomState,
    connectionState,
    loadError,
    actionError,
    clearActionError,
    musicError,
    clearMusicError,
    watchError,
    clearWatchError,
    sendAction,
    sendMusicSet,
    sendMusicControl,
    sendMusicStreamRequest,
    sendMusicSignal,
    sendWatchSet,
    sendWatchControl,
    sendWatchStreamRequest,
    sendWatchSignal,
    sendChatMessage,
    sendReaction,
    sendChaosEvent,
    sendAvatarStyle,
    sendVoiceJoin,
    sendVoiceLeave,
    sendVoiceMute,
    sendVoiceSignal,
    sendVoiceAudio,
    sendRaidTrigger,
    sendRaidHide,
    sendRaidBombPass,
    sendRouletteStart,
    sendRoulettePull,
    sendBluffCall,
    sendLoanSharkAccept,
    sendBotSpeed,
    sendWhiteboardStroke,
    sendWhiteboardClear,
    sendPresence,
    setMediaHandlers,
  } = useRoomConnection(roomCode);

  // Clear per-room ephemeral chaos/reaction/presence state when navigating to a different table!
  useEffect(() => {
    setChaosEvents([]);
    setSeatReactions({});
    setSeatPresences({});
  }, [roomCode]);

  const voice = useVoiceChat({
    roomCode,
    connectionState,
    localGuestId: roomState?.viewerGuestId ?? null,
    voiceParticipants: roomState?.voiceParticipants ?? [],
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
    localGuestId: roomState?.viewerGuestId ?? null,
    music: roomState?.music ?? null,
    sendMusicSet,
    sendMusicControl,
    sendMusicStreamRequest,
    sendMusicSignal,
    setMediaHandlers,
  });

  const screenShare = useWatchTogether({
    roomCode,
    connectionState,
    localGuestId: roomState?.viewerGuestId ?? null,
    watch: roomState?.watch ?? null,
    sendWatchSet,
    sendWatchControl,
    sendWatchStreamRequest,
    sendWatchSignal,
    setMediaHandlers,
  });

  // Ephemeral floating banter reaction bubbles & VR Chaos slapstick events
  useEffect(() => {
    setMediaHandlers({
      onTableReaction: (reaction) => {
        setSeatReactions((prev) => ({ ...prev, [reaction.guestId]: reaction }));
        window.setTimeout(() => {
          setSeatReactions((prev) => {
            if (prev[reaction.guestId]?.id !== reaction.id) return prev;
            const copy = { ...prev };
            delete copy[reaction.guestId];
            return copy;
          });
        }, 3200);
      },
      onChaosEvent: (event) => {
        setChaosEvents((prev) => [...prev.slice(-15), event]);
      },
      onSeatPresence: (presence) => {
        setSeatPresences((prev) => {
          if (presence.activity === 'idle') {
            if (!(presence.guestId in prev)) return prev;
            const copy = { ...prev };
            delete copy[presence.guestId];
            return copy;
          }
          return { ...prev, [presence.guestId]: presence };
        });
      },
    });
  }, [setMediaHandlers]);

  // Auto-expire stale peer presence states (> 9s without refresh)
  useEffect(() => {
    const id = window.setInterval(() => {
      const cutoff = Date.now() - 9000;
      setSeatPresences((prev) => {
        let changed = false;
        const next: Record<string, SeatPresence> = {};
        for (const [k, v] of Object.entries(prev)) {
          if (v.updatedAt >= cutoff) {
            next[k] = v;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    }, 2000);
    return () => window.clearInterval(id);
  }, []);

  // Sync browser back/forward navigation
  useEffect(() => {
    const onPopState = () => {
      setRoomCode(parseRoomCodeFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  // Initialize guest session automatically (issues HttpOnly cookie on first visit)
  useEffect(() => {
    void fetchSession()
      .then((profile) => {
        setGuestName(profile.name);
        if (profile.avatarStyle) {
          setAvatarStyle(profile.avatarStyle);
        }
      })
      .catch(() => {
        // Fallback label until next server roundtrip
        setGuestName('Guest');
      });
  }, []);

  useEffect(() => {
    if (roomState?.viewerName) {
      setGuestName(roomState.viewerName);
    }
  }, [roomState?.viewerName]);

  const navigateToRoom = useCallback((code: string) => {
    const upper = code.toUpperCase();
    window.history.pushState({}, '', `/room/${upper}`);
    setRoomCode(upper);
    setRoomActionErr(null);
  }, []);

  const navigateHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setRoomCode(null);
    setRoomActionErr(null);
    setLandingError(null);
  }, []);

  const handleUpdateGuestName = useCallback(async (name: string) => {
    try {
      const updated = await updateSessionName(name);
      setGuestName(updated.name);
    } catch {
      // ignore transient errors
    }
  }, []);

  const handleUpdateAvatarStyle = useCallback(
    async (next: VrAvatarStyle) => {
      setAvatarStyle(next);
      sendAvatarStyle(next);
      try {
        const updated = await updateSessionAvatar(next);
        if (updated.avatarStyle) {
          setAvatarStyle(updated.avatarStyle);
        }
      } catch {
        // WS avatar_set already applied live
      }
    },
    [sendAvatarStyle],
  );

  const handlePlaySolo = useCallback(async () => {
    setBusyMode('solo');
    setLandingError(null);
    try {
      const created = await createRoom('solo', guestName, selectedRuleset);
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to start solo table.');
    } finally {
      setBusyMode(null);
    }
  }, [guestName, selectedRuleset, navigateToRoom, setRoomState]);

  const handleCreatePrivate = useCallback(async () => {
    setBusyMode('private');
    setLandingError(null);
    try {
      const created = await createRoom('private', guestName, selectedRuleset);
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to create private table.');
    } finally {
      setBusyMode(null);
    }
  }, [guestName, selectedRuleset, navigateToRoom, setRoomState]);

  const handleStartCageMatch = useCallback(async () => {
    setBusyMode('cage');
    setLandingError(null);
    try {
      const created = await createRoom('cage', guestName, selectedRuleset, { botSpeed: 'snappy' });
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to launch AI Chaos Cage Match.');
    } finally {
      setBusyMode(null);
    }
  }, [guestName, selectedRuleset, navigateToRoom, setRoomState]);

  const handleReplaySeed = useCallback(
    async (seed: string, rulesetId?: RulesetId) => {
      const targetRuleset = rulesetId ?? selectedRuleset;
      setBusyMode('solo');
      setLandingError(null);
      setRoomActionErr(null);
      try {
        const created = await createRoom('solo', guestName, targetRuleset, { seed });
        setInitialSeed(null);
        setSelectedRuleset(targetRuleset);
        setRoomState(created);
        navigateToRoom(created.roomCode);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to launch seeded wall replay.';
        setLandingError(msg);
        setRoomActionErr(msg);
      } finally {
        setBusyMode(null);
      }
    },
    [guestName, selectedRuleset, navigateToRoom, setRoomState, setSelectedRuleset],
  );

  const handleTakeOverBotSeat = useCallback(
    async (seat?: SeatIndex) => {
      if (!roomCode) return;
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await takeOverBotSeat(roomCode, { seat, name: guestName });
        setRoomState(updated);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not take over bot seat.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, guestName, setRoomState],
  );

  const handleChangeBotSpeed = useCallback(
    (speed: BotSpeedMode) => {
      sendBotSpeed(speed);
    },
    [sendBotSpeed],
  );

  const handleChangeLobbyRuleset = useCallback(
    async (nextRuleset: RulesetId) => {
      if (!roomCode) return;
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await updateRoomRuleset(roomCode, nextRuleset);
        setRoomState(updated);
        setSelectedRuleset(nextRuleset);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not switch ruleset.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState, setSelectedRuleset],
  );

  const handleJoinSeat = useCallback(
    async (seat?: SeatIndex, customName?: string) => {
      if (!roomCode) return;
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const joined = await joinRoom(roomCode, {
          seat,
          name: customName?.trim() ? customName.trim() : undefined,
        });
        setRoomState(joined);
      } catch (err: unknown) {
        if (err instanceof ApiError) {
          setRoomActionErr(err.message);
          if (err.state) setRoomState(err.state);
        } else {
          setRoomActionErr('Could not join seat. Please try again.');
        }
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState],
  );

  const handleStartPrivate = useCallback(async () => {
    if (!roomCode) return;
    setRoomActionBusy(true);
    setRoomActionErr(null);
    try {
      const started = await startPrivateRoom(roomCode);
      setRoomState(started);
    } catch (err: unknown) {
      setRoomActionErr(err instanceof Error ? err.message : 'Could not start table.');
    } finally {
      setRoomActionBusy(false);
    }
  }, [roomCode, setRoomState]);

  const handleNextHand = useCallback(async () => {
    if (!roomCode) return;
    setLoadingNext(true);
    try {
      const next = await startNextHand(roomCode);
      setRoomState(next);
    } catch (err: unknown) {
      setRoomActionErr(err instanceof Error ? err.message : 'Could not deal next hand.');
    } finally {
      setLoadingNext(false);
    }
  }, [roomCode, setRoomState]);

  const videoStreamsByGuestId = useMemo(() => {
    const map: Record<string, MediaStream> = { ...voice.remoteVideoStreams };
    if (voice.localVideoStream && roomState?.viewerGuestId) {
      map[roomState.viewerGuestId] = voice.localVideoStream;
    }
    return map;
  }, [voice.remoteVideoStreams, voice.localVideoStream, roomState?.viewerGuestId]);

  const roomMediaControls = roomState ? (
    <>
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
        localMicLevel={voice.localMicLevel}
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
    </>
  ) : null;

  return (
    <div className="mj-app-root">
      {!roomCode ? (
        <LandingView
          guestName={guestName}
          selectedRuleset={selectedRuleset}
          onSelectRuleset={setSelectedRuleset}
          onUpdateGuestName={handleUpdateGuestName}
          onPlaySolo={handlePlaySolo}
          onCreatePrivate={handleCreatePrivate}
          onStartCageMatch={handleStartCageMatch}
          onReplaySeed={handleReplaySeed}
          initialSeed={initialSeed}
          onClearInitialSeed={() => setInitialSeed(null)}
          onJoinRoomCode={navigateToRoom}
          onOpenDailyPuzzle={() => setDailyPuzzleOpen(true)}
          onOpenLearn={() => setLearnOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          busyMode={busyMode}
          error={landingError}
        />
      ) : loadError ? (
        <div className="mj-error-screen">
          <div className="mj-error-card">
            <AlertCircle size={32} />
            <h1>{loadError.reason === 'not_found' ? 'Invite Link Invalid' : 'Unable to Load Table'}</h1>
            <p>{loadError.message}</p>
            <button type="button" className="mj-btn mj-btn--primary" onClick={navigateHome}>
              <ArrowLeft size={16} />
              <span>Return to MahjongNOW</span>
            </button>
          </div>
        </div>
      ) : !roomState ? (
        <div className="mj-loading-screen">
          <div className="mj-loader-tile">中</div>
          <p>Connecting to table {roomCode}…</p>
        </div>
      ) : roomState.status === 'lobby' ? (
        <LobbyView
          room={roomState}
          guestName={guestName}
          avatarStyle={avatarStyle}
          onUpdateGuestName={handleUpdateGuestName}
          onUpdateAvatarStyle={handleUpdateAvatarStyle}
          onJoinSeat={handleJoinSeat}
          onStartTable={handleStartPrivate}
          onChangeRuleset={handleChangeLobbyRuleset}
          onGoHome={navigateHome}
          onOpenLearn={() => setLearnOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          mediaControls={roomMediaControls}
          onSendChat={sendChatMessage}
          actionBusy={roomActionBusy}
          error={roomActionErr}
        />
      ) : (
        <GameTable
          key={roomState.roomCode}
          room={roomState}
          connectionState={connectionState}
          actionError={actionError ?? roomActionErr}
          onClearActionError={() => {
            clearActionError();
            setRoomActionErr(null);
          }}
          onAction={sendAction}
          onNextHand={handleNextHand}
          onGoHome={navigateHome}
          onOpenLearn={() => setLearnOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          mediaControls={roomMediaControls}
          speakingGuestIds={voice.speakingGuestIds}
          videoStreamsByGuestId={videoStreamsByGuestId}
          seatReactions={seatReactions}
          seatPresences={seatPresences}
          chaosEvents={chaosEvents}
          avatarStyle={avatarStyle}
          onUpdateAvatarStyle={handleUpdateAvatarStyle}
          onSendChat={sendChatMessage}
          onSendReaction={sendReaction}
          onSendChaos={sendChaosEvent}
          onSendPresence={sendPresence}
          onSendWhiteboardStroke={sendWhiteboardStroke}
          onSendWhiteboardClear={sendWhiteboardClear}
          onTakeOverBotSeat={handleTakeOverBotSeat}
          onTriggerRaid={sendRaidTrigger}
          onRaidHide={sendRaidHide}
          onPassRaidBomb={sendRaidBombPass}
          onStartRoulette={sendRouletteStart}
          onPullRoulette={sendRoulettePull}
          onCallBluff={sendBluffCall}
          onAcceptLoanShark={sendLoanSharkAccept}
          onChangeBotSpeed={handleChangeBotSpeed}
          onVoiceEffect={voice.triggerVoiceEffect}
          onReplaySeed={handleReplaySeed}
          onToggleVoiceMute={voice.inVoice ? voice.toggleMute : undefined}
          loadingNext={loadingNext}
          takingSeat={roomActionBusy}
        />
      )}

      <DailyNanikiruModal open={dailyPuzzleOpen} onClose={() => setDailyPuzzleOpen(false)} />
      <LearnModal
        open={learnOpen}
        onClose={() => setLearnOpen(false)}
        activeRuleset={roomState?.rulesetId ?? selectedRuleset}
      />
      <TableSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <MahjongNowApp />
    </ThemeProvider>
  );
}
