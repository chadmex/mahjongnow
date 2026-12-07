import React, { useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Globe, Pencil, Plus, RotateCcw, Timer, X } from 'lucide-react';
import {
  RULESET_LIST,
  STAKE_TIERS,
  TURN_TIMER_PRESET_LIST,
  canEnterStakeTier,
  getRulesetMeta,
  getStakeTier,
} from '@mahjongnow/engine';
import type {
  MatchIntegrityMode,
  OramaSkillLevel,
  RulesetId,
  StakeTierId,
  TileKind,
  TurnTimerPreset,
  WalletSummary,
} from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { getRegionalRulesetOrder, useLocale } from '../lib/i18n';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';
import { ChipStackGlyph, KowloonSealBadge } from './icons/ParlorGlyphs';
import type { ParlorLedgerTab } from './ParlorLedgerModal';
import { ParlorSponsorSlot } from './ParlorSponsorSlot';

interface LandingViewProps {
  guestName: string;
  wallet: WalletSummary | null;
  selectedRuleset: RulesetId;
  selectedTurnTimer: TurnTimerPreset;
  selectedOramaLevel: OramaSkillLevel;
  selectedStakeTier: StakeTierId;
  selectedIntegrityMode: MatchIntegrityMode;
  onSelectRuleset: (id: RulesetId) => void;
  onSelectTurnTimer: (preset: TurnTimerPreset) => void;
  onSelectOramaLevel: (level: OramaSkillLevel) => void;
  onSelectStakeTier: (id: StakeTierId) => void;
  onSelectIntegrityMode: (mode: MatchIntegrityMode) => void;
  onUpdateGuestName: (name: string) => Promise<void>;
  onPlaySolo: () => Promise<void>;
  onCreatePrivate: () => Promise<void>;
  onStartCageMatch?: () => Promise<void>;
  onReplaySeed?: (seed: string, rulesetId?: RulesetId) => Promise<void>;
  initialSeed?: string | null;
  onClearInitialSeed?: () => void;
  onJoinRoomCode: (code: string) => void;
  onOpenDailyPuzzle?: () => void;
  onOpenLedger: (tab?: ParlorLedgerTab) => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  busyMode: 'solo' | 'private' | 'cage' | null;
  error: string | null;
  hideSponsor?: boolean;
}

const FAN_TILES: ReadonlyArray<{ kind: TileKind; label: string }> = [
  { kind: 'E', label: 'East Wind' },
  { kind: 'C', label: 'Red Dragon' },
  { kind: 'F', label: 'Green Dragon' },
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
  wallet,
  selectedRuleset,
  selectedTurnTimer,
  selectedOramaLevel,
  selectedStakeTier,
  selectedIntegrityMode,
  onSelectRuleset,
  onSelectTurnTimer,
  onSelectOramaLevel,
  onSelectStakeTier,
  onSelectIntegrityMode,
  onUpdateGuestName,
  onPlaySolo,
  onCreatePrivate,
  onStartCageMatch,
  onReplaySeed,
  initialSeed = null,
  onClearInitialSeed,
  onJoinRoomCode,
  onOpenDailyPuzzle,
  onOpenLedger,
  onOpenLearn,
  onOpenSettings,
  busyMode,
  error,
  hideSponsor = false,
}: LandingViewProps) {
  const { themeId, setThemeId } = useTheme();
  const { isIndo, toggleLocalePair, pick } = useLocale();
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(guestName);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputErr, setRoomInputErr] = useState<string | null>(null);
  const [clackedTile, setClackedTile] = useState<TileKind | null>(null);
  const clackTimerRef = useRef<number | null>(null);

  const activeRulesetMeta = getRulesetMeta(selectedRuleset);
  const activeStakeMeta = getStakeTier(selectedStakeTier);
  const isChaos = themeId === 'vr-chaos';

  const orderedRulesets = useMemo(() => {
    const order = getRegionalRulesetOrder(isIndo);
    const byId = new Map(RULESET_LIST.map((r) => [r.id, r]));
    const ordered = order
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));
    const seen = new Set(ordered.map((r) => r.id));
    const extras = RULESET_LIST.filter((r) => !seen.has(r.id));
    return [...ordered, ...extras];
  }, [isIndo]);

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
      setRoomInputErr('Enter a valid table code or invite link.');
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
      {/* Refined Kowloon Parlor Top Navigation */}
      <header className="mj-landing-nav">
        <div className="mj-landing-nav__inner">
          <div className="mj-landing-brand">
            <span className="mj-landing-brand__tile" aria-hidden="true">中</span>
            <span className="mj-landing-brand__word">MAHJONGNOW</span>
          </div>

          <nav className="mj-landing-nav__links" aria-label="Primary links">
            <div className="mj-mode-pill" role="radiogroup" aria-label="Table atmosphere">
              <button
                type="button"
                role="radio"
                aria-checked={!isChaos}
                className={`mj-mode-pill__btn ${!isChaos ? 'is-active' : ''}`}
                onClick={() => {
                  setThemeId('table-3d');
                  onSelectIntegrityMode('parlor_stakes');
                  soundEngine.playSelect();
                }}
              >
                Classic
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={isChaos}
                className={`mj-mode-pill__btn is-chaos ${isChaos ? 'is-active' : ''}`}
                onClick={() => {
                  setThemeId('vr-chaos');
                  soundEngine.playSelect();
                }}
              >
                Backroom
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
                  soundEngine.playSelect();
                  void onStartCageMatch();
                }}
              >
                {busyMode === 'cage' ? 'Opening…' : 'AI Cage'}
              </button>
            )}
            <button
              type="button"
              className="mj-nav-link mj-locale-toggle"
              onClick={() => {
                soundEngine.playSelect();
                toggleLocalePair();
              }}
              title={
                isIndo
                  ? 'Switch language to English / 中文'
                  : 'Ganti bahasa ke Bahasa Indonesia / English'
              }
            >
              <Globe size={13} />
              <span>{isIndo ? 'ID · EN' : 'EN · 中文'}</span>
            </button>
            <button type="button" className="mj-nav-link" onClick={onOpenLearn}>
              {pick('Rules', 'Aturan')}
            </button>
            <button type="button" className="mj-nav-link" onClick={onOpenSettings}>
              {pick('Craft', 'Meja')}
            </button>

            {/* Engraved Brass Bankroll & Kowloon Seal Tally Counter */}
            {wallet && (
              <div className="mj-brass-wallet-counter">
                <button
                  type="button"
                  className={`mj-brass-wallet-counter__main ${
                    wallet.isLowChips && wallet.canClaimAdReplenish ? 'is-low-ready' : ''
                  }`}
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenLedger('passbook');
                  }}
                  title={`${wallet.tier.chinese} (${wallet.tier.label}) · ${wallet.rankPoints.toLocaleString()} RP · Open Passbook & 24h Tea Break`}
                >
                  <KowloonSealBadge tierId={wallet.tier.id} size={20} />
                  <span className="mj-brass-wallet-counter__sep" aria-hidden="true" />
                  <ChipStackGlyph size={15} />
                  <strong className="mj-tabular">{wallet.balance.toLocaleString()}</strong>
                </button>
                <button
                  type="button"
                  className="mj-brass-wallet-counter__add"
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenLedger('cashier');
                  }}
                  aria-label="Open Cashier Cage to top up chips"
                  title="Cashier Cage · Top Up Chips"
                >
                  <Plus size={13} />
                </button>
              </div>
            )}
          </nav>
        </div>
      </header>

      {/* Editorial Criterion Kowloon Center Stage */}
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
          <div className="mj-poster-eyebrow">
            <span>{pick('九龍雀館 · KOWLOON PARLOR', 'MAJIANG SPORT INDONESIA · PB ORAMA 108')}</span>
            <span aria-hidden="true">·</span>
            <span>{pick('EST. 1994', 'KEJUARAAN 2026')}</span>
          </div>

          {/* Interactive 3-Tile Porcelain Centerpiece */}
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

          {/* Criterion Editorial Display Title */}
          <h1 className="mj-poster-title">
            {isIndo ? (
              <>
                EMPAT ANGIN. <em>TANPA TUNGGU.</em>
              </>
            ) : (
              <>
                FOUR WINDS. <em>ZERO WAIT.</em>
              </>
            )}
          </h1>
          <p className="mj-poster-sub">
            {pick(
              'Seven authentic regional rulesets in sculpted 3D. Voice seats, shared music, and real Kowloon stakes.',
              'PB ORAMA 108 resmi (Kejuaraan 2026) & 6 aturan mahjong dunia dalam 3D. Suara meja, lempar dadu interaktif & timer resmi.',
            )}
          </p>

          {/* All 7 Rulesets */}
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
            <span>
              {activeRulesetMeta.startingHandSize} {pick('tiles', 'ubin')}
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeRulesetMeta.tagline}</span>
          </div>

          {/* Turn Shot Clock & PB ORAMA Tier Bar */}
          <div className="mj-landing-clock-row" role="group" aria-label="Turn clock & tier">
            <span className="mj-landing-clock-tag">
              <Timer size={12} />
              <span>{pick('Clock', 'Timer')}</span>
            </span>
            {TURN_TIMER_PRESET_LIST.filter((p) =>
              selectedRuleset === 'orama-18'
                ? p.id === 'orama_beginner' ||
                  p.id === 'orama_pro' ||
                  p.id === 'standard' ||
                  p.id === 'off'
                : p.id === 'blitz' || p.id === 'standard' || p.id === 'relaxed' || p.id === 'off',
            ).map((preset) => (
              <button
                key={preset.id}
                type="button"
                className={`mj-clock-chip ${selectedTurnTimer === preset.id ? 'is-active' : ''}`}
                onClick={() => {
                  soundEngine.playSelect();
                  onSelectTurnTimer(preset.id);
                }}
              >
                {isIndo ? preset.labelId : preset.label}
              </button>
            ))}

            {selectedRuleset === 'orama-18' && (
              <div className="mj-orama-tier-pill" role="radiogroup" aria-label="PB ORAMA Tier">
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedOramaLevel === 'pemula'}
                  className={`mj-clock-chip ${selectedOramaLevel === 'pemula' ? 'is-active' : ''}`}
                  title={pick(
                    'Pemula: 0-pt min win, 8s turn clock + 2×15s ext',
                    'Pemula: Min 0 Poin, 8 detik + 2×15d ekstensi',
                  )}
                  onClick={() => {
                    soundEngine.playSelect();
                    onSelectOramaLevel('pemula');
                  }}
                >
                  Pemula (0-pt)
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={selectedOramaLevel === 'kejuaraan'}
                  className={`mj-clock-chip ${selectedOramaLevel === 'kejuaraan' ? 'is-active' : ''}`}
                  title={pick(
                    'Kejuaraan 2026: 5-pt min win, 5s turn clock + 2×15s ext',
                    'Kejuaraan 2026: Min 5 Poin, 5 detik + 2×15d ekstensi',
                  )}
                  onClick={() => {
                    soundEngine.playSelect();
                    onSelectOramaLevel('kejuaraan');
                  }}
                >
                  Kejuaraan (5-pt)
                </button>
              </div>
            )}
          </div>

          {/* Authentic Kowloon Parlor Stake Room Selector */}
          <div className="mj-landing-stakes" role="radiogroup" aria-label="Choose Parlor Stakes">
            {STAKE_TIERS.map((tier) => {
              const eligible = wallet
                ? canEnterStakeTier(tier.id, wallet.balance, wallet.rankPoints)
                : { allowed: tier.id === 'street' || tier.id === 'mong_kok' };
              const active = selectedStakeTier === tier.id;
              return (
                <button
                  key={tier.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={`mj-landing-stake ${active ? 'is-active' : ''} ${
                    !eligible.allowed ? 'is-locked' : ''
                  }`}
                  title={eligible.allowed ? tier.subtitle : eligible.reason}
                  onClick={() => {
                    soundEngine.playSelect();
                    if (!eligible.allowed) {
                      onOpenLedger(wallet && wallet.balance < tier.minBankroll ? 'passbook' : 'seals');
                      return;
                    }
                    onSelectStakeTier(tier.id);
                  }}
                >
                  <span className="mj-landing-stake__zh">{tier.chinese}</span>
                  <span className="mj-landing-stake__meta mj-tabular">
                    {tier.id === 'street' ? 'Free' : `Base ${tier.baseStake}`}
                  </span>
                </button>
              );
            })}
            <button
              type="button"
              className={`mj-landing-integrity ${
                selectedIntegrityMode === 'backroom_chaos' ? 'is-chaos' : ''
              }`}
              onClick={() => {
                soundEngine.playSelect();
                onSelectIntegrityMode(
                  selectedIntegrityMode === 'parlor_stakes' ? 'backroom_chaos' : 'parlor_stakes',
                );
              }}
              title={
                selectedIntegrityMode === 'parlor_stakes'
                  ? 'Parlor Stakes: Official scoring, Ranked Seal RP active'
                  : 'Backroom Chaos: Slapstick score props & Roulette active (0 Ranked RP)'
              }
            >
              {selectedIntegrityMode === 'parlor_stakes' ? 'Ranked Stakes' : 'Chaos Rules'}
            </button>
          </div>

          {/* Sculpted Porcelain Mahjong-Tile Play CTAs */}
          <div className="mj-tile-actions">
            <button
              type="button"
              className="mj-tile-cta mj-tile-cta--solo"
              disabled={busyMode !== null}
              onClick={() => {
                // Fire network request BEFORE audio worklet unlock so table enters at t=0!
                void onPlaySolo();
                soundEngine.playDiscard();
              }}
            >
              <span className="mj-tile-cta__glyph" aria-hidden="true">
                <span className="mj-tile-cta__corner">{isChaos ? '亂' : '單'}</span>
                <strong>中</strong>
              </span>
              <span className="mj-tile-cta__copy">
                <strong>
                  {busyMode === 'solo'
                    ? pick('Dealing…', 'Membagi…')
                    : pick('Sit & Deal', 'Main Solo')}
                </strong>
                <span>
                  {activeStakeMeta.chinese} · {activeRulesetMeta.shortName}
                </span>
              </span>
            </button>

            <button
              type="button"
              className="mj-tile-cta mj-tile-cta--private"
              disabled={busyMode !== null}
              onClick={() => {
                void onCreatePrivate();
                soundEngine.playDiscard();
              }}
            >
              <span className="mj-tile-cta__glyph" aria-hidden="true">
                <span className="mj-tile-cta__corner">友</span>
                <strong>發</strong>
              </span>
              <span className="mj-tile-cta__copy">
                <strong>
                  {busyMode === 'private'
                    ? pick('Opening…', 'Membuka…')
                    : pick('Open Private Room', 'Buat Meja Privat')}
                </strong>
                <span>
                  {pick('Invite friends · voice, video & DJ', 'Undang teman · suara, dadu & musik')}
                </span>
              </span>
            </button>
          </div>

          {/* Mobile-only quick bar (hidden on desktop so links never duplicate top nav!) */}
          {(onOpenDailyPuzzle || onStartCageMatch) && (
            <div className="mj-poster-quick-links mj-poster-quick-links--mobile-only">
              {onOpenDailyPuzzle && (
                <button
                  type="button"
                  className="mj-poster-quick-link"
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenDailyPuzzle();
                  }}
                >
                  Daily 何切る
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
                    soundEngine.playSelect();
                    void onStartCageMatch();
                  }}
                >
                  {busyMode === 'cage' ? 'Opening…' : 'AI Cage'}
                </button>
              )}
              <span className="mj-poster-quick-sep" aria-hidden="true">·</span>
              <button
                type="button"
                className="mj-poster-quick-link"
                onClick={() => onOpenLedger('seals')}
              >
                Standing
              </button>
            </div>
          )}

          {(error || roomInputErr) && (
            <div className="mj-banner mj-banner--error mj-poster-error" role="alert">
              {error ?? roomInputErr}
            </div>
          )}

          {!hideSponsor && <ParlorSponsorSlot variant="banner" className="mj-poster-sponsor" />}
        </section>
      </main>

      {/* Quiet Single-Line Bottom Dock: Join Room Code + Seat Name + Standing Link */}
      <footer className="mj-landing-dock">
        <div className="mj-landing-dock__inner">
          <form className="mj-dock-join" onSubmit={handleJoinCodeSubmit}>
            <span className="mj-dock-label">{pick('Table code', 'Kode meja')}</span>
            <input
              type="text"
              className="mj-dock-input"
              value={roomInput}
              onChange={(e) => {
                setRoomInput(e.target.value);
                if (roomInputErr) setRoomInputErr(null);
              }}
              placeholder={pick('Enter code or invite link…', 'Masukkan kode atau tautan…')}
              aria-label="Join by room code or invite link"
              maxLength={64}
            />
            <button
              type="submit"
              className="mj-dock-go"
              disabled={!roomInput.trim()}
              aria-label="Join room"
            >
              <span>{pick('Join', 'Gabung')}</span>
              <ArrowRight size={13} />
            </button>
          </form>

          <div className="mj-dock-seat">
            <span className="mj-dock-label">{pick('Regular', 'Pemain')}</span>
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
                title="Click to edit your parlor name"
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
