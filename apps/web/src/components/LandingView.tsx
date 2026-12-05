import React, { useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Pencil, RotateCcw, X } from 'lucide-react';
import { RULESET_LIST, getRulesetMeta } from '@mahjongnow/engine';
import type { RulesetId, TileKind } from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';

interface LandingViewProps {
  guestName: string;
  selectedRuleset: RulesetId;
  onSelectRuleset: (id: RulesetId) => void;
  onUpdateGuestName: (name: string) => Promise<void>;
  onPlaySolo: () => Promise<void>;
  onCreatePrivate: () => Promise<void>;
  onStartCageMatch?: () => Promise<void>;
  onReplaySeed?: (seed: string, rulesetId?: RulesetId) => Promise<void>;
  initialSeed?: string | null;
  onClearInitialSeed?: () => void;
  onJoinRoomCode: (code: string) => void;
  onOpenDailyPuzzle?: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  busyMode: 'solo' | 'private' | 'cage' | null;
  error: string | null;
}

const FAN_TILES: ReadonlyArray<{ kind: TileKind; label: string }> = [
  { kind: 'E', label: 'East Wind' },
  { kind: 'C', label: 'Red Dragon' },
  { kind: 'F', label: 'Green Dragon' },
];

const RULESET_ORDER: readonly RulesetId[] = [
  'hk-136-v1',
  'hk-new18',
  'riichi',
  'tw-16',
  'sg-my',
  'mcr',
  'orama-18',
];

function extractRoomCode(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const urlMatch = /\/room\/([A-Za-z0-9_-]{3,16})/i.exec(trimmed);
  if (urlMatch?.[1]) return urlMatch[1].toUpperCase();
  const clean = trimmed.replace(/[^A-Za-z0-9_-]/g, '');
  if (clean.length >= 3 && clean.length <= 16) return clean.toUpperCase();
  return null;
}

export function LandingView({
  guestName,
  selectedRuleset,
  onSelectRuleset,
  onUpdateGuestName,
  onPlaySolo,
  onCreatePrivate,
  onStartCageMatch,
  onReplaySeed,
  initialSeed = null,
  onClearInitialSeed,
  onJoinRoomCode,
  onOpenDailyPuzzle,
  onOpenLearn,
  onOpenSettings,
  busyMode,
  error,
}: LandingViewProps) {
  const { themeId, setThemeId } = useTheme();
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(guestName);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputErr, setRoomInputErr] = useState<string | null>(null);
  const [clackedTile, setClackedTile] = useState<TileKind | null>(null);
  const clackTimerRef = useRef<number | null>(null);

  const activeRulesetMeta = getRulesetMeta(selectedRuleset);
  const isChaos = themeId === 'vr-chaos';

  const orderedRulesets = useMemo(() => {
    const byId = new Map(RULESET_LIST.map((r) => [r.id, r]));
    const ordered = RULESET_ORDER.map((id) => byId.get(id)).filter(
      (r): r is NonNullable<typeof r> => Boolean(r),
    );
    const seen = new Set(ordered.map((r) => r.id));
    const extras = RULESET_LIST.filter((r) => !seen.has(r.id));
    return [...ordered, ...extras];
  }, []);

  const startEdit = () => {
    setDraftName(guestName);
    setEditingName(true);
  };

  const commitName = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== guestName) {
      await onUpdateGuestName(trimmed);
    }
  };

  const handleJoinCodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = extractRoomCode(roomInput);
    if (!code) {
      setRoomInputErr('Enter a valid room code or invite link.');
      return;
    }
    setRoomInputErr(null);
    soundEngine.playSelect();
    onJoinRoomCode(code);
  };

  const handleFanTileClick = (kind: TileKind) => {
    soundEngine.playDiscard();
    setClackedTile(kind);
    if (clackTimerRef.current) window.clearTimeout(clackTimerRef.current);
    clackTimerRef.current = window.setTimeout(() => setClackedTile(null), 220);
  };

  return (
    <div className={`mj-landing ${isChaos ? 'is-chaos' : ''}`}>
      {/* Ultra-Simple Top Navigation */}
      <header className="mj-landing-nav">
        <div className="mj-landing-nav__inner">
          <div className="mj-landing-brand">
            <span className="mj-landing-brand__tile" aria-hidden="true">中</span>
            <span className="mj-landing-brand__word">MAHJONGNOW</span>
          </div>

          <nav className="mj-landing-nav__links" aria-label="Primary links">
            <div className="mj-mode-pill" role="radiogroup" aria-label="Table style">
              <button
                type="button"
                role="radio"
                aria-checked={!isChaos}
                className={`mj-mode-pill__btn ${!isChaos ? 'is-active' : ''}`}
                onClick={() => {
                  setThemeId('table-3d');
                  soundEngine.playSelect();
                }}
              >
                3D
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isChaos}
                className={`mj-mode-pill__btn is-chaos ${isChaos ? 'is-active' : ''}`}
                onClick={() => {
                  setThemeId('vr-chaos');
                  soundEngine.playSlap();
                }}
              >
                VR Chaos
              </button>
            </div>

            {onOpenDailyPuzzle && (
              <button
                type="button"
                className="mj-nav-link"
                onClick={() => {
                  soundEngine.playSelect();
                  onOpenDailyPuzzle();
                }}
              >
                Daily 何切る
              </button>
            )}
            {onStartCageMatch && (
              <button
                type="button"
                className="mj-nav-link"
                disabled={busyMode !== null}
                onClick={() => {
                  setThemeId('vr-chaos');
                  soundEngine.playSlap();
                  void onStartCageMatch();
                }}
              >
                {busyMode === 'cage' ? 'Launching…' : 'AI Cage'}
              </button>
            )}
            <button type="button" className="mj-nav-link" onClick={onOpenLearn}>
              Rules
            </button>
            <button type="button" className="mj-nav-link" onClick={onOpenSettings}>
              Tiles
            </button>
          </nav>
        </div>
      </header>

      {/* Single-Screen Centered Hero */}
      <main className="mj-landing-stage">
        {initialSeed && onReplaySeed && (
          <div className="mj-seed-strip">
            <span>
              Challenge Wall <strong>#{initialSeed}</strong> ({activeRulesetMeta.shortName})
            </span>
            <div className="mj-seed-strip__actions">
              <button
                type="button"
                className="mj-seed-strip__play"
                disabled={busyMode !== null}
                onClick={() => void onReplaySeed(initialSeed, selectedRuleset)}
              >
                <RotateCcw size={12} />
                <span>Play Wall</span>
              </button>
              {onClearInitialSeed && (
                <button
                  type="button"
                  className="mj-seed-strip__close"
                  onClick={onClearInitialSeed}
                  aria-label="Dismiss seed challenge"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        )}

        <section className="mj-poster-hero" aria-label="Play MahjongNOW">
          {/* Iconic Fanned 3-Tile Centerpiece — click to clack */}
          <div className="mj-poster-fan" role="group" aria-label="Interactive Mahjong tiles">
            {FAN_TILES.map((t, idx) => (
              <button
                key={t.kind}
                type="button"
                className={`mj-poster-fan__tile mj-poster-fan__tile--${idx} ${
                  clackedTile === t.kind ? 'is-clacked' : ''
                }`}
                onClick={() => handleFanTileClick(t.kind)}
                aria-label={`${t.label} tile — click to clack`}
                title={`${t.label} — click to clack`}
              >
                <MahjongTile kind={t.kind} size="md" />
              </button>
            ))}
          </div>

          {/* Crisp Poster Headline */}
          <h1 className="mj-poster-title">
            DEAL IN <span>SECONDS.</span>
          </h1>
          <p className="mj-poster-sub">
            Instant browser Mahjong with voice chat, shared music &amp; VR Chaos. No login.
          </p>

          {/* All 7 Rulesets Listed Cleanly (Zero hidden "+3 more", zero boxy cards!) */}
          <div className="mj-poster-rules" role="radiogroup" aria-label="Choose Mahjong Ruleset">
            {orderedRulesets.map((r) => {
              const active = selectedRuleset === r.id;
              return (
                <button
                  key={r.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`mj-poster-rule ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    onSelectRuleset(r.id);
                    soundEngine.playSelect();
                  }}
                >
                  {r.shortName}
                </button>
              );
            })}
          </div>
          <div className="mj-poster-rule-note">
            <span>{activeRulesetMeta.chinese}</span>
            <span aria-hidden="true">·</span>
            <span>{activeRulesetMeta.startingHandSize} tiles</span>
            <span aria-hidden="true">·</span>
            <span>{activeRulesetMeta.tagline}</span>
          </div>

          {/* Centered Creative Mahjong-Tile Play Buttons */}
          <div className="mj-tile-actions">
            <button
              type="button"
              className="mj-tile-cta mj-tile-cta--solo"
              disabled={busyMode !== null}
              onClick={() => {
                soundEngine.playDiscard();
                void onPlaySolo();
              }}
            >
              <span className="mj-tile-cta__glyph" aria-hidden="true">
                <span className="mj-tile-cta__corner">{isChaos ? '亂' : '單'}</span>
                <strong>中</strong>
              </span>
              <span className="mj-tile-cta__copy">
                <strong>
                  {busyMode === 'solo'
                    ? 'Dealing…'
                    : isChaos
                      ? 'Play VR Chaos'
                      : 'Play Solo'}
                </strong>
                <span>{activeRulesetMeta.shortName} · vs 3 bots</span>
              </span>
            </button>

            <button
              type="button"
              className="mj-tile-cta mj-tile-cta--private"
              disabled={busyMode !== null}
              onClick={() => {
                soundEngine.playDiscard();
                void onCreatePrivate();
              }}
            >
              <span className="mj-tile-cta__glyph" aria-hidden="true">
                <span className="mj-tile-cta__corner">友</span>
                <strong>發</strong>
              </span>
              <span className="mj-tile-cta__copy">
                <strong>{busyMode === 'private' ? 'Opening…' : 'Private Table'}</strong>
                <span>Invite friends · voice &amp; DJ</span>
              </span>
            </button>
          </div>

          {/* Mobile Quick Links for Daily Puzzle & AI Cage (cleanly accessible on small screens too) */}
          {(onOpenDailyPuzzle || onStartCageMatch) && (
            <div className="mj-poster-quick-links">
              {onOpenDailyPuzzle && (
                <button
                  type="button"
                  className="mj-poster-quick-link"
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenDailyPuzzle();
                  }}
                >
                  Daily 何切る (60s)
                </button>
              )}
              {onOpenDailyPuzzle && onStartCageMatch && (
                <span className="mj-poster-quick-sep" aria-hidden="true">·</span>
              )}
              {onStartCageMatch && (
                <button
                  type="button"
                  className="mj-poster-quick-link"
                  disabled={busyMode !== null}
                  onClick={() => {
                    setThemeId('vr-chaos');
                    soundEngine.playSlap();
                    void onStartCageMatch();
                  }}
                >
                  {busyMode === 'cage' ? 'Launching Cage…' : 'Watch AI Chaos Cage'}
                </button>
              )}
            </div>
          )}

          {(error || roomInputErr) && (
            <div className="mj-banner mj-banner--error mj-poster-error" role="alert">
              {error ?? roomInputErr}
            </div>
          )}
        </section>
      </main>

      {/* Quiet Single-Line Bottom Dock: Join Room Code + Seat Name */}
      <footer className="mj-landing-dock">
        <div className="mj-landing-dock__inner">
          <form className="mj-dock-join" onSubmit={handleJoinCodeSubmit}>
            <span className="mj-dock-label">Room code</span>
            <input
              type="text"
              className="mj-dock-input"
              value={roomInput}
              onChange={(e) => {
                setRoomInput(e.target.value);
                if (roomInputErr) setRoomInputErr(null);
              }}
              placeholder="Enter code or link…"
              aria-label="Join by room code or invite link"
              maxLength={64}
            />
            <button
              type="submit"
              className="mj-dock-go"
              disabled={!roomInput.trim()}
              aria-label="Join room"
            >
              <span>Join</span>
              <ArrowRight size={13} />
            </button>
          </form>

          <div className="mj-dock-seat">
            <span className="mj-dock-label">Seat</span>
            {editingName ? (
              <form className="mj-dock-seat-form" onSubmit={commitName}>
                <input
                  type="text"
                  className="mj-dock-input mj-dock-input--seat"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={() => void commitName()}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingName(false);
                      setDraftName(guestName);
                    }
                  }}
                  maxLength={24}
                  autoFocus
                  aria-label="Guest display name"
                />
                <button type="submit" className="mj-dock-go" aria-label="Save guest name">
                  <Check size={13} />
                </button>
              </form>
            ) : (
              <button
                type="button"
                className="mj-dock-seat-btn"
                onClick={startEdit}
                title="Click to edit your guest name"
              >
                <strong>{guestName || 'Guest'}</strong>
                <Pencil size={11} />
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
