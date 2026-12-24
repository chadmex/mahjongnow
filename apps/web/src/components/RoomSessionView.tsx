import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import type {
  BotSpeedMode,
  ClientRoomState,
  DiceMaterialId,
  DiceRollEvent,
  DiceThrowStyle,
  MatchIntegrityMode,
  OramaSkillLevel,
  RulesetId,
  SeatIndex,
  SeatPresence,
  StakeTierId,
  TurnTimerPreset,
  VrAvatarStyle,
  WalletSummary,
} from '@mahjongnow/engine';
import {
  ApiError,
  joinRoom,
  startNextHand,
  startPrivateRoom,
  takeOverBotSeat,
  updateRoomEconomy,
  updateRoomRuleset,
  updateRoomSettings,
  updateSessionAvatar,
  voteRoomRematch,
} from '../lib/api';
import { useLocale } from '../lib/i18n';
import { useRoomConnection } from '../lib/useRoomSocket';
import type { IncomingChaosEvent, IncomingTableReaction } from '../lib/useRoomSocket';
import { useVoiceChat } from '../lib/useVoiceChat';
import { useTabMusicStream } from '../lib/useTabMusicStream';
import { useWatchTogether } from '../lib/useWatchTogether';
import { useTheme } from '../theme/ThemeContext';
import type { ParlorLedgerTab } from './ParlorLedgerModal';
import { TableMusicPanel } from './TableMusicPanel';
import { TableVoicePanel } from './TableVoicePanel';
import { TableWatchPanel } from './TableWatchPanel';

export const loadGameTable = () => import('./GameTable');
export const loadLobbyView = () => import('./LobbyView');
export const loadMahjongTable3D = () => import('./three/MahjongTable3D');

const GameTable = lazy(() => loadGameTable().then((m) => ({ default: m.GameTable })));
const LobbyView = lazy(() => loadLobbyView().then((m) => ({ default: m.LobbyView })));

export interface RoomSessionViewProps {
  roomCode: string;
  initialRoom: ClientRoomState | null;
  guestName: string;
  wallet: WalletSummary | null;
  avatarStyle: VrAvatarStyle;
  onSyncGuestName: (name: string) => void;
  onSyncWallet: (wallet: WalletSummary) => void;
  onSyncActiveRuleset: (rulesetId: RulesetId) => void;
  onUpdateGuestName: (name: string) => Promise<void>;
  onUpdateAvatarStyleLocal: (next: VrAvatarStyle) => void;
  onSelectedRulesetChange: (id: RulesetId) => void;
  onSelectedStakeTierChange: (id: StakeTierId) => void;
  onSelectedIntegrityModeChange: (mode: MatchIntegrityMode) => void;
  onSelectedTurnTimerChange: (preset: TurnTimerPreset) => void;
  onSelectedOramaLevelChange: (level: OramaSkillLevel) => void;
  onReplaySeed: (seed: string, rulesetId?: RulesetId) => Promise<void>;
  onOpenLedger: (tab?: ParlorLedgerTab) => void;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  hideSponsor: boolean;
}

export function RoomSessionView({
  roomCode,
  initialRoom,
  guestName,
  wallet,
  avatarStyle,
  onSyncGuestName,
  onSyncWallet,
  onSyncActiveRuleset,
  onUpdateGuestName,
  onUpdateAvatarStyleLocal,
  onSelectedRulesetChange,
  onSelectedStakeTierChange,
  onSelectedIntegrityModeChange,
  onSelectedTurnTimerChange,
  onSelectedOramaLevelChange,
  onReplaySeed,
  onOpenLedger,
  onGoHome,
  onOpenLearn,
  onOpenSettings,
  hideSponsor,
}: RoomSessionViewProps) {
  const { theme } = useTheme();
  const { pick } = useLocale();
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  const [roomActionErr, setRoomActionErr] = useState<string | null>(null);
  const [loadingNext, setLoadingNext] = useState(false);
  const [seatReactions, setSeatReactions] = useState<Record<string, IncomingTableReaction>>({});
  const [seatPresences, setSeatPresences] = useState<Record<string, SeatPresence>>({});
  const [chaosEvents, setChaosEvents] = useState<IncomingChaosEvent[]>([]);
  const [liveDiceRoll, setLiveDiceRoll] = useState<DiceRollEvent | null>(null);
  const nextHandBusyRef = useRef(false);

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
    sendTurnTimerPreset,
    sendTurnExtend,
    sendDiceThrow,
    sendWhiteboardStroke,
    sendWhiteboardClear,
    sendPresence,
    setMediaHandlers,
  } = useRoomConnection(roomCode, initialRoom);

  // Preload GameTable + 3D renderer in parallel with initial room fetch/WS handshake!
  useEffect(() => {
    void loadGameTable().catch(() => {});
    if (theme.perspective === 'webgl-3d') {
      void loadMahjongTable3D().catch(() => {});
    }
  }, [roomCode, theme.perspective]);

  useEffect(() => {
    setChaosEvents([]);
    setSeatReactions({});
    setSeatPresences({});
    setLiveDiceRoll(null);
    setRoomActionErr(null);
  }, [roomCode]);

  useEffect(() => {
    if (roomState?.viewerWallet) {
      onSyncWallet(roomState.viewerWallet);
    }
  }, [roomState?.viewerWallet, onSyncWallet]);

  useEffect(() => {
    if (roomState?.viewerName) {
      onSyncGuestName(roomState.viewerName);
    }
  }, [roomState?.viewerName, onSyncGuestName]);

  useEffect(() => {
    if (roomState?.rulesetId) {
      onSyncActiveRuleset(roomState.rulesetId);
    }
  }, [roomState?.rulesetId, onSyncActiveRuleset]);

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
      onDiceRoll: (roll) => {
        setLiveDiceRoll(roll);
      },
      onSeatPresence: (presence) => {
        setSeatPresences((prev) => {
          if (presence.activity === 'idle' && presence.hoverSlot == null) {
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

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.hidden) return;
      const cutoff = Date.now() - 9000;
      setSeatPresences((prev) => {
        const keys = Object.keys(prev);
        if (keys.length === 0) return prev;
        let changed = false;
        const next: Record<string, SeatPresence> = {};
        for (const k of keys) {
          const v = prev[k]!;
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
  }, [roomCode]);

  const handleUpdateAvatarStyle = useCallback(
    async (next: VrAvatarStyle) => {
      onUpdateAvatarStyleLocal(next);
      sendAvatarStyle(next);
      try {
        const updated = await updateSessionAvatar(next);
        if (updated.avatarStyle) {
          onUpdateAvatarStyleLocal(updated.avatarStyle);
        }
      } catch {
        // WS avatar_set already applied live
      }
    },
    [onUpdateAvatarStyleLocal, sendAvatarStyle],
  );

  const handleChangeLobbySettings = useCallback(
    async (input: {
      turnTimerPreset?: TurnTimerPreset;
      oramaLevel?: OramaSkillLevel;
      isPublic?: boolean;
    }) => {
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await updateRoomSettings(roomCode, input);
        setRoomState(updated);
        if (input.turnTimerPreset) onSelectedTurnTimerChange(input.turnTimerPreset);
        if (input.oramaLevel) onSelectedOramaLevelChange(input.oramaLevel);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not update table settings.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState, onSelectedTurnTimerChange, onSelectedOramaLevelChange],
  );

  const handleChangeTurnTimer = useCallback(
    (preset: TurnTimerPreset, oramaLevel?: OramaSkillLevel) => {
      onSelectedTurnTimerChange(preset);
      if (oramaLevel) onSelectedOramaLevelChange(oramaLevel);
      sendTurnTimerPreset(preset, oramaLevel);
    },
    [sendTurnTimerPreset, onSelectedTurnTimerChange, onSelectedOramaLevelChange],
  );

  const handleThrowDice = useCallback(
    (input: {
      diceCount?: 2 | 3;
      power?: number;
      angle?: number;
      spin?: number;
      style?: DiceThrowStyle;
      material?: DiceMaterialId;
      desiredDice?: number[];
    }) => {
      void sendDiceThrow(input);
    },
    [sendDiceThrow],
  );

  const handleTakeOverBotSeat = useCallback(
    async (seat?: SeatIndex) => {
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
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await updateRoomRuleset(roomCode, nextRuleset);
        setRoomState(updated);
        onSelectedRulesetChange(nextRuleset);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not switch ruleset.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState, onSelectedRulesetChange],
  );

  const handleChangeLobbyEconomy = useCallback(
    async (input: { stakeTier?: StakeTierId; integrityMode?: MatchIntegrityMode }) => {
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await updateRoomEconomy(roomCode, input);
        setRoomState(updated);
        if (input.stakeTier) onSelectedStakeTierChange(input.stakeTier);
        if (input.integrityMode) onSelectedIntegrityModeChange(input.integrityMode);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not update parlor stakes.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState, onSelectedStakeTierChange, onSelectedIntegrityModeChange],
  );

  const handleVoteRematch = useCallback(
    async (ready: boolean, doubleStakes = false) => {
      setLoadingNext(true);
      try {
        const updated = await voteRoomRematch(roomCode, { ready, doubleStakes });
        setRoomState(updated);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not submit rematch vote.');
      } finally {
        setLoadingNext(false);
      }
    },
    [roomCode, setRoomState],
  );

  const handleJoinSeat = useCallback(
    async (seat?: SeatIndex, customName?: string) => {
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
    if (nextHandBusyRef.current) return;
    nextHandBusyRef.current = true;
    setLoadingNext(true);
    try {
      const next = await startNextHand(roomCode);
      setRoomState(next);
    } catch (err: unknown) {
      setRoomActionErr(err instanceof Error ? err.message : 'Could not deal next hand.');
    } finally {
      nextHandBusyRef.current = false;
      setLoadingNext(false);
    }
  }, [roomCode, setRoomState]);

  const handleReplaySeedFromRoom = useCallback(
    async (seed: string, rulesetId?: RulesetId) => {
      setRoomActionErr(null);
      try {
        await onReplaySeed(seed, rulesetId);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Unable to launch seeded wall replay.');
      }
    },
    [onReplaySeed],
  );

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
    </>
  ) : null;

  if (loadError) {
    return (
      <div className="mj-error-screen">
        <div className="mj-error-card">
          <AlertCircle size={32} />
          <h1>{loadError.reason === 'not_found' ? 'Invite Link Invalid' : 'Unable to Load Table'}</h1>
          <p>{loadError.message}</p>
          <button type="button" className="mj-btn mj-btn--primary" onClick={onGoHome}>
            <ArrowLeft size={16} />
            <span>Return to MahjongNOW</span>
          </button>
        </div>
      </div>
    );
  }

  if (!roomState) {
    return (
      <div className="mj-loading-screen">
        <div className="mj-loader-tile">中</div>
        <p>Opening table {roomCode}…</p>
      </div>
    );
  }

  if (roomState.status === 'lobby') {
    return (
      <Suspense
        fallback={
          <div className="mj-loading-screen">
            <div className="mj-loader-tile">中</div>
            <p>{pick(`Opening parlor ${roomCode}…`, `Membuka meja ${roomCode}…`)}</p>
          </div>
        }
      >
        <LobbyView
          room={roomState}
          guestName={guestName}
          wallet={wallet}
          avatarStyle={avatarStyle}
          onUpdateGuestName={onUpdateGuestName}
          onUpdateAvatarStyle={handleUpdateAvatarStyle}
          onJoinSeat={handleJoinSeat}
          onStartTable={handleStartPrivate}
          onChangeRuleset={handleChangeLobbyRuleset}
          onChangeEconomy={handleChangeLobbyEconomy}
          onChangeSettings={handleChangeLobbySettings}
          onOpenLedger={onOpenLedger}
          onGoHome={onGoHome}
          onOpenLearn={onOpenLearn}
          onOpenSettings={onOpenSettings}
          mediaControls={roomMediaControls}
          onSendChat={sendChatMessage}
          actionBusy={roomActionBusy}
          error={roomActionErr}
          hideSponsor={hideSponsor}
        />
      </Suspense>
    );
  }

  return (
    <Suspense
      fallback={
        <div className="mj-loading-screen">
          <div className="mj-loader-tile">發</div>
          <p>{pick(`Setting tiles for ${roomCode}…`, `Menyusun ubin meja ${roomCode}…`)}</p>
        </div>
      }
    >
      <GameTable
        key={roomState.roomCode}
        room={roomState}
        wallet={wallet}
        onOpenLedger={onOpenLedger}
        onVoteRematch={handleVoteRematch}
        connectionState={connectionState}
        actionError={actionError ?? roomActionErr}
        onClearActionError={() => {
          clearActionError();
          setRoomActionErr(null);
        }}
        onAction={sendAction}
        onNextHand={handleNextHand}
        onGoHome={onGoHome}
        onOpenLearn={onOpenLearn}
        onOpenSettings={onOpenSettings}
        mediaControls={roomMediaControls}
        speakingGuestIds={voice.speakingGuestIds}
        videoStreamsByGuestId={videoStreamsByGuestId}
        seatReactions={seatReactions}
        seatPresences={seatPresences}
        chaosEvents={chaosEvents}
        liveDiceRoll={liveDiceRoll ?? roomState.lastDiceRoll ?? roomState.hand?.diceRoll ?? null}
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
        onChangeTurnTimer={handleChangeTurnTimer}
        onExtendTurn={sendTurnExtend}
        onThrowDice={handleThrowDice}
        onVoiceEffect={voice.triggerVoiceEffect}
        onReplaySeed={handleReplaySeedFromRoom}
        onToggleVoiceMute={voice.inVoice ? voice.toggleMute : undefined}
        loadingNext={loadingNext}
        takingSeat={roomActionBusy}
        hideSponsor={hideSponsor}
      />
    </Suspense>
  );
}
