import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AD_REPLENISH_CHIPS,
  AD_WATCH_DURATION_SEC,
  PARLOR_STAMPS,
  RANK_TIERS,
  SHOP_CHIP_PACKS,
  STAKE_TIERS,
  canEnterStakeTier,
} from '@mahjongnow/engine';
import type {
  LeaderboardEntry,
  ShopChipPack,
  WalletSummary,
} from '@mahjongnow/engine';
import { X } from 'lucide-react';
import {
  claimAdReplenish,
  fetchLeaderboard,
  fetchWalletOverview,
  pinParlorStamp,
  purchaseChipPack,
  startAdReplenish,
} from '../lib/api';
import { soundEngine } from '../lib/sound';
import {
  CashierRackArtwork,
  ChipStackGlyph,
  HankoStamp,
  KowloonSealBadge,
  RankTabletBadge,
} from './icons/ParlorGlyphs';

export type ParlorLedgerTab = 'passbook' | 'seals' | 'cashier';

interface ParlorLedgerModalProps {
  open: boolean;
  initialTab?: ParlorLedgerTab;
  wallet: WalletSummary | null;
  onClose: () => void;
  onWalletUpdated: (next: WalletSummary) => void;
}

const SPONSOR_PLATES = [
  {
    chop: '茶',
    title: 'Kam Fung Silk-Stocking Milk Tea',
    subtitle: 'Wan Chai · Hand-pulled Ceylon blend since 1956',
    caption: 'Boss Ah Fatt settles your parlor tea tab when the hourglass runs clear.',
  },
  {
    chop: '牌',
    title: 'Kwong Hing Hand-Carved Mahjong Workshop',
    subtitle: 'Jordan Road · Bamboo-back acrylic & bone ivory engravings',
    caption: 'Every tile carved with three passes of cinnabar ink and oiled lacquer.',
  },
  {
    chop: '局',
    title: 'Kowloon Midnight Parlor Syndicate',
    subtitle: 'Four Winds · Zero Wait · Official 7-Ruleset Table',
    caption: 'Thank you for supporting free servers and keeping every parlor room open.',
  },
];

function formatCountdown(msRemaining: number): string {
  const safe = Math.max(0, Math.floor(msRemaining / 1000));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  return `${String(hrs).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m ${String(secs).padStart(2, '0')}s`;
}

export function ParlorLedgerModal({
  open,
  initialTab = 'passbook',
  wallet,
  onClose,
  onWalletUpdated,
}: ParlorLedgerModalProps) {
  const [tab, setTab] = useState<ParlorLedgerTab>(initialTab);
  const [checkoutMode, setCheckoutMode] = useState<'stripe' | 'demo'>('demo');
  const [packs, setPacks] = useState<readonly ShopChipPack[]>(SHOP_CHIP_PACKS);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingLb, setLoadingLb] = useState(false);

  // 24h Tea Break Rewarded Ad state
  const [adSessionId, setAdSessionId] = useState<string | null>(null);
  const [adDurationSec, setAdDurationSec] = useState(AD_WATCH_DURATION_SEC);
  const [adSecondsLeft, setAdSecondsLeft] = useState(0);
  const [adBusy, setAdBusy] = useState(false);
  const [buyingPackId, setBuyingPackId] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<{ tone: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [nowTs, setNowTs] = useState(() => Date.now());
  const adTimerRef = useRef<number | null>(null);

  const rewardAdTagUrl = (import.meta.env.VITE_REWARDED_AD_TAG_URL as string | undefined)?.trim();

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setStatusNotice(null);
      setNowTs(Date.now());
      void fetchWalletOverview()
        .then((res) => {
          onWalletUpdated(res.wallet);
          setPacks(res.packs);
          setCheckoutMode(res.checkoutMode);
        })
        .catch(() => {
          // keep cached wallet
        });
    } else {
      setAdSessionId(null);
      setAdSecondsLeft(0);
      if (adTimerRef.current) {
        window.clearInterval(adTimerRef.current);
        adTimerRef.current = null;
      }
    }
  }, [open, initialTab, onWalletUpdated]);

  useEffect(() => {
    if (!open || tab !== 'seals') return;
    setLoadingLb(true);
    void fetchLeaderboard()
      .then((res) => {
        setLeaderboard(res.entries);
        if (res.viewerWallet) onWalletUpdated(res.viewerWallet);
      })
      .catch(() => {
        // ignore
      })
      .finally(() => setLoadingLb(false));
  }, [open, tab, onWalletUpdated]);

  // Live 1s clock for 24h Tea Break cooldown display
  useEffect(() => {
    if (!open || !wallet?.nextAdReplenishAt) return;
    const id = window.setInterval(() => setNowTs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [open, wallet?.nextAdReplenishAt]);

  // Escape to close (unless mid-ad watch)
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !adSessionId) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, adSessionId, onClose]);

  const handleStartTeaBreakAd = useCallback(async () => {
    setAdBusy(true);
    setStatusNotice(null);
    try {
      const res = await startAdReplenish();
      setAdSessionId(res.adSessionId);
      setAdDurationSec(res.durationSec);
      setAdSecondsLeft(res.durationSec);
      if (adTimerRef.current) window.clearInterval(adTimerRef.current);
      const startedAt = Date.now();
      adTimerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAt) / 1000);
        const remain = Math.max(0, res.durationSec - elapsed);
        setAdSecondsLeft(remain);
        if (remain <= 0 && adTimerRef.current) {
          window.clearInterval(adTimerRef.current);
          adTimerRef.current = null;
        }
      }, 250);
    } catch (err) {
      setStatusNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Could not open Tea Break intermission.',
      });
    } finally {
      setAdBusy(false);
    }
  }, []);

  const handleClaimTeaBreakAd = useCallback(async () => {
    if (!adSessionId || adSecondsLeft > 0) return;
    setAdBusy(true);
    setStatusNotice(null);
    try {
      const res = await claimAdReplenish(adSessionId);
      onWalletUpdated(res.wallet);
      setAdSessionId(null);
      setAdSecondsLeft(0);
      soundEngine.playScoreJackpot(true);
      setStatusNotice({
        tone: 'ok',
        text: `Boss Ah Fatt credited +${res.addedChips.toLocaleString()} Parlor Chips to your passbook.`,
      });
    } catch (err) {
      setStatusNotice({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Unable to credit Tea Break chips.',
      });
    } finally {
      setAdBusy(false);
    }
  }, [adSessionId, adSecondsLeft, onWalletUpdated]);

  const handleBuyPack = useCallback(
    async (pack: ShopChipPack) => {
      setBuyingPackId(pack.id);
      setStatusNotice(null);
      try {
        const res = await purchaseChipPack(pack.id);
        if (res.mode === 'stripe' && res.checkoutUrl) {
          window.location.href = res.checkoutUrl;
          return;
        }
        if (res.wallet) {
          onWalletUpdated(res.wallet);
          soundEngine.playScoreJackpot(true);
          setStatusNotice({
            tone: 'ok',
            text: `Cashier credited +${pack.chips.toLocaleString()} chips (${pack.name}).${
              pack.unlockCosmetic ? ` Unlocked ${pack.unlockCosmetic.label}.` : ''
            }`,
          });
        }
      } catch (err) {
        setStatusNotice({
          tone: 'err',
          text: err instanceof Error ? err.message : 'Cashier checkout could not complete.',
        });
      } finally {
        setBuyingPackId(null);
      }
    },
    [onWalletUpdated],
  );

  const handlePinStamp = useCallback(
    async (stampId: string) => {
      try {
        const nextPin = wallet?.pinnedStamp === stampId ? null : stampId;
        const res = await pinParlorStamp(nextPin);
        onWalletUpdated(res.wallet);
      } catch {
        // ignore
      }
    },
    [wallet?.pinnedStamp, onWalletUpdated],
  );

  if (!open) return null;

  const cooldownLeftMs = wallet?.nextAdReplenishAt
    ? Math.max(0, wallet.nextAdReplenishAt - nowTs)
    : 0;
  const canStartAd = Boolean(wallet?.canClaimAdReplenish || cooldownLeftMs === 0);
  const activePlate =
    SPONSOR_PLATES[
      Math.min(
        SPONSOR_PLATES.length - 1,
        Math.floor(((adDurationSec - adSecondsLeft) / Math.max(1, adDurationSec)) * SPONSOR_PLATES.length),
      )
    ]!;
  const adProgressPct =
    adSessionId && adDurationSec > 0
      ? Math.min(100, Math.round(((adDurationSec - adSecondsLeft) / adDurationSec) * 100))
      : 0;

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Parlor Passbook, Seals, and Cashier"
      onClick={(e) => {
        if (e.target === e.currentTarget && !adSessionId) onClose();
      }}
    >
      <div className="mj-modal mj-passbook-modal">
        <div className="mj-passbook-header">
          <div className="mj-passbook-header__title-group">
            <HankoStamp char="帳" tone="vermilion" size={30} />
            <div>
              <span className="mj-passbook-eyebrow">KOWLOON PARLOR REGISTRY · 九龍雀館</span>
              <h2 className="mj-passbook-title">
                {tab === 'passbook'
                  ? 'Bankroll Passbook & Tea Break'
                  : tab === 'seals'
                    ? 'Kowloon Seals & Standing'
                    : 'The Cashier Cage'}
              </h2>
            </div>
          </div>

          <div className="mj-passbook-header__balance">
            {wallet && (
              <div className="mj-passbook-balance-readout">
                <ChipStackGlyph size={18} />
                <span className="mj-tabular">{wallet.balance.toLocaleString()}</span>
                <span className="mj-passbook-unit">CHIPS</span>
              </div>
            )}
            <button
              type="button"
              className="mj-icon-btn"
              onClick={onClose}
              disabled={Boolean(adSessionId && adSecondsLeft > 0)}
              aria-label="Close Passbook"
              title={adSessionId && adSecondsLeft > 0 ? 'Finish sponsor intermission first' : 'Close'}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="mj-passbook-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'passbook'}
            className={`mj-passbook-tab ${tab === 'passbook' ? 'is-active' : ''}`}
            onClick={() => setTab('passbook')}
          >
            <span>Passbook &amp; 24h Tea Break</span>
            <span className="mj-passbook-tab__zh">帳簿補水</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'seals'}
            className={`mj-passbook-tab ${tab === 'seals' ? 'is-active' : ''}`}
            onClick={() => setTab('seals')}
          >
            <span>Seals &amp; Standing</span>
            <span className="mj-passbook-tab__zh">段位名牌</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'cashier'}
            className={`mj-passbook-tab ${tab === 'cashier' ? 'is-active' : ''}`}
            onClick={() => setTab('cashier')}
          >
            <span>Cashier Cage</span>
            <span className="mj-passbook-tab__zh">帳房換碼</span>
          </button>
        </div>

        {statusNotice && (
          <div className={`mj-passbook-notice is-${statusNotice.tone}`} role="status">
            {statusNotice.text}
          </div>
        )}

        {/* TAB 1: BANKROLL PASSBOOK & 24H TEA BREAK REWARDED AD */}
        {tab === 'passbook' && wallet && (
          <div className="mj-passbook-body">
            <div className="mj-passbook-hero-grid">
              <div className="mj-passbook-card mj-passbook-card--identity">
                <div className="mj-passbook-identity-top">
                  <KowloonSealBadge tierId={wallet.tier.id} size={46} />
                  <div>
                    <div className="mj-passbook-tier-line">
                      <span className="mj-passbook-tier-zh">{wallet.tier.chinese}</span>
                      <span className="mj-passbook-tier-en">{wallet.tier.label}</span>
                      {wallet.isPromotionMatch && (
                        <span className="mj-passbook-tag is-promo">升段戰 · Promotion Match</span>
                      )}
                      {wallet.rankShieldActive && (
                        <span className="mj-passbook-tag is-shield">保段符 · Shield Active</span>
                      )}
                    </div>
                    <div className="mj-passbook-rp-line mj-tabular">
                      <strong>{wallet.rankPoints.toLocaleString()} RP</strong>
                      {wallet.nextTier ? (
                        <span>
                          {' '}
                          / {wallet.nextTier.minRp.toLocaleString()} RP to {wallet.nextTier.chinese} (
                          {wallet.nextTier.label})
                        </span>
                      ) : (
                        <span> · Apex Kowloon Saint</span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="mj-brass-ruler">
                  <div
                    className="mj-brass-ruler__fill"
                    style={{ width: `${wallet.progressPct}%` }}
                  />
                </div>

                <div className="mj-passbook-stats-row mj-tabular">
                  <div>
                    <span>Hands</span>
                    <strong>{wallet.handsPlayed}</strong>
                  </div>
                  <div>
                    <span>Wins</span>
                    <strong>{wallet.handsWon}</strong>
                  </div>
                  <div>
                    <span>Streak</span>
                    <strong>{wallet.winStreak}</strong>
                  </div>
                  <div>
                    <span>Best</span>
                    <strong>{wallet.bestStreak}</strong>
                  </div>
                  <div>
                    <span>Daily 何切</span>
                    <strong>{wallet.dailyPuzzleStreak}d</strong>
                  </div>
                </div>
              </div>

              {/* BOSS AH FATT'S 24H TEA BREAK REWARDED AD */}
              <div className="mj-passbook-card mj-passbook-card--ad">
                <div className="mj-passbook-card__head">
                  <HankoStamp char="補" tone="jade" size={24} />
                  <div>
                    <h3>Boss Ah Fatt’s 24h Tea Break</h3>
                    <p>
                      Watch a 12-second parlor sponsor intermission once every 24 hours for{' '}
                      <strong>+{AD_REPLENISH_CHIPS.toLocaleString()} chips</strong>.
                    </p>
                  </div>
                </div>

                {adSessionId ? (
                  <div className="mj-ad-intermission">
                    {rewardAdTagUrl ? (
                      <iframe
                        src={rewardAdTagUrl}
                        title="Parlor Sponsor Intermission"
                        className="mj-ad-intermission__frame"
                        sandbox="allow-scripts allow-same-origin allow-popups"
                      />
                    ) : (
                      <div className="mj-ad-intermission__plate">
                        <span className="mj-ad-intermission__badge">SPONSOR INTERMISSION</span>
                        <div className="mj-ad-intermission__plate-head">
                          <HankoStamp char={activePlate.chop} tone="brass" size={34} />
                          <div>
                            <h4>{activePlate.title}</h4>
                            <span>{activePlate.subtitle}</span>
                          </div>
                        </div>
                        <p>{activePlate.caption}</p>
                      </div>
                    )}

                    <div className="mj-ad-intermission__bar">
                      <div style={{ width: `${adProgressPct}%` }} />
                    </div>

                    <div className="mj-ad-intermission__footer">
                      <span className="mj-tabular">
                        {adSecondsLeft > 0
                          ? `Steeping tea… ${adSecondsLeft}s remaining`
                          : 'Intermission complete — chips ready'}
                      </span>
                      <button
                        type="button"
                        className="mj-btn mj-btn--primary"
                        disabled={adSecondsLeft > 0 || adBusy}
                        onClick={handleClaimTeaBreakAd}
                      >
                        {adBusy
                          ? 'Crediting…'
                          : adSecondsLeft > 0
                            ? `Wait ${adSecondsLeft}s`
                            : `Collect +${AD_REPLENISH_CHIPS.toLocaleString()} Chips`}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mj-ad-ticket">
                    {canStartAd ? (
                      <>
                        <div className="mj-ad-ticket__meta">
                          <span className="mj-ad-ticket__status is-ready">TEA TICKET READY</span>
                          <span>No skips · Verified on parlor ledger</span>
                        </div>
                        <div className="mj-ad-ticket__actions">
                          <button
                            type="button"
                            className="mj-btn mj-btn--primary"
                            disabled={adBusy}
                            onClick={handleStartTeaBreakAd}
                          >
                            {adBusy
                              ? 'Starting…'
                              : `Watch 12s Ad (+${AD_REPLENISH_CHIPS.toLocaleString()} Chips)`}
                          </button>
                          <button
                            type="button"
                            className="mj-btn mj-btn--ghost"
                            onClick={() => setTab('cashier')}
                          >
                            Or Visit Cashier Cage
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="mj-ad-ticket__cooldown">
                        <div>
                          <span className="mj-ad-ticket__status is-cooldown">
                            TEA TICKET PUNCHED
                          </span>
                          <div className="mj-ad-ticket__timer mj-tabular">
                            Next free refill in {formatCountdown(cooldownLeftMs)}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="mj-btn mj-btn--secondary"
                          onClick={() => setTab('cashier')}
                        >
                          Top Up at Cashier
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* 4 KOWLOON STAKE ROOMS ACCESS */}
            <div className="mj-passbook-section">
              <div className="mj-passbook-section__head">
                <h4>Kowloon Parlor Stake Rooms</h4>
                <span>Bankroll &amp; Seal eligibility across tables</span>
              </div>
              <div className="mj-stake-grid">
                {STAKE_TIERS.map((tier) => {
                  const eligibility = canEnterStakeTier(
                    tier.id,
                    wallet.balance,
                    wallet.rankPoints,
                  );
                  return (
                    <div
                      key={tier.id}
                      className={`mj-stake-card ${eligibility.allowed ? 'is-open' : 'is-locked'}`}
                    >
                      <div className="mj-stake-card__top">
                        <span className="mj-stake-card__zh">{tier.chinese}</span>
                        <span className="mj-stake-card__status">
                          {eligibility.allowed ? 'OPEN' : 'LOCKED'}
                        </span>
                      </div>
                      <div className="mj-stake-card__name">{tier.name}</div>
                      <div className="mj-stake-card__meta mj-tabular">
                        {tier.id === 'street'
                          ? 'Free Entry · +60–180 on wins'
                          : `Base ${tier.baseStake} · Min ${tier.minBankroll.toLocaleString()} chips`}
                      </div>
                      {!eligibility.allowed && eligibility.reason && (
                        <div className="mj-stake-card__reason">{eligibility.reason}</div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* PARLOR STAMP BOOK & NEMESIS LEDGER */}
            <div className="mj-passbook-split">
              <div className="mj-passbook-section">
                <div className="mj-passbook-section__head">
                  <h4>Parlor Stamp Book (牌譜印章)</h4>
                  <span>Click any earned stamp to pin on your seat nameplate</span>
                </div>
                <div className="mj-stamp-grid">
                  {PARLOR_STAMPS.map((st) => {
                    const earned = wallet.earnedStamps.includes(st.id);
                    const pinned = wallet.pinnedStamp === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        disabled={!earned}
                        className={`mj-stamp-cell ${earned ? 'is-earned' : 'is-locked'} ${
                          pinned ? 'is-pinned' : ''
                        }`}
                        onClick={() => handlePinStamp(st.id)}
                        title={st.desc}
                      >
                        <HankoStamp
                          char={st.chinese}
                          tone={earned ? 'vermilion' : 'ink'}
                          size={28}
                        />
                        <span className="mj-stamp-cell__label">{st.label}</span>
                        {pinned && <span className="mj-stamp-cell__pin">PINNED</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mj-passbook-section">
                <div className="mj-passbook-section__head">
                  <h4>Nemesis Ledger (冤家帳簿)</h4>
                  <span>Head-to-head history across sessions</span>
                </div>
                {wallet.rivals.length === 0 ? (
                  <p className="mj-passbook-empty">
                    Finish a few hands at any table to begin recording head-to-head rivals and Ron
                    tallies.
                  </p>
                ) : (
                  <div className="mj-rival-list">
                    {wallet.rivals.slice(0, 6).map((r) => (
                      <div key={r.opponentId} className="mj-rival-row">
                        <div>
                          <strong>{r.opponentName}</strong>
                          <span>
                            {r.handsWonAgainst}W – {r.handsLostAgainst}L · Rons {r.takenRonCount}/
                            {r.fedRonCount}
                          </span>
                        </div>
                        <span
                          className={`mj-tabular mj-rival-row__chips ${
                            r.netChips >= 0 ? 'is-pos' : 'is-neg'
                          }`}
                        >
                          {r.netChips >= 0 ? '+' : ''}
                          {r.netChips.toLocaleString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: LACQUERED WOOD WALL PLAQUE LADDER & GLOBAL STANDING */}
        {tab === 'seals' && wallet && (
          <div className="mj-passbook-body">
            <div className="mj-plaque-ladder">
              {RANK_TIERS.map((tier) => {
                const isCurrent = wallet.tier.id === tier.id;
                const unlocked = wallet.rankPoints >= tier.minRp;
                return (
                  <div
                    key={tier.id}
                    className={`mj-plaque-slat ${isCurrent ? 'is-current' : ''} ${
                      unlocked ? 'is-unlocked' : ''
                    }`}
                  >
                    <KowloonSealBadge tierId={tier.id} size={30} />
                    <div className="mj-plaque-slat__zh">{tier.chinese}</div>
                    <div className="mj-plaque-slat__en">{tier.label}</div>
                    <div className="mj-plaque-slat__rp mj-tabular">
                      {tier.minRp.toLocaleString()} RP
                    </div>
                    {tier.isFloor && <span className="mj-plaque-slat__floor">FLOOR</span>}
                  </div>
                );
              })}
            </div>

            <div className="mj-passbook-section">
              <div className="mj-passbook-section__head">
                <h4>Kowloon Global Standing (雀館龍虎榜)</h4>
                <span>
                  Solo bot tables cap at 1,199 RP · Table Tactician and above are earned against
                  human seats
                </span>
              </div>
              {loadingLb ? (
                <p className="mj-passbook-empty">Consulting the parlor ledger…</p>
              ) : (
                <div className="mj-lb-table">
                  {leaderboard.map((entry) => (
                    <div
                      key={entry.guestId}
                      className={`mj-lb-row ${entry.isViewer ? 'is-viewer' : ''}`}
                    >
                      <div className="mj-lb-row__rank mj-tabular">
                        {entry.rank <= 4 ? (
                          <RankTabletBadge rank={entry.rank as 1 | 2 | 3 | 4} />
                        ) : (
                          <span>#{entry.rank}</span>
                        )}
                      </div>
                      <KowloonSealBadge tierId={entry.tier.id} size={24} />
                      <div className="mj-lb-row__name">
                        <strong>
                          {entry.name} {entry.isViewer ? '(You)' : ''}
                        </strong>
                        <span>
                          {entry.tier.chinese} · {entry.tier.label}
                          {entry.isNpc ? ' · House Legend' : ''}
                        </span>
                      </div>
                      <div className="mj-lb-row__metrics mj-tabular">
                        <span className="mj-lb-row__rp">{entry.rankPoints.toLocaleString()} RP</span>
                        <span className="mj-lb-row__chips">
                          <ChipStackGlyph size={13} /> {entry.balance.toLocaleString()}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: THE CASHIER CAGE (BUY MORE POINTS) */}
        {tab === 'cashier' && (
          <div className="mj-passbook-body">
            <div className="mj-cashier-banner">
              <div>
                <strong>
                  {checkoutMode === 'stripe'
                    ? 'Stripe Verified Cashier Checkout'
                    : 'Parlor Demo Cashier Mode (Instant Credit)'}
                </strong>
                <p>
                  籌碼只換底注與牌桌氣派 — 段位唯靠牌技贏取 · Chips fund table stakes and parlor
                  style. Kowloon Rank Seals can only be won at the table.
                </p>
              </div>
              {checkoutMode === 'demo' && (
                <span className="mj-cashier-mode-tag">DEMO TOP-UP ACTIVE</span>
              )}
            </div>

            <div className="mj-cashier-grid">
              {packs.map((pack, idx) => {
                const ownedCosmetic =
                  pack.unlockCosmetic && wallet?.unlockedCosmetics.includes(pack.unlockCosmetic.id);
                return (
                  <div
                    key={pack.id}
                    className={`mj-cashier-rack ${pack.popular ? 'is-featured' : ''}`}
                  >
                    {pack.popular && <span className="mj-cashier-rack__ribbon">HOUSE FAVORITE</span>}
                    <div className="mj-cashier-rack__art">
                      <CashierRackArtwork tierIndex={idx} />
                    </div>
                    <div className="mj-cashier-rack__zh">{pack.chinese}</div>
                    <div className="mj-cashier-rack__name">{pack.name}</div>
                    <div className="mj-cashier-rack__chips mj-tabular">
                      +{pack.chips.toLocaleString()} <span>CHIPS</span>
                    </div>
                    <div className="mj-cashier-rack__bonus">
                      {pack.bonusLabel ?? 'Standard House Rate'}
                    </div>
                    {pack.unlockCosmetic && (
                      <div className="mj-cashier-rack__unlock">
                        {ownedCosmetic
                          ? `Owned: ${pack.unlockCosmetic.label}`
                          : `Includes: ${pack.unlockCosmetic.label}`}
                      </div>
                    )}
                    <button
                      type="button"
                      className={`mj-btn ${pack.popular ? 'mj-btn--primary' : 'mj-btn--secondary'}`}
                      disabled={buyingPackId !== null}
                      onClick={() => handleBuyPack(pack)}
                    >
                      {buyingPackId === pack.id
                        ? 'Processing…'
                        : checkoutMode === 'stripe'
                          ? `Acquire · ${pack.priceDisplay}`
                          : `Demo Top-Up · ${pack.priceDisplay}`}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
