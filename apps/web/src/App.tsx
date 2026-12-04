import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft } from 'lucide-react';
import type { SeatIndex } from '@mahjongnow/engine';
import {
  ApiError,
  createRoom,
  fetchSession,
  joinRoom,
  startNextHand,
  startPrivateRoom,
  updateSessionName,
} from './lib/api';
import { useRoomConnection } from './lib/useRoomSocket';
import { ThemeProvider } from './theme/ThemeContext';
import { LandingView } from './components/LandingView';
import { LobbyView } from './components/LobbyView';
import { GameTable } from './components/GameTable';
import { LearnModal } from './components/LearnModal';
import { TableSettingsModal } from './components/TableSettingsModal';

function parseRoomCodeFromPath(pathname: string): string | null {
  const match = /^\/room\/([A-Za-z0-9_-]{3,16})\/?$/.exec(pathname);
  return match ? match[1]!.toUpperCase() : null;
}

function MahjongNowApp() {
  const [roomCode, setRoomCode] = useState<string | null>(() =>
    parseRoomCodeFromPath(window.location.pathname),
  );
  const [guestName, setGuestName] = useState<string>('');
  const [learnOpen, setLearnOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [busyMode, setBusyMode] = useState<'solo' | 'private' | null>(null);
  const [landingError, setLandingError] = useState<string | null>(null);
  const [roomActionBusy, setRoomActionBusy] = useState(false);
  const [roomActionErr, setRoomActionErr] = useState<string | null>(null);
  const [loadingNext, setLoadingNext] = useState(false);

  const {
    roomState,
    setRoomState,
    connectionState,
    loadError,
    actionError,
    clearActionError,
    sendAction,
  } = useRoomConnection(roomCode);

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
      .then((profile) => setGuestName(profile.name))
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

  const handlePlaySolo = useCallback(async () => {
    setBusyMode('solo');
    setLandingError(null);
    try {
      const created = await createRoom('solo', guestName);
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to start solo table.');
    } finally {
      setBusyMode(null);
    }
  }, [guestName, navigateToRoom, setRoomState]);

  const handleCreatePrivate = useCallback(async () => {
    setBusyMode('private');
    setLandingError(null);
    try {
      const created = await createRoom('private', guestName);
      setRoomState(created);
      navigateToRoom(created.roomCode);
    } catch (err: unknown) {
      setLandingError(err instanceof Error ? err.message : 'Unable to create private table.');
    } finally {
      setBusyMode(null);
    }
  }, [guestName, navigateToRoom, setRoomState]);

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

  return (
    <div className="mj-app-root">
      {!roomCode ? (
        <LandingView
          guestName={guestName}
          onUpdateGuestName={handleUpdateGuestName}
          onPlaySolo={handlePlaySolo}
          onCreatePrivate={handleCreatePrivate}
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
      ) : roomState.status === 'lobby' ||
        (roomState.viewerSeat === null && roomState.joinBlockedReason !== null) ? (
        <LobbyView
          room={roomState}
          guestName={guestName}
          onUpdateGuestName={handleUpdateGuestName}
          onJoinSeat={handleJoinSeat}
          onStartTable={handleStartPrivate}
          onGoHome={navigateHome}
          onOpenLearn={() => setLearnOpen(true)}
          onOpenSettings={() => setSettingsOpen(true)}
          actionBusy={roomActionBusy}
          error={roomActionErr}
        />
      ) : (
        <GameTable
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
          loadingNext={loadingNext}
        />
      )}

      <LearnModal open={learnOpen} onClose={() => setLearnOpen(false)} />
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
