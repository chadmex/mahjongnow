import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react';
import {
  RULESET_LIST,
  TURN_TIMER_PRESET_LIST,
  getRulesetMeta,
} from '@mahjongnow/engine/rulesets';
import {
  STAKE_TIERS,
  canEnterStakeTier,
  getStakeTier,
} from '@mahjongnow/engine/ranking';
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
import { MahjongTile } from './MahjongTile';

// Keep sound.ts code-split out of the initial landing bundle for snappy startup
let cachedSoundPromise: Promise<typeof import('../lib/sound')> | null = null;
const loadSound = () => (cachedSoundPromise ??= import('../lib/sound'));
const soundEngine = {
  playSelect: () => {
    void loadSound().then((m) => m.soundEngine.playSelect());
  },
  playDiscard: () => {
    void loadSound().then((m) => m.soundEngine.playDiscard());
  },
  playChipClink: (count = 2) => {
    void loadSound().then((m) => m.soundEngine.playChipClink(count));
  },
};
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
  onPractice?: () => void;
  onPlaySolo: () => Promise<void>;
  onCreatePrivate: () => Promise<void>;
  onPlayPokerVR?: () => void;
  onPrefetchPoker?: () => void;
  onStartCageMatch?: () => Promise<void>;
  onReplaySeed?: (seed: string, rulesetId?: RulesetId) => Promise<void>;
  onPrefetchGame?: () => void;
  initialSeed?: string | null;
  onClearInitialSeed?: () => void;
  onJoinRoomCode: (code: string) => void;
  onOpenDailyPuzzle?: () => void;
  onOpenLedger: (tab?: ParlorLedgerTab) => void;
  onOpenLiveTables: () => void;
  liveRoomCount?: number;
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
  onPractice,
  onPlaySolo,
  onCreatePrivate,
  onPlayPokerVR,
  onPrefetchPoker,
  onStartCageMatch,
  onReplaySeed,
  onPrefetchGame,
  initialSeed = null,
  onClearInitialSeed,
  onJoinRoomCode,
  onOpenDailyPuzzle,
  onOpenLedger,
  onOpenLiveTables,
  liveRoomCount = 0,
  onOpenLearn,
  onOpenSettings,
  busyMode,
  error,
  hideSponsor = false,
}: LandingViewProps) {
  const { themeId, setThemeId } = useTheme();
  const { isIndo, t } = useLocale();
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(guestName);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputErr, setRoomInputErr] = useState<string | null>(null);
  const [clackedTile, setClackedTile] = useState<TileKind | null>(null);
  const clackTimerRef = useRef<number | null>(null);

  const activeRulesetMeta = getRulesetMeta(selectedRuleset);
  const activeStakeMeta = getStakeTier(selectedStakeTier);
  const activeTimerMeta =
    TURN_TIMER_PRESET_LIST.find((p) => p.id === selectedTurnTimer) ?? TURN_TIMER_PRESET_LIST[1]!;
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
      setRoomInputErr(
        t(
          'Enter a valid table code or invite link.',
          'Masukkan kode meja atau tautan undangan yang valid.',
          '請輸入有效的房號或邀請連結。',
        ),
      );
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
      {/* Ultra-Clean 4-Item Top Navigation */}
      <header className="mj-landing-nav">
        <div className="mj-landing-nav__inner">
          <div className="mj-landing-brand">
            <span className="mj-landing-brand__tile" aria-hidden="true">中</span>
            <span className="mj-landing-brand__word">MAHJONGNOW</span>
          </div>

          <nav className="mj-landing-nav__links" aria-label="Primary links">
            <button
              type="button"
              className="mj-nav-live-pill"
              onClick={() => {
                soundEngine.playSelect();
                onOpenLiveTables();
              }}
            >
              <span className={`mj-live-dot ${liveRoomCount > 0 ? 'is-active' : ''}`} aria-hidden="true" />
              <span className="mj-nav-live-pill__full">{t('Live Tables', 'Meja Aktif', '進行中牌桌')}</span>
              <span className="mj-nav-live-pill__short" aria-hidden="true">{t('Live', 'Aktif', '牌桌')}</span>
              {liveRoomCount > 0 && (
                <strong className="mj-nav-live-pill__count mj-tabular">{liveRoomCount}</strong>
              )}
            </button>

            <button
              type="button"
              className="mj-nav-link"
              onClick={() => {
                soundEngine.playSelect();
                onOpenLearn();
              }}
            >
              {t('Rules', 'Aturan', '規則')}
            </button>
            <button
              type="button"
              className="mj-nav-link"
              onClick={() => {
                soundEngine.playSelect();
                onOpenSettings();
              }}
            >
              {t('Settings', 'Pengaturan', '設定')}
            </button>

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
                  title={`${wallet.tier.label} · ${wallet.rankPoints.toLocaleString()} RP · Open Bankroll & Tea Break`}
                >
                  <KowloonSealBadge tierId={wallet.tier.id} size={18} />
                  <span className="mj-brass-wallet-counter__sep" aria-hidden="true" />
                  <ChipStackGlyph size={14} />
                  <strong className="mj-tabular">{wallet.balance.toLocaleString()}</strong>
                </button>
                <button
                  type="button"
                  className="mj-brass-wallet-counter__add"
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenLedger('cashier');
                  }}
                  aria-label="Open Cashier to top up chips"
                  title="Top up chips"
                >
                  <Plus size={12} />
                </button>
              </div>
            )}
          </nav>
        </div>
      </header>

      {/* Focused, Uncluttered Center Stage */}
      <main className="mj-landing-stage">
        {initialSeed && onReplaySeed && (
          <div className="mj-seed-strip">
            <span>
              {t('Challenge Wall', 'Tantangan Dinding', '挑戰牌局')}{' '}
              <strong>#{initialSeed}</strong> ({activeRulesetMeta.shortName})
            </span>
            <div className="mj-seed-strip__actions">
              <button
                type="button"
                className="mj-seed-strip__play"
                disabled={busyMode !== null}
                onClick={() => void onReplaySeed(initialSeed, selectedRuleset)}
              >
                <RotateCcw size={12} />
                <span>{t('Play Wall', 'Mainkan', '立即開局')}</span>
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

        <section className="mj-poster-hero mj-poster-hero--clean" aria-label="Play MahjongNOW">
          {/* Interactive 3-Tile Porcelain Centerpiece */}
          <div className="mj-poster-fan" role="group" aria-label="Interactive Mahjong tiles">
            {FAN_TILES.map((tile, idx) => (
              <button
                key={tile.kind}
                type="button"
                className={`mj-poster-fan__tile mj-poster-fan__tile--${idx} ${
                  clackedTile === tile.kind ? 'is-clacked' : ''
                }`}
                onClick={() => handleFanTileClick(tile.kind)}
                aria-label={`${tile.label} tile — click to clack`}
                title={`${tile.label} — click to clack`}
              >
                <MahjongTile kind={tile.kind} size="md" />
              </button>
            ))}
          </div>

          <h1 className="mj-poster-title">
            {t(
              'FOUR WINDS.',
              'EMPAT ANGIN.',
              '四風齊聚，',
            )}{' '}
            <em>{t('ZERO WAIT.', 'TANPA TUNGGU.', '即時開局。')}</em>
          </h1>
          <p className="mj-poster-sub">
            {t(
              'Play solo or invite friends in 3D. Seven regional rulesets, instant browser tables, zero sign-up.',
              'Main solo atau undang teman dalam 3D. 7 aturan mahjong dunia termasuk PB ORAMA 108, langsung di browser.',
              '免註冊即開即打 3D 麻雀：收錄 7 種各地玩法，支援語音開房、即時觀戰與好友同樂。',
            )}
          </p>

          {/* Primary 2-Up Mahjong Actions */}
          <div className="mj-tile-actions">
            <button
              type="button"
              className="mj-tile-cta mj-tile-cta--solo"
              disabled={busyMode !== null}
              onPointerEnter={onPrefetchGame}
              onTouchStart={onPrefetchGame}
              onClick={() => {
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
                    ? t('Dealing…', 'Membagi…', '發牌中…')
                    : t('Play Solo', 'Main Solo', '單人開局')}
                </strong>
                <span>
                  {activeRulesetMeta.shortName} ·{' '}
                  {activeStakeMeta.id === 'street' ? t('Free', 'Gratis', '免費') : activeStakeMeta.name}
                </span>
              </span>
            </button>

            <button
              type="button"
              className="mj-tile-cta mj-tile-cta--private"
              disabled={busyMode !== null}
              onPointerEnter={onPrefetchGame}
              onTouchStart={onPrefetchGame}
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
                    ? t('Opening…', 'Membuka…', '開房中…')
                    : t('Create Room', 'Buat Meja', '開設牌桌')}
                </strong>
                <span>
                  {t(
                    'Play with friends or open public seats',
                    'Main dengan teman atau buka kursi publik',
                    '邀請好友同桌或開放公開加入',
                  )}
                </span>
              </span>
            </button>
          </div>

          {onPractice && busyMode === 'solo' && (
            <div className="mj-practice-wrap" role="status">
              <p>{t('Waiting for the game server…', 'Menunggu server…', '正在等候遊戲伺服器…')}</p>
              <button type="button" className="mj-btn mj-btn--secondary mj-practice-cta" onClick={onPractice}>
                {t('Play now · Local practice, no stakes', 'Main sekarang · Latihan tanpa taruhan', '立即開始 · 本機練習，不計積分')}
              </button>
            </div>
          )}

          {/* Single Sleek Collapsible Table Options Pill + Drawer */}
          <div className="mj-options-shell">
            <button
              type="button"
              className={`mj-options-toggle ${optionsOpen ? 'is-open' : ''}`}
              aria-expanded={optionsOpen}
              onClick={() => {
                soundEngine.playSelect();
                setOptionsOpen((v) => !v);
              }}
            >
              <SlidersHorizontal size={13} />
              <span className="mj-options-toggle__summary">
                <strong>{activeRulesetMeta.shortName}</strong>
                <span aria-hidden="true">·</span>
                <span>{isIndo ? activeTimerMeta.labelId : activeTimerMeta.label}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {activeStakeMeta.id === 'street'
                    ? t('Free', 'Gratis', '免費')
                    : activeStakeMeta.name}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {isChaos
                    ? t('VR Parlor', 'VR Parlor', 'VR 雀館')
                    : t('Classic 3D', '3D Klasik', '經典 3D')}
                </span>
              </span>
              <span className="mj-options-toggle__cta">
                <span>{t('Options', 'Opsi', '選項')}</span>
                <ChevronDown
                  size={13}
                  style={{
                    transform: optionsOpen ? 'rotate(180deg)' : undefined,
                    transition: 'transform 160ms ease',
                  }}
                />
              </span>
            </button>

            {optionsOpen && (
              <div className="mj-options-drawer">
                {/* 1. Ruleset */}
                <div className="mj-options-group">
                  <div className="mj-options-group__head">
                    <span>{t('Ruleset', 'Aturan Permainan', '麻雀規則')}</span>
                    <small>{activeRulesetMeta.tagline}</small>
                  </div>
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
                </div>

                {/* 2. Shot Clock (+ PB ORAMA tier if active) */}
                <div className="mj-options-group">
                  <div className="mj-options-group__head">
                    <span className="mj-options-group__icon-title">
                      <Timer size={12} />
                      <span>{t('Turn Timer', 'Timer Giliran', '出牌計時')}</span>
                    </span>
                  </div>
                  <div className="mj-landing-clock-row" role="group" aria-label="Turn clock & tier">
                    {TURN_TIMER_PRESET_LIST.filter((p) =>
                      selectedRuleset === 'orama-18'
                        ? p.id === 'orama_beginner' ||
                          p.id === 'orama_pro' ||
                          p.id === 'standard' ||
                          p.id === 'off'
                        : p.id === 'blitz' ||
                          p.id === 'standard' ||
                          p.id === 'relaxed' ||
                          p.id === 'off',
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
                </div>

                {/* 3. Stakes & Table Style */}
                <div className="mj-options-group">
                  <div className="mj-options-group__head">
                    <span>{t('Stakes & Table Style', 'Taruhan & Gaya Meja', '底注與風格')}</span>
                  </div>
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
                              onOpenLedger(
                                wallet && wallet.balance < tier.minBankroll ? 'passbook' : 'seals',
                              );
                              return;
                            }
                            onSelectStakeTier(tier.id);
                          }}
                        >
                          <span className="mj-landing-stake__zh">{tier.name}</span>
                          <span className="mj-landing-stake__meta mj-tabular">
                            {tier.id === 'street'
                              ? t('Free', 'Gratis', '免費')
                              : `Base ${tier.baseStake}`}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="mj-options-switches">
                    <button
                      type="button"
                      className={`mj-clock-chip ${!isChaos ? 'is-active' : ''}`}
                      onClick={() => {
                        setThemeId('table-3d');
                        soundEngine.playSelect();
                      }}
                    >
                      {t('Classic 3D View', 'Tampilan 3D Klasik', '經典俯視 3D')}
                    </button>
                    <button
                      type="button"
                      className={`mj-clock-chip ${isChaos ? 'is-active' : ''}`}
                      onClick={() => {
                        setThemeId('vr-chaos');
                        soundEngine.playSelect();
                      }}
                    >
                      {t('VR Parlor View', 'Tampilan VR Parlor', 'VR 雀館視角')}
                    </button>
                    <button
                      type="button"
                      className={`mj-clock-chip ${
                        selectedIntegrityMode === 'backroom_chaos' ? 'is-active' : ''
                      }`}
                      onClick={() => {
                        soundEngine.playSelect();
                        onSelectIntegrityMode(
                          selectedIntegrityMode === 'parlor_stakes'
                            ? 'backroom_chaos'
                            : 'parlor_stakes',
                        );
                      }}
                    >
                      {selectedIntegrityMode === 'parlor_stakes'
                        ? t('Mode: Ranked', 'Mode: Peringkat', '模式：排位')
                        : t('Mode: Chaos Props', 'Mode: Chaos Seru', '模式：混戰道具')}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Bespoke Full-Width VIP Casino Baize Banner — VR Poker */}
          {onPlayPokerVR && (
            <div className="mj-poker-vip-section">
              <div className="mj-poker-vip-divider" role="separator">
                <span>
                  {t(
                    'OR TRY THE VIP POKER TABLE',
                    'ATAU COBA MEJA POKER VIP',
                    '或前往 VIP 德州撲克廳',
                  )}
                </span>
              </div>

              <button
                type="button"
                className="mj-poker-vip-cta"
                disabled={busyMode !== null}
                onMouseEnter={onPrefetchPoker}
                onFocus={onPrefetchPoker}
                onTouchStart={onPrefetchPoker}
                onClick={() => {
                  soundEngine.playChipClink(3);
                  onPlayPokerVR();
                }}
              >
                <span className="mj-poker-card-fan" aria-hidden="true">
                  <span className="mj-poker-card mj-poker-card--back">
                    <span className="mj-poker-card__corner">
                      <b>K</b>
                      <i>♥</i>
                    </span>
                    <span className="mj-poker-card__pip">♥</span>
                  </span>
                  <span className="mj-poker-card mj-poker-card--front">
                    <span className="mj-poker-card__corner">
                      <b>A</b>
                      <i>♠</i>
                    </span>
                    <span className="mj-poker-card__pip">♠</span>
                  </span>
                </span>

                <span className="mj-poker-vip-cta__copy">
                  <strong>{t('VR Poker', 'VR Poker', 'VR 德州撲克')}</strong>
                  <span>
                    {t(
                      "No-Limit Texas Hold'em · 3D Kowloon Parlor",
                      "No-Limit Texas Hold'em · Parlor Kowloon 3D",
                      '無限注德州撲克 · 3D 九龍雀館',
                    )}
                  </span>
                </span>

                <span className="mj-poker-vip-cta__badge">
                  <span>{t('Sit In', 'Duduk', '入座')}</span>
                  <span className="mj-poker-vip-cta__arrow" aria-hidden="true">→</span>
                </span>
              </button>
            </div>
          )}

          {/* Quiet Secondary Links (includes Rules & Settings on phones where top nav stays compact) */}
          <div className="mj-poster-quick-links">
            <button
              type="button"
              className="mj-poster-quick-link mj-mobile-only-inline"
              onClick={() => {
                soundEngine.playSelect();
                onOpenLearn();
              }}
            >
              {t('Rules', 'Aturan', '規則')}
            </button>
            <span className="mj-poster-quick-sep mj-mobile-only-inline" aria-hidden="true">·</span>
            <button
              type="button"
              className="mj-poster-quick-link mj-mobile-only-inline"
              onClick={() => {
                soundEngine.playSelect();
                onOpenSettings();
              }}
            >
              {t('Settings & Language', 'Pengaturan & Bahasa', '設定與語言')}
            </button>
            {(onPractice || onOpenDailyPuzzle || onStartCageMatch) && (
              <span className="mj-poster-quick-sep mj-mobile-only-inline" aria-hidden="true">·</span>
            )}
            {onPractice && (
              <button
                type="button"
                className="mj-poster-quick-link"
                onClick={() => {
                  soundEngine.playSelect();
                  onPractice();
                }}
              >
                {t('Practice Offline', 'Latihan Offline', '離線練習')}
              </button>
            )}
            {onOpenDailyPuzzle && (
              <>
                {onPractice && <span className="mj-poster-quick-sep" aria-hidden="true">·</span>}
                <button
                  type="button"
                  className="mj-poster-quick-link"
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenDailyPuzzle();
                  }}
                >
                  {t('Daily Discard Puzzle', 'Teka-Teki Harian', '每日何切練習')}
                </button>
              </>
            )}
            {onStartCageMatch && (
              <>
                {(onPractice || onOpenDailyPuzzle) && (
                  <span className="mj-poster-quick-sep" aria-hidden="true">·</span>
                )}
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
                  {busyMode === 'cage'
                    ? t('Opening…', 'Membuka…', '開啟中…')
                    : t('Watch AI Match', 'Tonton Laga AI', '觀看 AI 對戰')}
                </button>
              </>
            )}
          </div>

          {(error || roomInputErr) && (
            <div className="mj-banner mj-banner--error mj-poster-error" role="alert">
              {error ?? roomInputErr}
            </div>
          )}

          {!hideSponsor && <ParlorSponsorSlot variant="banner" className="mj-poster-sponsor" />}
        </section>
      </main>

      {/* Quiet Single-Line Bottom Dock: Join Room Code + Player Name */}
      <footer className="mj-landing-dock">
        <div className="mj-landing-dock__inner">
          <form className="mj-dock-join" onSubmit={handleJoinCodeSubmit}>
            <span className="mj-dock-label">{t('Join code', 'Kode meja', '房號加入')}</span>
            <input
              type="text"
              className="mj-dock-input"
              value={roomInput}
              onChange={(e) => {
                setRoomInput(e.target.value);
                if (roomInputErr) setRoomInputErr(null);
              }}
              placeholder={t(
                'Enter room code or invite link…',
                'Masukkan kode meja atau tautan…',
                '輸入房號或邀請連結…',
              )}
              aria-label="Join by room code or invite link"
              maxLength={64}
            />
            <button
              type="submit"
              className="mj-dock-go"
              disabled={!roomInput.trim()}
              aria-label="Join room"
            >
              <span>{t('Join', 'Gabung', '加入')}</span>
              <ArrowRight size={13} />
            </button>
          </form>

          <div className="mj-dock-seat">
            <span className="mj-dock-label">{t('Name', 'Nama', '暱稱')}</span>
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
                title={t('Click to edit your name', 'Klik untuk ubah nama', '點擊修改暱稱')}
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
