import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ARCADE_ITEMS, rollRubberBandItem } from '../lib/arcadeRank';
import type { ArcadeItemDef, RankOrdinal } from '../lib/arcadeRank';
import { soundEngine } from '../lib/sound';

interface ArcadeItemBoxProps {
  /** Number of charge pips accumulated (0..maxCharges) */
  chargeCount: number;
  maxCharges?: number;
  viewerRank: RankOrdinal;
  /** True when viewer is standing/playing and allowed to spin/fire */
  enabled: boolean;
  /** Fires the rolled Mario Kart item into the parlor */
  onUseItem: (item: ArcadeItemDef) => void;
  /** Resets charge count after an item is fired */
  onConsumeCharge: () => void;
}

type BoxPhase = 'charging' | 'ready' | 'spinning' | 'armed';

const REEL_EMOJIS = ARCADE_ITEMS.map((i) => i.emoji);

export function ArcadeItemBox({
  chargeCount,
  maxCharges = 3,
  viewerRank,
  enabled,
  onUseItem,
  onConsumeCharge,
}: ArcadeItemBoxProps) {
  const [phase, setPhase] = useState<BoxPhase>('charging');
  const [reelIdx, setReelIdx] = useState(0);
  const [armedItem, setArmedItem] = useState<ArcadeItemDef | null>(null);
  const spinTimerRef = useRef<number | null>(null);
  const phaseRef = useRef<BoxPhase>(phase);
  phaseRef.current = phase;
  const armedRef = useRef<ArcadeItemDef | null>(armedItem);
  armedRef.current = armedItem;

  const isCharged = chargeCount >= maxCharges;

  useEffect(() => {
    if (phase === 'charging' && isCharged) {
      setPhase('ready');
    } else if (phase === 'ready' && !isCharged) {
      setPhase('charging');
    }
  }, [phase, isCharged]);

  useEffect(() => {
    return () => {
      if (spinTimerRef.current) window.clearTimeout(spinTimerRef.current);
    };
  }, []);

  const handleActivate = useCallback(() => {
    if (!enabled) return;

    if (phaseRef.current === 'armed' && armedRef.current) {
      const item = armedRef.current;
      setArmedItem(null);
      setPhase('charging');
      onConsumeCharge();
      onUseItem(item);
      return;
    }

    if (phaseRef.current !== 'ready') return;

    // Spin decelerating Mario Kart item roulette!
    const winner = rollRubberBandItem(viewerRank);
    setPhase('spinning');
    const delays = [55, 65, 75, 90, 110, 135, 165, 200];
    let step = 0;

    const tick = () => {
      if (step >= delays.length) {
        setArmedItem(winner);
        setPhase('armed');
        soundEngine.playItemRouletteLand(winner.rarity);
        return;
      }
      setReelIdx((prev) => (prev + 1) % REEL_EMOJIS.length);
      soundEngine.playItemRouletteTick(step);
      const wait = delays[step]!;
      step += 1;
      spinTimerRef.current = window.setTimeout(tick, wait);
    };

    tick();
  }, [enabled, viewerRank, onUseItem, onConsumeCharge]);

  // Press 'I' hotkey to spin / fire your Mario Kart Item Box!
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
      if (document.querySelector('[role="dialog"]:not([aria-hidden="true"]):not(.is-hidden-keep-audio)')) {
        return;
      }
      if (e.key.toLowerCase() === 'i') {
        if (phaseRef.current === 'ready' || phaseRef.current === 'armed') {
          e.preventDefault();
          handleActivate();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [enabled, handleActivate]);

  if (!enabled) return null;

  const progress = Math.min(1, chargeCount / maxCharges);
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  const label =
    phase === 'armed' && armedItem
      ? `${armedItem.name} — Tap or press I!`
      : phase === 'spinning'
        ? 'Rolling Mario Kart Item Box…'
        : phase === 'ready'
          ? 'Mystery ? Item Box Ready! Tap or press I to spin!'
          : `Item Box charging (${Math.min(chargeCount, maxCharges)}/${maxCharges} turns${viewerRank >= 3 ? ' · Comeback 2×' : ''})`;

  return (
    <button
      type="button"
      className={`mj-arcade-item-box is-${phase} ${armedItem ? `is-rarity-${armedItem.rarity}` : ''}`}
      onClick={handleActivate}
      disabled={phase === 'charging' || phase === 'spinning'}
      title={label}
      aria-label={label}
    >
      <svg className="mj-arcade-item-box__ring" viewBox="0 0 56 56" aria-hidden="true">
        <circle className="mj-arcade-item-box__track" cx="28" cy="28" r={radius} />
        <circle
          className="mj-arcade-item-box__fill"
          cx="28"
          cy="28"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={phase === 'ready' || phase === 'armed' ? 0 : dashOffset}
        />
      </svg>

      <span className="mj-arcade-item-box__icon" aria-hidden="true">
        {phase === 'armed' && armedItem
          ? armedItem.emoji
          : phase === 'spinning'
            ? REEL_EMOJIS[reelIdx]
            : '?'}
      </span>

      <span className="mj-arcade-item-box__tag">
        {phase === 'armed' && armedItem
          ? 'FIRE'
          : phase === 'spinning'
            ? 'SPIN'
            : phase === 'ready'
              ? 'ITEM · I'
              : `${Math.min(chargeCount, maxCharges)}/${maxCharges}`}
      </span>
    </button>
  );
}
