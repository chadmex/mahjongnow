import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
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
  vx: number;
  dragging: boolean;
  readyToDiscard: boolean;
}

export interface PlayerRackProps {
  tiles: TileInstance[];
  drawnTileId: number | null;
  selectedTileId: number | null;
  preDiscardTileId?: number | null;
  claimPreviewTileIds?: Set<number> | null;
  canDiscard: boolean;
  riichiAllowedTileIds?: Set<number> | null;
  lockedTileId?: number | null;
  /** PB ORAMA 108 active Wildcard Joker tile kind (cannot be discarded per BAB XIII.7!) */
  jokerTileKind?: TileKind | null;
  /** Optional explicit illegal discard IDs (e.g., ORAMA Jokers) */
  illegalDiscardTileIds?: Set<number> | null;
  safeTileKinds?: Set<TileKind> | null;
  coachRecommendedTileId?: number | null;
  coachMode?: 'sensei' | 'devil' | null;
  visibleTileCounts?: Map<TileKind, number>;
  isSixteenTile?: boolean;
  onSelectTile: (tileId: number | null) => void;
  onHoverTile?: (tileId: number | null) => void;
  onTogglePreDiscard?: (tileId: number) => void;
  onDiscardTile: (tileId: number) => void;
}

const DRAG_ACTIVATION_PX = 14;
const FLICK_DISTANCE_PX = 50;
const FLICK_VELOCITY_PX_PER_MS = 0.38;
const FLICK_MIN_DIST_FOR_VELOCITY_PX = 22;

export const PlayerRack = React.memo(function PlayerRack({
  tiles,
  drawnTileId,
  selectedTileId,
  preDiscardTileId = null,
  claimPreviewTileIds = null,
  canDiscard,
  riichiAllowedTileIds = null,
  lockedTileId = null,
  jokerTileKind = null,
  illegalDiscardTileIds = null,
  safeTileKinds = null,
  coachRecommendedTileId = null,
  coachMode = null,
  visibleTileCounts,
  isSixteenTile = false,
  onSelectTile,
  onHoverTile,
  onTogglePreDiscard,
  onDiscardTile,
}: PlayerRackProps) {
  const [drag, setDrag] = useState<DragState | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [launchingTileId, setLaunchingTileId] = useState<number | null>(null);
  const buttonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const hoverRectRef = useRef<{ tileId: number; rect: DOMRect } | null>(null);
  const prevPositionsRef = useRef<Map<number, number>>(new Map());
  const suppressNextClickRef = useRef<number | null>(null);
  const suppressTimerRef = useRef<number | null>(null);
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

  // Ignore fresh snapshots with the same tile order. Read positions in one
  // batch before starting animations, including moves across phone rack rows.
  const orderKey = flatIds.join(',');
  const previousRow = useRef(new Map<number, number>());
  useLayoutEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;
    const nextPositions = new Map<number, number>();
    const rows = new Map<number, number>();
    for (const [id, el] of buttonRefs.current.entries()) {
      const rect = el.getBoundingClientRect();
      nextPositions.set(id, rect.left);
      rows.set(id, rect.top);
    }
    for (const [id, left] of nextPositions) {
      const el = buttonRefs.current.get(id);
      if (el && typeof el.animate === 'function') {
        const prevLeft = prevPositionsRef.current.get(id);
        if (prevLeft !== undefined) {
          const deltaX = prevLeft - left;
          const deltaY = (previousRow.current.get(id) ?? 0) - rows.get(id)!;
          if (Math.abs(deltaX) > 3 && Math.abs(deltaX) < 620 && Math.abs(deltaY) < 100) {
            el.animate(
              [
                { transform: `translate3d(${deltaX}px, ${deltaY}px, 0)` },
                { transform: 'translate3d(0, 0, 0)' },
              ],
              { duration: 210, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            );
          }
        }
      }
    }
    prevPositionsRef.current = nextPositions;
    previousRow.current = rows;
  }, [orderKey]);

  useEffect(() => {
    if (launchingTileId !== null && !tiles.some((t) => t.id === launchingTileId)) {
      setLaunchingTileId(null);
    }
  }, [tiles, launchingTileId]);

  useEffect(() => {
    if (launchingTileId === null) return;
    const t = window.setTimeout(() => setLaunchingTileId(null), 480);
    return () => window.clearTimeout(t);
  }, [launchingTileId]);

  useEffect(() => {
    if (!canDiscard) setDrag(null);
  }, [canDiscard]);

  useEffect(() => {
    return () => {
      if (suppressTimerRef.current !== null) window.clearTimeout(suppressTimerRef.current);
    };
  }, []);

  const isTileBlocked = useCallback(
    (tileId: number): boolean => {
      if (riichiAllowedTileIds && !riichiAllowedTileIds.has(tileId)) return true;
      if (lockedTileId !== null && canDiscard && tileId !== lockedTileId) return true;
      if (illegalDiscardTileIds && canDiscard && illegalDiscardTileIds.has(tileId)) return true;
      return false;
    },
    [riichiAllowedTileIds, lockedTileId, illegalDiscardTileIds, canDiscard],
  );

  // Zero-latency frame-0 flick commit (no artificial 88ms delay!)
  const triggerFlickDiscard = useCallback(
    (tileId: number) => {
      if (isTileBlocked(tileId)) return;
      setLaunchingTileId(tileId);
      onSelectTile(null);
      onDiscardTile(tileId);
    },
    [isTileBlocked, onDiscardTile, onSelectTile],
  );

  const handlePointerDown = (tile: TileInstance, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (!canDiscard || isTileBlocked(tile.id)) return;

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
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
      vx: 0,
      dragging: false,
      readyToDiscard: false,
    });
  };

  const handlePointerMove = (tile: TileInstance, e: React.PointerEvent<HTMLButtonElement>) => {
    // Balatro-style live 2-axis specular tilt using cached hover DOMRect (zero layout reflow per mousemove!)
    if (!drag && e.pointerType === 'mouse') {
      let cached = hoverRectRef.current;
      if (!cached || cached.tileId !== tile.id) {
        cached = { tileId: tile.id, rect: e.currentTarget.getBoundingClientRect() };
        hoverRectRef.current = cached;
      }
      const rect = cached.rect;
      if (rect.width > 0 && rect.height > 0) {
        const u = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const v = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        e.currentTarget.style.setProperty('--tile-tilt-y', `${(u * 7).toFixed(2)}deg`);
        e.currentTarget.style.setProperty('--tile-tilt-x', `${(-v * 6).toFixed(2)}deg`);
        e.currentTarget.style.setProperty('--sheen-x', `${Math.round((u * 0.5 + 0.5) * 100)}%`);
        e.currentTarget.style.setProperty('--sheen-y', `${Math.round((v * 0.5 + 0.5) * 100)}%`);
      }
      return;
    }

    if (!drag || drag.tileId !== tile.id || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const vx = dx - drag.dx;
    const upward = -dy;
    const dragging = drag.dragging || (upward > DRAG_ACTIVATION_PX && upward > Math.abs(dx) * 0.65);
    const elapsed = Math.max(1, performance.now() - drag.startTime);
    const velocityUp = upward / elapsed;
    const readyToDiscard =
      dragging &&
      (upward >= FLICK_DISTANCE_PX ||
        (upward >= FLICK_MIN_DIST_FOR_VELOCITY_PX && velocityUp >= FLICK_VELOCITY_PX_PER_MS));

    // Rising-edge magnetic detent tick when crossing commit threshold!
    if (readyToDiscard && !drag.readyToDiscard) {
      soundEngine.playDetentTick();
      soundEngine.haptic(8);
    }

    setDrag((prev) =>
      prev
        ? {
            ...prev,
            dx,
            dy: Math.min(18, dy),
            vx: prev.vx * 0.55 + vx * 0.45,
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

    // Off-turn click arms / disarms Lichess-style Pre-Discard (never arm protected ORAMA Joker tiles!)
    if (!canDiscard && onTogglePreDiscard && lockedTileId === null) {
      if (jokerTileKind && tile.kind === jokerTileKind) return;
      onTogglePreDiscard(tile.id);
      return;
    }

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

  const activeFocusIdx =
    hoveredIdx !== null
      ? hoveredIdx
      : selectedTileId !== null
        ? flatIds.indexOf(selectedTileId)
        : -1;

  const renderTileButton = (tile: TileInstance, isDrawn: boolean, flatIndex: number) => {
    const isSelected = selectedTileId === tile.id;
    const isPreDiscard = preDiscardTileId !== null && preDiscardTileId === tile.id;
    const isClaimPreview = Boolean(claimPreviewTileIds?.has(tile.id));
    const isDraggingThis = drag?.tileId === tile.id && drag.dragging;
    const isLaunching = launchingTileId === tile.id;
    const blocked = isTileBlocked(tile.id);
    const isJoker = Boolean(jokerTileKind && tile.kind === jokerTileKind);
    const riichiCandidate = Boolean(riichiAllowedTileIds?.has(tile.id));
    const isSafe = Boolean(safeTileKinds?.has(tile.kind));
    const isCoachPick = coachRecommendedTileId !== null && coachRecommendedTileId === tile.id;
    const seenCount = visibleTileCounts?.get(tile.kind) ?? 0;

    // Balatro Neighbor Parting: siblings shift subtly away from hovered/selected tile!
    let neighborShiftPx = 0;
    if (!isDraggingThis && activeFocusIdx >= 0 && activeFocusIdx !== flatIndex) {
      const dist = flatIndex - activeFocusIdx;
      if (Math.abs(dist) === 1) neighborShiftPx = dist > 0 ? 4.5 : -4.5;
      else if (Math.abs(dist) === 2) neighborShiftPx = dist > 0 ? 1.5 : -1.5;
    }

    let tileStyle: React.CSSProperties | undefined;
    if (isDraggingThis && drag) {
      const sway = Math.max(-16, Math.min(16, drag.dx * 0.08 + drag.vx * 0.85));
      const scale = drag.readyToDiscard ? 1.1 : 1.04;
      tileStyle = {
        transform: `translate3d(${drag.dx * 0.35}px, ${drag.dy}px, 0) rotate(${sway.toFixed(1)}deg) scale(${scale})`,
        transition: 'none',
        zIndex: 40,
      };
    } else if (neighborShiftPx !== 0) {
      tileStyle = {
        '--part-x': `${neighborShiftPx}px`,
      } as React.CSSProperties;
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
          isPreDiscard ? 'is-pre-discard' : '',
          isClaimPreview ? 'is-claim-preview' : '',
          isDrawn ? 'is-drawn-slot' : '',
          isDraggingThis ? 'is-dragging' : '',
          isDraggingThis && drag?.readyToDiscard ? 'is-ready-discard' : '',
          isLaunching ? 'is-launching' : '',
          blocked ? 'is-blocked' : '',
          isJoker ? 'is-orama-joker' : '',
          riichiCandidate ? 'is-riichi-candidate' : '',
          isCoachPick ? `is-coach-pick is-coach-${coachMode ?? 'sensei'}` : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={tileStyle}
        aria-pressed={isSelected || isPreDiscard}
        aria-label={`${formatTileName(tile.kind)}${isDrawn ? ' (Newly drawn)' : ''}${isSafe ? ' (Safe)' : ''}${isPreDiscard ? ' (Queued discard)' : ''}${isSelected ? ' (Selected)' : ''}`}
        title={`${formatTileName(tile.kind)} · ${seenCount}/4 seen${!canDiscard && onTogglePreDiscard ? ' · Click to queue pre-discard' : ''}`}
        data-tile-id={tile.id}
        data-tile-kind={tile.kind}
        onPointerDown={(e) => handlePointerDown(tile, e)}
        onPointerMove={(e) => handlePointerMove(tile, e)}
        onPointerUp={(e) => handlePointerEnd(tile, e, false)}
        onPointerCancel={(e) => handlePointerEnd(tile, e, true)}
        onLostPointerCapture={() => setDrag((cur) => (cur?.tileId === tile.id ? null : cur))}
        onPointerEnter={(e) => {
          if (e.pointerType !== 'mouse') return;
          hoverRectRef.current = { tileId: tile.id, rect: e.currentTarget.getBoundingClientRect() };
          setHoveredIdx(flatIndex);
          onHoverTile?.(tile.id);
          if (!blocked) {
            soundEngine.playRackHoverTick(flatIndex, flatIds.length);
          }
        }}
        onPointerLeave={(e) => {
          if (e.pointerType !== 'mouse') return;
          if (hoverRectRef.current?.tileId === tile.id) hoverRectRef.current = null;
          setHoveredIdx((prev) => (prev === flatIndex ? null : prev));
          e.currentTarget.style.removeProperty('--tile-tilt-x');
          e.currentTarget.style.removeProperty('--tile-tilt-y');
          onHoverTile?.(null);
        }}
        onClick={(e) => handleTileClick(tile, e)}
        onKeyDown={(e) => handleKeyDown(tile, e)}
      >
        {isJoker ? (
          <span
            className="mj-joker-badge"
            title="PB ORAMA 108 Wildcard Joker — protected (cannot be discarded per BAB XIII.7)"
          >
            JOKER
          </span>
        ) : isPreDiscard ? (
          <span className="mj-prediscard-badge" title="Queued for instant discard on your turn">
            QUEUE
          </span>
        ) : isDrawn && isSafe ? (
          <span
            className="mj-drawn-badge is-safe-combo"
            title="Newly drawn and guaranteed safe against Riichi"
          >
            NEW·SAFE
          </span>
        ) : isDrawn ? (
          <span className="mj-drawn-badge">NEW</span>
        ) : isSafe ? (
          <span className="mj-safe-badge" title="Guaranteed safe against Riichi">
            SAFE
          </span>
        ) : null}
        {isCoachPick && (
          <span
            className={`mj-coach-pip is-${coachMode ?? 'sensei'}`}
            title={coachMode === 'devil' ? 'Gambler recommendation' : 'Scholar recommendation'}
          >
            {coachMode === 'devil' ? '賭' : '師'}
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
          selected={isSelected || isClaimPreview}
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
              ? 'Release to Declare Riichi'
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
          {orderedTiles.main.map((tile, idx) => renderTileButton(tile, false, idx))}
        </div>

        {orderedTiles.drawn && (
          <div className="mj-rack-drawn-group" aria-label="Newly drawn tile">
            <span className="mj-rack-divider" aria-hidden="true" />
            {renderTileButton(orderedTiles.drawn, true, orderedTiles.main.length)}
          </div>
        )}
      </div>
    </div>
  );
});
