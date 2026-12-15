import React, { useEffect, useMemo, useRef, useState } from 'react';
import { soundEngine } from '../lib/sound';
import { useLocale } from '../lib/i18n';

export interface ShotClockProps {
  /** Authoritative epoch ms when the current turn or claim expires */
  deadlineAt: number | null;
  /** Full window length in ms (used to size the GPU drain bar) */
  durationMs: number;
  /** Server clock skew: serverNow - Date.now() */
  clockOffsetMs?: number;
  /** True when the viewer is the active seat (enables urgent ticks + ORAMA extension button) */
  isMyTurn: boolean;
  /** PB ORAMA 108 remaining +15s extensions for this player in this hand (0..2) */
  extensionsLeft?: number;
  onExtendTurn?: () => void;
  /** Compact mode for claim bar */
  compact?: boolean;
}

/**
 * Zero-60fps-React-Rerender Turn & Claim Shot Clock.
 * The brass-to-crimson bar animates purely on the GPU via CSS `transform: scaleX(...)`
 * keyed to `deadlineAt`, while React updates the integer seconds readout at most once per second.
 */
export const ShotClock = React.memo(function ShotClock({
  deadlineAt,
  durationMs,
  clockOffsetMs = 0,
  isMyTurn,
  extensionsLeft = 0,
  onExtendTurn,
  compact = false,
}: ShotClockProps) {
  const { pick } = useLocale();
  const [secondsLeft, setSecondsLeft] = useState<number>(() => {
    if (!deadlineAt) return 0;
    return Math.max(0, Math.ceil((deadlineAt - (Date.now() + clockOffsetMs)) / 1000));
  });
  const [wakeEpoch, setWakeEpoch] = useState(0);
  const lastTickedSecRef = useRef<number>(-1);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setWakeEpoch((n) => n + 1);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, []);

  useEffect(() => {
    if (!deadlineAt) {
      setSecondsLeft(0);
      lastTickedSecRef.current = -1;
      return;
    }

    const sync = () => {
      const remMs = Math.max(0, deadlineAt - (Date.now() + clockOffsetMs));
      const sec = Math.ceil(remMs / 1000);
      setSecondsLeft((prev) => (prev === sec ? prev : sec));
      if (isMyTurn && sec >= 1 && sec <= 5 && sec !== lastTickedSecRef.current) {
        lastTickedSecRef.current = sec;
        soundEngine.playCountdownTick(sec === 1);
      }
    };

    sync();
    const id = window.setInterval(sync, 250);
    return () => window.clearInterval(id);
  }, [deadlineAt, clockOffsetMs, isMyTurn, wakeEpoch]);

  // Freeze initial animation scale/duration per turn deadline (and tab resume) so
  // mutating animationDuration each second does not exhaust the bar halfway through.
  const barAnim = useMemo(() => {
    if (!deadlineAt || durationMs <= 0) return null;
    const initialRemainingMs = Math.max(0, deadlineAt - (Date.now() + clockOffsetMs));
    const startScale = Math.max(0.02, Math.min(1, initialRemainingMs / Math.max(1000, durationMs)));
    return { initialRemainingMs, startScale };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineAt, durationMs, clockOffsetMs, wakeEpoch]);

  if (!deadlineAt || durationMs <= 0 || !barAnim) {
    return null;
  }

  const isUrgent = secondsLeft <= 5;
  const isWarn = !isUrgent && secondsLeft * 1000 <= durationMs * 0.42;

  return (
    <div
      className={`mj-shot-clock ${isUrgent ? 'is-urgent' : isWarn ? 'is-warn' : ''} ${
        compact ? 'is-compact' : ''
      }`}
      aria-label={pick(`${secondsLeft} seconds remaining`, `${secondsLeft} detik tersisa`)}
    >
      <span className="mj-shot-clock__track" aria-hidden="true">
        <span
          key={`${deadlineAt}-${durationMs}-${wakeEpoch}`}
          className="mj-shot-clock__fill"
          style={
            {
              '--clock-start-scale': String(barAnim.startScale),
              animationDuration: `${Math.max(120, barAnim.initialRemainingMs)}ms`,
            } as React.CSSProperties
          }
        />
      </span>
      <span className="mj-shot-clock__sec">{secondsLeft}s</span>
      {isMyTurn && extensionsLeft > 0 && onExtendTurn && !compact && (
        <button
          type="button"
          className="mj-shot-clock__ext"
          onClick={() => {
            soundEngine.playSelect();
            onExtendTurn();
          }}
          title={pick(
            `Use official +15s ORAMA time extension (${extensionsLeft} left)`,
            `Gunakan ekstensi waktu +15d ORAMA (sisa ${extensionsLeft})`,
          )}
        >
          +15s ({extensionsLeft})
        </button>
      )}
    </div>
  );
});
