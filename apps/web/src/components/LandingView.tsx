import React, { useState } from 'react';
import {
  Play,
  Users,
  BookOpen,
  Pencil,
  Check,
  SlidersHorizontal,
  ArrowRight,
  Layers,
  Mic,
  Music2,
  Tv,
  Hand,
  Sparkles,
  Bot,
  RotateCcw,
  X,
} from 'lucide-react';
import { RULESET_LIST, getRulesetMeta } from '@mahjongnow/engine';
import type { RulesetId, TileKind } from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { FELT_LIST, FELT_PRESETS } from '../theme/themes';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';
import { ThemeSwitcher } from './ThemeSwitcher';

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

const SHOWCASE_TILES: ReadonlyArray<{ kind: TileKind; zh: string; en: string }> = [
  { kind: '1m', zh: '一萬', en: '1 Character' },
  { kind: '2m', zh: '二萬', en: '2 Characters' },
  { kind: '3m', zh: '三萬', en: '3 Characters' },
  { kind: '5p', zh: '五筒', en: '5 Dots' },
  { kind: '1s', zh: '一索', en: '1 Bamboo · Sparrow' },
  { kind: 'E', zh: '東', en: 'East Wind' },
  { kind: 'C', zh: '中', en: 'Red Dragon' },
  { kind: 'F', zh: '發', en: 'Green Dragon' },
];

const PARLOR_FEATURES = [
  {
    icon: Layers,
    title: '7 Rulesets · Normal or VR Chaos',
    zh: '七種賽制',
    body: 'HK Classic, HK New 18, Riichi, MCR, ORAMA 18, Singapore/MY Animals & Taiwan 16-Tile — in calm 3D or slapstick VR Chaos.',
  },
  {
    icon: Mic,
    title: 'Built-In Voice Chat',
    zh: '語音吹水',
    body: 'Talk and banter straight from your seat with live speaking rings — no Discord call needed.',
  },
  {
    icon: Music2,
    title: 'Shared Music & DJ',
    zh: '同步聽歌',
    body: 'Preloaded SoundCloud playlist, Spotify Jam links, Parlor Radio, or stream any browser tab live.',
  },
  {
    icon: Tv,
    title: 'Watch Together',
    zh: '同步睇片',
    body: 'Watch YouTube in sync or share your screen live in a draggable theater window beside your hand.',
  },
] as const;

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
  const { themeId, setThemeId, prefs, updatePrefs } = useTheme();
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(guestName);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputErr, setRoomInputErr] = useState<string | null>(null);
  const [selectedShowcase, setSelectedShowcase] = useState<TileKind>('C');

  const activeRulesetMeta = getRulesetMeta(selectedRuleset);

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

  const activeTileInfo =
    SHOWCASE_TILES.find((t) => t.kind === selectedShowcase) ?? SHOWCASE_TILES[6]!;
  const activeFelt = FELT_PRESETS[prefs.feltColor];

  const trayFeltStyle =
    themeId !== 'zen'
      ? {
          backgroundColor: activeFelt.swatch,
          backgroundImage: `radial-gradient(ellipse at 50% 42%, ${activeFelt.centerHex} 0%, ${activeFelt.swatch} 58%, ${activeFelt.edgeHex} 100%)`,
        }
      : undefined;

  return (
    <div className="mj-landing">
      <header className="mj-topbar mj-topbar--landing">
        <div className="mj-brand">
          <span className="mj-brand__mark" aria-hidden="true">中</span>
          <span className="mj-brand__word">
            Mahjong<strong>NOW</strong>
          </span>
        </div>

        <div className="mj-topbar__actions">
          <div className="mj-landing-theme-desktop">
            <ThemeSwitcher compact />
          </div>
          <button
            type="button"
            className="mj-btn mj-btn--ghost mj-btn--sm"
            onClick={onOpenSettings}
            aria-label="3D Tile Settings"
          >
            <SlidersHorizontal size={14} />
            <span>3D Tiles</span>
          </button>
          <button type="button" className="mj-btn mj-btn--ghost mj-btn--sm" onClick={onOpenLearn}>
            <BookOpen size={14} />
            <span>Rules</span>
          </button>
        </div>
      </header>

      <main className="mj-landing__main">
        <section className="mj-hero">
          <div className="mj-hero__seal-row">
            <span className="mj-stamp" aria-hidden="true">{activeRulesetMeta.chinese}</span>
            <span className="mj-hero__ruleset">
              HK · New 18 · Riichi · MCR · ORAMA · SG/MY · TW 16 · Free Play
            </span>
          </div>

          {initialSeed && onReplaySeed && (
            <div className="mj-seed-challenge-banner">
              <div className="mj-seed-challenge-banner__text">
                <strong>🔁 Challenge Wall #{initialSeed}</strong>
                <span>Play this exact shuffled wall ({activeRulesetMeta.shortName}) and see if you beat your friend’s line!</span>
              </div>
              <div className="mj-seed-challenge-banner__actions">
                <button
                  type="button"
                  className="mj-btn mj-btn--primary mj-btn--sm"
                  disabled={busyMode !== null}
                  onClick={() => void onReplaySeed(initialSeed, selectedRuleset)}
                >
                  <RotateCcw size={13} />
                  <span>Play Exact Wall</span>
                </button>
                {onClearInitialSeed && (
                  <button
                    type="button"
                    className="mj-icon-btn"
                    onClick={onClearInitialSeed}
                    aria-label="Dismiss seed banner"
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
            </div>
          )}

          <h1 className="mj-hero__title">
            Pull up a chair.<br />Deal in seconds.
          </h1>

          <p className="mj-hero__sub">
            Instant browser Mahjong with zero accounts or downloads. Play proper steady 3D Mahjong — or flip on{' '}
            <strong>VR Fun</strong> to slap friends and chuck tiles across the table with voice chat, music, and watch-together.
          </p>

          {/* Compact 5-Ruleset Picker */}
          <div className="mj-ruleset-picker" role="radiogroup" aria-label="Choose Mahjong Ruleset">
            <div className="mj-ruleset-pills">
              {RULESET_LIST.map((r) => {
                const active = selectedRuleset === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`mj-ruleset-pill ${active ? 'is-active' : ''}`}
                    onClick={() => {
                      onSelectRuleset(r.id);
                      soundEngine.playSelect();
                    }}
                  >
                    <strong>{r.shortName}</strong>
                    <span>{r.chinese}</span>
                  </button>
                );
              })}
            </div>
            <div className="mj-ruleset-tagline">
              <strong>{activeRulesetMeta.shortName}:</strong> {activeRulesetMeta.tagline}
            </div>
          </div>

          {/* Table Style Switch: Calm Normal 3D vs Slapstick VR Chaos */}
          <div className="mj-style-switch" role="radiogroup" aria-label="Choose Table Mode">
            <button
              type="button"
              role="radio"
              aria-checked={themeId !== 'vr-chaos'}
              className={`mj-style-switch__btn ${themeId !== 'vr-chaos' ? 'is-active' : ''}`}
              onClick={() => {
                setThemeId('table-3d');
                soundEngine.playSelect();
              }}
            >
              <Layers size={14} />
              <span>Normal 3D Table</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={themeId === 'vr-chaos'}
              className={`mj-style-switch__btn is-chaos ${themeId === 'vr-chaos' ? 'is-active' : ''}`}
              onClick={() => {
                setThemeId('vr-chaos');
                soundEngine.playSlap();
              }}
            >
              <Hand size={14} />
              <span>VR Chaos · Slapstick</span>
            </button>
          </div>

          {/* Direct Play Actions */}
          <div className="mj-hero__ctas">
            <button
              type="button"
              className="mj-btn mj-btn--primary mj-btn--xl"
              onClick={onPlaySolo}
              disabled={busyMode !== null}
            >
              <Play size={16} fill="currentColor" />
              <span>
                {busyMode === 'solo'
                  ? 'Dealing Table…'
                  : themeId === 'vr-chaos'
                    ? `Play VR Chaos (${activeRulesetMeta.shortName})`
                    : `Play Solo (${activeRulesetMeta.shortName})`}
              </span>
            </button>

            <button
              type="button"
              className="mj-btn mj-btn--secondary mj-btn--xl"
              onClick={onCreatePrivate}
              disabled={busyMode !== null}
            >
              <Users size={16} />
              <span>{busyMode === 'private' ? 'Opening Table…' : 'Create Private Table'}</span>
            </button>
          </div>

          {/* Instant Viral / Discovery Modes: 60s Daily Nanikiru Puzzle & AI Chaos Cage Match */}
          <div className="mj-hero-extras">
            {onOpenDailyPuzzle && (
              <button
                type="button"
                className="mj-extra-pill is-daily"
                onClick={() => {
                  soundEngine.playSelect();
                  onOpenDailyPuzzle();
                }}
              >
                <Sparkles size={14} />
                <span>🧩 Daily 何切る (60s Puzzle)</span>
              </button>
            )}
            {onStartCageMatch && (
              <button
                type="button"
                className="mj-extra-pill is-cage"
                disabled={busyMode !== null}
                onClick={() => {
                  setThemeId('vr-chaos');
                  soundEngine.playSlap();
                  void onStartCageMatch();
                }}
              >
                <Bot size={14} />
                <span>
                  {busyMode === 'cage'
                    ? 'Launching Cage Match…'
                    : '🤖 Watch AI Chaos Cage Match'}
                </span>
              </button>
            )}
          </div>

          {/* Quiet utility row: Seat Name + Join by Room Code */}
          <div className="mj-hero-utility-row">
            <div className="mj-guest-pill-wrap">
              <span className="mj-guest-pill__label">Seat name</span>
              {editingName ? (
                <form className="mj-guest-form" onSubmit={commitName}>
                  <input
                    type="text"
                    className="mj-input mj-input--sm"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={24}
                    autoFocus
                    aria-label="Guest display name"
                    placeholder="Optional guest name"
                  />
                  <button
                    type="submit"
                    className="mj-btn mj-btn--primary mj-btn--sm"
                    aria-label="Save guest name"
                  >
                    <Check size={14} />
                    <span>Save</span>
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  className="mj-guest-inline-btn"
                  onClick={startEdit}
                  title="Optional — click to change your guest name"
                >
                  <strong>{guestName || 'Guest'}</strong>
                  <Pencil size={12} />
                </button>
              )}
            </div>

            <span className="mj-hero-utility-sep" aria-hidden="true" />

            <form className="mj-join-code-form" onSubmit={handleJoinCodeSubmit}>
              <input
                type="text"
                className="mj-input mj-input--sm mj-join-code-input"
                value={roomInput}
                onChange={(e) => {
                  setRoomInput(e.target.value);
                  if (roomInputErr) setRoomInputErr(null);
                }}
                placeholder="Room code…"
                aria-label="Join by room code or invite link"
                maxLength={64}
              />
              <button
                type="submit"
                className="mj-btn mj-btn--ghost mj-btn--sm"
                disabled={!roomInput.trim()}
              >
                <span>Join</span>
                <ArrowRight size={13} />
              </button>
            </form>
          </div>

          {(error || roomInputErr) && (
            <div className="mj-banner mj-banner--error" role="alert">
              {error ?? roomInputErr}
            </div>
          )}

          {/* Interactive sculpted Mahjong tiles on a live parlor felt tray */}
          <div className="mj-hero-tray">
            <div className="mj-hero-tray__felt" style={trayFeltStyle}>
              <div className="mj-hero-tray__tiles" role="group" aria-label="Interactive Mahjong tiles">
                {SHOWCASE_TILES.map((tile, i) => {
                  const isSelected = selectedShowcase === tile.kind;
                  return (
                    <button
                      key={tile.kind}
                      type="button"
                      className={`mj-hero-tray__tile ${isSelected ? 'is-selected' : ''}`}
                      style={{ '--tile-i': i } as React.CSSProperties}
                      onClick={() => {
                        setSelectedShowcase(tile.kind);
                        soundEngine.playSelect();
                      }}
                      aria-pressed={isSelected}
                      aria-label={`${tile.en} (${tile.zh})`}
                      title={`${tile.zh} · ${tile.en}`}
                    >
                      <MahjongTile kind={tile.kind} size="md" selected={isSelected} />
                    </button>
                  );
                })}
              </div>

              <div className="mj-hero-tray__footer">
                <div className="mj-hero-tray__caption">
                  <span className="mj-hero-tray__zh">{activeTileInfo.zh}</span>
                  <span>{activeTileInfo.en}</span>
                  <span className="mj-hero-tray__hint">· Click tiles to clack</span>
                </div>

                <div className="mj-hero-swatches" role="radiogroup" aria-label="Preview table felt">
                  {FELT_LIST.map((felt) => {
                    const active = prefs.feltColor === felt.id;
                    return (
                      <button
                        key={felt.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={`mj-hero-swatch ${active ? 'is-active' : ''}`}
                        onClick={() => {
                          updatePrefs({ feltColor: felt.id });
                          soundEngine.playSelect();
                        }}
                        title={`Table felt: ${felt.label}`}
                        aria-label={`Table felt: ${felt.label}`}
                      >
                        <span style={{ background: felt.swatch }} />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Around the Table — Social Parlor Feature Plaques */}
          <div className="mj-parlor-section" aria-label="Table hangout features">
            <div className="mj-parlor-section__head">
              <span className="mj-parlor-rule" aria-hidden="true" />
              <span className="mj-parlor-eyebrow">Around the Table</span>
              <span className="mj-parlor-rule" aria-hidden="true" />
            </div>

            <div className="mj-parlor-grid">
              {PARLOR_FEATURES.map((feat) => {
                const Icon = feat.icon;
                return (
                  <article key={feat.title} className="mj-parlor-plaque">
                    <div className="mj-parlor-plaque__top">
                      <span className="mj-parlor-plaque__icon" aria-hidden="true">
                        <Icon size={15} />
                      </span>
                      <div className="mj-parlor-plaque__titles">
                        <h3>{feat.title}</h3>
                        <span className="mj-parlor-plaque__zh" aria-hidden="true">
                          {feat.zh}
                        </span>
                      </div>
                    </div>
                    <p>{feat.body}</p>
                  </article>
                );
              })}
            </div>
          </div>

          <div className="mj-hero__footnote">
            <span>Server-dealt 136-tile wall</span>
            <span aria-hidden="true">·</span>
            <span>Live 叫糊 / Tenpai wait counts</span>
            <span aria-hidden="true">·</span>
            <span>Table chat &amp; quick reactions</span>
            <span aria-hidden="true">·</span>
            <button type="button" className="mj-text-link" onClick={onOpenSettings}>
              Customize 3D tiles &amp; sound
            </button>
          </div>
        </section>
      </main>
    </div>
  );
}
