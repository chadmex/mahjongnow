import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { isValidRulesetId } from '@mahjongnow/engine/rulesets';
import type {
  ClientRoomState,
  MatchIntegrityMode,
  OramaSkillLevel,
  RulesetId,
  StakeTierId,
  TurnTimerPreset,
  VrAvatarStyle,
  WalletSummary,
} from '@mahjongnow/engine';
import {
  createRoom,
  fetchLiveRooms,
  fetchSession,
  waitForSoloSession,
  joinRoom,
  takeOverBotSeat,
  updateSessionName,
  verifyStripeCheckout,
} from './lib/api';
import { LocaleProvider } from './lib/i18n';
import { estimateGraphicsTier } from './lib/graphicsTier';
import { ThemeProvider, useTheme } from './theme/ThemeContext';
import { LandingView } from './components/LandingView';
import type { ParlorLedgerTab } from './components/ParlorLedgerModal';

const loadRoomSessionView = () => import('./components/RoomSessionView');
const loadPracticeTable = () => import('./components/PracticeTable');
const loadPokerVRTable = () => import('./components/three/PokerVRTable');
const RoomSessionView = lazy(() =>
  loadRoomSessionView().then((m) => ({ default: m.RoomSessionView })),
);
const PracticeTable = lazy(() =>
  loadPracticeTable().then((m) => ({ default: m.PracticeTable })),
);
const PokerVRTable = lazy(() =>
  loadPokerVRTable().then((m) => ({ default: m.PokerVRTable })),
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

function shouldPrefetchOnNetwork(): boolean {
  if (typeof navigator === 'undefined') return true;
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } })
    .connection;
  if (!conn) return true;
  if (conn.saveData) return false;
  if (conn.effectiveType && /2g/.test(conn.effectiveType)) return false;
  return true;
}

function parseRoomCodeFromPath(pathname: string): string | null {
  const match = /^\/room\/([A-Za-z0-9_-]{3,16})\/?$/.exec(pathname);
  return match ? match[1]!.toUpperCase() : null;
}

function parsePokerRoute(pathname: string): { active: boolean; roomCode: string | null } {
  const withCode = /^\/poker\/([A-Za-z0-9]{4,8})\/?$/i.exec(pathname);
  if (withCode) {
    return { active: true, roomCode: withCode[1]!.toUpperCase() };
  }
  if (/^\/poker\/?$/i.test(pathname)) {
    return { active: true, roomCode: null };
  }
  return { active: false, roomCode: null };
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

function MahjongNowApp({
  practice,
  setPractice,
}: {
  practice: boolean;
  setPractice: (active: boolean) => void;
}) {
  const { theme } = useTheme();
  const pendingSolo = useRef<AbortController | null>(null);
  const [showPractice, setShowPractice] = useState(false);
  const [onlineReady, setOnlineReady] = useState(false);
  const [switchingOnline, setSwitchingOnline] = useState(false);
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    parseRoomCodeFromPath(window.location.pathname),
  );
  const [pokerMode, setPokerMode] = useState<boolean>(
    () => parsePokerRoute(window.location.pathname).active,
  );
  const [pokerRoomCode, setPokerRoomCode] = useState<string | null>(
    () => parsePokerRoute(window.location.pathname).roomCode,
  );
  const [hydratedRoom, setHydratedRoom] = useState<ClientRoomState | null>(null);
  const [activeRoomRuleset, setActiveRoomRuleset] = useState<RulesetId | null>(null);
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
  const createBusyRef = useRef(false);
  const prefetchedIntentRef = useRef(false);

  const preloadRoomAndTable = useCallback(
    (include3D = true) => {
      void loadRoomSessionView()
        .then((mod) => {
          void mod.loadGameTable().catch(() => {});
          if (include3D && theme.perspective === 'webgl-3d') {
            void mod.loadMahjongTable3D().catch(() => {});
          }
        })
        .catch(() => {});
    },
    [theme.perspective],
  );

  const handlePrefetchIntent = useCallback(() => {
    if (prefetchedIntentRef.current || !shouldPrefetchOnNetwork()) return;
    prefetchedIntentRef.current = true;
    preloadRoomAndTable(true);
  }, [preloadRoomAndTable]);

  // Immediately preload RoomSessionView if landing directly on /room/:code;
  // on Landing, prefetch RoomSessionView + PracticeTable gently on idle (skip on potato PCs & slow networks!).
  useEffect(() => {
    if (roomCode) {
      preloadRoomAndTable(theme.perspective === 'webgl-3d');
      return;
    }
    if (pokerMode || !shouldPrefetchOnNetwork() || estimateGraphicsTier('auto') === 'potato') return;
    const win = window as unknown as {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    const run = () => {
      preloadRoomAndTable(false);
      void loadPracticeTable().catch(() => {});
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(run, { timeout: 2400 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(run, 1800);
    return () => window.clearTimeout(timer);
  }, [roomCode, pokerMode, preloadRoomAndTable, theme.perspective]);

  const beginPractice = () => {
    if (pendingSolo.current) {
      pendingSolo.current.abort();
      pendingSolo.current = null;
    } else if (busyMode) return;
    setBusyMode(null);
    setShowPractice(false);
    setLandingError(null);
    setPractice(true);
  };

  const openLedger = useCallback((tab: ParlorLedgerTab = 'passbook') => {
    setLedgerTab(tab);
    setLedgerOpen(true);
  }, []);

  const setSelectedRuleset = useCallback(
    (id: RulesetId) => {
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
    },
    [selectedOramaLevel],
  );

  const handleSelectOramaLevel = useCallback((level: OramaSkillLevel) => {
    setSelectedOramaLevel(level);
    setSelectedTurnTimer((prev) => {
      if (prev === 'off') return prev;
      return level === 'kejuaraan' ? 'orama_pro' : 'orama_beginner';
    });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      pendingSolo.current?.abort();
      pendingSolo.current = null;
      setBusyMode(null);
      setShowPractice(false);
      setPractice(false);
      setHydratedRoom(null);
      setActiveRoomRuleset(null);
      setRoomCode(parseRoomCodeFromPath(window.location.pathname));
      const pokerRoute = parsePokerRoute(window.location.pathname);
      setPokerMode(pokerRoute.active);
      setPokerRoomCode(pokerRoute.roomCode);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setPractice]);

  // Keep Live Tables count fresh while on Landing (initial count comes inside /api/session, saving a full RTT!)
  useEffect(() => {
    if (roomCode || practice || pokerMode) return;
    let active = true;
    const poll = () => {
      if (document.hidden) return;
      void fetchLiveRooms()
        .then((res) => {
          if (active) setLiveRoomCount(res.rooms.length);
        })
        .catch(() => {
          // ignore transient errors
        });
    };
    const onVisible = () => {
      if (!document.hidden) poll();
    };
    const id = window.setInterval(poll, 20000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [roomCode, practice, pokerMode]);

  // Hydrate guest session (request already kicked off in main.tsx before React mount!)
  useEffect(() => {
    void fetchSession()
      .then(async (profile) => {
        setOnlineReady(true);
        setGuestName(profile.name);
        if (typeof profile.liveRoomCount === 'number') {
          setLiveRoomCount(profile.liveRoomCount);
        }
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

  const navigateToRoom = useCallback(
    (code: string, initial?: ClientRoomState | null) => {
      setPractice(false);
      if (pendingSolo.current) {
        pendingSolo.current.abort();
        pendingSolo.current = null;
        setBusyMode(null);
      }
      setShowPractice(false);
      const upper = code.toUpperCase();
      setHydratedRoom(initial ?? null);
      if (initial?.rulesetId) setActiveRoomRuleset(initial.rulesetId);
      window.history.pushState({}, '', `/room/${upper}`);
      setRoomCode(upper);
      preloadRoomAndTable(true);
    },
    [setPractice, preloadRoomAndTable],
  );

  const navigateToPoker = useCallback(() => {
    setPractice(false);
    if (pendingSolo.current) {
      pendingSolo.current.abort();
      pendingSolo.current = null;
      setBusyMode(null);
    }
    setShowPractice(false);
    setRoomCode(null);
    setHydratedRoom(null);
    setActiveRoomRuleset(null);
    setLandingError(null);
    window.history.pushState({}, '', '/poker');
    setPokerRoomCode(null);
    setPokerMode(true);
    void loadPokerVRTable().catch(() => {});
  }, [setPractice]);

  const navigateToPokerRoom = useCallback(
    (code: string) => {
      const upper = code.trim().toUpperCase();
      if (!upper) return;
      setPractice(false);
      if (pendingSolo.current) {
        pendingSolo.current.abort();
        pendingSolo.current = null;
        setBusyMode(null);
      }
      setShowPractice(false);
      setRoomCode(null);
      setHydratedRoom(null);
      setActiveRoomRuleset(null);
      setLandingError(null);
      window.history.pushState({}, '', `/poker/${upper}`);
      setPokerRoomCode(upper);
      setPokerMode(true);
      void loadPokerVRTable().catch(() => {});
    },
    [setPractice],
  );

  const handlePrefetchPoker = useCallback(() => {
    if (!shouldPrefetchOnNetwork()) return;
    void loadPokerVRTable().catch(() => {});
  }, []);

  const navigateHome = useCallback(() => {
    window.history.pushState({}, '', '/');
    setRoomCode(null);
    setPokerMode(false);
    setPokerRoomCode(null);
    setHydratedRoom(null);
    setActiveRoomRuleset(null);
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

  const wakeServerInBackground = useCallback(() => {
    void fetchSession()
      .then((profile) => {
        setOnlineReady(true);
        setGuestName(profile.name);
        if (typeof profile.liveRoomCount === 'number') {
          setLiveRoomCount(profile.liveRoomCount);
        }
        if (profile.avatarStyle) {
          setAvatarStyle(profile.avatarStyle);
        }
        if (profile.wallet) {
          setWallet(profile.wallet);
        }
      })
      .catch(() => {
        // Retry silently if Render is still booting
      });
  }, []);

  const handlePlaySolo = useCallback(async () => {
    if (pendingSolo.current) return;
    const attempt = new AbortController();
    pendingSolo.current = attempt;
    setBusyMode('solo');
    setLandingError(null);
    // Download RoomSessionView + GameTable + PracticeTable in parallel with session/room API (3D only if theme is 3D!)
    preloadRoomAndTable(theme.perspective === 'webgl-3d');
    void loadPracticeTable().catch(() => {});

    let launchedInstantPractice = false;
    // Never hang mobile players on a 15–50s Render free-tier cold start: auto-launch instant local Practice at 2200ms!
    const coldStartTimer = window.setTimeout(() => {
      if (attempt.signal.aborted) return;
      launchedInstantPractice = true;
      attempt.abort();
      if (pendingSolo.current === attempt) {
        pendingSolo.current = null;
      }
      setBusyMode(null);
      setShowPractice(false);
      setLandingError(null);
      setPractice(true);
      wakeServerInBackground();
    }, 2200);

    try {
      if (!(await waitForSoloSession(attempt.signal, () => setShowPractice(true)))) return;
      if (attempt.signal.aborted || launchedInstantPractice) return;
      setOnlineReady(true);
      const created = await createRoom('solo', guestName, selectedRuleset, {
        stakeTier: selectedStakeTier,
        integrityMode: selectedIntegrityMode,
        turnTimerPreset: selectedTurnTimer,
        oramaLevel: selectedOramaLevel,
      });
      if (attempt.signal.aborted || launchedInstantPractice) return;
      window.clearTimeout(coldStartTimer);
      pendingSolo.current = null;
      setShowPractice(false);
      navigateToRoom(created.roomCode, created);
    } catch (err: unknown) {
      if (attempt.signal.aborted || launchedInstantPractice) return;
      setShowPractice(true);
      setLandingError(err instanceof Error ? err.message : 'Unable to start solo table.');
    } finally {
      window.clearTimeout(coldStartTimer);
      if (!attempt.signal.aborted && !launchedInstantPractice) {
        pendingSolo.current = null;
        setBusyMode(null);
      }
    }
  }, [
    preloadRoomAndTable,
    theme.perspective,
    guestName,
    selectedRuleset,
    selectedStakeTier,
    selectedIntegrityMode,
    selectedTurnTimer,
    selectedOramaLevel,
    navigateToRoom,
    setPractice,
    wakeServerInBackground,
  ]);

  const handleSwitchPracticeToOnline = useCallback(async () => {
    if (switchingOnline) return;
    setSwitchingOnline(true);
    preloadRoomAndTable(theme.perspective === 'webgl-3d');
    try {
      const created = await createRoom('solo', guestName, selectedRuleset, {
        stakeTier: selectedStakeTier,
        integrityMode: selectedIntegrityMode,
        turnTimerPreset: selectedTurnTimer,
        oramaLevel: selectedOramaLevel,
      });
      navigateToRoom(created.roomCode, created);
    } catch {
      // Keep playing practice smoothly if network drops
    } finally {
      setSwitchingOnline(false);
    }
  }, [
    switchingOnline,
    preloadRoomAndTable,
    theme.perspective,
    guestName,
    selectedRuleset,
    selectedStakeTier,
    selectedIntegrityMode,
    selectedTurnTimer,
    selectedOramaLevel,
    navigateToRoom,
  ]);

  const handleCreatePrivate = useCallback(async () => {
    if (createBusyRef.current) return;
    createBusyRef.current = true;
    setBusyMode('private');
    setLandingError(null);
    preloadRoomAndTable(false);
    try {
      const created = await createRoom('private', guestName, selectedRuleset, {
        stakeTier: selectedStakeTier,
        integrityMode: selectedIntegrityMode,
        turnTimerPreset: selectedTurnTimer,
        oramaLevel: selectedOramaLevel,
      });
      navigateToRoom(created.roomCode, created);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to create private table.');
    } finally {
      createBusyRef.current = false;
      setBusyMode(null);
    }
  }, [
    preloadRoomAndTable,
    guestName,
    selectedRuleset,
    selectedStakeTier,
    selectedIntegrityMode,
    selectedTurnTimer,
    selectedOramaLevel,
    navigateToRoom,
  ]);

  const handleJoinLiveLobby = useCallback(
    async (code: string) => {
      preloadRoomAndTable(true);
      const joined = await joinRoom(code, {
        name: guestName.trim() ? guestName.trim() : undefined,
      });
      setLiveTablesOpen(false);
      navigateToRoom(code, joined);
    },
    [guestName, navigateToRoom, preloadRoomAndTable],
  );

  const handleTakeLiveBotSeat = useCallback(
    async (code: string) => {
      preloadRoomAndTable(true);
      const taken = await takeOverBotSeat(code, {
        name: guestName.trim() ? guestName.trim() : undefined,
      });
      setLiveTablesOpen(false);
      navigateToRoom(code, taken);
    },
    [guestName, navigateToRoom, preloadRoomAndTable],
  );

  const handleSpectateLiveRoom = useCallback(
    (code: string) => {
      setLiveTablesOpen(false);
      navigateToRoom(code, null);
    },
    [navigateToRoom],
  );

  const handleStartCageMatch = useCallback(async () => {
    if (createBusyRef.current) return;
    createBusyRef.current = true;
    setBusyMode('cage');
    setLandingError(null);
    preloadRoomAndTable(true);
    try {
      const created = await createRoom('cage', guestName, selectedRuleset, {
        botSpeed: 'snappy',
        stakeTier: 'street',
        integrityMode: 'backroom_chaos',
      });
      navigateToRoom(created.roomCode, created);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to launch AI Cage Match.');
    } finally {
      createBusyRef.current = false;
      setBusyMode(null);
    }
  }, [guestName, selectedRuleset, navigateToRoom, preloadRoomAndTable]);

  const handleReplaySeed = useCallback(
    async (seed: string, rulesetId?: RulesetId) => {
      const targetRuleset = rulesetId ?? selectedRuleset;
      setBusyMode('solo');
      setLandingError(null);
      preloadRoomAndTable(true);
      try {
        const created = await createRoom('solo', guestName, targetRuleset, {
          seed,
          stakeTier: 'street',
          integrityMode: 'parlor_stakes',
        });
        setInitialSeed(null);
        setSelectedRuleset(targetRuleset);
        navigateToRoom(created.roomCode, created);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Unable to launch seeded wall replay.';
        setLandingError(msg);
        throw err;
      } finally {
        setBusyMode(null);
      }
    },
    [guestName, selectedRuleset, navigateToRoom, setSelectedRuleset, preloadRoomAndTable],
  );

  return (
    <div className="mj-app-root">
      {pokerMode && !roomCode ? (
        <Suspense
          fallback={
            <div className="mj-loading-screen">
              <div className="mj-loader-tile">♠</div>
              <p>Opening Kowloon VR Poker…</p>
            </div>
          }
        >
          <PokerVRTable
            playerName={guestName}
            roomCode={pokerRoomCode}
            onEnterPokerRoom={navigateToPokerRoom}
            onUpdatePlayerName={handleUpdateGuestName}
            onGoHome={navigateHome}
          />
        </Suspense>
      ) : practice && !roomCode ? (
        <Suspense fallback={<div className="mj-loading-screen">Dealing…</div>}>
          <PracticeTable
            rulesetId={selectedRuleset}
            oramaLevel={selectedOramaLevel}
            onlineReady={onlineReady}
            switchingOnline={switchingOnline}
            onSwitchOnline={() => void handleSwitchPracticeToOnline()}
            onGoHome={() => setPractice(false)}
            onOpenLearn={() => setLearnOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </Suspense>
      ) : !roomCode ? (
        <LandingView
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
          onPractice={showPractice ? beginPractice : undefined}
          onPlaySolo={handlePlaySolo}
          onCreatePrivate={handleCreatePrivate}
          onPlayPokerVR={navigateToPoker}
          onPrefetchPoker={handlePrefetchPoker}
          onStartCageMatch={handleStartCageMatch}
          onReplaySeed={handleReplaySeed}
          onPrefetchGame={handlePrefetchIntent}
          initialSeed={initialSeed}
          onClearInitialSeed={() => setInitialSeed(null)}
          onJoinRoomCode={(code) => navigateToRoom(code, null)}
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
      ) : (
        <Suspense
          fallback={
            <div className="mj-loading-screen">
              <div className="mj-loader-tile">中</div>
              <p>Opening table {roomCode}…</p>
            </div>
          }
        >
          <RoomSessionView
            roomCode={roomCode}
            initialRoom={hydratedRoom}
            guestName={guestName}
            wallet={wallet}
            avatarStyle={avatarStyle}
            onSyncGuestName={setGuestName}
            onSyncWallet={setWallet}
            onSyncActiveRuleset={setActiveRoomRuleset}
            onUpdateGuestName={handleUpdateGuestName}
            onUpdateAvatarStyleLocal={setAvatarStyle}
            onSelectedRulesetChange={setSelectedRuleset}
            onSelectedStakeTierChange={setSelectedStakeTier}
            onSelectedIntegrityModeChange={setSelectedIntegrityMode}
            onSelectedTurnTimerChange={setSelectedTurnTimer}
            onSelectedOramaLevelChange={setSelectedOramaLevel}
            onReplaySeed={handleReplaySeed}
            onOpenLedger={openLedger}
            onGoHome={navigateHome}
            onOpenLearn={() => setLearnOpen(true)}
            onOpenSettings={() => setSettingsOpen(true)}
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
            activeRuleset={activeRoomRuleset ?? selectedRuleset}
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
            onJoinPokerRoom={(code) => {
              setLiveTablesOpen(false);
              navigateToPokerRoom(code);
            }}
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
