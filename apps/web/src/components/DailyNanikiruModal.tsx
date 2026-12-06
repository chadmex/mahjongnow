import React, { useEffect, useMemo, useState } from 'react';
import { Check, Clock, Copy, Flame, RefreshCw, Sparkles, X } from 'lucide-react';
import {
  NANIKIRU_PUZZLES,
  WIND_LABELS,
  buildNanikiruShareText,
  formatTileName,
  getDailyNanikiruPuzzle,
  getNextDoraKind,
  getRulesetMeta,
} from '@mahjongnow/engine';
import type { TileKind } from '@mahjongnow/engine';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';

interface DailyNanikiruModalProps {
  open: boolean;
  onClose: () => void;
}

export function DailyNanikiruModal({ open, onClose }: DailyNanikiruModalProps) {
  const daily = useMemo(() => getDailyNanikiruPuzzle(), []);
  const [practiceOffset, setPracticeOffset] = useState(0);
  const [pickedIndex, setPickedIndex] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [copied, setCopied] = useState(false);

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
      setSecondsLeft((prev) => {
        if (prev <= 1) return 0;
        return prev - 1;
      });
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
    soundEngine.playSelect();
  };

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Daily What Would You Discard Puzzle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-nanikiru-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <Sparkles size={18} />
            <div>
              <h2>
                {practiceOffset === 0
                  ? `Daily 何切る #${daily.dayNumber}`
                  : `Bonus 何切る #${activePuzzle.id}`}
              </h2>
              <p>
                {activePuzzle.title} · {rulesetMeta.shortName} · Turn {activePuzzle.turn}
              </p>
            </div>
          </div>
          <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close puzzle">
            <X size={18} />
          </button>
        </div>

        <div className="mj-nanikiru-meta">
          <span className="mj-hud-pill">
            Round <strong>{WIND_LABELS[activePuzzle.roundWind].zh}</strong>
          </span>
          <span className="mj-hud-pill">
            Seat <strong>{WIND_LABELS[activePuzzle.seatWind].zh}</strong>
          </span>
          {activePuzzle.doraIndicator && (
            <span className="mj-hud-pill mj-hud-pill--dora">
              Dora Ind <strong>{formatTileName(activePuzzle.doraIndicator)}</strong> →{' '}
              <strong>{formatTileName(getNextDoraKind(activePuzzle.doraIndicator))}</strong>
            </span>
          )}
          <span className={`mj-hud-pill ${secondsLeft <= 10 && !answered ? 'is-urgent' : ''}`}>
            <Clock size={12} />
            <strong>{answered ? `${Math.max(1, elapsedSec)}s` : `${secondsLeft}s`}</strong>
          </span>
        </div>

        <p className="mj-nanikiru-prompt">
          Tap the <strong>1 tile you would discard</strong> from this 14-tile hand:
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
              <strong>
                {isOptimal
                  ? '🟩 OPTIMAL CUT! Grandmaster Vision 🏆'
                  : isRunnerUp
                    ? '🟨 PLAYABLE! Close Runner-Up ✨'
                    : '🟥 CHONBO! Auntie Mei is reaching for her slipper 🩴'}
              </strong>
              <span>
                Best cut: <strong>{formatTileName(activePuzzle.bestDiscard)}</strong>
              </span>
            </div>
            <p>{activePuzzle.explanation}</p>
            <div className="mj-nanikiru-waits">
              <span>Waits after best cut:</span>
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
              <span>{copied ? 'Copied Score Grid!' : 'Share Score Grid'}</span>
            </button>
          )}
          <button type="button" className="mj-btn mj-btn--secondary" onClick={handleNextPractice}>
            <RefreshCw size={15} />
            <span>Next Puzzle</span>
          </button>
          <button type="button" className="mj-btn mj-btn--ghost" onClick={onClose}>
            <Flame size={15} />
            <span>Back to Table</span>
          </button>
        </div>
      </div>
    </div>
  );
}
