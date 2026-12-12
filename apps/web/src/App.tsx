import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import { isValidRulesetId } from '@mahjongnow/engine';
import type {
  BotSpeedMode,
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
  createRoom,
  fetchLiveRooms,
  fetchResumeSeat,
  type ResumeSeat,
  fetchSession,
  joinRoom,
  startNextHand,
  startPrivateRoom,
  takeOverBotSeat,
  updateRoomEconomy,
  updateRoomRuleset,
  updateRoomSettings,
  updateSessionAvatar,
  updateSessionName,
  verifyStripeCheckout,
  voteRoomRematch,
} from './lib/api';
import { LocaleProvider, useLocale } from './lib/i18n';
import { useRoomConnection } from './lib/useRoomSocket';
import type { IncomingChaosEvent, IncomingTableReaction } from './lib/useRoomSocket';
import { useVoiceChat } from './lib/useVoiceChat';
import { useTabMusicStream } from './lib/useTabMusicStream';
import { useWatchTogether } from './lib/useWatchTogether';
import { ThemeProvider } from './theme/ThemeContext';
import { LandingView } from './components/LandingView';
import type { ParlorLedgerTab } from './components/ParlorLedgerModal';
import { TableMusicPanel } from './components/TableMusicPanel';
import { TableVoicePanel } from './components/TableVoicePanel';
import { TableWatchPanel } from './components/TableWatchPanel';

const PracticeTable = lazy(() => import('./components/PracticeTable').then(m => ({ default: m.PracticeTable })));
const loadGameTable = () => import('./components/GameTable');
const GameTable = lazy(() => loadGameTable().then((m) => ({ default: m.GameTable })));
const LobbyView = lazy(() =>
  import('./components/LobbyView').then((m) => ({ default: m.LobbyView })),
);
const LearnModal = lazy(() =>
  import('./components/LearnModal').then((m) => ({ default: m.LearnModal })),
);
const TableSettingsModal = lazy(() =>
  import('./components/TableSettingsModal').then((m) => ({ default: m.TableSettingsModal })),
);
const DailyNanikiruModal = lazy(() =>
  import('./components/DailyNanikiruModal').then((m) => ({ default: m.DailyNanikiruModal })),
);
const ParlorLedgerModal = lazy(() =>
  import('./components/ParlorLedgerModal').then((m) => ({ default: m.ParlorLedgerModal })),
);
const LiveTablesModal = lazy(() =>
  import('./components/LiveTablesModal').then((m) => ({ default: m.LiveTablesModal })),
);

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

function MahjongNowApp({ practice, setPractice }: { practice: boolean; setPractice: (active: boolean) => void }) {
  const { pick } = useLocale();
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    parseRoomCodeFromPath(window.location.pathname),
  );
  const [initialSeed, setInitialSeed] = useState<string | null>(() => parseInitialSeedParams().seed);
  const [selectedRuleset, setSelectedRulesetState] = useState<RulesetId>(() =>
    readInitialRuleset(),
  );
  const [selectedTurnTimer, setSelectedTurnTimer] = useState<TurnTimerPreset>(() =>
    readInitialRuleset() === 'orama-18' ? 'orama_beginner' : 'standard',
  );
  const [selectedOramaLevel, setSelectedOramaLevel] = useState<OramaSkillLevel>('pemula');
  const [selectedStakeTier, setSelectedStakeTier] = useState<StakeTierId>('mong_kok');
  const [selectedIntegrityMode, setSelectedIntegrityMode] =
    useState<MatchIntegrityMode>('parlor_stakes');
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [emailEnabled, setEmailEnabled] = useState(false);
  const [emailPreview, setEmailPreview] = useState(false);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === 'mahjongnow.identity') window.location.reload();
    };
    window.addEventListener('storage', changed);
    return () => window.removeEventListener('storage', changed);
  }, []);
  const [guestName, setGuestName] = useState<string>('');
  const [wallet, setWallet] = useState<WalletSummary | null>(null);
  const [avatarStyle, setAvatarStyle] = useState<VrAvatarStyle>({
    hat: 'straw',
    face: 'shades',
    shirtHex: '#b8322a',
  });
  const [learnOpen, setLearnOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [dailyPuzzleOpen, setDailyPuzzleOpen] = useState(false);
  const [ledgerOpen, setLedgerOpen] = useState(false);
  const [liveTablesOpen, setLiveTablesOpen] = useState(false);
  const [liveRoomCount, setLiveRoomCount] = useState<number>(0);
  const [ledgerTab, setLedgerTab] = useState<ParlorLedgerTab>('passbook');
  const [busyMode, setBusyMode] = useState<'solo' | 'private' | 'cage' | null>(null);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  const [roomActionErr, setRoomActionErr] = useState<string | null>(null);
  const [loadingNext, setLoadingNext] = useState(false);
  const [seatReactions, setSeatReactions] = useState<Record<string, IncomingTableReaction>>({});
  const [seatPresences, setSeatPresences] = useState<Record<string, SeatPresence>>({});
  const [chaosEvents, setChaosEvents] = useState<IncomingChaosEvent[]>([]);
  const [liveDiceRoll, setLiveDiceRoll] = useState<DiceRollEvent | null>(null);

  // Prefetch the controls, without WebGL, right after Landing paints so clicking Sit & Deal opens instantly
  useEffect(() => {
    if (roomCode) {
      void loadGameTable();
      return;
    }
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(() => void loadGameTable(), { timeout: 1800 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(() => void loadGameTable(), 1200);
    return () => window.clearTimeout(timer);
  }, [roomCode]);

  const openLedger = useCallback((tab: ParlorLedgerTab = 'passbook') => {
    setLedgerTab(tab);
    setLedgerOpen(true);
  }, []);

  const setSelectedRuleset = useCallback((id: RulesetId) => {
    setSelectedRulesetState(id);
    setSelectedTurnTimer((prev) => {
      if (id === 'orama-18' && (prev === 'standard' || prev === 'blitz')) {
        return selectedOramaLevel === 'kejuaraan' ? 'orama_pro' : 'orama_beginner';
      }
      if (id !== 'orama-18' && (prev === 'orama_pro' || prev === 'orama_beginner')) {
        return 'standard';
      }
      return prev;
    });
    try {
      window.localStorage.setItem(RULESET_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  }, [selectedOramaLevel]);

  const handleSelectOramaLevel = useCallback((level: OramaSkillLevel) => {
    setSelectedOramaLevel(level);
    setSelectedTurnTimer((prev) => {
      if (prev === 'off') return prev;
      return level === 'kejuaraan' ? 'orama_pro' : 'orama_beginner';
    });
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
    sendTurnTimerPreset,
    sendTurnExtend,
    sendDiceThrow,
    sendWhiteboardStroke,
    sendWhiteboardClear,
    sendPresence,
    setMediaHandlers,
  } = useRoomConnection(roomCode);

  const [resume, setResume] = useState<ResumeSeat | null>(null);
  const [checkingSeat, setCheckingSeat] = useState(false);
  useEffect(() => {
    const key = 'mahjongnow.lastSeat';
    let generation = 0;
    setCheckingSeat(false);
    try {
      if (roomCode) {
        setResume(null);
        if (roomState?.roomCode === roomCode && roomState.viewerSeat !== null) {
          localStorage.setItem(key, roomCode);
        }
        return;
      }
    } catch {
      // Storage is optional in private browsing.
    }
    if (roomCode || !guestName) return;
    const refresh = async (event?: Event) => {
      if (event?.type === 'visibilitychange' && document.hidden) return;
      const request = ++generation;
      try {
        const code = localStorage.getItem(key);
        if (!code) return setResume(null);
        const seat = await fetchResumeSeat(code);
        if (request !== generation || localStorage.getItem(key) !== code) return;
        setResume(seat);
        if (!seat) localStorage.removeItem(key);
      } catch {
        // Keep the last seat through temporary network failures.
      }
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === key || event.key === null) void refresh();
    };
    void refresh();
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      generation++;
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [roomCode, roomState?.roomCode, roomState?.viewerSeat, guestName]);

  useEffect(() => {
    setChaosEvents([]);
    setSeatReactions({});
    setSeatPresences({});
    setLiveDiceRoll(null);
  }, [roomCode]);

  // Keep wallet synced live whenever roomState brings a fresh post-hand or top-up snapshot
  useEffect(() => {
    if (roomState?.viewerWallet) {
      setWallet(roomState.viewerWallet);
    }
  }, [roomState?.viewerWallet]);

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

  useEffect(() => {
    const onPopState = () => {
      setPractice(false);
      setRoomCode(parseRoomCodeFromPath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setPractice]);

  // Keep Live Tables count fresh while on the Landing screen
  useEffect(() => {
    if (roomCode || practice) return;
    let active = true;
    const poll = () => {
      void fetchLiveRooms()
        .then((res) => {
          if (active) setLiveRoomCount(res.rooms.length);
        })
        .catch(() => {
          // ignore transient errors
        });
    };
    poll();
    const id = window.setInterval(poll, 15000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [roomCode, practice]);

  // Initialize guest session & auto-verify Stripe checkout return (language defaults strictly to English unless chosen in Settings)
  useEffect(() => {
    void fetchSession()
      .then(async (profile) => {
        setGuestName(profile.name);
        setAccountEmail(profile.email ?? null);
        setEmailPreview(Boolean(profile.emailPreview));
        const showPreview = new URLSearchParams(window.location.search).get('login') === 'preview';
        setEmailEnabled(Boolean(profile.emailLoginEnabled && (!profile.emailPreview || showPreview)));
        if (profile.avatarStyle) {
          setAvatarStyle(profile.avatarStyle);
        }
        if (profile.wallet) {
          setWallet(profile.wallet);
          if (profile.wallet.balance < 400) {
            setSelectedStakeTier('street');
          }
        }
        try {
          const params = new URLSearchParams(window.location.search);
          const sessionId = params.get('session_id');
          if (params.get('checkout_success') === '1' && sessionId) {
            const verified = await verifyStripeCheckout(sessionId);
            setWallet(verified.wallet);
            params.delete('checkout_success');
            params.delete('session_id');
            const qs = params.toString();
            window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
          }
        } catch {
          // ignore transient stripe verification errors
        }
      })
      .catch(() => {
        setGuestName('Guest');
      });
  }, []);

  useEffect(() => {
    if (roomState?.viewerName) {
      setGuestName(roomState.viewerName);
    }
  }, [roomState?.viewerName]);

  const navigateToRoom = useCallback((code: string) => {
    setPractice(false);
    const upper = code.toUpperCase();
    window.history.pushState({}, '', `/room/${upper}`);
    setRoomCode(upper);
    setRoomActionErr(null);
  }, [setPractice]);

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
      if (updated.wallet) setWallet(updated.wallet);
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
    void loadGameTable();
    setBusyMode('solo');
    setLandingError(null);
    try {
      const created = await createRoom('solo', guestName, selectedRuleset, {
        stakeTier: selectedStakeTier,
        integrityMode: selectedIntegrityMode,
        turnTimerPreset: selectedTurnTimer,
        oramaLevel: selectedOramaLevel,
      });
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to start solo table.');
    } finally {
      setBusyMode(null);
    }
  }, [
    guestName,
    selectedRuleset,
    selectedStakeTier,
    selectedIntegrityMode,
    selectedTurnTimer,
    selectedOramaLevel,
    navigateToRoom,
    setRoomState,
  ]);

  const handleCreatePrivate = useCallback(async () => {
    setBusyMode('private');
    setLandingError(null);
    try {
      const created = await createRoom('private', guestName, selectedRuleset, {
        stakeTier: selectedStakeTier,
        integrityMode: selectedIntegrityMode,
        turnTimerPreset: selectedTurnTimer,
        oramaLevel: selectedOramaLevel,
      });
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to create private table.');
    } finally {
      setBusyMode(null);
    }
  }, [
    guestName,
    selectedRuleset,
    selectedStakeTier,
    selectedIntegrityMode,
    selectedTurnTimer,
    selectedOramaLevel,
    navigateToRoom,
    setRoomState,
  ]);

  const handleChangeLobbySettings = useCallback(
    async (input: {
      turnTimerPreset?: TurnTimerPreset;
      oramaLevel?: OramaSkillLevel;
      isPublic?: boolean;
    }) => {
      if (!roomCode) return;
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await updateRoomSettings(roomCode, input);
        setRoomState(updated);
        if (input.turnTimerPreset) setSelectedTurnTimer(input.turnTimerPreset);
        if (input.oramaLevel) setSelectedOramaLevel(input.oramaLevel);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not update table settings.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState],
  );

  const handleJoinLiveLobby = useCallback(
    async (code: string) => {
      const joined = await joinRoom(code, {
        name: guestName.trim() ? guestName.trim() : undefined,
      });
      setRoomState(joined);
      setLiveTablesOpen(false);
      navigateToRoom(code);
    },
    [guestName, navigateToRoom, setRoomState],
  );

  const handleTakeLiveBotSeat = useCallback(
    async (code: string) => {
      const taken = await takeOverBotSeat(code, {
        name: guestName.trim() ? guestName.trim() : undefined,
      });
      setRoomState(taken);
      setLiveTablesOpen(false);
      navigateToRoom(code);
    },
    [guestName, navigateToRoom, setRoomState],
  );

  const handleSpectateLiveRoom = useCallback(
    (code: string) => {
      setLiveTablesOpen(false);
      navigateToRoom(code);
    },
    [navigateToRoom],
  );

  const handleChangeTurnTimer = useCallback(
    (preset: TurnTimerPreset, oramaLevel?: OramaSkillLevel) => {
      setSelectedTurnTimer(preset);
      if (oramaLevel) setSelectedOramaLevel(oramaLevel);
      sendTurnTimerPreset(preset, oramaLevel);
    },
    [sendTurnTimerPreset],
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

  const handleStartCageMatch = useCallback(async () => {
    setBusyMode('cage');
    setLandingError(null);
    try {
      const created = await createRoom('cage', guestName, selectedRuleset, {
        botSpeed: 'snappy',
        stakeTier: 'street',
        integrityMode: 'backroom_chaos',
      });
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to launch AI Cage Match.');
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
        const created = await createRoom('solo', guestName, targetRuleset, {
          seed: seed || undefined,
          stakeTier: 'street',
          integrityMode: 'parlor_stakes',
        });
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

  const handleChangeLobbyEconomy = useCallback(
    async (input: { stakeTier?: StakeTierId; integrityMode?: MatchIntegrityMode }) => {
      if (!roomCode) return;
      setRoomActionBusy(true);
      setRoomActionErr(null);
      try {
        const updated = await updateRoomEconomy(roomCode, input);
        setRoomState(updated);
        if (input.stakeTier) setSelectedStakeTier(input.stakeTier);
        if (input.integrityMode) setSelectedIntegrityMode(input.integrityMode);
      } catch (err: unknown) {
        setRoomActionErr(err instanceof Error ? err.message : 'Could not update parlor stakes.');
      } finally {
        setRoomActionBusy(false);
      }
    },
    [roomCode, setRoomState],
  );

  const handleVoteRematch = useCallback(
    async (ready: boolean, doubleStakes = false) => {
      if (!roomCode) return;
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
      {practice && !roomCode ? (
        <Suspense fallback={<div className="mj-loading-screen">Dealing…</div>}>
          <PracticeTable rulesetId={selectedRuleset} oramaLevel={selectedOramaLevel}
            onGoHome={() => setPractice(false)} onOpenLearn={() => setLearnOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)} />
        </Suspense>
      ) : !roomCode ? (
        <LandingView
          accountEmail={accountEmail}
          emailEnabled={emailEnabled}
          emailPreview={emailPreview}
          resumeCard={resume && (
            <button type="button" className="mj-resume" disabled={busyMode !== null || checkingSeat}
              aria-busy={checkingSeat}
              onClick={async event => {
                const button = event.currentTarget;
                setCheckingSeat(true);
                try {
                  const seat = await fetchResumeSeat(resume.code);
                  if (!button.isConnected || localStorage.getItem('mahjongnow.lastSeat') !== resume.code) return;
                  if (seat) navigateToRoom(seat.code);
                  else {
                    setResume(null);
                    localStorage.removeItem('mahjongnow.lastSeat');
                    setLandingError(pick('This table has expired.', 'Meja ini kedaluwarsa.', '牌桌已過期。'));
                  }
                } catch {
                  if (button.isConnected) setLandingError(pick('Could not reconnect. Try again.', 'Coba lagi.', '連線失敗，請重試。'));
                } finally {
                  setCheckingSeat(false);
                }
              }}>
              <span>{pick('Resume table', 'Kembali ke meja', '返回牌桌')} <strong>{resume.code}</strong></span>
              <span>{resume.hand == null ? pick('Lobby', 'Lobi', '大廳') :
                pick(`Hand ${resume.hand}`, `Ronde ${resume.hand}`, `第 ${resume.hand} 局`)} →</span>
            </button>
          )}
          guestName={guestName}
          wallet={wallet}
          selectedRuleset={selectedRuleset}
          selectedTurnTimer={selectedTurnTimer}
          selectedOramaLevel={selectedOramaLevel}
          selectedStakeTier={selectedStakeTier}
          selectedIntegrityMode={selectedIntegrityMode}
          onSelectRuleset={setSelectedRuleset}
          onSelectTurnTimer={setSelectedTurnTimer}
          onSelectOramaLevel={handleSelectOramaLevel}
          onSelectStakeTier={setSelectedStakeTier}
          onSelectIntegrityMode={setSelectedIntegrityMode}
          onUpdateGuestName={handleUpdateGuestName}
          onPractice={() => setPractice(true)}
          onPlaySolo={handlePlaySolo}
          onCreatePrivate={handleCreatePrivate}
          onStartCageMatch={handleStartCageMatch}
          onReplaySeed={handleReplaySeed}
          initialSeed={initialSeed}
          onClearInitialSeed={() => setInitialSeed(null)}
          onJoinRoomCode={navigateToRoom}
          onOpenDailyPuzzle={() => setDailyPuzzleOpen(true)}
          onOpenLedger={openLedger}
          onOpenLiveTables={() => setLiveTablesOpen(true)}
          liveRoomCount={liveRoomCount}
          onOpenLearn={() => setLearnOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          busyMode={busyMode}
          error={landingError}
          hideSponsor={ledgerOpen || dailyPuzzleOpen || liveTablesOpen}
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
          <p>Opening table {roomCode}…</p>
        </div>
      ) : roomState.status === 'lobby' ? (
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
            onUpdateGuestName={handleUpdateGuestName}
            onUpdateAvatarStyle={handleUpdateAvatarStyle}
            onJoinSeat={handleJoinSeat}
            onStartTable={handleStartPrivate}
            onChangeRuleset={handleChangeLobbyRuleset}
            onChangeEconomy={handleChangeLobbyEconomy}
            onChangeSettings={handleChangeLobbySettings}
            onOpenLedger={openLedger}
            onGoHome={navigateHome}
            onOpenLearn={() => setLearnOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
            mediaControls={roomMediaControls}
            onSendChat={sendChatMessage}
            actionBusy={roomActionBusy}
            error={roomActionErr}
            hideSponsor={ledgerOpen || dailyPuzzleOpen}
          />
        </Suspense>
      ) : (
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
            onOpenLedger={openLedger}
            onVoteRematch={handleVoteRematch}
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
            onStartSolo={() => void handleReplaySeed('', roomState.rulesetId)}
            onReplaySeed={handleReplaySeed}
            onToggleVoiceMute={voice.inVoice ? voice.toggleMute : undefined}
            loadingNext={loadingNext}
            takingSeat={roomActionBusy || busyMode !== null}
            hideSponsor={ledgerOpen || dailyPuzzleOpen}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        {ledgerOpen && (
          <ParlorLedgerModal
            open={ledgerOpen}
            initialTab={ledgerTab}
            wallet={wallet}
            onClose={() => setLedgerOpen(false)}
            onWalletUpdated={setWallet}
          />
        )}
        {dailyPuzzleOpen && (
          <DailyNanikiruModal
            open={dailyPuzzleOpen}
            wallet={wallet}
            onWalletUpdated={setWallet}
            onClose={() => setDailyPuzzleOpen(false)}
          />
        )}
        {learnOpen && (
          <LearnModal
            open={learnOpen}
            onClose={() => setLearnOpen(false)}
            activeRuleset={roomState?.rulesetId ?? selectedRuleset}
          />
        )}
        {settingsOpen && (
          <TableSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
        )}
        {liveTablesOpen && (
          <LiveTablesModal
            open={liveTablesOpen}
            onClose={() => setLiveTablesOpen(false)}
            onSpectateRoom={handleSpectateLiveRoom}
            onJoinLobbyRoom={handleJoinLiveLobby}
            onTakeBotSeatInRoom={handleTakeLiveBotSeat}
            onCreatePrivate={handleCreatePrivate}
            onStartCageMatch={handleStartCageMatch}
            onRoomsCountChange={setLiveRoomCount}
          />
        )}
      </Suspense>
    </div>
  );
}

export default function App() {
  const [practice, setPractice] = useState(false);
  return (
    <LocaleProvider>
      <ThemeProvider practice={practice}>
        <MahjongNowApp practice={practice} setPractice={setPractice} />
      </ThemeProvider>
    </LocaleProvider>
  );
}
