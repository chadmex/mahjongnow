import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  Eye,
  Lock,
  MessageSquare,
  Play,
  Send,
  SlidersHorizontal,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  RULESET_LIST,
  SEAT_WINDS,
  STAKE_TIERS,
  TURN_TIMER_PRESET_LIST,
  WIND_LABELS,
  canEnterStakeTier,
  getRulesetMeta,
  getStakeTier,
} from '@mahjongnow/engine';
import type {
  ClientRoomState,
  MatchIntegrityMode,
  OramaSkillLevel,
  RulesetId,
  SeatIndex,
  StakeTierId,
  TurnTimerPreset,
  VrAvatarStyle,
  WalletSummary,
} from '@mahjongnow/engine';
import { getRegionalRulesetOrder, useLocale } from '../lib/i18n';
import { soundEngine } from '../lib/sound';
import { ChipStackGlyph, HankoStamp, KowloonSealBadge } from './icons/ParlorGlyphs';
import { ParlorWardrobeSelector } from './ParlorWardrobeDrawer';
import type { ParlorLedgerTab } from './ParlorLedgerModal';
import { ParlorSponsorSlot } from './ParlorSponsorSlot';

interface LobbyViewProps {
  room: ClientRoomState;
  guestName: string;
  wallet: WalletSummary | null;
  avatarStyle?: VrAvatarStyle;
  onUpdateGuestName: (name: string) => Promise<void>;
  onUpdateAvatarStyle?: (style: VrAvatarStyle) => Promise<void>;
  onJoinSeat: (seat?: SeatIndex, customName?: string) => Promise<void>;
  onStartTable: () => Promise<void>;
  onChangeRuleset?: (rulesetId: RulesetId) => Promise<void>;
  onChangeEconomy?: (input: {
    stakeTier?: StakeTierId;
    integrityMode?: MatchIntegrityMode;
  }) => Promise<void>;
  onChangeSettings?: (input: {
    turnTimerPreset?: TurnTimerPreset;
    oramaLevel?: OramaSkillLevel;
    isPublic?: boolean;
  }) => Promise<void>;
  onOpenLedger: (tab?: ParlorLedgerTab) => void;
  onGoHome: () => void;
  onOpenLearn: () => void;
  onOpenSettings: () => void;
  mediaControls?: React.ReactNode;
  onSendChat?: (text: string) => Promise<boolean> | void;
  actionBusy: boolean;
  error: string | null;
  hideSponsor?: boolean;
}

export function LobbyView({
  room,
  guestName,
  wallet,
  avatarStyle,
  onUpdateGuestName,
  onUpdateAvatarStyle,
  onJoinSeat,
  onStartTable,
  onChangeRuleset,
  onChangeEconomy,
  onChangeSettings,
  onOpenLedger,
  onGoHome,
  onOpenLearn,
  onOpenSettings,
  mediaControls,
  onSendChat,
  actionBusy,
  error,
  hideSponsor = false,
}: LobbyViewProps) {
  const { isIndo, t } = useLocale();
  const [copied, setCopied] = useState(false);
  const [manualCopy, setManualCopy] = useState(false);
  const [nameInput, setNameInput] = useState(guestName);
  const nameDirtyRef = useRef(false);
  const [lobbyChatInput, setLobbyChatInput] = useState('');
  const [wardrobeOpen, setWardrobeOpen] = useState(false);
  const [tableOptionsOpen, setTableOptionsOpen] = useState(false);
  const lobbyChatRef = useRef<HTMLOListElement | null>(null);
  const rulesetMeta = getRulesetMeta(room.rulesetId);
  const stakeMeta = getStakeTier(room.stakeTier);
  const integrityMode: MatchIntegrityMode = room.integrityMode ?? 'parlor_stakes';
  const orderedRulesets = useMemo(() => {
    const order = getRegionalRulesetOrder(isIndo);
    const byId = new Map(RULESET_LIST.map((r) => [r.id, r]));
    return order.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
  }, [isIndo]);

  useEffect(() => {
    if (!nameDirtyRef.current && guestName) {
      setNameInput(guestName);
    }
  }, [guestName]);

  const lastChatMsgId = room.chatMessages[room.chatMessages.length - 1]?.id ?? 0;
  useEffect(() => {
    if (lobbyChatRef.current) {
      lobbyChatRef.current.scrollTop = lobbyChatRef.current.scrollHeight;
    }
  }, [lastChatMsgId]);

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}${room.invitePath}`
      : room.invitePath;

  const openCount = ([0, 1, 2, 3] as SeatIndex[]).filter(
    (s) => room.seats[s].kind === 'empty',
  ).length;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
    } catch {
      setManualCopy(true);
      return;
    }
    setManualCopy(false);
    setCopied(true);
    soundEngine.playSelect();
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleNameSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (nameInput.trim()) {
      await onUpdateGuestName(nameInput.trim());
    }
  };

  // Spatial compass placement: Seat 2 (West) Top, Seat 3 (North) Left, Seat 1 (South) Right, Seat 0 (East) Bottom
  const renderCompassSeat = (seatIdx: SeatIndex, posClass: string) => {
    const p = room.seats[seatIdx];
    const wind = WIND_LABELS[SEAT_WINDS[seatIdx]];
    const isMe = room.viewerSeat === seatIdx;
    const isEmpty = p.kind === 'empty';

    return (
      <div
        key={seatIdx}
        className={`mj-parlor-seat mj-parlor-seat--${posClass} ${isMe ? 'is-me' : ''} ${
          isEmpty ? 'is-empty' : 'is-occupied'
        }`}
      >
        <div className="mj-parlor-seat__top">
          <HankoStamp char={wind.zh} tone={seatIdx === 0 ? 'vermilion' : 'brass'} size={22} />
          <span className="mj-parlor-seat__wind-en">{wind.en}</span>
          {p.isHost && <span className="mj-parlor-seat__tag is-host">HOST</span>}
          {isMe && !p.isHost && <span className="mj-parlor-seat__tag is-you">YOU</span>}
        </div>

        {isEmpty ? (
          room.canJoin ? (
            <button
              type="button"
              className="mj-parlor-seat__sit-btn"
              disabled={actionBusy}
              onClick={() => onJoinSeat(seatIdx, nameInput)}
            >
              <UserPlus size={13} />
              <span>Take {wind.en} Seat</span>
            </button>
          ) : (
            <span className="mj-parlor-seat__bot-hint">{t('Open seat', 'Kursi kosong', '空位')}</span>
          )
        ) : (
          <div className="mj-parlor-seat__occupant">
            <div className="mj-parlor-seat__name-row">
              <span
                className={`mj-presence-dot ${p.connected || isMe ? 'is-online' : ''}`}
                title={p.connected || isMe ? 'Seated' : 'Reconnecting'}
              />
              {p.seatWallet && <KowloonSealBadge tierId={p.seatWallet.tierId} size={18} />}
              <strong className="mj-parlor-seat__name">{p.name}</strong>
            </div>
            {p.kind === 'human' && !p.connected && !isMe && (
              <span className="mj-seat-reconnecting" role="status">
                {t('Reconnecting…', 'Menyambungkan…', '重新連線中…')}
              </span>
            )}
            {p.seatWallet?.rivalWhisper && (
              <div className="mj-parlor-seat__whisper">{p.seatWallet.rivalWhisper}</div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="mj-lobby-page">
      <header className="mj-topbar">
        <div className="mj-topbar__left">
          <button type="button" className="mj-icon-btn" onClick={onGoHome} aria-label="Back to parlor">
            <ArrowLeft size={17} />
          </button>
          <div className="mj-brand mj-brand--compact">
            <span className="mj-brand__mark" aria-hidden="true">中</span>
            <span className="mj-brand__word">
              Mahjong<strong>NOW</strong>
            </span>
          </div>
          <span className="mj-room-badge">TABLE #{room.roomCode}</span>
        </div>

        <div className="mj-topbar__actions">
          {mediaControls}
          {wallet && (
            <button
              type="button"
              className="mj-topbar-wallet-chip"
              onClick={() => onOpenLedger('passbook')}
              title="Open Parlor Passbook & Cashier"
            >
              <ChipStackGlyph size={14} />
              <span className="mj-tabular">{wallet.balance.toLocaleString()}</span>
            </button>
          )}
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onOpenSettings}
            aria-label={t('Settings', 'Pengaturan', '設定')}
            title={t('Settings', 'Pengaturan', '設定')}
          >
            <SlidersHorizontal size={16} />
          </button>
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onOpenLearn}
            aria-label={t('Rules', 'Aturan', '規則')}
            title={t('Rules', 'Aturan', '規則')}
          >
            <BookOpen size={16} />
          </button>
        </div>
      </header>

      <main className="mj-lobby-main">
        <div className="mj-lobby-parlor-grid">
          {/* LEFT: Spatial Top-Down Baize Parlor Table */}
          <section className="mj-lobby-table-stage" aria-label="Parlor Seating Preview">
            <div className="mj-lobby-stage-head">
              <div>
                <span className="mj-passbook-eyebrow">
                  {stakeMeta.chinese} · {rulesetMeta.name.toUpperCase()}
                </span>
                <h1 className="mj-lobby-stage-title">
                  {room.viewerSeat !== null
                    ? room.isPublic === false
                      ? t('Invite-only table', 'Meja undangan', '私人牌桌')
                      : t('Public table', 'Meja publik', '公開牌桌')
                    : room.canJoin
                      ? 'Choose Your Wind'
                      : 'Table Closed'}
                </h1>
                <div className="mj-seat-meter" role="status">
                  <span aria-hidden="true">
                    {Object.values(room.seats).map((seat, i) => (
                      <i key={i} className={seat.kind !== 'empty' ? 'is-filled' : ''} />
                    ))}
                  </span>
                  {t(`${4 - openCount} of 4 seated`, `${4 - openCount} dari 4 terisi`, `已入座 ${4 - openCount} / 4`)}
                </div>
              </div>

              {/* Stamped Table Ticket with 1-Click Copy */}
              <button
                type="button"
                className="mj-table-ticket"
                onClick={handleCopy}
                title="Copy invite link for friends"
                data-testid="invite-url"
              >
                <span className="mj-table-ticket__label">INVITE CODE</span>
                <strong className="mj-tabular">{room.roomCode}</strong>
                <span className="mj-table-ticket__copy" aria-live="polite">
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  <span>{copied ? 'Link Copied' : 'Copy Link'}</span>
                </span>
              </button>
            </div>

            {manualCopy && (
              <label className="mj-manual-invite">
                {t('Select and copy this link', 'Pilih dan salin tautan ini', '請選取並複製此連結')}
                <input className="mj-input" readOnly value={inviteUrl} autoFocus onFocus={e => e.target.select()} />
              </label>
            )}

            {room.viewerSeat === null && room.joinBlockedReason && (
              <div className="mj-banner mj-banner--warn" role="alert">
                <AlertCircle size={16} />
                <span>
                  {room.joinBlockedReason === 'full'
                    ? 'All four winds are occupied.'
                    : 'This table has already dealt its opening hand.'}
                </span>
              </div>
            )}

            {error && (
              <div className="mj-banner mj-banner--error" role="alert">
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {/* Spatial 4-Wind Baize Table */}
            <div className="mj-parlor-board-preview">
              {renderCompassSeat(2, 'top')}
              <div className="mj-parlor-board-mid">
                {renderCompassSeat(3, 'left')}
                <div className="mj-parlor-baize-center">
                  <div className="mj-parlor-baize-center__inner">
                    <span className="mj-parlor-baize-center__zh">{rulesetMeta.chinese}</span>
                    <span className="mj-parlor-baize-center__stake">
                      {stakeMeta.chinese} ·{' '}
                      {stakeMeta.id === 'street' ? 'Free Table' : `Base ${stakeMeta.baseStake}`}
                    </span>
                    <span className="mj-parlor-baize-center__mode">
                      {integrityMode === 'parlor_stakes'
                        ? 'Parlor Stakes · Ranked Seal Active'
                        : 'Backroom Chaos · Party Props Active'}
                    </span>
                  </div>
                </div>
                {renderCompassSeat(1, 'right')}
              </div>
              {renderCompassSeat(0, 'bottom')}
            </div>

            {/* Primary Deal / Join Footer */}
            <div className="mj-lobby-footer">
              {room.canJoin && (
                <button
                  type="button"
                  className="mj-btn mj-btn--primary mj-btn--xl"
                  disabled={actionBusy}
                  onClick={() => onJoinSeat(undefined, nameInput)}
                >
                  <UserPlus size={17} />
                  <span>{actionBusy ? 'Taking Seat…' : 'Take Open Seat'}</span>
                </button>
              )}

              {room.viewerIsHost && room.status === 'lobby' && (
                <div className="mj-lobby-deal-block">
                  <button
                    type="button"
                    className="mj-btn mj-btn--primary mj-btn--xl"
                    disabled={actionBusy}
                    onClick={onStartTable}
                  >
                    <Play size={16} fill="currentColor" />
                    <span>{actionBusy ? 'Dealing…' : 'Deal First Hand'}</span>
                  </button>
                  <span className="mj-lobby-deal-caption">
                    {openCount > 0
                      ? t(`Bots will fill ${openCount} open seat${openCount > 1 ? 's' : ''} when you deal.`, `Bot akan mengisi ${openCount} kursi kosong saat mulai.`, `開局時，電腦將補上 ${openCount} 個空位。`)
                      : 'All four wind seats filled — full human table (1.25× Seal RP)'}
                  </span>
                </div>
              )}

              {room.viewerSeat !== null && !room.viewerIsHost && room.status === 'lobby' && (
                <div className="mj-waiting-pill">
                  <Users size={15} />
                  <span>
                    Seated at {WIND_LABELS[SEAT_WINDS[room.viewerSeat]].en} — Waiting for host to
                    deal
                  </span>
                </div>
              )}

              {room.viewerSeat === null && !room.canJoin && (
                <button type="button" className="mj-btn mj-btn--secondary mj-btn--lg" onClick={onGoHome}>
                  Open Your Own Table
                </button>
              )}
            </div>

            {!hideSponsor && <ParlorSponsorSlot variant="banner" className="mj-lobby-sponsor" />}
          </section>

          {/* RIGHT: Compact Name, Visibility, Collapsible Table Options & Chat */}
          <aside className="mj-lobby-sidebar">
            <div className="mj-lobby-panel">
              <form className="mj-lobby-name-inline" onSubmit={handleNameSave}>
                <label htmlFor="lobby-guest-name" className="mj-lobby-panel__label">
                  {t('Your Name', 'Nama Pemain', '你的暱稱')}
                </label>
                <div className="mj-lobby-name-controls">
                  <input
                    id="lobby-guest-name"
                    type="text"
                    className="mj-input mj-input--sm"
                    value={nameInput}
                    onChange={(e) => {
                      nameDirtyRef.current = true;
                      setNameInput(e.target.value);
                    }}
                    maxLength={24}
                    placeholder={t('Enter your name', 'Masukkan nama', '輸入暱稱')}
                  />
                  <button type="submit" className="mj-btn mj-btn--secondary mj-btn--sm">
                    {t('Save', 'Simpan', '儲存')}
                  </button>
                </div>
              </form>

              {room.viewerIsHost && room.status === 'lobby' && onChangeSettings && (
                <div className="mj-lobby-visibility-row">
                  <span className="mj-lobby-panel__label" style={{ marginBottom: 0 }}>
                    {t('Live Tables Listing', 'Tampilkan di Meja Aktif', '公開牌桌列表')}
                  </span>
                  <div className="mj-lobby-integrity-row">
                    <button
                      type="button"
                      disabled={actionBusy}
                      className={`mj-lobby-chip ${room.isPublic !== false ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playSelect();
                        void onChangeSettings({ isPublic: true });
                      }}
                    >
                      <Eye size={12} />
                      <span>{t('Public (Open)', 'Publik (Terbuka)', '公開')}</span>
                    </button>
                    <button
                      type="button"
                      disabled={actionBusy}
                      className={`mj-lobby-chip ${room.isPublic === false ? 'is-active' : ''}`}
                      onClick={() => {
                        soundEngine.playSelect();
                        void onChangeSettings({ isPublic: false });
                      }}
                    >
                      <Lock size={12} />
                      <span>{t('Invite Only', 'Hanya Undangan', '僅限邀請')}</span>
                    </button>
                  </div>
                </div>
              )}

              {/* Collapsible Table Options (keeps invite landing super clean!) */}
              <div className="mj-lobby-wardrobe-toggle">
                <button
                  type="button"
                  className="mj-lobby-disclosure"
                  onClick={() => setTableOptionsOpen((o) => !o)}
                  aria-expanded={tableOptionsOpen}
                >
                  <span>
                    {t('Table Options', 'Opsi Meja', '牌桌設定')} ·{' '}
                    <strong>{rulesetMeta.shortName}</strong>
                  </span>
                  <ChevronDown
                    size={14}
                    style={{ transform: tableOptionsOpen ? 'rotate(180deg)' : undefined }}
                  />
                </button>

                {tableOptionsOpen && (
                  <div className="mj-lobby-options-body">
                    {room.viewerIsHost && room.status === 'lobby' && onChangeRuleset ? (
                      <div className="mj-lobby-ruleset-strip" role="radiogroup" aria-label="Room Ruleset">
                        {orderedRulesets.map((r) => (
                          <button
                            key={r.id}
                            type="button"
                            role="radio"
                            aria-checked={room.rulesetId === r.id}
                            disabled={actionBusy}
                            className={`mj-lobby-chip ${room.rulesetId === r.id ? 'is-active' : ''}`}
                            onClick={() => {
                              soundEngine.playSelect();
                              void onChangeRuleset(r.id);
                            }}
                          >
                            {r.shortName}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="mj-lobby-panel__readonly">
                        <strong>{rulesetMeta.name}</strong> — {rulesetMeta.tagline}
                      </p>
                    )}

                    {room.viewerIsHost && room.status === 'lobby' && onChangeSettings && (
                      <div className="mj-lobby-economy-block">
                        <div className="mj-lobby-ruleset-strip" role="radiogroup" aria-label="Turn Shot Clock">
                          {TURN_TIMER_PRESET_LIST.map((preset) => (
                            <button
                              key={preset.id}
                              type="button"
                              disabled={actionBusy}
                              className={`mj-lobby-chip ${
                                room.turnTimerPreset === preset.id ? 'is-active' : ''
                              }`}
                              onClick={() => {
                                soundEngine.playSelect();
                                void onChangeSettings({ turnTimerPreset: preset.id });
                              }}
                            >
                              {isIndo ? preset.labelId : preset.label}
                            </button>
                          ))}
                        </div>
                        {room.rulesetId === 'orama-18' && (
                          <div className="mj-lobby-integrity-row">
                            <button
                              type="button"
                              disabled={actionBusy}
                              className={`mj-lobby-chip ${
                                room.oramaLevel === 'pemula' ? 'is-active' : ''
                              }`}
                              onClick={() =>
                                void onChangeSettings({
                                  oramaLevel: 'pemula',
                                  turnTimerPreset: 'orama_beginner',
                                })
                              }
                            >
                              ORAMA Pemula (0-pt · 8s)
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              className={`mj-lobby-chip ${
                                room.oramaLevel === 'kejuaraan' ? 'is-active' : ''
                              }`}
                              onClick={() =>
                                void onChangeSettings({
                                  oramaLevel: 'kejuaraan',
                                  turnTimerPreset: 'orama_pro',
                                })
                              }
                            >
                              ORAMA Kejuaraan (5-pt · 5s)
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {room.viewerIsHost && room.status === 'lobby' && onChangeEconomy && (
                      <div className="mj-lobby-economy-block">
                        <div className="mj-lobby-ruleset-strip" role="radiogroup" aria-label="Stake Tier">
                          {STAKE_TIERS.map((tier) => {
                            const check = wallet
                              ? canEnterStakeTier(tier.id, wallet.balance, wallet.rankPoints)
                              : { allowed: tier.id === 'street' || tier.id === 'mong_kok' };
                            return (
                              <button
                                key={tier.id}
                                type="button"
                                disabled={actionBusy}
                                className={`mj-lobby-chip ${room.stakeTier === tier.id ? 'is-active' : ''} ${
                                  !check.allowed ? 'is-locked' : ''
                                }`}
                                title={check.allowed ? tier.subtitle : check.reason}
                                onClick={() => {
                                  if (!check.allowed) {
                                    onOpenLedger('passbook');
                                    return;
                                  }
                                  soundEngine.playSelect();
                                  void onChangeEconomy({ stakeTier: tier.id });
                                }}
                              >
                                {tier.name}
                              </button>
                            );
                          })}
                        </div>

                        <div className="mj-lobby-integrity-row">
                          <button
                            type="button"
                            className={`mj-lobby-chip ${
                              integrityMode === 'parlor_stakes' ? 'is-active' : ''
                            }`}
                            onClick={() => void onChangeEconomy({ integrityMode: 'parlor_stakes' })}
                          >
                            {t('Ranked Stakes', 'Taruhan Peringkat', '排位賽')}
                          </button>
                          <button
                            type="button"
                            className={`mj-lobby-chip ${
                              integrityMode === 'backroom_chaos' ? 'is-active' : ''
                            }`}
                            onClick={() => void onChangeEconomy({ integrityMode: 'backroom_chaos' })}
                          >
                            {t('Chaos Props', 'Chaos Seru', '混戰道具')}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {avatarStyle && onUpdateAvatarStyle && (
                <div className="mj-lobby-wardrobe-toggle">
                  <button
                    type="button"
                    className="mj-lobby-disclosure"
                    onClick={() => setWardrobeOpen((o) => !o)}
                    aria-expanded={wardrobeOpen}
                  >
                    <span>{t('Avatar & Outfit', 'Avatar & Gaya', '造型與服裝')}</span>
                    <ChevronDown
                      size={14}
                      style={{ transform: wardrobeOpen ? 'rotate(180deg)' : undefined }}
                    />
                  </button>
                  {wardrobeOpen && (
                    <ParlorWardrobeSelector
                      value={avatarStyle}
                      onChange={(next) => void onUpdateAvatarStyle(next)}
                      compact
                    />
                  )}
                </div>
              )}
            </div>

            {onSendChat && (
              <div className="mj-lobby-chat">
                <div className="mj-lobby-chat__head">
                  <MessageSquare size={13} />
                  <span>Parlor Chat</span>
                </div>
                <ol ref={lobbyChatRef} className="mj-lobby-chat__list">
                  {room.chatMessages.length === 0 ? (
                    <li className="mj-lobby-chat__empty">
                      Table chat is open while players gather…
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
                    placeholder="Write to the table…"
                    value={lobbyChatInput}
                    maxLength={200}
                    onChange={(e) => setLobbyChatInput(e.target.value)}
                    aria-label="Lobby chat message"
                  />
                  <button
                    type="submit"
                    className="mj-btn mj-btn--primary mj-btn--sm"
                    aria-label="Send lobby chat"
                  >
                    <Send size={13} />
                  </button>
                </form>
              </div>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}
