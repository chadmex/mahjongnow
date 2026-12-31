import React, { useEffect, useMemo, useState } from 'react';
import { Eye, Home, Receipt, RefreshCw, RotateCcw, Shield, Trophy } from 'lucide-react';
import {
  PARLOR_STAMPS,
  SEAT_WINDS,
  WIND_LABELS,
  analyzeHandTurningPoint,
  formatTileShort,
  getNextDoraKind,
  getStakeTier,
} from '@mahjongnow/engine';
import type { ClientRoomState, RulesetId, SeatIndex, WalletSummary } from '@mahjongnow/engine';
import { computeHandSuperlatives, computeSeatStandings } from '../lib/arcadeRank';
import { useLocale } from '../lib/i18n';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';
import { BonusMahjongTile, isSeatMatchingFlower } from './BonusTile';
import {
  ChipStackGlyph,
  HankoStamp,
  KowloonSealBadge,
  RankTabletBadge,
} from './icons/ParlorGlyphs';
import type { ParlorLedgerTab } from './ParlorLedgerModal';
import { ParlorSponsorSlot } from './ParlorSponsorSlot';

const ShameReceiptModal = React.lazy(() => import('./ShameReceiptModal').then(m => ({ default: m.ShameReceiptModal })));

interface RoundResultModalProps {
  room: ClientRoomState;
  wallet?: WalletSummary | null;
  onOpenLedger?: (tab?: ParlorLedgerTab) => void;
  onVoteRematch?: (ready: boolean, doubleStakes?: boolean) => void;
  chaosMode?: boolean;
  onFlipTable?: () => void;
  onReplaySeed?: (seed: string, rulesetId: RulesetId) => void;
  onNextHand: () => void;
  onExit: () => void;
  loadingNext: boolean;
  hideSponsor?: boolean;
}

export function RoundResultModal({
  room,
  wallet,
  onOpenLedger,
  onVoteRematch,
  chaosMode = false,
  onFlipTable,
  onReplaySeed,
  onNextHand,
  onExit,
  loadingNext,
  hideSponsor = false,
}: RoundResultModalProps) {
  const { pick } = useLocale();
  const [peekingBoard, setPeekingBoard] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [revealedFanCount, setRevealedFanCount] = useState<number>(99);
  const [revealedUraCount, setRevealedUraCount] = useState<number>(0);
  const [rabbitRevealed, setRabbitRevealed] = useState<boolean>(false);
  const [animatedBasePts, setAnimatedBasePts] = useState<number>(0);
  const [doubleStakesOpt, setDoubleStakesOpt] = useState<boolean>(false);

  const result = room.hand?.result;
  const handNumber = room.hand?.handNumber ?? 0;

  const standings = useMemo(
    () => computeSeatStandings(room.seats, result?.scoreDeltas ?? null),
    [room.seats, result?.scoreDeltas],
  );

  const handSuperlatives = useMemo(
    () => computeHandSuperlatives(room, standings),
    [room, standings],
  );

  const turningPoint = useMemo(
    () => (room.hand ? analyzeHandTurningPoint(room.hand, room.viewerSeat) : null),
    [room.hand, room.viewerSeat],
  );

  // Reset per-hand reveal states cleanly on new handNumber
  useEffect(() => {
    setRabbitRevealed(false);
    setDoubleStakesOpt(false);
  }, [handNumber]);

  // Causal Balatro / Mahjong-Soul reveal chain: Ura-Dora flip -> Fan cascade -> Score counter
  useEffect(() => {
    if (!result || result.type !== 'win') {
      setRevealedFanCount(99);
      setRevealedUraCount(99);
      setAnimatedBasePts(0);
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const totalFans = result.fans.length;
    const totalUra = result.uraDoraIndicators?.length ?? 0;
    const targetPts = result.basePoints;
    if (reducedMotion || totalFans === 0) {
      setRevealedFanCount(totalFans);
      setRevealedUraCount(totalUra);
      setAnimatedBasePts(targetPts);
      return;
    }

    setRevealedFanCount(0);
    setRevealedUraCount(0);
    setAnimatedBasePts(0);
    const timers: number[] = [];

    // 1. Sequential 3D Ura-Dora flip suspense (if Riichi winner!)
    const uraBaseDelay = 120;
    const uraStepMs = 260;
    for (let u = 0; u < totalUra; u += 1) {
      timers.push(
        window.setTimeout(() => {
          setRevealedUraCount(u + 1);
          soundEngine.playSelect();
        }, uraBaseDelay + u * uraStepMs),
      );
    }

    // 2. Staggered Fan/Yaku causal cascade synced with running point counter
    const fanStartMs = totalUra > 0 ? uraBaseDelay + totalUra * uraStepMs + 100 : 80;
    const stepMs = Math.min(115, Math.max(60, Math.floor(540 / Math.max(1, totalFans))));
    for (let i = 0; i < totalFans; i += 1) {
      timers.push(
        window.setTimeout(() => {
          setRevealedFanCount(i + 1);
          soundEngine.playScoreTick(i);
          const frac = (i + 1) / totalFans;
          setAnimatedBasePts(Math.round(targetPts * frac));
        }, fanStartMs + i * stepMs),
      );
    }
    if (result.cappedFan >= 5) {
      timers.push(
        window.setTimeout(() => {
          soundEngine.playScoreJackpot(true);
        }, fanStartMs + totalFans * stepMs + 60),
      );
    }

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
    };
  }, [handNumber, result]);

  // Press Enter to deal next hand immediately
  useEffect(() => {
    if (!result || peekingBoard || receiptOpen || loadingNext || room.viewerSeat === null) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !e.repeat) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        onNextHand();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [result, peekingBoard, receiptOpen, loadingNext, room.viewerSeat, onNextHand]);

  if (!result) return null;

  const seed = room.hand?.handSeed ?? '';
  const isWin = result.type === 'win';
  const winnerSeat = isWin ? room.seats[result.winner] : null;
  const winnerHand = isWin && room.hand ? room.hand.players[result.winner] : null;
  const winnerAnimals = winnerHand?.bonusTiles ?? [];
  const winnerFlowers = winnerHand?.flowers ?? [];
  const winnerWind = isWin ? SEAT_WINDS[result.winner] : null;
  const fromSeat = isWin && result.fromSeat !== null ? room.seats[result.fromSeat] : null;
  const iDealtIn = isWin && result.fromSeat !== null && result.fromSeat === room.viewerSeat;
  const settlement = room.lastHandSettlement ?? null;
  const stakeMeta = getStakeTier(room.stakeTier);
  const rabbitTiles = room.hand?.rabbitHuntTiles ?? [];
  const showRabbitOption =
    rabbitTiles.length > 0 && (!isWin || (isWin && result.winner !== room.viewerSeat));

  const rematch = room.rematchState;
  const viewerVotedRematch = Boolean(rematch?.readyGuestIds.includes(room.viewerGuestId));
  const multiHumanRematch = Boolean(room.matchComplete && rematch && rematch.humanCount >= 2 && onVoteRematch);

  // Highlight winning-hand tiles matching the currently popping Fan row!
  const currentFanCode =
    isWin && revealedFanCount > 0 && revealedFanCount <= result.fans.length
      ? (result.fans[revealedFanCount - 1]?.code ?? '')
      : '';

  if (peekingBoard) {
    return (
      <div className="mj-peek-float">
        <button
          type="button"
          className="mj-btn mj-btn--primary"
          onClick={() => setPeekingBoard(false)}
        >
          <Trophy size={15} />
          <span>Return to Settlement Ledger</span>
        </button>
      </div>
    );
  }

  const chopChar = room.matchComplete
    ? '終局'
    : isWin
      ? result.winMethod === 'tsumo'
        ? '自摸'
        : result.winMethod === 'robbing_kong'
          ? '搶槓'
          : '榮和'
      : '流局';

  return (
    <>
      <div className="mj-modal-backdrop" role="dialog" aria-modal="true" aria-label="Hand Settlement">
        <div className="mj-modal mj-result-modal mj-ledger-sheet">
          {/* Top Archival Masthead Bar */}
          <div className="mj-ledger-topbar">
            <div className="mj-ledger-meta-tags">
              <span>{room.rulesetShortName}</span>
              <span aria-hidden="true">·</span>
              <span>{stakeMeta.chinese}</span>
              <span aria-hidden="true">·</span>
              <span>
                Hand #{handNumber}
                {room.roundTargetHands ? `/${room.roundTargetHands}` : ''}
              </span>
              {seed && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="mj-tabular">Wall #{seed}</span>
                </>
              )}
            </div>

            <div className="mj-ledger-top-actions">
              <button
                type="button"
                className="mj-ledger-util-btn"
                onClick={() => setReceiptOpen(true)}
                title="Open 9:16 Cha Chaan Teng Parlor Receipt"
              >
                <Receipt size={13} />
                <span>Parlor Bill</span>
              </button>
              <button
                type="button"
                className="mj-ledger-util-btn"
                onClick={() => setPeekingBoard(true)}
                title="Inspect final 3D table and discards"
              >
                <Eye size={13} />
                <span>Peek Table</span>
              </button>
            </div>
          </div>

          {/* Single Scrollable Ledger Body (prevents 0px collapse on short portrait/landscape phones) */}
          <div className="mj-ledger-scroll">
          {/* Editorial Settlement Header + Tilted Vermilion Chop */}
          <div className="mj-ledger-hero">
            <div className="mj-ledger-hero__left">
              <span className="mj-ledger-kicker">
                {room.matchComplete
                  ? room.rulesetId === 'orama-18'
                    ? pick(
                        '8-GAME ORAMA MATCH SETTLED · 完場結算',
                        '8 PERMAINAN PB ORAMA 108 SELESAI',
                      )
                    : pick(
                        'EAST-WIND MATCH SETTLED · 完場結算',
                        'PERTANDINGAN SELESAI · REKAP AKHIR',
                      )
                  : isWin
                    ? result.tierLabel
                      ? `${result.tierLabel.toUpperCase()} · ${result.winMethod === 'tsumo' ? pick('SELF-DRAW', 'ZI-MO') : pick('DISCARD WIN', 'HU')}`
                      : result.winMethod === 'tsumo'
                        ? pick('SELF-DRAW VICTORY', 'MENANG ZI-MO')
                        : pick('DISCARD VICTORY', 'MENANG HU')
                    : pick('WALL EXHAUSTED · DRAW', 'SERI · TEMBOK HABIS')}
              </span>
              <h2 className="mj-ledger-title">
                {isWin && winnerSeat ? `${winnerSeat.name} Takes the Hand` : 'Exhaustive Wall Draw'}
              </h2>
              <p className="mj-ledger-sub">
                {result.summary}
                {isWin && fromSeat && (
                  <span>
                    {' '}
                    ({result.winMethod === 'robbing_kong' ? 'Robbed Kong from' : 'Dealt in by'}{' '}
                    <strong>{fromSeat.name}</strong>)
                  </span>
                )}
              </p>
            </div>

            <div className={`mj-ledger-chop ${isWin ? 'is-win' : 'is-draw'}`} aria-hidden="true">
              <span>{chopChar}</span>
            </div>
          </div>

          {/* Persistent Bankroll & Kowloon Seal Settlement Strip */}
          {settlement && (
            <div
              className={`mj-settlement-strip ${
                settlement.promoted ? 'is-promoted' : settlement.chipDelta >= 0 ? 'is-pos' : 'is-neg'
              }`}
            >
              <div className="mj-settlement-strip__left">
                <KowloonSealBadge tierId={settlement.tierAfter.id} size={34} />
                <div>
                  <div className="mj-settlement-strip__nums mj-tabular">
                    <span
                      className={`mj-settlement-chip ${
                        settlement.chipDelta >= 0 ? 'is-pos' : 'is-neg'
                      }`}
                    >
                      <ChipStackGlyph size={14} />
                      {settlement.chipDelta >= 0 ? '+' : ''}
                      {settlement.chipDelta.toLocaleString()} Chips
                    </span>
                    <span className="mj-settlement-bal">
                      Balance: <strong>{settlement.balanceAfter.toLocaleString()}</strong>
                    </span>
                    <span
                      className={`mj-settlement-rp ${
                        settlement.rpDelta > 0 ? 'is-pos' : settlement.rpDelta < 0 ? 'is-neg' : ''
                      }`}
                    >
                      {settlement.integrityMode === 'backroom_chaos'
                        ? 'Chaos Rules · 0 RP'
                        : `${settlement.rpDelta >= 0 ? '+' : ''}${settlement.rpDelta} RP (${settlement.tierAfter.chinese})`}
                    </span>
                  </div>
                  {settlement.promoted && (
                    <div className="mj-settlement-callout is-promo">
                      Promoted to {settlement.tierAfter.chinese} ({settlement.tierAfter.label})
                    </div>
                  )}
                  {settlement.shieldSaved && (
                    <div className="mj-settlement-callout is-shield">
                      <Shield size={12} /> Rank Shield (保段符) absorbed demotion — survive next
                      hand to mend it.
                    </div>
                  )}
                  {settlement.newlyEarnedStamps && settlement.newlyEarnedStamps.length > 0 && (
                    <div className="mj-settlement-stamps">
                      <span>New Stamp Earned:</span>
                      {settlement.newlyEarnedStamps.map((sid) => {
                        const spec = PARLOR_STAMPS.find((p) => p.id === sid);
                        return spec ? (
                          <span key={sid} className="mj-settlement-stamp-pill">
                            <HankoStamp char={spec.chinese} tone="vermilion" size={18} />
                            {spec.label}
                          </span>
                        ) : null;
                      })}
                    </div>
                  )}
                </div>
              </div>

              {onOpenLedger && (wallet?.isLowChips || settlement.balanceAfter < 400) && (
                <button
                  type="button"
                  className="mj-btn mj-btn--secondary mj-btn--sm"
                  onClick={() => onOpenLedger('passbook')}
                >
                  {wallet?.canClaimAdReplenish ? 'Tea Break +1,500' : 'Visit Cashier'}
                </button>
              )}
            </div>
          )}

          {/* 2-Column Archival Settlement Body */}
          <div className="mj-ledger-columns">
            {/* LEFT COLUMN: Winning Hand + Causal Fan Ledger + Post-Mortem */}
            <div className="mj-ledger-col">
              {isWin && (
                <>
                  <div className="mj-ledger-block">
                    <div className="mj-ledger-block__head">
                      <span>WINNING HAND</span>
                      <span className="mj-tabular">
                        {result.cappedFan} {result.unitLabel} ·{' '}
                        <strong>{animatedBasePts || result.basePoints} pts</strong>
                      </span>
                    </div>
                    <div className="mj-winning-groups mj-winning-groups--felt">
                      {result.melds.map((group, gi) => {
                        const highlightGroup =
                          (currentFanCode.includes('dragon') &&
                            group.kinds.some((k) => k === 'C' || k === 'F' || k === 'B')) ||
                          (currentFanCode.includes('wind') &&
                            group.kinds.some((k) => k === 'E' || k === 'S' || k === 'W' || k === 'N')) ||
                          (currentFanCode.includes('pong') && group.type === 'pong');
                        return (
                          <div
                            key={gi}
                            className={`mj-winning-group ${group.type === 'pair' ? 'is-pair' : ''} ${
                              highlightGroup ? 'is-causal-flash' : ''
                            }`}
                          >
                            <div className="mj-winning-group__tiles">
                              {group.kinds.map((kind, ti) => (
                                <MahjongTile
                                  key={ti}
                                  kind={kind}
                                  size="sm"
                                  highlighted={highlightGroup}
                                />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                      <div className="mj-winning-tile-callout">
                        <MahjongTile kind={result.winningTile.kind} size="sm" highlighted />
                        <span className="mj-winning-group__tag">Win</span>
                      </div>
                    </div>
                    {(winnerAnimals.length > 0 || winnerFlowers.length > 0) && (
                      <div className="mj-result-bonus-row" aria-label="Winner bonus flowers and animals">
                        <span className="mj-result-bonus-row__lbl">FLOWERS &amp; ANIMALS</span>
                        <div className="mj-result-bonus-row__tiles">
                          {winnerAnimals.map((animal, idx) => (
                            <BonusMahjongTile key={`a-${animal}-${idx}`} kind={animal} size="sm" />
                          ))}
                          {winnerFlowers.map((flower, idx) => (
                            <BonusMahjongTile
                              key={`f-${flower}-${idx}`}
                              kind={flower}
                              size="sm"
                              isSeatMatch={isSeatMatchingFlower(flower, winnerWind)}
                            />
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Riichi Dora & Interactive Sequential 3D Ura-Dora Flip */}
                  {result.doraIndicators && result.doraIndicators.length > 0 && (
                    <div className="mj-ledger-block">
                      <div className="mj-ledger-block__head">
                        <span>DORA &amp; URA-DORA</span>
                        {result.riichiPotWon && (
                          <strong className="mj-tabular">+{result.riichiPotWon} Riichi Pot</strong>
                        )}
                      </div>
                      <div className="mj-dora-result-row">
                        <div className="mj-dora-group">
                          <span className="mj-dora-group__lbl">Dora</span>
                          {result.doraIndicators.map((ind, i) => (
                            <span key={i} className="mj-dora-pair">
                              <MahjongTile kind={ind} size="xs" showIndex={false} />
                              <span>→ {formatTileShort(getNextDoraKind(ind))}</span>
                            </span>
                          ))}
                        </div>
                        {result.uraDoraIndicators && result.uraDoraIndicators.length > 0 && (
                          <div
                            className="mj-dora-group is-ura-flip"
                            onClick={() => setRevealedUraCount(result.uraDoraIndicators!.length)}
                            title="Tap to flip all Ura-Dora immediately"
                          >
                            <span className="mj-dora-group__lbl">Ura-Dora</span>
                            {result.uraDoraIndicators.map((ind, i) => {
                              const flipped = i < revealedUraCount;
                              return (
                                <span
                                  key={i}
                                  className={`mj-dora-pair mj-ura-card ${flipped ? 'is-flipped' : ''}`}
                                >
                                  {flipped ? (
                                    <>
                                      <MahjongTile kind={ind} size="xs" showIndex={false} highlighted />
                                      <span>→ {formatTileShort(getNextDoraKind(ind))}</span>
                                    </>
                                  ) : (
                                    <span className="mj-ura-facedown" aria-label="Face-down Ura-Dora">
                                      裏
                                    </span>
                                  )}
                                </span>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Hairline-Ruled Fan / Yaku Ledger */}
                  <div
                    className="mj-ledger-block"
                    onClick={() => {
                      setRevealedFanCount(result.fans.length);
                      setRevealedUraCount(result.uraDoraIndicators?.length ?? 0);
                      setAnimatedBasePts(result.basePoints);
                    }}
                  >
                    <div className="mj-ledger-block__head">
                      <span>SCORING LEDGER</span>
                      <strong className="mj-tabular mj-ledger-total-pill">
                        {result.cappedFan} {result.unitLabel} · {animatedBasePts || result.basePoints} pts
                      </strong>
                    </div>
                    <ul className="mj-ledger-fan-list">
                      {result.fans.map((f, idx) => {
                        const shown = idx < revealedFanCount;
                        return (
                          <li
                            key={f.code}
                            className={`mj-ledger-fan-row ${shown ? 'is-pop' : 'is-pending'}`}
                          >
                            <div>
                              <strong>{f.name}</strong>{' '}
                              <span className="mj-ledger-fan-zh">{f.chinese}</span>
                            </div>
                            <span className="mj-tabular mj-ledger-fan-val">
                              +{f.fan} {result.unitLabel}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                    {room.tableJoker &&
                      room.tableJoker.awardedToSeat !== null &&
                      room.tableJoker.awardedToSeat !== undefined && (
                        <div className="mj-ledger-bounty-line">
                          <span>
                            Table Bounty · <strong>{room.tableJoker.title}</strong> (
                            {room.seats[room.tableJoker.awardedToSeat].name})
                          </span>
                          <strong className="mj-tabular">
                            {room.integrityMode === 'backroom_chaos'
                              ? `+${room.tableJoker.bonusPoints} pts`
                              : 'Feat Completed'}
                          </strong>
                        </div>
                      )}
                  </div>
                </>
              )}

              {/* Exhaustive Draw Tenpai Reveal */}
              {!isWin && result.tenpaiSeats && (
                <div className="mj-ledger-block">
                  <div className="mj-ledger-block__head">
                    <span>TENPAI REVEAL ({result.tenpaiSeats.length}/4)</span>
                  </div>
                  {result.tenpaiHands && result.tenpaiSeats.length > 0 ? (
                    <div className="mj-tenpai-reveal-list">
                      {result.tenpaiSeats.map((s) => {
                        const kinds = result.tenpaiHands?.[s];
                        if (!kinds || kinds.length === 0) return null;
                        return (
                          <div key={s} className="mj-tenpai-reveal-row">
                            <strong>{room.seats[s].name}</strong>
                            <div className="mj-tenpai-reveal-tiles">
                              {kinds.map((k, idx) => (
                                <MahjongTile key={idx} kind={k} size="xs" showIndex={false} />
                              ))}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="mj-ledger-empty">All four seats finished Noten.</p>
                  )}
                </div>
              )}

              {/* 0ms Turning Point Hand Post-Mortem (Chess.com Review for Mahjong) */}
              {turningPoint && (
                <div className={`mj-turning-point is-${turningPoint.grade}`}>
                  <HankoStamp
                    char={turningPoint.stampChinese}
                    tone={
                      turningPoint.grade === 'brilliant'
                        ? 'jade'
                        : turningPoint.grade === 'blunder'
                          ? 'vermilion'
                          : 'brass'
                    }
                    size={28}
                  />
                  <div>
                    <div className="mj-turning-point__head">
                      <span className="mj-turning-point__mark">{turningPoint.stampMark}</span>
                      <strong>{turningPoint.headline}</strong>
                    </div>
                    <p>{turningPoint.detail}</p>
                  </div>
                </div>
              )}

              {/* Wall Rabbit-Hunt (睇壁尾 — Peek Next 3 Undealt Wall Tiles!) */}
              {showRabbitOption && (
                <div className="mj-rabbit-hunt">
                  {rabbitRevealed ? (
                    <div className="mj-rabbit-hunt__revealed">
                      <span className="mj-rabbit-hunt__label">睇壁尾 · Next 3 Wall Draws</span>
                      <div className="mj-rabbit-hunt__tiles">
                        {rabbitTiles.map((k, idx) => (
                          <MahjongTile key={idx} kind={k} size="xs" />
                        ))}
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="mj-rabbit-hunt__btn"
                      onClick={() => {
                        setRabbitRevealed(true);
                        soundEngine.playSelect();
                      }}
                    >
                      <Eye size={13} />
                      <span>Peek Next 3 Wall Tiles (睇壁尾)</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* RIGHT COLUMN: Clean 4-Seat Table Ledger + Quiet Table Notes */}
            <div className="mj-ledger-col mj-ledger-col--right">
              <div className="mj-ledger-block">
                <div className="mj-ledger-block__head">
                  <span>{room.matchComplete ? 'FINAL MATCH STANDINGS' : 'TABLE STANDINGS'}</span>
                  {standings.crownTransferred && standings.strictLeaderSeat !== null && (
                    <span className="mj-ledger-lead-tag">
                      New Lead · {room.seats[standings.strictLeaderSeat].name}
                    </span>
                  )}
                </div>

                <div className="mj-ledger-standings">
                  {standings.ordered.map((st) => {
                    const p = room.seats[st.seat];
                    const delta = result.scoreDeltas[st.seat];
                    const oramaQuadBonus = room.hand?.players[st.seat]?.oramaQuadPoints ?? 0;
                    const wind = WIND_LABELS[SEAT_WINDS[st.seat]];
                    const isHandWinner = isWin && result.winner === st.seat;
                    return (
                      <div
                        key={st.seat}
                        className={`mj-ledger-seat-row ${isHandWinner ? 'is-winner' : ''} ${
                          st.seat === room.viewerSeat ? 'is-viewer' : ''
                        }`}
                      >
                        <RankTabletBadge rank={st.rank} />
                        <HankoStamp
                          char={wind.zh}
                          tone={st.seat === 0 ? 'vermilion' : 'ink'}
                          size={22}
                        />
                        <div className="mj-ledger-seat-row__id">
                          <strong>
                            {p.name}
                            {st.seat === room.viewerSeat ? pick(' (You)', ' (Anda)') : ''}
                          </strong>
                          {oramaQuadBonus > 0 ? (
                            <span style={{ color: '#156847', fontWeight: 700 }}>
                              {pick(`Direct Quad +${oramaQuadBonus}`, `Kuartet Langsung +${oramaQuadBonus}`)}
                            </span>
                          ) : p.seatWallet ? (
                            <span>
                              {p.seatWallet.tierChinese} · {p.seatWallet.rankPoints} RP
                            </span>
                          ) : null}
                        </div>
                        <div className="mj-ledger-seat-row__nums mj-tabular">
                          <strong>{p.score.toLocaleString()}</strong>
                          <span
                            className={
                              delta > 0 ? 'is-pos' : delta < 0 ? 'is-neg' : 'is-zero'
                            }
                          >
                            {delta > 0 ? `+${delta}` : delta}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {handSuperlatives.length > 0 && (
                <div className="mj-ledger-block">
                  <div className="mj-ledger-block__head">
                    <span>TABLE NOTES</span>
                  </div>
                  <div className="mj-ledger-notes">
                    {handSuperlatives.map((sup) => (
                      <div key={sup.id} className="mj-ledger-note-row">
                        <HankoStamp
                          char={sup.sealChar}
                          tone={sup.tone === 'emerald' ? 'jade' : sup.tone === 'crimson' ? 'vermilion' : 'brass'}
                          size={22}
                        />
                        <div>
                          <strong>{sup.title}</strong> — {sup.winnerName}
                          <span>{sup.detail}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          {!hideSponsor && !receiptOpen && (
            <ParlorSponsorSlot variant="ledger" className="mj-ledger-sponsor" />
          )}
          </div>

          {/* Match-End 1-Click Rematch & Double Stakes (加底 ×2) Bar OR Next Hand Footer */}
          <div className="mj-ledger-footer">
            {multiHumanRematch && rematch && onVoteRematch ? (
              <div className="mj-rematch-bar">
                <button
                  type="button"
                  className={`mj-btn ${viewerVotedRematch ? 'mj-btn--secondary' : 'mj-btn--primary'} mj-btn--lg`}
                  disabled={loadingNext}
                  onClick={() => onVoteRematch(!viewerVotedRematch, doubleStakesOpt)}
                >
                  <RefreshCw size={15} className={loadingNext ? 'mj-spin' : ''} />
                  <span>
                    {viewerVotedRematch
                      ? `Ready (${rematch.readyGuestIds.length}/${rematch.humanCount}) — Waiting`
                      : `Run It Back (${rematch.readyGuestIds.length}/${rematch.humanCount})`}
                  </span>
                </button>
                <label className="mj-rematch-double">
                  <input
                    type="checkbox"
                    checked={doubleStakesOpt}
                    onChange={(e) => {
                      const next = e.target.checked;
                      setDoubleStakesOpt(next);
                      if (viewerVotedRematch) onVoteRematch(true, next);
                    }}
                  />
                  <span>加底 ×2 Double Stakes</span>
                </label>
              </div>
            ) : room.viewerSeat !== null ? (
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--lg"
                onClick={onNextHand}
                disabled={loadingNext}
              >
                <RefreshCw size={15} className={loadingNext ? 'mj-spin' : ''} />
                <span>
                  {loadingNext
                    ? 'Dealing…'
                    : room.matchComplete
                      ? 'Deal Fresh Match'
                      : 'Deal Next Hand'}
                </span>
              </button>
            ) : (
              <span className="mj-ledger-wait-copy">
                {room.mode === 'cage'
                  ? 'AI Cage Match dealing next hand automatically…'
                  : 'Waiting for seated players to deal the next hand…'}
              </span>
            )}

            <div className="mj-ledger-footer__right">
              {seed && onReplaySeed && (
                <button
                  type="button"
                  className="mj-btn mj-btn--ghost mj-btn--sm"
                  onClick={() => onReplaySeed(seed, room.rulesetId)}
                  title="Replay this exact wall solo"
                >
                  <RotateCcw size={14} />
                  <span>Replay Wall</span>
                </button>
              )}
              {chaosMode && iDealtIn && onFlipTable && (
                <button
                  type="button"
                  className="mj-btn mj-btn--danger mj-btn--sm"
                  onClick={() => {
                    setPeekingBoard(true);
                    onFlipTable();
                  }}
                >
                  <span>Flip Table</span>
                </button>
              )}
              <button type="button" className="mj-btn mj-btn--ghost mj-btn--sm" onClick={onExit}>
                <Home size={14} />
                <span>Leave Parlor</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {receiptOpen && (
        <React.Suspense fallback={null}>
          <ShameReceiptModal open room={room} onClose={() => setReceiptOpen(false)} onReplaySeed={onReplaySeed} />
        </React.Suspense>
      )}
    </>
  );
}
