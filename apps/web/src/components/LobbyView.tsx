import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  Check,
  Users,
  Bot,
  Play,
  ArrowLeft,
  BookOpen,
  UserPlus,
  AlertCircle,
  Crown,
  MessageSquare,
  Send,
  SlidersHorizontal,
} from 'lucide-react';
import { RULESET_LIST, SEAT_WINDS, WIND_LABELS, getRulesetMeta } from '@mahjongnow/engine';
import type { ClientRoomState, RulesetId, SeatIndex } from '@mahjongnow/engine';
import { soundEngine } from '../lib/sound';
import { ThemeSwitcher } from './ThemeSwitcher';

interface LobbyViewProps {
  room: ClientRoomState;
  guestName: string;
  onUpdateGuestName: (name: string) => Promise<void>;
  onJoinSeat: (seat?: SeatIndex, customName?: string) => Promise<void>;
  onStartTable: () => Promise<void>;
  onChangeRuleset?: (rulesetId: RulesetId) => Promise<void>;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  mediaControls?: React.ReactNode;
  onSendChat?: (text: string) => Promise<boolean> | void;
  actionBusy: boolean;
  error: string | null;
}

export function LobbyView({
  room,
  guestName,
  onUpdateGuestName,
  onJoinSeat,
  onStartTable,
  onChangeRuleset,
  onGoHome,
  onOpenLearn,
  onOpenSettings,
  mediaControls,
  onSendChat,
  actionBusy,
  error,
}: LobbyViewProps) {
  const [copied, setCopied] = useState(false);
  const [nameInput, setNameInput] = useState(guestName);
  const [lobbyChatInput, setLobbyChatInput] = useState('');
  const lobbyChatRef = useRef<HTMLOListElement | null>(null);
  const rulesetMeta = getRulesetMeta(room.rulesetId);

  useEffect(() => {
    if (lobbyChatRef.current) {
      lobbyChatRef.current.scrollTop = lobbyChatRef.current.scrollHeight;
    }
  }, [room.chatMessages.length]);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${room.invitePath}`
      : room.invitePath;

  const humanCount = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => room.seats[s].kind === 'human',
  ).length;
  const openCount = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => room.seats[s].kind === 'empty',
  ).length;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      // ignore clipboard errors
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleNameSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nameInput.trim()) {
      await onUpdateGuestName(nameInput.trim());
    }
  };

  return (
    <div className="mj-lobby-page">
      <header className="mj-topbar">
        <div className="mj-topbar__left">
          <button type="button" className="mj-icon-btn" onClick={onGoHome} aria-label="Back to home">
            <ArrowLeft size={17} />
          </button>
          <div className="mj-brand mj-brand--compact">
            <span className="mj-brand__mark" aria-hidden="true">中</span>
            <span className="mj-brand__word">
              Mahjong<strong>NOW</strong>
            </span>
          </div>
          <span className="mj-room-badge">{room.roomCode}</span>
        </div>

        <div className="mj-topbar__actions">
          {mediaControls}
          <ThemeSwitcher compact />
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onOpenSettings}
            aria-label="3D Tile Settings"
            title="3D Tile & Table Settings"
          >
            <SlidersHorizontal size={16} />
          </button>
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onOpenLearn}
            aria-label="How to Play"
            title="How to Play"
          >
            <BookOpen size={16} />
          </button>
        </div>
      </header>

      <main className="mj-lobby-main">
        <div className="mj-lobby-card">
          <div className="mj-lobby-header">
            <span className="mj-eyebrow">Private Table · {room.rulesetName}</span>
            <h1>
              {room.viewerSeat !== null
                ? 'Table Ready'
                : room.canJoin
                  ? 'Take a Seat'
                  : 'Table Unavailable'}
            </h1>
            <p className="mj-lobby-sub">
              {room.viewerIsHost
                ? 'Send the invite link to friends, or deal right away — any open seat fills automatically with a labeled bot.'
                : room.viewerSeat !== null
                  ? 'Your seat is reserved. Waiting for the host to deal.'
                  : room.canJoin
                    ? 'Choose an open wind seat below or tap Join Table to sit immediately as a guest.'
                    : room.joinBlockedReason === 'full'
                      ? 'All 4 seats are currently occupied.'
                      : 'This hand is already underway. Ask the host for a fresh table or open your own.'}
            </p>
          </div>

          <div className="mj-invite-box">
            <div className="mj-invite-box__label">Ruleset</div>
            {room.viewerIsHost && room.status === 'lobby' && onChangeRuleset ? (
              <div className="mj-lobby-ruleset-wrap">
                <div className="mj-ruleset-pills mj-ruleset-pills--compact" role="radiogroup" aria-label="Room Ruleset">
                  {RULESET_LIST.map((r) => {
                    const active = room.rulesetId === r.id;
                    return (
                      <button
                        key={r.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={actionBusy}
                        className={`mj-ruleset-pill ${active ? 'is-active' : ''}`}
                        onClick={() => {
                          soundEngine.playSelect();
                          void onChangeRuleset(r.id);
                        }}
                      >
                        <strong>{r.shortName}</strong>
                        <span>{r.chinese}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="mj-ruleset-tagline">{rulesetMeta.tagline}</div>
              </div>
            ) : (
              <div className="mj-ruleset-tagline" style={{ textAlign: 'left', marginTop: 2 }}>
                <strong>{rulesetMeta.name}</strong> — {rulesetMeta.tagline}
              </div>
            )}
          </div>

          <div className="mj-invite-box">
            <div className="mj-invite-box__label">Invite Link</div>
            <div className="mj-invite-box__row">
              <code className="mj-invite-url" data-testid="invite-url">
                {inviteUrl}
              </code>
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                onClick={handleCopy}
              >
                {copied ? <Check size={14} /> : <Copy size={14} />}
                <span>{copied ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          </div>

          <form className="mj-lobby-name-row" onSubmit={handleNameSave}>
            <label htmlFor="lobby-guest-name">Guest name (optional)</label>
            <div className="mj-lobby-name-controls">
              <input
                id="lobby-guest-name"
                type="text"
                className="mj-input mj-input--sm"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                maxLength={24}
                placeholder="Guest name"
              />
              <button type="submit" className="mj-btn mj-btn--ghost mj-btn--sm">
                Update
              </button>
            </div>
          </form>

          {room.viewerSeat === null && room.joinBlockedReason && (
            <div className="mj-banner mj-banner--warn" role="alert">
              <AlertCircle size={16} />
              <span>
                {room.joinBlockedReason === 'full'
                  ? 'This table is full (4/4 seats taken).'
                  : 'This hand has already started and cannot accept new seats.'}
              </span>
            </div>
          )}

          {error && (
            <div className="mj-banner mj-banner--error" role="alert">
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          <div className="mj-seat-grid">
            {([0, 1, 2, 3] as SeatIndex[]).map((seatIdx) => {
              const p = room.seats[seatIdx];
              const wind = WIND_LABELS[SEAT_WINDS[seatIdx]];
              const isMe = room.viewerSeat === seatIdx;
              const isEmpty = p.kind === 'empty';

              return (
                <div
                  key={seatIdx}
                  className={[
                    'mj-seat-card',
                    isMe ? 'is-me' : '',
                    isEmpty ? 'is-empty' : 'is-occupied',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <div className="mj-seat-card__head">
                    <span className="mj-wind-badge">
                      <strong>{wind.zh}</strong> {wind.en}
                    </span>
                    {p.isHost && (
                      <span className="mj-tag mj-tag--gold">
                        <Crown size={11} /> Host
                      </span>
                    )}
                    {isMe && !p.isHost && <span className="mj-tag mj-tag--accent">You</span>}
                    {p.kind === 'bot' && (
                      <span className="mj-tag">
                        <Bot size={11} /> Bot
                      </span>
                    )}
                  </div>

                  <div className="mj-seat-card__body">
                    {isEmpty ? (
                      <>
                        <div className="mj-seat-card__empty-label">Open</div>
                        {room.canJoin ? (
                          <button
                            type="button"
                            className="mj-btn mj-btn--primary mj-btn--sm"
                            disabled={actionBusy}
                            onClick={() => onJoinSeat(seatIdx, nameInput)}
                          >
                            <UserPlus size={14} />
                            <span>Take {wind.en} Seat</span>
                          </button>
                        ) : (
                          <span className="mj-seat-card__hint">
                            <Bot size={13} /> Bot fills on start
                          </span>
                        )}
                      </>
                    ) : (
                      <div className="mj-seat-card__player">
                        <span
                          className={`mj-presence-dot ${p.connected || isMe ? 'is-online' : ''}`}
                          title={p.connected || isMe ? 'Connected' : 'Reconnecting'}
                        />
                        <span className="mj-seat-card__name">{p.name}</span>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {onSendChat && (
            <div className="mj-lobby-chat">
              <div className="mj-lobby-chat__head">
                <MessageSquare size={13} />
                <span>Lobby Chat</span>
              </div>
              <ol ref={lobbyChatRef} className="mj-lobby-chat__list">
                {room.chatMessages.length === 0 ? (
                  <li className="mj-lobby-chat__empty">
                    Chat live with friends here while waiting to start…
                  </li>
                ) : (
                  room.chatMessages.map((m) => (
                    <li
                      key={m.id}
                      className={`mj-chat-msg ${m.guestId === room.viewerGuestId ? 'is-me' : ''}`}
                    >
                      <span className="mj-chat-author">{m.name}</span>
                      <span className="mj-chat-text">{m.text}</span>
                    </li>
                  ))
                )}
              </ol>
              <form
                className="mj-lobby-chat__form"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = lobbyChatInput.trim();
                  if (!clean) return;
                  setLobbyChatInput('');
                  void onSendChat(clean);
                }}
              >
                <input
                  type="text"
                  className="mj-input mj-input--sm"
                  placeholder="Say hi to the table…"
                  value={lobbyChatInput}
                  maxLength={200}
                  onChange={(e) => setLobbyChatInput(e.target.value)}
                  aria-label="Lobby chat message"
                />
                <button type="submit" className="mj-btn mj-btn--primary mj-btn--sm" aria-label="Send lobby chat">
                  <Send size={13} />
                </button>
              </form>
            </div>
          )}

          <div className="mj-lobby-footer">
            {room.canJoin && (
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--xl"
                disabled={actionBusy}
                onClick={() => onJoinSeat(undefined, nameInput)}
              >
                <UserPlus size={17} />
                <span>{actionBusy ? 'Joining…' : 'Join Table as Guest'}</span>
              </button>
            )}

            {room.viewerIsHost && room.status === 'lobby' && (
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--xl"
                disabled={actionBusy}
                onClick={onStartTable}
              >
                <Play size={17} fill="currentColor" />
                <span>
                  {actionBusy
                    ? 'Starting Hand…'
                    : openCount > 0
                      ? `Start Hand (${humanCount} Human${humanCount > 1 ? 's' : ''} + ${openCount} Bot${openCount > 1 ? 's' : ''})`
                      : 'Start Hand (4 Players)'}
                </span>
              </button>
            )}

            {room.viewerSeat !== null && !room.viewerIsHost && room.status === 'lobby' && (
              <div className="mj-waiting-pill">
                <Users size={15} />
                <span>Seated as {WIND_LABELS[SEAT_WINDS[room.viewerSeat]].en} — Waiting for host…</span>
              </div>
            )}

            {room.viewerSeat === null && !room.canJoin && (
              <button type="button" className="mj-btn mj-btn--secondary mj-btn--lg" onClick={onGoHome}>
                Start Your Own Table
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
