import React from 'react';
import { Trophy, RefreshCw, Home, Scale } from 'lucide-react';
import { SEAT_WINDS, WIND_LABELS } from '@mahjongnow/engine';
import type { ClientRoomState, SeatIndex } from '@mahjongnow/engine';
import { MahjongTile } from './MahjongTile';

interface RoundResultModalProps {
  room: ClientRoomState;
  onNextHand: () => void;
  onExit: () => void;
  loadingNext: boolean;
}

export function RoundResultModal({
  room,
  onNextHand,
  onExit,
  loadingNext,
}: RoundResultModalProps) {
  const result = room.hand?.result;
  if (!result) return null;

  const isWin = result.type === 'win';
  const winnerSeat = isWin ? room.seats[result.winner] : null;
  const fromSeat = isWin && result.fromSeat !== null ? room.seats[result.fromSeat] : null;

  return (
    <div className="mj-modal-backdrop" role="dialog" aria-modal="true" aria-label="Hand Result">
      <div className="mj-modal mj-result-modal">
        <div className="mj-result-header">
          <div className={`mj-result-badge ${isWin ? 'is-win' : 'is-draw'}`}>
            {isWin ? <Trophy size={18} /> : <Scale size={18} />}
            <span>{isWin ? 'Winning Hand' : 'Exhaustive Draw'}</span>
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

        {isWin && (
          <>
            {/* Winning hand melds + pair */}
            <div className="mj-result-section">
              <div className="mj-section-label">
                <span>Winning Hand (4 Melds + 1 Pair)</span>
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

            {/* Fan breakdown */}
            <div className="mj-result-section">
              <div className="mj-section-label-row">
                <span>Why It Qualifies (Hong Kong 136-Tile · 0 Min Fan)</span>
                <strong className="mj-fan-total">
                  {result.cappedFan} Fan · {result.basePoints} Base Pts
                </strong>
              </div>
              <ul className="mj-fan-list">
                {result.fans.map((f) => (
                  <li key={f.code} className="mj-fan-item">
                    <div>
                      <span className="mj-fan-name">
                        {f.name} <span className="mj-fan-zh">{f.chinese}</span>
                      </span>
                      <span className="mj-fan-desc">{f.description}</span>
                    </div>
                    <span className="mj-fan-pts">+{f.fan} Fan</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        )}

        {/* Score changes */}
        <div className="mj-result-section">
          <div className="mj-section-label-row">
            <span>Free-Play Score Changes</span>
            <span className="mj-freeplay-note">Valueless practice points</span>
          </div>
          <div className="mj-score-grid">
            {([0, 1, 2, 3] as SeatIndex[]).map((s) => {
              const p = room.seats[s];
              const delta = result.scoreDeltas[s];
              const wind = WIND_LABELS[SEAT_WINDS[s]];
              return (
                <div
                  key={s}
                  className={`mj-score-card ${isWin && result.winner === s ? 'is-winner' : ''}`}
                >
                  <div className="mj-score-card__top">
                    <span className="mj-wind-chip">{wind.zh}</span>
                    <span className="mj-score-card__name">
                      {p.name}
                      {p.seat === room.viewerSeat && ' (You)'}
                    </span>
                  </div>
                  <div className="mj-score-card__nums">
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
              <span>{loadingNext ? 'Dealing Next Hand…' : 'Deal Next Hand'}</span>
            </button>
          ) : (
            <span className="mj-muted-inline">Waiting for players to deal the next hand…</span>
          )}
          <button type="button" className="mj-btn mj-btn--ghost" onClick={onExit}>
            <Home size={16} />
            <span>Back to Home</span>
          </button>
        </div>
      </div>
    </div>
  );
}
