import React, { useEffect, useMemo, useState } from 'react';
import { Trophy, RefreshCw, Home, Scale, Eye, Award, Receipt, RotateCcw } from 'lucide-react';
import { SEAT_WINDS, WIND_LABELS, getNextDoraKind, formatTileShort } from '@mahjongnow/engine';
import type { ClientRoomState, RulesetId, SeatIndex } from '@mahjongnow/engine';
import { computeHandSuperlatives, computeSeatStandings, formatRankOrdinal } from '../lib/arcadeRank';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';
import { ShameReceiptModal } from './ShameReceiptModal';

interface RoundResultModalProps {
  room: ClientRoomState;
  chaosMode?: boolean;
  onFlipTable?: () => void;
  onReplaySeed?: (seed: string, rulesetId: RulesetId) => void;
  onNextHand: () => void;
  onExit: () => void;
  loadingNext: boolean;
}

export function RoundResultModal({
  room,
  chaosMode = false,
  onFlipTable,
  onReplaySeed,
  onNextHand,
  onExit,
  loadingNext,
}: RoundResultModalProps) {
  const [peekingBoard, setPeekingBoard] = useState(false);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [revealedFanCount, setRevealedFanCount] = useState<number>(99);
  const [animatedBasePts, setAnimatedBasePts] = useState<number>(0);

  // CRITICAL (Rules of Hooks): Keep ALL hooks unconditionally before any early return!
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

  const chaosAwards = useMemo(() => {
    const entries = room.chaosStats ?? [];
    const awards: { icon: string; title: string; winner: string; detail: string; tone?: string }[] = [];

    for (const sup of handSuperlatives) {
      awards.push({
        icon: sup.emoji,
        title: sup.title,
        winner: sup.winnerName,
        detail: sup.detail,
        tone: sup.tone,
      });
    }

    if (entries.length > 0) {
      const mostHit = [...entries].sort((a, b) => b.hitsTaken - a.hitsTaken)[0];
      if (mostHit && mostHit.hitsTaken >= 2) {
        awards.push({
          icon: '🥊',
          title: 'Punching Bag',
          winner: mostHit.name,
          detail: `${mostHit.hitsTaken} hits taken`,
          tone: 'crimson',
        });
      }
      const mostSniper = [...entries].sort((a, b) => b.hitsDealt - a.hitsDealt)[0];
      if (mostSniper && mostSniper.hitsDealt >= 2) {
        awards.push({
          icon: '🩴',
          title: 'Chancla Sniper',
          winner: mostSniper.name,
          detail: `${mostSniper.hitsDealt} hits landed`,
          tone: 'chaos',
        });
      }
      const bestParry = [...entries].sort((a, b) => b.parries - a.parries)[0];
      if (bestParry && bestParry.parries >= 1) {
        awards.push({
          icon: '⚡',
          title: 'Parry God',
          winner: bestParry.name,
          detail: `${bestParry.parries} swats`,
          tone: 'gold',
        });
      }
      const mostTilted = [...entries].sort((a, b) => b.tableFlips - a.tableFlips)[0];
      if (mostTilted && mostTilted.tableFlips >= 1) {
        awards.push({
          icon: '🤸',
          title: 'Most Tilted',
          winner: mostTilted.name,
          detail: `${mostTilted.tableFlips} table flip${mostTilted.tableFlips > 1 ? 's' : ''}`,
          tone: 'crimson',
        });
      }
    }
    return awards.slice(0, 4);
  }, [room.chaosStats, handSuperlatives]);

  const rankedSeats = useMemo(
    () => standings.ordered.map((s) => s.seat),
    [standings],
  );

  // Balatro staggered Fan/Yaku pop-in + animated score count-up (capped <= 650ms, tap-to-skip, reduced-motion safe!)
  useEffect(() => {
    if (!result || result.type !== 'win') {
      setRevealedFanCount(99);
      setAnimatedBasePts(0);
      return;
    }
    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const totalFans = result.fans.length;
    const targetPts = result.basePoints;
    if (reducedMotion || totalFans === 0) {
      setRevealedFanCount(totalFans);
      setAnimatedBasePts(targetPts);
      return;
    }

    setRevealedFanCount(0);
    setAnimatedBasePts(0);
    const stepMs = Math.min(105, Math.max(55, Math.floor(540 / Math.max(1, totalFans))));
    const timers: number[] = [];
    for (let i = 0; i < totalFans; i += 1) {
      timers.push(
        window.setTimeout(() => {
          setRevealedFanCount(i + 1);
          soundEngine.playScoreTick(i);
        }, 70 + i * stepMs),
      );
    }
    if (result.cappedFan >= 5) {
      timers.push(
        window.setTimeout(() => {
          soundEngine.playScoreJackpot(true);
        }, 120 + totalFans * stepMs),
      );
    }

    let rafId = 0;
    const startAt = performance.now();
    const durMs = 520;
    const stepPts = (now: number) => {
      const p = Math.min(1, (now - startAt) / durMs);
      const eased = 1 - (1 - p) * (1 - p);
      setAnimatedBasePts(Math.round(targetPts * eased));
      if (p < 1) {
        rafId = window.requestAnimationFrame(stepPts);
      }
    };
    rafId = window.requestAnimationFrame(stepPts);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      window.cancelAnimationFrame(rafId);
    };
  }, [handNumber, result]);

  // Fast Arcade Rematch: press Enter inside Result Modal to immediately deal the next hand!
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
  const fromSeat = isWin && result.fromSeat !== null ? room.seats[result.fromSeat] : null;
  const iDealtIn = isWin && result.fromSeat !== null && result.fromSeat === room.viewerSeat;

  // Floating minimal pill when player taps "Peek Board" to inspect the final 3D table & discards
  if (peekingBoard) {
    return (
      <div className="mj-peek-float">
        <button
          type="button"
          className="mj-btn mj-btn--primary"
          onClick={() => setPeekingBoard(false)}
        >
          <Trophy size={15} />
          <span>Show Round Result</span>
        </button>
      </div>
    );
  }

  return (
    <>
      <div className="mj-modal-backdrop" role="dialog" aria-modal="true" aria-label="Hand Result">
        <div className="mj-modal mj-result-modal">
          <div className="mj-result-top-bar">
            {seed ? (
              <span className="mj-seed-chip" title="Deterministic Wall Seed">
                Wall #{seed}
              </span>
            ) : (
              <span />
            )}
            <div className="mj-result-top-actions">
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                onClick={() => setReceiptOpen(true)}
                title="Generate a 9:16 TikTok/Instagram Shame Receipt card"
              >
                <Receipt size={14} />
                <span>9:16 Receipt</span>
              </button>
              <button
                type="button"
                className="mj-btn mj-btn--ghost mj-btn--sm"
                onClick={() => setPeekingBoard(true)}
                title="Hide popup temporarily to inspect the final table & discards"
              >
                <Eye size={14} />
                <span>Peek Board</span>
              </button>
            </div>
          </div>

          <div className="mj-result-header">
          <div className={`mj-result-badge ${room.matchComplete ? 'is-win' : isWin ? 'is-win' : 'is-draw'}`}>
            {room.matchComplete ? <Award size={18} /> : isWin ? <Trophy size={18} /> : <Scale size={18} />}
            <span>
              {room.matchComplete
                ? `${room.rulesetShortName} · Match Complete!`
                : isWin
                  ? result.tierLabel
                    ? `${room.rulesetShortName} · ${result.tierLabel}`
                    : `${room.rulesetShortName} · Winning Hand`
                  : `${room.rulesetShortName} · Exhaustive Draw`}
            </span>
          </div>
          <h2>
            {isWin && winnerSeat
              ? `${winnerSeat.name} Wins!`
              : 'Wall Exhausted — Draw'}
          </h2>
          <p className="mj-result-summary">
            {result.summary}
            {isWin && fromSeat && (
              <>
                {' '}
                <span className="mj-muted-inline">
                  ({result.winMethod === 'robbing_kong' ? 'Robbed Kong from' : 'Discarded by'}{' '}
                  {fromSeat.name})
                </span>
              </>
            )}
          </p>
        </div>

        {room.matchComplete && (
          <div className="mj-result-section mj-match-podium">
            <div className="mj-section-label">
              <span>🏆 Final Match Standings ({room.roundTargetHands ?? room.hand?.handNumber} Hands)</span>
            </div>
            <div className="mj-podium-list">
              {rankedSeats.map((s, rank) => (
                <div key={s} className={`mj-podium-row ${rank === 0 ? 'is-first' : ''}`}>
                  <span className="mj-podium-rank">
                    {rank === 0 ? '🥇' : rank === 1 ? '🥈' : rank === 2 ? '🥉' : '#4'}
                  </span>
                  <strong>
                    {room.seats[s].name}
                    {s === room.viewerSeat ? ' (You)' : ''}
                  </strong>
                  <span className="mj-podium-pts">{room.seats[s].score} pts</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {isWin && (
          <>
            {/* Winning hand melds + pair / special hand */}
            <div className="mj-result-section">
              <div className="mj-section-label">
                <span>Winning Hand</span>
              </div>
              <div className="mj-winning-groups">
                {result.melds.map((group, gi) => (
                  <div key={gi} className={`mj-winning-group ${group.type === 'pair' ? 'is-pair' : ''}`}>
                    <div className="mj-winning-group__tiles">
                      {group.kinds.map((kind, ti) => (
                        <MahjongTile key={ti} kind={kind} size="sm" />
                      ))}
                    </div>
                    <span className="mj-winning-group__tag">
                      {group.type === 'pair'
                        ? 'Pair'
                        : group.type === 'special'
                          ? 'Special Hand'
                          : group.exposed
                            ? `Exposed ${group.type}`
                            : group.type}
                    </span>
                  </div>
                ))}
                <div className="mj-winning-tile-callout">
                  <MahjongTile kind={result.winningTile.kind} size="sm" highlighted />
                  <span className="mj-winning-group__tag">Win Tile</span>
                </div>
              </div>
            </div>

            {/* Riichi Dora & Ura-Dora Strip */}
            {result.doraIndicators && result.doraIndicators.length > 0 && (
              <div className="mj-result-section">
                <div className="mj-section-label-row">
                  <span>Dora Indicators</span>
                  {result.riichiPotWon && (
                    <strong className="mj-fan-total">+{result.riichiPotWon} Riichi Pot</strong>
                  )}
                </div>
                <div className="mj-dora-result-row">
                  <div className="mj-dora-group">
                    <span className="mj-dora-group__lbl">Dora:</span>
                    {result.doraIndicators.map((ind, i) => (
                      <span key={i} className="mj-dora-pair">
                        <MahjongTile kind={ind} size="xs" showIndex={false} />
                        <span>→ {formatTileShort(getNextDoraKind(ind))}</span>
                      </span>
                    ))}
                  </div>
                  {result.uraDoraIndicators && result.uraDoraIndicators.length > 0 && (
                    <div className="mj-dora-group is-ura-flip">
                      <span className="mj-dora-group__lbl">✨ Ura-Dora Flip:</span>
                      {result.uraDoraIndicators.map((ind, i) => (
                        <span key={i} className="mj-dora-pair">
                          <MahjongTile kind={ind} size="xs" showIndex={false} highlighted />
                          <span>→ {formatTileShort(getNextDoraKind(ind))}</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Fan / Yaku / Points breakdown (Balatro Cascade — tap anywhere to finish instantly!) */}
            <div
              className="mj-result-section"
              onClick={() => {
                setRevealedFanCount(result.fans.length);
                setAnimatedBasePts(result.basePoints);
              }}
            >
              <div className="mj-section-label-row">
                <span>Scoring Breakdown ({room.rulesetName})</span>
                <strong className={`mj-fan-total ${result.cappedFan >= 5 ? 'is-balatro-fire' : ''}`}>
                  {result.cappedFan >= 5 ? '🔥 ' : ''}
                  {result.cappedFan} {result.unitLabel} · {animatedBasePts || result.basePoints} Pts
                </strong>
              </div>
              <ul className="mj-fan-list">
                {result.fans.map((f, idx) => {
                  const shown = idx < revealedFanCount;
                  return (
                    <li
                      key={f.code}
                      className={`mj-fan-item ${shown ? 'is-pop' : 'is-pending'}`}
                    >
                      <div>
                        <span className="mj-fan-name">
                          {f.name} <span className="mj-fan-zh">{f.chinese}</span>
                        </span>
                        <span className="mj-fan-desc">{f.description}</span>
                      </div>
                      <span className="mj-fan-pts">
                        +{f.fan} {result.unitLabel}
                      </span>
                    </li>
                  );
                })}
              </ul>
              {room.tableJoker &&
                room.tableJoker.awardedToSeat !== null &&
                room.tableJoker.awardedToSeat !== undefined && (
                <div className="mj-joker-payout-pill">
                  <span>
                    🃏 <strong>Table Joker Triggered!</strong> {room.tableJoker.emoji}{' '}
                    {room.tableJoker.title} — {room.seats[room.tableJoker.awardedToSeat].name}
                  </span>
                  <strong>+{room.tableJoker.bonusPoints} bonus pts</strong>
                </div>
              )}
            </div>
          </>
        )}

        {/* Riichi Exhaustive Draw Tenpai Reveal (shows concealed tiles of every Tenpai seat!) */}
        {!isWin && result.tenpaiSeats && (
          <div className="mj-result-section">
            <div className="mj-section-label">
              <span>
                Tenpai Reveal ({result.tenpaiSeats.length}/4):{' '}
                {result.tenpaiSeats.length > 0
                  ? result.tenpaiSeats.map((s) => room.seats[s].name).join(', ')
                  : 'None (Noten for all)'}
              </span>
            </div>
            {result.tenpaiHands && result.tenpaiSeats.length > 0 && (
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
            )}
          </div>
        )}

        {/* VR Chaos Party Superlative Awards */}
        {chaosAwards.length > 0 && (
          <div className="mj-result-section">
            <div className="mj-section-label">
              <span>🎭 Table Chaos Awards</span>
            </div>
            <div className="mj-chaos-awards-grid">
              {chaosAwards.map((aw) => (
                <div key={aw.title} className="mj-chaos-award-card">
                  <span className="mj-chaos-award-icon">{aw.icon}</span>
                  <div>
                    <strong>{aw.title}</strong>
                    <span>
                      {aw.winner} · {aw.detail}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Fall Guys / Mario Kart Live Standings Victory Podium + Score Changes */}
        <div className="mj-result-section">
          <div className="mj-section-label-row">
            <span>
              🏆 Parlor Standings
              {standings.crownTransferred && standings.strictLeaderSeat !== null && (
                <em className="mj-crown-banner is-stolen">
                  👑 CROWN STOLEN BY {(room.seats[standings.strictLeaderSeat].name.split(' ')[0] ?? '').toUpperCase()}!
                </em>
              )}
              {!standings.crownTransferred && standings.crownDefended && standings.strictLeaderSeat !== null && (
                <em className="mj-crown-banner is-defended">
                  👑 CROWN DEFENDED
                </em>
              )}
            </span>
            <span className="mj-freeplay-note">
              {room.rulesetId === 'orama-18'
                ? 'ORAMA non-negative sport points'
                : 'Free-play standings'}
            </span>
          </div>
          {(() => {
            const scores = standings.ordered.map((st) => st.score);
            const minS = Math.min(...scores);
            const maxS = Math.max(...scores);
            const span = Math.max(100, maxS - minS);
            // Olympic desktop visual order: 2nd | 1st | 3rd | 4th (CSS orders mobile back to 1st..4th!)
            const visualOrder = [
              standings.ordered[1],
              standings.ordered[0],
              standings.ordered[2],
              standings.ordered[3],
            ].filter((x): x is (typeof standings.ordered)[number] => Boolean(x));
            return (
              <div className="mj-party-podium">
                {visualOrder.map((st) => {
                  const p = room.seats[st.seat];
                  const delta = result.scoreDeltas[st.seat];
                  const wind = WIND_LABELS[SEAT_WINDS[st.seat]];
                  const pct = Math.round(32 + ((st.score - minS) / span) * 68);
                  const isHandWinner = isWin && result.winner === st.seat;
                  return (
                    <div
                      key={st.seat}
                      className={`mj-podium-slot is-rank-${st.rank} ${isHandWinner ? 'is-winner' : ''} ${st.seat === room.viewerSeat ? 'is-viewer' : ''}`}
                      style={{ '--podium-pct': `${pct}%` } as React.CSSProperties}
                    >
                      <div className="mj-podium-slot__head">
                        <span className={`mj-podium-medal is-rank-${st.rank}`}>
                          {st.isLeader ? '👑 ' : ''}
                          {formatRankOrdinal(st.rank)}
                        </span>
                        {st.rankDelta !== 0 && (
                          <span className={`mj-rank-shift ${st.rankDelta > 0 ? 'is-up' : 'is-down'}`}>
                            {st.rankDelta > 0 ? `▲${st.rankDelta}` : `▼${Math.abs(st.rankDelta)}`}
                          </span>
                        )}
                      </div>
                      <div className="mj-podium-slot__identity">
                        <span className="mj-wind-chip">{wind.zh}</span>
                        <strong className="mj-podium-slot__name">
                          {p.name}
                          {st.seat === room.viewerSeat ? ' (You)' : ''}
                        </strong>
                      </div>
                      <div className="mj-podium-slot__bar-wrap" aria-hidden="true">
                        <div className="mj-podium-slot__bar" />
                      </div>
                      <div className="mj-podium-slot__nums">
                        <span className="mj-score-total">{p.score}</span>
                        <span
                          className={`mj-score-delta ${
                            delta > 0 ? 'is-pos' : delta < 0 ? 'is-neg' : 'is-zero'
                          }`}
                        >
                          {delta > 0 ? `+${delta}` : delta}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>

        <div className="mj-result-actions">
          {room.viewerSeat !== null ? (
            <button
              type="button"
              className="mj-btn mj-btn--primary mj-btn--lg"
              onClick={onNextHand}
              disabled={loadingNext}
            >
              <RefreshCw size={16} className={loadingNext ? 'mj-spin' : ''} />
              <span>
                {loadingNext
                  ? 'Dealing…'
                  : room.matchComplete
                    ? 'Start New Match'
                    : 'Deal Next Hand'}
              </span>
            </button>
          ) : (
            <span className="mj-muted-inline">
              {room.mode === 'cage'
                ? 'AI Cage Match dealing next hand automatically…'
                : 'Waiting for players to deal the next hand…'}
            </span>
          )}
          <button
            type="button"
            className="mj-btn mj-btn--secondary"
            onClick={() => setReceiptOpen(true)}
          >
            <Receipt size={15} />
            <span>Share Receipt</span>
          </button>
          {seed && onReplaySeed && (
            <button
              type="button"
              className="mj-btn mj-btn--ghost"
              onClick={() => onReplaySeed(seed, room.rulesetId)}
              title="Launch a solo table with this exact same shuffled wall!"
            >
              <RotateCcw size={15} />
              <span>Replay Wall</span>
            </button>
          )}
          {chaosMode && iDealtIn && onFlipTable && (
            <button
              type="button"
              className="mj-btn mj-btn--danger"
              onClick={() => {
                setPeekingBoard(true);
                onFlipTable();
              }}
            >
              <span>🤸 FLIP TABLE!!</span>
            </button>
          )}
          <button type="button" className="mj-btn mj-btn--ghost" onClick={onExit}>
            <Home size={16} />
            <span>Back to Home</span>
          </button>
        </div>
      </div>
    </div>

    <ShameReceiptModal
      open={receiptOpen}
      room={room}
      onClose={() => setReceiptOpen(false)}
      onReplaySeed={onReplaySeed}
    />
    </>
  );
}
