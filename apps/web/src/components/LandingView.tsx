import React, { useMemo, useRef, useState } from 'react';
import {
  Play,
  Users,
  BookOpen,
  Pencil,
  Check,
  SlidersHorizontal,
  ArrowRight,
  ArrowUpRight,
  Layers,
  Mic,
  Music2,
  Tv,
  Hand,
  Sparkles,
  Bot,
  RotateCcw,
  X,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  RULESET_LIST,
  getDailyNanikiruPuzzle,
  getRulesetMeta,
} from '@mahjongnow/engine';
import type { RulesetId, TileKind } from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { FELT_LIST, FELT_PRESETS, TILE_BACK_LIST } from '../theme/themes';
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

const TOP_ROW_IDS: readonly RulesetId[] = ['hk-136-v1', 'hk-new18', 'riichi', 'tw-16'];
const BOTTOM_ROW_IDS: readonly RulesetId[] = ['sg-my', 'mcr', 'orama-18'];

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
  const [clackingKind, setClackingKind] = useState<TileKind | null>(null);
  const [slapBurst, setSlapBurst] = useState(false);
  const [allRulesExpanded, setAllRulesExpanded] = useState(false);
  const clackTimerRef = useRef<number | null>(null);
  const slapTimerRef = useRef<number | null>(null);

  const activeRulesetMeta = getRulesetMeta(selectedRuleset);
  const daily = useMemo(() => getDailyNanikiruPuzzle(), []);

  const orderedRulesets = useMemo(() => {
    const byId = new Map(RULESET_LIST.map((r) => [r.id, r]));
    const top = TOP_ROW_IDS.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    const bottom = BOTTOM_ROW_IDS.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
    const seen = new Set([...top, ...bottom].map((r) => r.id));
    const extras = RULESET_LIST.filter((r) => !seen.has(r.id));
    return {
      top,
      bottom: [...bottom, ...extras],
      all: [...top, ...bottom, ...extras],
    };
  }, []);

  const startEdit = () => {
    setDraftName(guestName);
    setEditingName(true);
  };

  const cancelEdit = () => {
    setEditingName(false);
    setDraftName(guestName);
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

  const handleSelectRuleset = (id: RulesetId, el?: HTMLElement | null) => {
    onSelectRuleset(id);
    soundEngine.playSelect();
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  };

  const handleTileClack = (kind: TileKind) => {
    if (selectedShowcase === kind) {
      soundEngine.playDiscard();
    } else {
      setSelectedShowcase(kind);
      soundEngine.playSelect();
    }
    setClackingKind(kind);
    if (clackTimerRef.current) window.clearTimeout(clackTimerRef.current);
    clackTimerRef.current = window.setTimeout(() => setClackingKind(null), 190);
  };

  const handleTestSlap = () => {
    soundEngine.playSlap();
    soundEngine.haptic([18, 24, 14]);
    setSlapBurst(true);
    if (slapTimerRef.current) window.clearTimeout(slapTimerRef.current);
    slapTimerRef.current = window.setTimeout(() => setSlapBurst(false), 520);
  };

  const activeTileInfo =
    SHOWCASE_TILES.find((t) => t.kind === selectedShowcase) ?? SHOWCASE_TILES[6]!;
  const activeFelt = FELT_PRESETS[prefs.feltColor];

  const trayFeltStyle =
    themeId !== 'zen'
      ? {
          backgroundColor: activeFelt.swatch,
          backgroundImage: `repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.018) 0 1px, transparent 1px 5px), radial-gradient(ellipse at 50% 40%, ${activeFelt.centerHex} 0%, ${activeFelt.swatch} 58%, ${activeFelt.edgeHex} 100%)`,
        }
      : undefined;

  const isChaos = themeId === 'vr-chaos';
  const steadyModeLabel =
    themeId === 'zen'
      ? 'Steady · Zen 2D'
      : themeId === 'club'
        ? 'Steady · Club'
        : 'Classic 3D Table';

  const dailyPreviewTiles = daily.puzzle.hand.slice(0, 3);

  return (
    <div className="mj-landing">
      <header className="mj-topbar mj-topbar--landing">
        <div className="mj-landing-topbar__inner">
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
        </div>
      </header>

      <main className="mj-landing__main">
        <div className="mj-landing__container">
          {initialSeed && onReplaySeed && (
            <div className="mj-seed-challenge-banner">
              <div className="mj-seed-challenge-banner__text">
                <strong>Challenge Wall #{initialSeed} · {activeRulesetMeta.shortName}</strong>
                <span>Replay this exact shuffled wall and see if you beat your friend’s line.</span>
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

          {/* Above-the-Fold 2-Column Editorial Split Stage */}
          <section className="mj-hero-split" aria-label="Start playing MahjongNOW">
            {/* LEFT COLUMN: Editorial Headline + Unified Command Deck */}
            <div className="mj-hero-split__left">
              <div className="mj-hero__seal-row">
                <span className="mj-stamp" aria-hidden="true">{activeRulesetMeta.chinese}</span>
                <span className="mj-hero__ruleset">
                  Instant Browser Mahjong · Free · No Account
                </span>
              </div>

              <h1 className="mj-hero__title">
                Pull up a chair.<br />
                Deal in <em>seconds.</em>
              </h1>

              <p className="mj-hero__sub">
                7 authentic regional rulesets with sculpted 3D tiles, built-in voice chat, shared music, and optional{' '}
                <strong>VR Chaos</strong> slapstick.
              </p>

              {/* Unified Play Console */}
              <div className="mj-play-console">
                <div className="mj-play-console__head">
                  <span className="mj-play-console__label">Configure Table</span>

                  <div className="mj-guest-pill-wrap">
                    <span className="mj-guest-pill__label">Seat</span>
                    {editingName ? (
                      <form className="mj-guest-form" onSubmit={commitName}>
                        <input
                          type="text"
                          className="mj-input mj-input--sm"
                          value={draftName}
                          onChange={(e) => setDraftName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.preventDefault();
                              cancelEdit();
                            }
                          }}
                          maxLength={24}
                          autoFocus
                          aria-label="Guest display name"
                          placeholder="Seat name"
                        />
                        <button
                          type="submit"
                          className="mj-btn mj-btn--primary mj-btn--sm"
                          aria-label="Save guest name"
                        >
                          <Check size={13} />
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
                        <Pencil size={11} />
                      </button>
                    )}
                  </div>
                </div>

                {/* Scoped Zero-Orphan 7-Ruleset Selector (4+3 on Desktop, 1-row Snap Rail + All 7 on Mobile) */}
                <div className="mj-console-rulesets-wrap">
                  <div className="mj-console-rulesets-mobile-bar">
                    <span className="mj-console-rulesets-mobile-hint">
                      Ruleset · <strong>{activeRulesetMeta.shortName}</strong>
                    </span>
                    <button
                      type="button"
                      className="mj-console-all-btn"
                      aria-expanded={allRulesExpanded}
                      onClick={() => {
                        setAllRulesExpanded((prev) => !prev);
                        soundEngine.playSelect();
                      }}
                    >
                      <span>{allRulesExpanded ? 'Compact' : `All ${orderedRulesets.all.length}`}</span>
                      {allRulesExpanded ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    </button>
                  </div>

                  {/* Desktop Balanced 4 + 3 Grid */}
                  <div
                    className="mj-console-rulesets-desktop"
                    role="radiogroup"
                    aria-label="Choose Mahjong Ruleset"
                  >
                    <div className="mj-console-rulesets__row mj-console-rulesets__row--top">
                      {orderedRulesets.top.map((r) => {
                        const active = selectedRuleset === r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`mj-console-ruleset-pill ${active ? 'is-active' : ''}`}
                            onClick={() => handleSelectRuleset(r.id)}
                          >
                            <strong>{r.shortName}</strong>
                            <span>{r.chinese}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="mj-console-rulesets__row mj-console-rulesets__row--bottom">
                      {orderedRulesets.bottom.map((r) => {
                        const active = selectedRuleset === r.id;
                        return (
                          <button
                            key={r.id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            className={`mj-console-ruleset-pill ${active ? 'is-active' : ''}`}
                            onClick={() => handleSelectRuleset(r.id)}
                          >
                            <strong>{r.shortName}</strong>
                            <span>{r.chinese}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Mobile 1-Row Horizontal Snap Rail (expands to clean wrapped grid when All 7 tapped) */}
                  <div
                    className={`mj-console-rulesets-mobile ${allRulesExpanded ? 'is-expanded' : ''}`}
                    role="radiogroup"
                    aria-label="Choose Mahjong Ruleset"
                  >
                    {orderedRulesets.all.map((r) => {
                      const active = selectedRuleset === r.id;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`mj-console-ruleset-pill ${active ? 'is-active' : ''}`}
                          onClick={(e) => handleSelectRuleset(r.id, e.currentTarget)}
                        >
                          <strong>{r.shortName}</strong>
                          <span>{r.chinese}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* 1-Line Live Ruleset Spec Bar */}
                  <div className="mj-console-rule-spec">
                    <span className="mj-ruleset-spec-chip">
                      {activeRulesetMeta.startingHandSize}-Tile ·{' '}
                      {activeRulesetMeta.minScoreToWin} {activeRulesetMeta.unitLabel} Min
                    </span>
                    <span className="mj-console-rule-spec__text">{activeRulesetMeta.tagline}</span>
                    <button
                      type="button"
                      className="mj-console-rule-spec__link"
                      onClick={onOpenLearn}
                    >
                      <span>Rules</span>
                      <ArrowUpRight size={12} />
                    </button>
                  </div>
                </div>

                {/* Harmonized 2-Segment Table Mode Switch */}
                <div className="mj-console-mode" role="radiogroup" aria-label="Choose Table Mode">
                  <button
                    type="button"
                    role="radio"
                    aria-checked={!isChaos}
                    className={`mj-console-mode__btn ${!isChaos ? 'is-active' : ''}`}
                    onClick={() => {
                      if (isChaos) setThemeId('table-3d');
                      soundEngine.playSelect();
                    }}
                  >
                    <Layers size={14} />
                    <span>{steadyModeLabel}</span>
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={isChaos}
                    className={`mj-console-mode__btn is-chaos ${isChaos ? 'is-active' : ''}`}
                    onClick={() => {
                      setThemeId('vr-chaos');
                      soundEngine.playSlap();
                    }}
                  >
                    <Hand size={14} />
                    <span>VR Chaos · Slapstick</span>
                  </button>
                </div>

                {/* Primary & Secondary Play CTAs */}
                <div className="mj-console-ctas">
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
                        : isChaos
                          ? `Play VR Chaos · ${activeRulesetMeta.shortName}`
                          : `Play Solo · ${activeRulesetMeta.shortName}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--xl"
                    onClick={onCreatePrivate}
                    disabled={busyMode !== null}
                  >
                    <Users size={16} />
                    <span>{busyMode === 'private' ? 'Opening…' : 'Private Table'}</span>
                  </button>
                </div>

                {/* Quiet Inline Join Room Code Strip */}
                <form className="mj-console-join" onSubmit={handleJoinCodeSubmit}>
                  <span className="mj-console-join__label">Have an invite code?</span>
                  <div className="mj-console-join__controls">
                    <input
                      type="text"
                      className="mj-input mj-input--sm mj-join-code-input"
                      value={roomInput}
                      onChange={(e) => {
                        setRoomInput(e.target.value);
                        if (roomInputErr) setRoomInputErr(null);
                      }}
                      placeholder="Room code or link…"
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
                  </div>
                </form>

                {(error || roomInputErr) && (
                  <div className="mj-banner mj-banner--error" role="alert">
                    {error ?? roomInputErr}
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Beveled Interactive Parlor Stage + Live Discovery Rail */}
            <div className="mj-hero-split__right">
              <div className={`mj-parlor-stage ${isChaos ? 'is-chaos' : ''}`}>
                <span className="mj-parlor-stage__corner is-tl" aria-hidden="true" />
                <span className="mj-parlor-stage__corner is-tr" aria-hidden="true" />
                <span className="mj-parlor-stage__corner is-bl" aria-hidden="true" />
                <span className="mj-parlor-stage__corner is-br" aria-hidden="true" />

                <div className="mj-parlor-stage__felt" style={trayFeltStyle}>
                  {/* Stage Header: Live Mode Status + Live Felt & Tile-Back Material Swatches */}
                  <div className="mj-parlor-stage__header">
                    <div className={`mj-stage-status ${isChaos ? 'is-chaos' : ''}`}>
                      <span className="mj-stage-status__dot" aria-hidden="true" />
                      <span>
                        {isChaos ? 'VR Chaos · Armed' : `3D Parlor · ${activeRulesetMeta.shortName}`}
                      </span>
                    </div>

                    <div className="mj-stage-materials" aria-label="Customize preview felt and tile backs">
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
                              title={`Felt: ${felt.label}`}
                              aria-label={`Felt: ${felt.label}`}
                            >
                              <span style={{ background: felt.swatch }} />
                            </button>
                          );
                        })}
                      </div>

                      <span className="mj-stage-materials__sep" aria-hidden="true" />

                      <div className="mj-hero-swatches" role="radiogroup" aria-label="Preview tile back color">
                        {TILE_BACK_LIST.map((back) => {
                          const active = prefs.tileBack === back.id;
                          return (
                            <button
                              key={back.id}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              className={`mj-hero-swatch mj-hero-swatch--round ${active ? 'is-active' : ''}`}
                              onClick={() => {
                                updatePrefs({ tileBack: back.id });
                                soundEngine.playSelect();
                              }}
                              title={`Tile back: ${back.label}`}
                              aria-label={`Tile back: ${back.label}`}
                            >
                              <span style={{ background: back.swatch }} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Debossed Brass Compass Watermark */}
                  <div className="mj-stage-compass" aria-hidden="true">
                    <span>東</span>
                    <span>南</span>
                    <span>西</span>
                    <span>北</span>
                  </div>

                  {/* Sculpted 3D Tile Hand resting on shaded walnut rack ledge */}
                  <div className={`mj-stage-rack ${slapBurst ? 'is-slap-shake' : ''}`}>
                    {slapBurst && (
                      <div className="mj-stage-slap-stamp" aria-live="polite">
                        SLAP!
                      </div>
                    )}
                    <div
                      className="mj-hero-tray__tiles"
                      role="group"
                      aria-label="Interactive sculpted Mahjong tiles"
                    >
                      {SHOWCASE_TILES.map((tile, i) => {
                        const isSelected = selectedShowcase === tile.kind;
                        const isClacking = clackingKind === tile.kind;
                        return (
                          <button
                            key={tile.kind}
                            type="button"
                            className={`mj-hero-tray__tile ${isSelected ? 'is-selected' : ''} ${isClacking ? 'is-clacking' : ''}`}
                            style={{ '--tile-i': i } as React.CSSProperties}
                            onClick={() => handleTileClack(tile.kind)}
                            aria-pressed={isSelected}
                            aria-label={`${tile.en} (${tile.zh})`}
                            title={`${tile.zh} · ${tile.en} — click to clack`}
                          >
                            <MahjongTile kind={tile.kind} size="md" selected={isSelected} />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Engraved Tile Callout Footer */}
                  <div className="mj-parlor-stage__callout">
                    <div className="mj-parlor-stage__tile-meta">
                      <span className="mj-parlor-stage__zh">{activeTileInfo.zh}</span>
                      <div className="mj-parlor-stage__names">
                        <strong>{activeTileInfo.en}</strong>
                        <span>Click any tile to clack · {activeRulesetMeta.startingHandSize}-tile rules</span>
                      </div>
                    </div>

                    <div className="mj-parlor-stage__callout-actions">
                      {isChaos && (
                        <button
                          type="button"
                          className="mj-stage-slap-btn"
                          onClick={handleTestSlap}
                        >
                          <Hand size={12} />
                          <span>Test Slap</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="mj-stage-customize-btn"
                        onClick={onOpenSettings}
                      >
                        <span>3D Tiles</span>
                        <ArrowUpRight size={12} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2-Card Live Discovery Rail (Directly Below Stage, Above 900px Desktop Fold) */}
              {(onOpenDailyPuzzle || onStartCageMatch) && (
                <div className="mj-discovery-rail">
                  {onOpenDailyPuzzle && (
                    <button
                      type="button"
                      className="mj-discovery-card is-daily"
                      onClick={() => {
                        soundEngine.playSelect();
                        onOpenDailyPuzzle();
                      }}
                    >
                      <span className="mj-discovery-card__watermark" aria-hidden="true">何切る</span>
                      <div className="mj-discovery-card__copy">
                        <span className="mj-discovery-badge">
                          <Sparkles size={11} />
                          <span>Daily #{daily.dayNumber} · 60s</span>
                        </span>
                        <h2>Daily 何切る Puzzle</h2>
                        <p>{daily.puzzle.title}</p>
                        <span className="mj-discovery-card__cta">
                          <span>Solve discard</span>
                          <ArrowRight size={13} />
                        </span>
                      </div>
                      <div className="mj-mini-tile-fan" aria-hidden="true">
                        {dailyPreviewTiles.map((kind, idx) => (
                          <MahjongTile key={`${kind}-${idx}`} kind={kind} size="xs" showIndex={false} />
                        ))}
                      </div>
                    </button>
                  )}

                  {onStartCageMatch && (
                    <button
                      type="button"
                      className="mj-discovery-card is-cage"
                      disabled={busyMode !== null}
                      onClick={() => {
                        setThemeId('vr-chaos');
                        soundEngine.playSlap();
                        void onStartCageMatch();
                      }}
                    >
                      <span className="mj-discovery-card__watermark" aria-hidden="true">雀神</span>
                      <div className="mj-discovery-card__copy">
                        <span className="mj-discovery-badge">
                          <span className="mj-live-badge-dot" aria-hidden="true" />
                          <Bot size={11} />
                          <span>Live Spectate</span>
                        </span>
                        <h2>AI Chaos Cage Match</h2>
                        <p>4 unhinged bots, flying tiles, raids &amp; slaps in 3D.</p>
                        <span className="mj-discovery-card__cta">
                          <span>{busyMode === 'cage' ? 'Launching…' : 'Watch live'}</span>
                          <ArrowRight size={13} />
                        </span>
                      </div>
                    </button>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* Below-the-Fold Asymmetric 12-Col Editorial Bento ("Around the Table") */}
          <section className="mj-bento-band" aria-label="Around the table features">
            <div className="mj-bento-head">
              <span className="mj-bento-head__label">Around the Table</span>
              <span className="mj-bento-head__rule" aria-hidden="true" />
            </div>

            <div className="mj-bento-grid">
              {/* Wide Card 1 (7 cols): Interactive 7 Rulesets Showcase */}
              <article className="mj-bento-card mj-bento-card--wide">
                <span className="mj-bento-card__zh-bg" aria-hidden="true">七種賽制</span>
                <div className="mj-bento-card__top">
                  <span className="mj-bento-card__icon" aria-hidden="true">
                    <Layers size={16} />
                  </span>
                  <div>
                    <h3>7 Authentic Rulesets · Calm 3D or VR Chaos</h3>
                    <span className="mj-bento-card__zh">七種賽制 · 真實計番</span>
                  </div>
                </div>
                <p>
                  Full server-validated scoring for Hong Kong Classic &amp; New 18, Japanese Riichi with Dora &amp; Furiten, Chinese Official MCR, ORAMA 18, Singapore/Malaysia Animals, and Taiwanese 16-Tile.
                </p>
                <div className="mj-bento-chips">
                  {orderedRulesets.all.map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      className={`mj-bento-chip ${selectedRuleset === r.id ? 'is-active' : ''}`}
                      onClick={() => handleSelectRuleset(r.id)}
                    >
                      {r.shortName}
                    </button>
                  ))}
                </div>
              </article>

              {/* Standard Card 2 (5 cols): Built-In Voice Chat */}
              <article className="mj-bento-card mj-bento-card--std">
                <span className="mj-bento-card__zh-bg" aria-hidden="true">語音吹水</span>
                <div className="mj-bento-card__top">
                  <span className="mj-bento-card__icon mj-bento-card__icon--voice" aria-hidden="true">
                    <Mic size={16} />
                  </span>
                  <div>
                    <h3>Built-In Voice &amp; 4G Relay</h3>
                    <span className="mj-bento-card__zh">即時語音</span>
                  </div>
                </div>
                <p>
                  Talk straight from your seat with live speaking rings, voice FX, and automatic mobile 4G relay fallback — no Discord call needed.
                </p>
                <div className="mj-bento-motif mj-bento-motif--voice" aria-hidden="true">
                  <span className="mj-voice-ring" />
                  <span className="mj-voice-ring" />
                  <span className="mj-voice-ring" />
                  <span className="mj-voice-pill">Live Seat Audio</span>
                </div>
              </article>

              {/* Standard Card 3 (5 cols): Shared Music & DJ */}
              <article className="mj-bento-card mj-bento-card--std">
                <span className="mj-bento-card__zh-bg" aria-hidden="true">同步聽歌</span>
                <div className="mj-bento-card__top">
                  <span className="mj-bento-card__icon" aria-hidden="true">
                    <Music2 size={16} />
                  </span>
                  <div>
                    <h3>Shared Music &amp; Table DJ</h3>
                    <span className="mj-bento-card__zh">同步電台</span>
                  </div>
                </div>
                <p>
                  Spin preloaded SoundCloud playlists, Parlor Radio, Spotify Jam links, or broadcast any live browser tab directly to the table.
                </p>
                <div className="mj-bento-eq" aria-hidden="true">
                  <div className="mj-bento-eq__bars">
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                  <div className="mj-bento-chips">
                    <span className="mj-bento-chip">SoundCloud</span>
                    <span className="mj-bento-chip">Parlor Radio</span>
                    <span className="mj-bento-chip">Tab DJ</span>
                  </div>
                </div>
              </article>

              {/* Wide Card 4 (7 cols): Watch Together + Live AI Coach & Receipts */}
              <article className="mj-bento-card mj-bento-card--wide">
                <span className="mj-bento-card__zh-bg" aria-hidden="true">同步睇片</span>
                <div className="mj-bento-card__top">
                  <span className="mj-bento-card__icon" aria-hidden="true">
                    <Tv size={16} />
                  </span>
                  <div>
                    <h3>Watch Together, Live Waits &amp; 9:16 Receipts</h3>
                    <span className="mj-bento-card__zh">同步影院 · 即時叫糊</span>
                  </div>
                </div>
                <p>
                  Watch YouTube in sync or share your screen in a floating theater beside your rack, track real-time 叫糊 / Tenpai waits with our local AI Hand Coach, and export 9:16 Shame Receipts with replayable wall seeds.
                </p>
                <div className="mj-bento-chips">
                  <span className="mj-bento-chip">Synced YouTube</span>
                  <span className="mj-bento-chip">Screen Share PiP</span>
                  <span className="mj-bento-chip">AI Sensei / Devil</span>
                  <span className="mj-bento-chip">9:16 Shame Receipt</span>
                  <span className="mj-bento-chip">Spectator Hot-Swap</span>
                </div>
              </article>
            </div>
          </section>

          {/* Editorial Footer Colophon */}
          <footer className="mj-landing-footer">
            <div className="mj-landing-footer__specs">
              <span>Server-dealt 136-tile wall</span>
              <span aria-hidden="true">·</span>
              <span>Live 叫糊 / Tenpai wait counts</span>
              <span aria-hidden="true">·</span>
              <span>Table chat &amp; 5th-friend spectating</span>
            </div>
            <button type="button" className="mj-text-link" onClick={onOpenSettings}>
              Customize 3D tiles, felt &amp; sound
            </button>
          </footer>
        </div>
      </main>
    </div>
  );
}
