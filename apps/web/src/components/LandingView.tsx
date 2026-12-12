import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Check,
  ChevronDown, BookOpen, Settings2, Users, Play, Ticket, UserRound,
  Pencil,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Timer,
  X,
} from 'lucide-react';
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
  TurnTimerPreset,
  WalletSummary,
} from '@mahjongnow/engine';
import { useTheme } from '../theme/ThemeContext';
import { getRegionalRulesetOrder, useLocale } from '../lib/i18n';
import { soundEngine } from '../lib/sound';
import heroArt from '../assets/parlor/winds.webp';
import heroSmall from '../assets/parlor/winds-small.webp';
import { extractRoomCode } from '../lib/roomCode';
import { ChipStackGlyph, KowloonSealBadge } from './icons/ParlorGlyphs';
import type { ParlorLedgerTab } from './ParlorLedgerModal';
import { EmailAccount } from './EmailAccount';
import { ParlorSponsorSlot } from './ParlorSponsorSlot';

interface LandingViewProps {
  accountEmail: string | null;
  emailEnabled: boolean;
  emailPreview: boolean;
  resumeCard?: React.ReactNode;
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
  onPractice: () => void;
  onPlaySolo: () => Promise<void>;
  onCreatePrivate: () => Promise<void>;
  onStartCageMatch?: () => Promise<void>;
  onReplaySeed?: (seed: string, rulesetId?: RulesetId) => Promise<void>;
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

export function LandingView({
  resumeCard,
  accountEmail,
  emailEnabled,
  emailPreview,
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
  onStartCageMatch,
  onReplaySeed,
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
  const options = useRef<HTMLDialogElement>(null);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(guestName);
  const [roomInput, setRoomInput] = useState('');
  const [roomInputErr, setRoomInputErr] = useState<string | null>(null);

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
    if (busyMode) return;
    if (!code) {
      setRoomInputErr(
        t(
          'Enter a six-character table code or paste an invite link.',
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

  const tap = (action: () => void) => {
    soundEngine.playSelect();
    action();
  };
  const view = isChaos ? t('VR Parlor', 'VR Parlor', 'VR 雀館') :
    themeId === 'table-3d' ? t('Classic 3D', '3D Klasik', '經典 3D') :
    themeId === 'zen' ? 'Zen 2D' : 'Club 2D';
  const busy = busyMode !== null;
  const shortcuts = [
    { id: 'live', label: t('Live Tables','Meja Aktif','即時牌桌'),
      detail: t('Join or spectate','Gabung atau tonton','入座或觀戰'), action: onOpenLiveTables },
    { id: 'puzzle', label: t('Daily Puzzle','Teka-Teki Harian','每日何切'),
      detail: t('Pick your discard','Pilih ubin buangan','選出最佳捨牌'), action: onOpenDailyPuzzle },
    { id: 'watch', label: t('Watch AI','Tonton AI','觀賞 AI 對戰'),
      detail: t('Watch four bots play','Tonton empat bot','觀看四位電腦對戰'),
      action: onStartCageMatch && (() => { setThemeId('vr-chaos'); void onStartCageMatch(); }) },
  ];

  return (
    <div className="front">
      <header className="front-head">
        <div className="front-width front-bar">
          <div className="front-logo" aria-label="MahjongNOW">
            <span aria-hidden="true">中</span><b>Mahjong<em>NOW</em></b>
          </div>
          <nav className="front-nav" aria-label={t('Main menu','Menu utama','主選單')}>
            <button type="button" onClick={() => tap(onOpenLiveTables)}>
              <i className="front-dot" />{t('Live Tables','Meja Aktif','即時牌桌')}
              {liveRoomCount > 0 && <small>{liveRoomCount}</small>}
            </button>
            <button type="button" onClick={() => tap(onOpenLearn)} aria-label={t('Rules','Aturan','規則')}>
              <BookOpen size={17} /><span>{t('Rules','Aturan','規則')}</span>
            </button>
            <button type="button" onClick={() => tap(onOpenSettings)} aria-label={t('Settings','Pengaturan','設定')}>
              <Settings2 size={18} /><span>{t('Settings','Pengaturan','設定')}</span>
            </button>
          </nav>
          <div className="front-account">
            {wallet && (
              <div className="front-wallet">
                <button
                  type="button"
                  className={`front-wallet__main ${
                    wallet.isLowChips && wallet.canClaimAdReplenish ? 'is-low-ready' : ''
                  }`}
                  onClick={() => {
                    soundEngine.playSelect();
                    onOpenLedger('passbook');
                  }}
                  title={`${wallet.tier.label} · ${wallet.rankPoints.toLocaleString()} RP · Open Bankroll & Tea Break`}
                >
                  <KowloonSealBadge tierId={wallet.tier.id} size={18} />
                  <span className="front-wallet__sep" aria-hidden="true" />
                  <ChipStackGlyph size={14} />
                  <strong className="mj-tabular">{wallet.balance.toLocaleString()}</strong>
                </button>
                <button
                  type="button"
                  className="front-wallet__add"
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
            {(emailEnabled || accountEmail) && <EmailAccount email={accountEmail} preview={emailPreview} />}
              <div className="front-seat">
                {editingName ? (
                  <form className="front-seat-form" onSubmit={commitName}
                    onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) void commitName(); }}>
                    <input
                      type="text"
                      className="front-input front-input--seat"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setEditingName(false);
                          setDraftName(guestName);
                        }
                      }}
                      maxLength={24}
                      autoFocus
                      aria-label={t('Guest display name','Nama pemain','玩家暱稱')}
                    />
                    <button type="submit" className="front-go" aria-label={t('Save guest name','Simpan nama','儲存暱稱')}>
                      <Check size={13} />
                    </button>
                  </form>
                ) : (
                  <button
                    type="button"
                    className="front-seat-btn"
                    onClick={startEdit}
                    title={t('Click to edit your name', 'Klik untuk ubah nama', '點擊修改暱稱')}
                  >
                    <UserRound size={16} /><strong>{guestName || 'Guest'}</strong>
                    <Pencil size={11} />
                  </button>
                )}
              </div>
          </div>
        </div>
      </header>
      <main>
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


        <section className="front-hero" aria-labelledby="front-title">
          <picture className="front-art">
            <source media="(max-width: 700px)" srcSet={heroSmall} />
            <img src={heroArt} alt="" fetchPriority="high" />
          </picture>
          <div className="front-width front-stage">
            <div className="front-copy">
              <h1 id="front-title" lang={isIndo ? 'id' : undefined}>
                {t('Kowloon', 'Kowloon', '九龍')}<br />
                {t('Parlor', 'Parlor', '雀館')}<span aria-hidden="true">麻將</span>
              </h1>
              <p>{t('Play solo or with friends. No sign-up needed.',
                'Main sendiri atau ajak teman. Tanpa registrasi.',
                '獨自練習或邀好友同桌，免註冊即可開局。')}</p>
            </div>
            <button type="button" className="front-clack" aria-label={t('Tap the tiles','Ketuk ubin','輕敲牌面')}
              onClick={e => {
                soundEngine.playDiscard();
                if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
                  e.currentTarget.animate([{ opacity: 1, transform: 'scale(.75)' }, { opacity: 0, transform: 'scale(1.1)' }], 450);
                }
              }}><span aria-hidden="true">◯</span></button>
            <div className="front-play">
              {resumeCard}
              <div className="front-actions">
                <button className="front-solo" type="button" disabled={busy}
                  onClick={() => { soundEngine.playDiscard(); void onPlaySolo(); }}>
                  <Play size={18} fill="currentColor" />
                  {busyMode === 'solo' ? t('Dealing…','Membagi…','發牌中…') : t('Play Solo','Main Solo','單人開局')}
                </button>
                <button className="front-create" type="button" id="mj-create-room" disabled={busy}
                  onClick={() => { soundEngine.playDiscard(); void onCreatePrivate(); }}>
                  <Users size={21} />
                  {busyMode === 'private' ? t('Opening…','Membuka…','開房中…') : t('Create Room','Buat Meja','開設牌桌')}
                </button>
              </div>
              <button type="button" className="front-options" aria-haspopup="dialog"
                onClick={() => tap(() => options.current?.showModal())}>
                <SlidersHorizontal size={15} />
                <span>{activeRulesetMeta.shortName}</span><i>·</i>
                <span>{isIndo ? activeTimerMeta.labelId : activeTimerMeta.label}</span><i>·</i>
                <span className="front-stake">{activeStakeMeta.id === 'street' ? t('Free','Gratis','免費') :
                  t('Base ', 'Dasar ', '底注 ') + activeStakeMeta.baseStake}</span>
                <b>{t('Options','Opsi','選項')}<ChevronDown size={14} /></b>
              </button>
              <button type="button" className="front-practice" disabled={busy} onClick={onPractice}>
                {t('Instant practice · On this device, no stakes', 'Latihan instan · Tanpa taruhan', '即時練習 · 本機遊玩，不計積分')}
              </button>
              <form className="front-join" onSubmit={handleJoinCodeSubmit}>
                <Ticket size={20} aria-hidden="true" />
                <input type="text" value={roomInput} autoComplete="off" spellCheck={false}
                  onChange={e => { setRoomInput(e.target.value); setRoomInputErr(null); }}
                  placeholder={t('Room code or link','Kode atau tautan','輸入房號或邀請連結')}
                  aria-label={t('Room code or invite link','Kode meja atau tautan','輸入房號或邀請連結')}
                  maxLength={2048} aria-invalid={Boolean(roomInputErr)}
                  aria-describedby={roomInputErr ? 'front-error' : undefined} />
                <button type="submit" disabled={busy || !roomInput.trim()}>
                  {t('Join','Gabung','加入')}<ArrowRight size={17} />
                </button>
              </form>
              {(roomInputErr || error) && <div id="front-error" role="alert">{roomInputErr || error}</div>}
            </div>
          </div>
        </section>
        <div className="front-width front-more">
          {shortcuts.map(({ id, label, detail, action }) => action && (
            <button type="button" className={'front-card is-' + id} key={id} disabled={busy}
              onClick={() => tap(action)}>
              <strong>{id === 'watch' && busyMode === 'cage' ? t('Opening…','Membuka…','開啟中…') : label}</strong>
              <span>{detail}</span>
            </button>
          ))}
        </div>
        {!hideSponsor && <ParlorSponsorSlot variant="banner" className="front-ad" />}
      </main>
      <dialog ref={options} className="front-dialog" aria-labelledby="options-title"
        onClick={e => { if (e.target === e.currentTarget) options.current?.close(); }}>
        <div>
          <header>
            <h2 id="options-title">{t('Table options','Opsi meja','牌桌選項')}</h2>
            <button type="button" onClick={() => options.current?.close()} aria-label={t('Close','Tutup','關閉')}><X size={20} /></button>
          </header>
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
                              options.current?.close();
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
                    <button type="button"
                      className={`mj-clock-chip ${themeId === 'club' ? 'is-active' : ''}`}
                      onClick={() => setThemeId('club')}>
                      {t('Lightweight 2D', '2D Ringan', '輕量 2D')}
                    </button>
                    <button
                      type="button"
                      className={`mj-clock-chip ${themeId === 'table-3d' ? 'is-active' : ''}`}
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
          <footer>
            <span>{activeStakeMeta.name} · {view}</span>
            <button type="button" onClick={() => options.current?.close()}>{t('Done','Selesai','完成')}</button>
          </footer>
        </div>
      </dialog>
    </div>
  );
}
