import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatTileName } from '@mahjongnow/engine';
import type { TileInstance, TileKind } from '@mahjongnow/engine';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';

interface DragState {
  tileId: number;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  startTime: number;
  dx: number;
  dy: number;
  dragging: boolean;
  readyToDiscard: boolean;
}

export interface PlayerRackProps {
  tiles: TileInstance[];
  drawnTileId: number | null;
  selectedTileId: number | null;
  canDiscard: boolean;
  /** When declaring Riichi, only tiles in this set can be chosen */
  riichiAllowedTileIds?: Set<number> | null;
  /** When already locked in Riichi, only this tile (newly drawn) can be discarded */
  lockedTileId?: number | null;
  /** Guaranteed-safe (Genbutsu) tiles when an opponent is in Riichi */
  safeTileKinds?: Set<TileKind> | null;
  /** Recommended discard tile from the local AI Hand Coach */
  coachRecommendedTileId?: number | null;
  coachMode?: 'sensei' | 'devil' | null;
  /** Visible counts of each tile kind on table + own hand for instant X/4 dead-tile awareness */
  visibleTileCounts?: Map<TileKind, number>;
  /** Compact 16/17-tile spacing for Taiwanese 16-Tile mode */
  isSixteenTile?: boolean;
  onSelectTile: (tileId: number | null) => void;
  onHoverTile?: (tileId: number | null) => void;
  onDiscardTile: (tileId: number) => void;
}

const DRAG_ACTIVATION_PX = 14;
const FLICK_DISTANCE_PX = 50;
const FLICK_VELOCITY_PX_PER_MS = 0.38;
const FLICK_MIN_DIST_FOR_VELOCITY_PX = 22;

export function PlayerRack({
  tiles,
  drawnTileId,
  selectedTileId,
  canDiscard,
  riichiAllowedTileIds = null,
  lockedTileId = null,
  safeTileKinds = null,
  coachRecommendedTileId = null,
  coachMode = null,
  visibleTileCounts,
  isSixteenTile = false,
  onSelectTile,
  onHoverTile,
  onDiscardTile,
}: PlayerRackProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [launchingTileId, setLaunchingTileId] = useState<number | null>(null);
  const buttonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const suppressNextClickRef = useRef<number | null>(null);
  const suppressTimerRef = useRef<number | null>(null);
  const flickTimerRef = useRef<number | null>(null);
  const lastTapRef = useRef<{ tileId: number; at: number } | null>(null);

  const orderedTiles = useMemo(() => {
    if (drawnTileId === null) {
      return { main: tiles, drawn: null as TileInstance | null };
    }
    const drawn = tiles.find((t) => t.id === drawnTileId) ?? null;
    const main = drawn ? tiles.filter((t) => t.id !== drawnTileId) : tiles;
    return { main, drawn };
  }, [tiles, drawnTileId]);

  const flatIds = useMemo(
    () => [
      ...orderedTiles.main.map((t) => t.id),
      ...(orderedTiles.drawn ? [orderedTiles.drawn.id] : []),
    ],
    [orderedTiles],
  );

  useEffect(() => {
    if (launchingTileId !== null && !tiles.some((t) => t.id === launchingTileId)) {
      setLaunchingTileId(null);
    }
  }, [tiles, launchingTileId]);

  // Safety fallback: if server rejects a flick discard, never leave a tile permanently hidden!
  useEffect(() => {
    if (launchingTileId === null) return;
    const t = window.setTimeout(() => setLaunchingTileId(null), 480);
    return () => window.clearTimeout(t);
  }, [launchingTileId]);

  // Clear any in-flight drag immediately if turn ends or discard becomes illegal
  useEffect(() => {
    if (!canDiscard) setDrag(null);
  }, [canDiscard]);

  // Clear pending timers cleanly on unmount
  useEffect(() => {
    return () => {
      if (flickTimerRef.current !== null) window.clearTimeout(flickTimerRef.current);
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    };
  }, []);

  const isTileBlocked = useCallback(
    (tileId: number): boolean => {
      if (riichiAllowedTileIds && !riichiAllowedTileIds.has(tileId)) return true;
      if (lockedTileId !== null && canDiscard && tileId !== lockedTileId) return true;
      return false;
    },
    [riichiAllowedTileIds, lockedTileId, canDiscard],
  );

  const triggerFlickDiscard = useCallback(
    (tileId: number) => {
      if (isTileBlocked(tileId)) return;
      setLaunchingTileId(tileId);
      onSelectTile(null);
      if (flickTimerRef.current !== null) window.clearTimeout(flickTimerRef.current);
      flickTimerRef.current = window.setTimeout(() => {
        flickTimerRef.current = null;
        onDiscardTile(tileId);
      }, 88);
    },
    [isTileBlocked, onDiscardTile, onSelectTile],
  );

  const handlePointerDown = (tile: TileInstance, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (!canDiscard || isTileBlocked(tile.id)) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore synthetic or unsupported pointer capture
    }
    setDrag({
      tileId: tile.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      startTime: performance.now(),
      dx: 0,
      dy: 0,
      dragging: false,
      readyToDiscard: false,
    });
  };

  const handlePointerMove = (tile: TileInstance, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag || drag.tileId !== tile.id || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const upward = -dy;
    const dragging = drag.dragging || (upward > DRAG_ACTIVATION_PX && upward > Math.abs(dx) * 0.65);
    const elapsed = Math.max(1, performance.now() - drag.startTime);
    const velocityUp = upward / elapsed;
    const readyToDiscard =
      dragging &&
      (upward >= FLICK_DISTANCE_PX ||
        (upward >= FLICK_MIN_DIST_FOR_VELOCITY_PX && velocityUp >= FLICK_VELOCITY_PX_PER_MS));

    setDrag((prev) =>
      prev
        ? {
            ...prev,
            dx,
            dy: Math.min(18, dy),
            dragging,
            readyToDiscard,
          }
        : null,
    );
  };

  const handlePointerEnd = (
    tile: TileInstance,
    e: React.PointerEvent<HTMLButtonElement>,
    cancelled = false,
  ) => {
    if (!drag || drag.tileId !== tile.id || drag.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }

    const upward = -(e.clientY - drag.startY);
    const elapsed = Math.max(1, performance.now() - drag.startTime);
    const velocityUp = upward / elapsed;
    const shouldDiscard =
      !cancelled &&
      canDiscard &&
      !isTileBlocked(tile.id) &&
      drag.dragging &&
      (upward >= FLICK_DISTANCE_PX ||
        (upward >= FLICK_MIN_DIST_FOR_VELOCITY_PX && velocityUp >= FLICK_VELOCITY_PX_PER_MS));

    const wasDragging = drag.dragging;
    setDrag(null);

    if (wasDragging) {
      suppressNextClickRef.current = tile.id;
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = window.setTimeout(() => {
        suppressNextClickRef.current = null;
        suppressTimerRef.current = null;
      }, 160);
      if (shouldDiscard) {
        triggerFlickDiscard(tile.id);
      }
    }
  };

  const handleTileClick = (tile: TileInstance, e: React.MouseEvent<HTMLButtonElement>) => {
    if (suppressNextClickRef.current === tile.id) {
      suppressNextClickRef.current = null;
      return;
    }
    if (isTileBlocked(tile.id)) return;

    const isCoarsePointer =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(pointer: coarse)').matches;
    const now = Date.now();
    const isQuickDoubleTap =
      lastTapRef.current !== null &&
      lastTapRef.current.tileId === tile.id &&
      now - lastTapRef.current.at < 460;
    lastTapRef.current = { tileId: tile.id, at: now };

    if (selectedTileId === tile.id) {
      if (canDiscard && ((!isCoarsePointer && e.detail >= 1) || (isCoarsePointer && isQuickDoubleTap))) {
        onDiscardTile(tile.id);
      } else {
        soundEngine.playSelect();
        soundEngine.haptic(6);
        onSelectTile(null);
      }
    } else {
      soundEngine.playSelect();
      soundEngine.haptic(6);
      onSelectTile(tile.id);
    }
  };

  const handleKeyDown = (tile: TileInstance, e: React.KeyboardEvent<HTMLButtonElement>) => {
    const idx = flatIds.indexOf(tile.id);
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const nextId = flatIds[(idx + 1) % flatIds.length];
      if (nextId !== undefined) {
        onSelectTile(nextId);
        buttonRefs.current.get(nextId)?.focus();
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prevId = flatIds[(idx - 1 + flatIds.length) % flatIds.length];
      if (prevId !== undefined) {
        onSelectTile(prevId);
        buttonRefs.current.get(prevId)?.focus();
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (isTileBlocked(tile.id)) return;
      if (selectedTileId === tile.id && canDiscard) {
        onDiscardTile(tile.id);
      } else {
        onSelectTile(tile.id);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onSelectTile(null);
    }
  };

  const renderTileButton = (tile: TileInstance, isDrawn: boolean) => {
    const isSelected = selectedTileId === tile.id;
    const isDraggingThis = drag?.tileId === tile.id && drag.dragging;
    const isLaunching = launchingTileId === tile.id;
    const blocked = isTileBlocked(tile.id);
    const riichiCandidate = Boolean(riichiAllowedTileIds?.has(tile.id));
    const isSafe = Boolean(safeTileKinds?.has(tile.kind));
    const isCoachPick = coachRecommendedTileId !== null && coachRecommendedTileId === tile.id;
    const seenCount = visibleTileCounts?.get(tile.kind) ?? 0;

    let dragStyle: React.CSSProperties | undefined;
    if (isDraggingThis && drag) {
      const tilt = Math.max(-12, Math.min(12, drag.dx * 0.14));
      const scale = drag.readyToDiscard ? 1.09 : 1.04;
      dragStyle = {
        transform: `translate3d(${drag.dx * 0.35}px, ${drag.dy}px, 0) rotate(${tilt}deg) scale(${scale})`,
        transition: 'none',
        zIndex: 40,
      };
    }

    return (
      <button
        key={tile.id}
        ref={(el) => {
          if (el) buttonRefs.current.set(tile.id, el);
          else buttonRefs.current.delete(tile.id);
        }}
        type="button"
        disabled={blocked}
        className={[
          'mj-rack-tile-btn',
          isSelected ? 'is-selected' : '',
          isDrawn ? 'is-drawn-slot' : '',
          isDraggingThis ? 'is-dragging' : '',
          isDraggingThis && drag?.readyToDiscard ? 'is-ready-discard' : '',
          isLaunching ? 'is-launching' : '',
          blocked ? 'is-blocked' : '',
          riichiCandidate ? 'is-riichi-candidate' : '',
          isCoachPick ? `is-coach-pick is-coach-${coachMode ?? 'sensei'}` : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={dragStyle}
        aria-pressed={isSelected}
        aria-label={`${formatTileName(tile.kind)}${isDrawn ? ' (Newly drawn)' : ''}${isSafe ? ' (Safe)' : ''}${isSelected ? ' (Selected)' : ''}`}
        title={`${formatTileName(tile.kind)} · ${seenCount}/4 seen`}
        data-tile-id={tile.id}
        data-tile-kind={tile.kind}
        onPointerDown={(e) => handlePointerDown(tile, e)}
        onPointerMove={(e) => handlePointerMove(tile, e)}
        onPointerUp={(e) => handlePointerEnd(tile, e, false)}
        onPointerCancel={(e) => handlePointerEnd(tile, e, true)}
        onLostPointerCapture={() => setDrag((cur) => (cur?.tileId === tile.id ? null : cur))}
        onMouseEnter={() => onHoverTile?.(tile.id)}
        onMouseLeave={() => onHoverTile?.(null)}
        onClick={(e) => handleTileClick(tile, e)}
        onKeyDown={(e) => handleKeyDown(tile, e)}
      >
        {isDrawn && isSafe ? (
          <span
            className="mj-drawn-badge is-safe-combo"
            title="Newly drawn & guaranteed safe (Genbutsu) against Riichi"
          >
            NEW·SAFE
          </span>
        ) : isDrawn ? (
          <span className="mj-drawn-badge">NEW</span>
        ) : isSafe ? (
          <span className="mj-safe-badge" title="Guaranteed safe (Genbutsu) against Riichi">
            SAFE
          </span>
        ) : null}
        {isCoachPick && (
          <span
            className={`mj-coach-pip is-${coachMode ?? 'sensei'}`}
            title={coachMode === 'devil' ? 'Shoulder Devil pick' : 'Pro Sensei pick'}
          >
            {coachMode === 'devil' ? '😈' : '🥋'}
          </span>
        )}
        {isSelected && seenCount > 0 && (
          <span className="mj-seen-pip" aria-label={`${seenCount} of 4 seen`}>
            {seenCount}/4
          </span>
        )}
        <MahjongTile
          kind={tile.kind}
          size="rack"
          selected={isSelected}
          drawn={isDrawn}
          interactive={!blocked}
        />
      </button>
    );
  };

  return (
    <div className={`mj-rack-wrapper ${drag?.dragging ? 'is-flicking' : ''}`}>
      <div
        className={[
          'mj-flick-zone',
          drag?.dragging ? 'is-visible' : '',
          drag?.readyToDiscard ? 'is-armed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-hidden="true"
      >
        <span>
          {drag?.readyToDiscard
            ? riichiAllowedTileIds
              ? 'Release to Declare Riichi!'
              : 'Release to Discard'
            : riichiAllowedTileIds
              ? 'Flick Up to Declare Riichi'
              : 'Flick Up to Discard'}
        </span>
      </div>

      <div
        className={`mj-rack ${canDiscard ? 'is-my-turn' : ''} ${riichiAllowedTileIds ? 'is-riichi-arming' : ''} ${isSixteenTile || tiles.length >= 15 ? 'is-sixteen-tile' : ''}`}
        role="group"
        aria-label="Your concealed hand"
      >
        <div className="mj-rack-main">
          {orderedTiles.main.map((tile) => renderTileButton(tile, false))}
        </div>

        {orderedTiles.drawn && (
          <div className="mj-rack-drawn-group" aria-label="Newly drawn tile">
            <span className="mj-rack-divider" aria-hidden="true" />
            {renderTileButton(orderedTiles.drawn, true)}
          </div>
        )}
      </div>
    </div>
  );
}
