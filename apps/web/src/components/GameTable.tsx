import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Copy,
  History,
  Send,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import {
  SEAT_WINDS,
  WIND_LABELS,
  formatTileName,
} from '@mahjongnow/engine';
import type {
  ClientRoomState,
  LegalActionOption,
  Meld,
  PlayerAction,
  SeatIndex,
} from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { soundEngine } from '../lib/sound';
import type { ConnectionState } from '../lib/useRoomSocket';
import { MahjongTile } from './MahjongTile';
import { PlayerRack } from './PlayerRack';
import { ThemeSwitcher } from './ThemeSwitcher';
import { RoundResultModal } from './RoundResultModal';
import { MahjongTable3D } from './three/MahjongTable3D';

interface GameTableProps {
  room: ClientRoomState;
  connectionState: ConnectionState;
  actionError: string | null;
  onClearActionError: () => void;
  onAction: (action: PlayerAction) => Promise<void>;
  onNextHand: () => Promise<void>;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  loadingNext: boolean;
}

interface CallBannerState {
  id: number;
  zh: string;
  en: string;
  actor: string;
  tone: 'claim' | 'kong' | 'win';
}

function MeldStrip({ melds }: { melds: Meld[] }) {
  if (melds.length === 0) return null;
  return (
    <div className="mj-meld-strip" aria-label="Exposed melds">
      {melds.map((meld, idx) => (
        <div
          key={`${meld.type}-${idx}`}
          className={`mj-meld-group mj-meld-group--${meld.type}`}
          title={meld.type.replace('_', ' ')}
        >
          {meld.tiles.map((tile, ti) => {
            const isHiddenConcealed =
              meld.type === 'kong_concealed' && (ti === 0 || ti === 3);
            return (
              <MahjongTile
                key={tile.id}
                kind={tile.kind}
                faceDown={isHiddenConcealed}
                size="xs"
                claimed={meld.claimedTileId === tile.id}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

export function GameTable({
  room,
  connectionState,
  actionError,
  onClearActionError,
  onAction,
  onNextHand,
  onGoHome,
  onOpenLearn,
  onOpenSettings,
  loadingNext,
}: GameTableProps) {
  const { theme, themeId, setThemeId, toggleTheme, prefs, updatePrefs } = useTheme();
  const hand = room.hand;

  // Preserve selectedTileId cleanly across theme & 3D settings switches
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [callBanner, setCallBanner] = useState<CallBannerState | null>(null);

  const lastHistoryIdRef = useRef<number>(0);

  // Relative seat order: viewer is always at Bottom; Right -> Top -> Left counter-clockwise
  const bottomSeat: SeatIndex = room.viewerSeat ?? 0;
  const rightSeat = ((bottomSeat + 1) % 4) as SeatIndex;
  const topSeat = ((bottomSeat + 2) % 4) as SeatIndex;
  const leftSeat = ((bottomSeat + 3) % 4) as SeatIndex;

  const myHandView = hand ? hand.players[bottomSeat] : null;
  const myTiles = myHandView?.concealed ?? [];

  // Keep selectedTileId valid if that tile was discarded/claimed
  useEffect(() => {
    if (selectedTileId !== null && !myTiles.some((t) => t.id === selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [myTiles, selectedTileId]);

  // Tactile audio cues + immersive Call Stamp banners for live table events
  useEffect(() => {
    if (!hand || hand.history.length === 0) return;
    const latest = hand.history[hand.history.length - 1]!;
    if (latest.id === lastHistoryIdRef.current) return;

    const prevId = lastHistoryIdRef.current;
    lastHistoryIdRef.current = latest.id;
    if (prevId === 0) return; // Skip initial mount sound

    const actorName = latest.seat !== null ? room.seats[latest.seat].name : '';

    if (latest.kind === 'discard') {
      // Avoid double-clacking when viewer just triggered discard sound locally
      if (latest.seat !== room.viewerSeat) {
        soundEngine.playDiscard();
      }
    } else if (latest.kind === 'draw') {
      if (latest.seat === room.viewerSeat) {
        soundEngine.playDraw();
      }
    } else if (latest.kind === 'chow' || latest.kind === 'pong' || latest.kind === 'kong') {
      soundEngine.playClaim();
      const map = {
        chow: { zh: '上', en: 'CHOW', tone: 'claim' as const },
        pong: { zh: '碰', en: 'PONG', tone: 'claim' as const },
        kong: { zh: '槓', en: 'KONG', tone: 'kong' as const },
      }[latest.kind];
      setCallBanner({ id: latest.id, zh: map.zh, en: map.en, actor: actorName, tone: map.tone });
    } else if (latest.kind === 'win') {
      soundEngine.playWin();
      setCallBanner({
        id: latest.id,
        zh: '食糊',
        en: 'MAHJONG',
        actor: actorName,
        tone: 'win',
      });
    }
  }, [hand, room.seats, room.viewerSeat]);

  useEffect(() => {
    if (!callBanner) return;
    const timer = window.setTimeout(() => setCallBanner(null), 1350);
    return () => window.clearTimeout(timer);
  }, [callBanner]);

  // Countdown tick when a claim window is active
  useEffect(() => {
    if (!hand?.pendingClaim) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 120);
    return () => window.clearInterval(id);
  }, [hand?.pendingClaim?.deadlineAt]);

  const legalActions = hand?.legalActions ?? [];

  const categorizedLegal = useMemo(() => {
    const canDiscard = legalActions.some((o) => o.action.type === 'discard');
    const winOption = legalActions.find(
      (o) => o.action.type === 'win_tsumo' || o.action.type === 'win_ron',
    );
    const kongOptions = legalActions.filter(
      (o) =>
        o.action.type === 'kong_exposed' ||
        o.action.type === 'kong_concealed' ||
        o.action.type === 'kong_added',
    );
    const pongOption = legalActions.find((o) => o.action.type === 'pong');
    const chowOptions = legalActions.filter((o) => o.action.type === 'chow');
    const passOption = legalActions.find((o) => o.action.type === 'pass');
    return { canDiscard, winOption, kongOptions, pongOption, chowOptions, passOption };
  }, [legalActions]);

  const selectedTile = useMemo(
    () => myTiles.find((t) => t.id === selectedTileId) ?? null,
    [myTiles, selectedTileId],
  );

  // Global keyboard shortcuts (Win, Kong, Pong, Chow, Pass, Theme toggle, Mute, Settings)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const key = e.key.toLowerCase();
      if (key === 't') {
        e.preventDefault();
        toggleTheme();
        return;
      }
      if (key === 'm') {
        e.preventDefault();
        updatePrefs({ soundEnabled: !prefs.soundEnabled });
        return;
      }
      if (key === ',') {
        e.preventDefault();
        onOpenSettings();
        return;
      }
      if (key === 'w' && categorizedLegal.winOption) {
        e.preventDefault();
        void onAction(categorizedLegal.winOption.action);
        return;
      }
      if (key === 'k' && categorizedLegal.kongOptions[0]) {
        e.preventDefault();
        void onAction(categorizedLegal.kongOptions[0].action);
        return;
      }
      if (key === 'p' && categorizedLegal.pongOption) {
        e.preventDefault();
        void onAction(categorizedLegal.pongOption.action);
        return;
      }
      if (key === 'c' && categorizedLegal.chowOptions[0]) {
        e.preventDefault();
        void onAction(categorizedLegal.chowOptions[0].action);
        return;
      }
      if ((key === 'x' || key === 'escape') && categorizedLegal.passOption) {
        e.preventDefault();
        void onAction(categorizedLegal.passOption.action);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [categorizedLegal, onAction, onOpenSettings, prefs.soundEnabled, toggleTheme, updatePrefs]);

  if (!hand) return null;

  const isClaimWindowForMe = Boolean(hand.pendingClaim?.canViewerAct);
  const claimRemainingSec = hand.pendingClaim
    ? Math.max(0, Math.ceil((hand.pendingClaim.deadlineAt - nowMs) / 1000))
    : 0;
  const claimProgressPct = hand.pendingClaim
    ? Math.max(0, Math.min(100, ((hand.pendingClaim.deadlineAt - nowMs) / 12000) * 100))
    : 0;

  const activeParticipant = room.seats[hand.activeSeat];
  const isMyTurn = hand.phase === 'discard' && hand.activeSeat === room.viewerSeat;

  const handleDiscard = (tileId: number) => {
    setSelectedTileId(null);
    soundEngine.playDiscard();
    void onAction({ type: 'discard', tileId });
  };

  const handleCopyInvite = async () => {
    const url = `${window.location.origin}${room.invitePath}`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // ignore
    }
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  };

  const renderSeatZone = (seatIdx: SeatIndex, position: 'top' | 'left' | 'right' | 'bottom') => {
    const participant = room.seats[seatIdx];
    const pHand = hand.players[seatIdx];
    const wind = WIND_LABELS[SEAT_WINDS[seatIdx]];
    const isActive = hand.phase === 'discard' && hand.activeSeat === seatIdx;
    const isDealer = hand.dealerSeat === seatIdx;
    const isMe = seatIdx === room.viewerSeat;
    const lastDiscId =
      hand.lastDiscard && hand.lastDiscard.seat === seatIdx ? hand.lastDiscard.tile.id : null;

    const plateEl = (
      <div className="mj-seat-plate">
        <span className={`mj-wind-medallion ${isActive ? 'is-lit' : ''}`} title={`${wind.en} Wind`}>
          {wind.zh}
        </span>
        <div className="mj-seat-plate__info">
          <div className="mj-seat-plate__name-row">
            <span className="mj-seat-plate__name">
              {participant.name}
              {isMe && <span className="mj-pill-you">YOU</span>}
              {participant.kind === 'bot' && (
                <span className="mj-pill-bot">
                  <Bot size={10} /> BOT
                </span>
              )}
            </span>
            {isDealer && (
              <span className="mj-dealer-badge" title="East / Dealer">
                莊
              </span>
            )}
          </div>
          <div className="mj-seat-plate__meta">
            <span className="mj-seat-score">{participant.score} pts</span>
            {!isMe && <span className="mj-seat-count">{pHand.concealedCount} tiles</span>}
          </div>
        </div>
        {isActive && <span className="mj-turn-beacon" aria-label="Active turn" />}
      </div>
    );

    const wallEl =
      position !== 'bottom' ? (
        <div
          className={`mj-opp-rack mj-opp-rack--${position}`}
          aria-label={`${participant.name} holds ${pHand.concealedCount} concealed tiles`}
        >
          {Array.from({ length: Math.min(pHand.concealedCount, 14) }).map((_, i) => (
            <span key={i} className="mj-opp-tile-back" />
          ))}
        </div>
      ) : null;

    const meldsEl = <MeldStrip melds={pHand.melds} />;

    const discardsEl = (
      <div className="mj-discard-river" aria-label={`${participant.name} discards`}>
        {pHand.discards.map((entry) => {
          const isLatest = lastDiscId === entry.tile.id;
          return (
            <MahjongTile
              key={entry.tile.id}
              kind={entry.tile.kind}
              size="xs"
              highlighted={isLatest}
              claimed={entry.claimedBy !== null}
              entering={isLatest}
              showIndex={false}
            />
          );
        })}
      </div>
    );

    const isSide = position === 'left' || position === 'right';

    return (
      <div
        className={[
          'mj-seat-zone',
          `mj-seat-zone--${position}`,
          isActive ? 'is-active-turn' : '',
          isMe ? 'is-viewer' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        data-seat={seatIdx}
      >
        {isSide ? (
          <>
            {wallEl}
            <div className="mj-seat-side-inner">
              {plateEl}
              <div className="mj-seat-side-tiles">
                {meldsEl}
                {discardsEl}
              </div>
            </div>
          </>
        ) : position === 'top' ? (
          <>
            <div className="mj-seat-top-rail">
              {plateEl}
              {wallEl}
            </div>
            <div className="mj-seat-horiz-tiles">
              {meldsEl}
              {discardsEl}
            </div>
          </>
        ) : (
          <>
            <div className="mj-seat-horiz-tiles">
              {discardsEl}
              {meldsEl}
            </div>
            <div className="mj-seat-bottom-rail">{plateEl}</div>
          </>
        )}
      </div>
    );
  };

  const renderActionOptionBtn = (opt: LegalActionOption, variant: string, shortcut: string) => (
    <button
      key={`${opt.action.type}-${opt.label}`}
      type="button"
      className={`mj-btn mj-action-btn ${variant}`}
      onClick={() => void onAction(opt.action)}
    >
      <span className="mj-action-btn__main">
        <strong>{opt.label}</strong>
        {opt.previewKinds && opt.previewKinds.length > 0 && (
          <span className="mj-action-preview">
            {opt.previewKinds.map((k, idx) => (
              <MahjongTile key={idx} kind={k} size="xs" showIndex={false} />
            ))}
          </span>
        )}
      </span>
      <kbd className="mj-kbd-hint">{shortcut}</kbd>
    </button>
  );

  return (
    <div className={`mj-game-shell mj-view--${theme.perspective}`} data-theme={theme.id}>
      {/* Compact Top HUD */}
      <header className="mj-topbar mj-topbar--game">
        <div className="mj-topbar__left">
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onGoHome}
            aria-label="Leave to home"
            title="Home"
          >
            <ArrowLeft size={17} />
          </button>

          <div className="mj-brand mj-brand--compact">
            <span className="mj-brand__mark" aria-hidden="true">中</span>
            <span className="mj-brand__word">
              Mahjong<strong>NOW</strong>
            </span>
          </div>

          <div className="mj-hud-pills">
            <span className="mj-hud-pill">
              <strong>{WIND_LABELS[hand.prevalentWind].zh}</strong> Hand #{hand.handNumber}
            </span>
            <span className="mj-hud-pill mj-hud-pill--wall" data-testid="wall-remaining">
              Wall <strong>{hand.wallRemaining}</strong>
            </span>
            {room.mode === 'private' && (
              <button
                type="button"
                className="mj-hud-pill mj-hud-pill--btn"
                onClick={handleCopyInvite}
                title="Copy private room invite link"
              >
                {copiedInvite ? <Check size={12} /> : <Copy size={12} />}
                <span>{copiedInvite ? 'Copied' : room.roomCode}</span>
              </button>
            )}
          </div>
        </div>

        <div className="mj-topbar__actions">
          <span
            className={`mj-conn-pill is-${connectionState}`}
            title={`Connection: ${connectionState}`}
          >
            {connectionState === 'connected' ? <Wifi size={13} /> : <WifiOff size={13} />}
            <span className="mj-conn-pill__text">
              {connectionState === 'connected' ? 'Live' : connectionState}
            </span>
          </span>

          <ThemeSwitcher compact />

          <button
            type="button"
            className="mj-icon-btn mj-mute-btn"
            onClick={() => {
              const next = !prefs.soundEnabled;
              updatePrefs({ soundEnabled: next });
              if (next) {
                soundEngine.setEnabled(true);
                soundEngine.playSelect();
              }
            }}
            aria-label={prefs.soundEnabled ? 'Mute table sounds' : 'Unmute table sounds'}
            title={prefs.soundEnabled ? 'Sound On (M)' : 'Sound Muted (M)'}
          >
            {prefs.soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>

          <button
            type="button"
            className="mj-icon-btn"
            onClick={onOpenSettings}
            aria-label="3D Tile Settings"
            title="3D Tiles & Table Settings (,)"
          >
            <SlidersHorizontal size={16} />
          </button>

          <button
            type="button"
            className={`mj-icon-btn ${historyOpen ? 'is-active' : ''}`}
            onClick={() => setHistoryOpen((o) => !o)}
            aria-label="Toggle hand history"
            title="Turn History"
          >
            <History size={16} />
          </button>

          <button
            type="button"
            className="mj-icon-btn"
            onClick={onOpenLearn}
            aria-label="How to Play"
            title="Rules & Guide"
          >
            <BookOpen size={16} />
          </button>
        </div>
      </header>

      {/* Main Play Stage */}
      <div className="mj-stage-layout">
        <main className="mj-table-viewport">
          {/* Default Real 3D Traditional Mahjong Table OR Optional Club / Zen Views */}
          {themeId === 'table-3d' ? (
            <div className="mj-table-3d-wrap">
              <MahjongTable3D
                room={room}
                selectedTileId={selectedTileId}
                canDiscard={categorizedLegal.canDiscard}
                onSelectTile={setSelectedTileId}
                onDiscardTile={handleDiscard}
                onFallbackToClub={() => setThemeId('club')}
              />
              {callBanner && (
                <div
                  key={callBanner.id}
                  className={`mj-call-stamp is-${callBanner.tone}`}
                  aria-live="polite"
                >
                  <span className="mj-call-stamp__zh">{callBanner.zh}</span>
                  <span className="mj-call-stamp__meta">
                    <strong>{callBanner.en}</strong>
                    {callBanner.actor && <span>{callBanner.actor}</span>}
                  </span>
                </div>
              )}
            </div>
          ) : (
            <div className="mj-table-perspective">
              <div className="mj-table-frame">
                <div className="mj-table-felt">
                  {renderSeatZone(topSeat, 'top')}
                  {renderSeatZone(leftSeat, 'left')}

                  {/* Center Mahjong Parlor Wind Compass Block */}
                  <div className="mj-center-hub">
                    <div className="mj-compass-ring">
                      <span className={`mj-compass-dir is-top ${hand.activeSeat === topSeat ? 'is-active' : ''}`}>
                        {WIND_LABELS[SEAT_WINDS[topSeat]].zh}
                      </span>
                      <span className={`mj-compass-dir is-right ${hand.activeSeat === rightSeat ? 'is-active' : ''}`}>
                        {WIND_LABELS[SEAT_WINDS[rightSeat]].zh}
                      </span>
                      <span className={`mj-compass-dir is-bottom ${hand.activeSeat === bottomSeat ? 'is-active' : ''}`}>
                        {WIND_LABELS[SEAT_WINDS[bottomSeat]].zh}
                      </span>
                      <span className={`mj-compass-dir is-left ${hand.activeSeat === leftSeat ? 'is-active' : ''}`}>
                        {WIND_LABELS[SEAT_WINDS[leftSeat]].zh}
                      </span>

                      <div className="mj-center-core">
                        <div className="mj-center-wall-num">{hand.wallRemaining}</div>
                        <div className="mj-center-wall-label">WALL LEFT</div>
                        <div className="mj-center-turn-pill">
                          {hand.phase === 'finished'
                            ? 'Hand Complete'
                            : hand.phase === 'claim'
                              ? 'Claim Open'
                              : isMyTurn
                                ? 'Your Turn'
                                : `${activeParticipant.name}`}
                        </div>
                      </div>
                    </div>
                  </div>

                  {renderSeatZone(rightSeat, 'right')}
                  {renderSeatZone(bottomSeat, 'bottom')}

                  {/* Immersive Call Stamp Overlay (Pong / Chow / Kong / Mahjong) */}
                  {callBanner && (
                    <div
                      key={callBanner.id}
                      className={`mj-call-stamp is-${callBanner.tone}`}
                      aria-live="polite"
                    >
                      <span className="mj-call-stamp__zh">{callBanner.zh}</span>
                      <span className="mj-call-stamp__meta">
                        <strong>{callBanner.en}</strong>
                        {callBanner.actor && <span>{callBanner.actor}</span>}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Action Error Toast */}
          {actionError && (
            <div className="mj-floating-toast" role="alert">
              <span>{actionError}</span>
              <button
                type="button"
                className="mj-toast-close"
                onClick={onClearActionError}
                aria-label="Dismiss message"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Contextual Legal Action Bar */}
          <div className="mj-action-dock">
            {isClaimWindowForMe && hand.pendingClaim ? (
              <div className="mj-claim-bar" role="region" aria-label="Claim discard actions">
                <div className="mj-claim-bar__info">
                  <MahjongTile kind={hand.pendingClaim.tile.kind} size="xs" highlighted />
                  <div>
                    <div className="mj-claim-bar__title">
                      {hand.pendingClaim.kind === 'robbing_kong'
                        ? `Rob ${room.seats[hand.pendingClaim.fromSeat].name}’s Kong?`
                        : `${room.seats[hand.pendingClaim.fromSeat].name} discarded ${formatTileName(hand.pendingClaim.tile.kind)}`}
                    </div>
                    <div className="mj-claim-timer-track">
                      <div
                        className="mj-claim-timer-fill"
                        style={{ width: `${claimProgressPct}%` }}
                      />
                    </div>
                  </div>
                  <span className="mj-claim-sec">{claimRemainingSec}s</span>
                </div>

                <div className="mj-claim-bar__buttons">
                  {categorizedLegal.winOption &&
                    renderActionOptionBtn(categorizedLegal.winOption, 'mj-btn--win', 'W')}
                  {categorizedLegal.kongOptions.map((opt) =>
                    renderActionOptionBtn(opt, 'mj-btn--gold', 'K'),
                  )}
                  {categorizedLegal.pongOption &&
                    renderActionOptionBtn(categorizedLegal.pongOption, 'mj-btn--primary', 'P')}
                  {categorizedLegal.chowOptions.map((opt) =>
                    renderActionOptionBtn(opt, 'mj-btn--secondary', 'C'),
                  )}
                  {categorizedLegal.passOption &&
                    renderActionOptionBtn(categorizedLegal.passOption, 'mj-btn--ghost', 'X')}
                </div>
              </div>
            ) : (
              <div className="mj-turn-bar" role="region" aria-label="Turn actions">
                <div className="mj-turn-bar__status">
                  {isMyTurn ? (
                    <>
                      <span className="mj-live-dot" />
                      <span>
                        {selectedTile
                          ? `${formatTileName(selectedTile.kind)} selected — confirm discard or flick up`
                          : 'Your turn — tap a tile to select, or flick up to discard'}
                      </span>
                    </>
                  ) : hand.phase === 'claim' && hand.pendingClaim?.viewerSubmitted ? (
                    <span>Choice locked in — resolving table claims…</span>
                  ) : hand.phase === 'claim' ? (
                    <span>Other seats are considering a claim…</span>
                  ) : hand.phase === 'finished' ? (
                    <span>Hand complete — review results below.</span>
                  ) : (
                    <span>
                      Waiting for <strong>{activeParticipant.name}</strong> ({WIND_LABELS[SEAT_WINDS[hand.activeSeat]].en})…
                    </span>
                  )}
                </div>

                <div className="mj-turn-bar__buttons">
                  {categorizedLegal.winOption && (
                    <button
                      type="button"
                      className="mj-btn mj-btn--win"
                      onClick={() => void onAction(categorizedLegal.winOption!.action)}
                    >
                      <span>{categorizedLegal.winOption.label}</span>
                      <kbd className="mj-kbd-hint">W</kbd>
                    </button>
                  )}

                  {categorizedLegal.kongOptions.map((opt) => (
                    <button
                      key={opt.label}
                      type="button"
                      className="mj-btn mj-btn--gold"
                      onClick={() => void onAction(opt.action)}
                    >
                      <span>{opt.label}</span>
                      <kbd className="mj-kbd-hint">K</kbd>
                    </button>
                  ))}

                  {categorizedLegal.canDiscard && (
                    <button
                      type="button"
                      className="mj-btn mj-btn--primary mj-discard-confirm-btn"
                      disabled={!selectedTile}
                      data-testid="confirm-discard-btn"
                      onClick={() => {
                        if (selectedTile) handleDiscard(selectedTile.id);
                      }}
                    >
                      <Send size={14} />
                      <span>
                        {selectedTile
                          ? `Discard ${formatTileName(selectedTile.kind)}`
                          : 'Select Tile to Discard'}
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Player's Concealed Hand Rack */}
          {room.viewerSeat !== null ? (
            <PlayerRack
              tiles={myTiles}
              drawnTileId={myHandView?.drawnTileId ?? null}
              selectedTileId={selectedTileId}
              canDiscard={categorizedLegal.canDiscard}
              onSelectTile={setSelectedTileId}
              onDiscardTile={handleDiscard}
            />
          ) : (
            <div className="mj-spectator-bar">
              Spectating Room {room.roomCode} — Concealed hands are hidden for fair play.
            </div>
          )}
        </main>

        {/* Collapsible Turn History Panel */}
        <aside className={`mj-history-drawer ${historyOpen ? 'is-open' : ''}`} aria-label="Hand History">
          <div className="mj-history-header">
            <h3>
              <History size={15} /> Hand Log
            </h3>
            <button
              type="button"
              className="mj-icon-btn"
              onClick={() => setHistoryOpen(false)}
              aria-label="Close hand log"
            >
              <X size={16} />
            </button>
          </div>
          <ol className="mj-history-list">
            {[...hand.history].reverse().map((item) => (
              <li key={item.id} className={`mj-history-item is-${item.kind}`}>
                <span className="mj-history-turn">T{item.turnNumber}</span>
                <span className="mj-history-text">{item.text}</span>
              </li>
            ))}
          </ol>
        </aside>
      </div>

      {/* End-of-Hand Result Modal */}
      {hand.phase === 'finished' && hand.result && (
        <RoundResultModal
          room={room}
          onNextHand={() => void onNextHand()}
          onExit={onGoHome}
          loadingNext={loadingNext}
        />
      )}
    </div>
  );
}
