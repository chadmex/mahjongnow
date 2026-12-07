import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Copy, RefreshCw, X } from 'lucide-react';
import {
  NANIKIRU_PUZZLES,
  WIND_LABELS,
  buildNanikiruShareText,
  formatTileName,
  getDailyNanikiruPuzzle,
  getNextDoraKind,
  getRulesetMeta,
} from '@mahjongnow/engine';
import type { TileKind, WalletSummary } from '@mahjongnow/engine';
import { claimDailyPuzzleReward } from '../lib/api';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';
import { ChipStackGlyph, HankoStamp } from './icons/ParlorGlyphs';

interface DailyNanikiruModalProps {
  open: boolean;
  wallet?: WalletSummary | null;
  onWalletUpdated?: (next: WalletSummary) => void;
  onClose: () => void;
}

export function DailyNanikiruModal({
  open,
  wallet,
  onWalletUpdated,
  onClose,
}: DailyNanikiruModalProps) {
  const daily = useMemo(() => getDailyNanikiruPuzzle(), []);
  const [practiceOffset, setPracticeOffset] = useState(0);
  const [pickedIndex, setPickedIndex] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copied, setCopied] = useState(false);
  const [rewardBanner, setRewardBanner] = useState<string | null>(null);

  const activePuzzle = useMemo(() => {
    if (practiceOffset === 0) return daily.puzzle;
    const baseIdx = NANIKIRU_PUZZLES.findIndex((p) => p.id === daily.puzzle.id);
    return NANIKIRU_PUZZLES[(baseIdx + practiceOffset) % NANIKIRU_PUZZLES.length]!;
  }, [daily.puzzle, practiceOffset]);

  const answered = pickedIndex !== null;
  const pickedKind: TileKind | null =
    pickedIndex !== null ? (activePuzzle.hand[pickedIndex] ?? null) : null;

  useEffect(() => {
    if (!open || answered || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev <= 1 ? 0 : prev - 1));
      setElapsedSec((prev) => Math.min(60, prev + 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, answered, secondsLeft, practiceOffset]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  if (!open) return null;

  const rulesetMeta = getRulesetMeta(activePuzzle.rulesetId);
  const isOptimal = pickedKind === activePuzzle.bestDiscard;
  const isRunnerUp = !isOptimal && pickedKind !== null && pickedKind === activePuzzle.runnerUp;

  const handlePick = (idx: number) => {
    if (answered) return;
    setPickedIndex(idx);
    const kind = activePuzzle.hand[idx]!;
    if (kind === activePuzzle.bestDiscard) {
      soundEngine.playWin();
    } else if (kind === activePuzzle.runnerUp) {
      soundEngine.playClaim();
    } else {
      soundEngine.playSlap();
    }

    // Credit daily Parlor Stipend (+200 chips optimal, +75 runner-up) on today's official puzzle
    if (practiceOffset === 0 && (kind === activePuzzle.bestDiscard || kind === activePuzzle.runnerUp)) {
      const grade = kind === activePuzzle.bestDiscard ? 'optimal' : 'runner_up';
      void claimDailyPuzzleReward(grade)
        .then((res) => {
          onWalletUpdated?.(res.wallet);
          if (res.alreadyClaimed) {
            setRewardBanner(`Today's tea stipend already credited · Streak ${res.streak}d`);
          } else {
            setRewardBanner(
              `Daily Stipend Credited: +${res.chips} Chips · ${res.streak}-Day Streak`,
            );
          }
        })
        .catch(() => {
          // ignore network hiccup
        });
    }
  };

  const handleCopyShare = async () => {
    if (!pickedKind) return;
    const text = buildNanikiruShareText(
      daily.dayNumber,
      activePuzzle,
      pickedKind,
      Math.max(1, elapsedSec),
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleNextPractice = () => {
    setPracticeOffset((n) => n + 1);
    setPickedIndex(null);
    setSecondsLeft(60);
    setElapsedSec(0);
    setCopied(false);
    setRewardBanner(null);
    soundEngine.playSelect();
  };

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Daily What Would You Discard Column"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-nanikiru-modal mj-paper-sheet">
        <div className="mj-paper-masthead">
          <div className="mj-paper-masthead__left">
            <HankoStamp char="何切" tone="vermilion" size={32} />
            <div>
              <span className="mj-paper-kicker">
                PARLOR COLUMN ·{' '}
                {practiceOffset === 0
                  ? `ISSUE #${daily.dayNumber}`
                  : `ARCHIVE #${activePuzzle.id}`}
              </span>
              <h2>{activePuzzle.title}</h2>
            </div>
          </div>
          <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close puzzle">
            <X size={18} />
          </button>
        </div>

        <div className="mj-nanikiru-meta mj-tabular">
          <span className="mj-paper-meta-cell">
            {rulesetMeta.shortName} · Turn {activePuzzle.turn}
          </span>
          <span className="mj-paper-meta-cell">
            Round <strong>{WIND_LABELS[activePuzzle.roundWind].zh}</strong> · Seat{' '}
            <strong>{WIND_LABELS[activePuzzle.seatWind].zh}</strong>
          </span>
          {activePuzzle.doraIndicator && (
            <span className="mj-paper-meta-cell">
              Dora <strong>{formatTileName(getNextDoraKind(activePuzzle.doraIndicator))}</strong>
            </span>
          )}
          <span className={`mj-paper-meta-cell ${secondsLeft <= 10 && !answered ? 'is-urgent' : ''}`}>
            <Clock size={12} />
            <strong>{answered ? `${Math.max(1, elapsedSec)}s` : `${secondsLeft}s`}</strong>
          </span>
          {practiceOffset === 0 && (
            <span className="mj-paper-meta-cell is-stipend">
              <ChipStackGlyph size={13} />
              <span>
                {wallet?.dailyPuzzleClaimedToday ? 'Stipend Collected' : '+200 Chips Stipend'}
              </span>
            </span>
          )}
        </div>

        <p className="mj-nanikiru-prompt">
          Select the single tile you would cut from this 14-tile hand:
        </p>

        <div className="mj-nanikiru-hand" role="group" aria-label="Puzzle 14-tile hand">
          {activePuzzle.hand.map((kind, idx) => {
            const isPicked = pickedIndex === idx;
            const isBest = answered && kind === activePuzzle.bestDiscard;
            return (
              <button
                key={`${kind}-${idx}`}
                type="button"
                disabled={answered}
                className={[
                  'mj-nanikiru-tile-btn',
                  isPicked ? 'is-picked' : '',
                  isBest ? 'is-best' : '',
                  answered && isPicked && !isBest ? 'is-wrong' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => handlePick(idx)}
                aria-label={`Discard ${formatTileName(kind)}`}
              >
                <MahjongTile kind={kind} size="md" selected={isPicked || isBest} interactive={!answered} />
              </button>
            );
          })}
        </div>

        {answered && pickedKind && (
          <div
            className={`mj-nanikiru-result ${
              isOptimal ? 'is-optimal' : isRunnerUp ? 'is-close' : 'is-chonbo'
            }`}
          >
            <div className="mj-nanikiru-result__head">
              <div className="mj-nanikiru-result__grade">
                <HankoStamp
                  char={isOptimal ? '妙手' : isRunnerUp ? '良' : '失著'}
                  tone={isOptimal ? 'jade' : isRunnerUp ? 'brass' : 'vermilion'}
                  size={28}
                />
                <strong>
                  {isOptimal
                    ? 'Optimal Cut — Parlor Master Line'
                    : isRunnerUp
                      ? 'Playable Alternative — Close Runner-Up'
                      : 'Suboptimal Cut — Missed Efficiency'}
                </strong>
              </div>
              <span>
                Recommended: <strong>{formatTileName(activePuzzle.bestDiscard)}</strong>
              </span>
            </div>
            {rewardBanner && <div className="mj-nanikiru-stipend-award">{rewardBanner}</div>}
            <p>{activePuzzle.explanation}</p>
            <div className="mj-nanikiru-waits">
              <span>Resulting waits:</span>
              {activePuzzle.waitsAfterBest.map((w) => (
                <MahjongTile key={w} kind={w} size="xs" />
              ))}
            </div>
          </div>
        )}

        <div className="mj-nanikiru-actions">
          {answered && (
            <button
              type="button"
              className="mj-btn mj-btn--primary"
              onClick={() => void handleCopyShare()}
            >
              {copied ? <Check size={15} /> : <Copy size={15} />}
              <span>{copied ? 'Copied Result' : 'Copy Result'}</span>
            </button>
          )}
          <button type="button" className="mj-btn mj-btn--secondary" onClick={handleNextPractice}>
            <RefreshCw size={15} />
            <span>Practice Archive</span>
          </button>
          <button type="button" className="mj-btn mj-btn--ghost" onClick={onClose}>
            <span>Return to Parlor</span>
          </button>
        </div>
      </div>
    </div>
  );
}
