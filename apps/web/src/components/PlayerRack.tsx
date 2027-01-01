import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatTileName } from '@mahjongnow/engine';
import type { TileInstance, TileKind } from '@mahjongnow/engine';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';

interface ActiveDrag {
  tileId: number;
  pointerId: number;
  pointerType: string;
  el: HTMLButtonElement;
  startX: number;
  startY: number;
  lastX: number;
  lastY: number;
  lastTime: number;
  vx: number;
  /** Smoothed recent upward velocity in px/ms (positive = moving up) */
  vyUp: number;
  dragging: boolean;
  readyToDiscard: boolean;
}

export interface PlayerRackProps {
  tiles: TileInstance[];
  drawnTileId: number | null;
  selectedTileId: number | null;
  pendingDiscardTileId?: number | null;
  preDiscardTileId?: number | null;
  claimPreviewTileIds?: Set<number> | null;
  canDiscard: boolean;
  riichiAllowedTileIds?: Set<number> | null;
  lockedTileId?: number | null;
  /** PB ORAMA 108 active Wildcard Joker tile kind (cannot be discarded per BAB XIII.7!) */
  jokerTileKind?: TileKind | null;
  /** Optional explicit illegal discard IDs (e.g., ORAMA Jokers) */
  illegalDiscardTileIds?: Set<number> | null;
  /** Active Riichi Dora tile kinds for subtle Dora bonus pips on tiles in hand */
  doraKinds?: Set<TileKind> | null;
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

const DRAG_ACTIVATION_PX = 13;
const FLICK_DISTANCE_PX = 48;
const FLICK_VELOCITY_PX_PER_MS = 0.42;
const FLICK_MIN_DIST_FOR_VELOCITY_PX = 20;
const DOUBLE_TAP_DEBOUNCE_MS = 120;

export const PlayerRack = React.memo(function PlayerRack({
  tiles,
  drawnTileId,
  selectedTileId,
  pendingDiscardTileId = null,
  preDiscardTileId = null,
  claimPreviewTileIds = null,
  canDiscard,
  riichiAllowedTileIds = null,
  lockedTileId = null,
  jokerTileKind = null,
  illegalDiscardTileIds = null,
  doraKinds = null,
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
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [launchingTileId, setLaunchingTileId] = useState<number | null>(null);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const flickZoneRef = useRef<HTMLDivElement | null>(null);
  const flickLabelRef = useRef<HTMLSpanElement | null>(null);
  const buttonRefs = useRef<Map<number, HTMLButtonElement>>(new Map());
  const dragRef = useRef<ActiveDrag | null>(null);
  const hoverRectRef = useRef<{ tileId: number; rect: DOMRect } | null>(null);
  const prevPositionsRef = useRef<Map<number, number>>(new Map());
  const previousRowRef = useRef<Map<number, number>>(new Map());
  const suppressNextClickRef = useRef<{ tileId: number; until: number } | null>(null);
  const lastSelectAtRef = useRef<{ tileId: number; at: number } | null>(null);
  const reducedMotionRef = useRef<boolean>(false);
  const riichiArmingRef = useRef<boolean>(Boolean(riichiAllowedTileIds));
  riichiArmingRef.current = Boolean(riichiAllowedTileIds);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      reducedMotionRef.current = mq.matches;
    };
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    return undefined;
  }, []);

  // Invalidate cached FLIP & hover rects on resize/orientation/scroll so rotated tiles never fly across the screen.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const clearRects = () => {
      prevPositionsRef.current.clear();
      previousRowRef.current.clear();
      hoverRectRef.current = null;
    };
    window.addEventListener('resize', clearRects, { passive: true });
    window.addEventListener('orientationchange', clearRects, { passive: true });
    window.addEventListener('scroll', clearRects, { passive: true });
    return () => {
      window.removeEventListener('resize', clearRects);
      window.removeEventListener('orientationchange', clearRects);
      window.removeEventListener('scroll', clearRects);
    };
  }, []);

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

  const setFlickHud = useCallback((visible: boolean, armed: boolean) => {
    wrapperRef.current?.classList.toggle('is-flicking', visible);
    const zone = flickZoneRef.current;
    if (zone) {
      zone.classList.toggle('is-visible', visible);
      zone.classList.toggle('is-armed', armed);
    }
    const label = flickLabelRef.current;
    if (label) {
      const isRiichi = riichiArmingRef.current;
      label.textContent = armed
        ? isRiichi
          ? 'Release to Declare Riichi'
          : 'Release to Discard'
        : isRiichi
          ? 'Flick Up to Declare Riichi'
          : 'Flick Up to Discard';
    }
  }, []);

  const clearDragDom = useCallback(
    (active: ActiveDrag, keepLaunchVars: boolean) => {
      const { el } = active;
      el.classList.remove('is-dragging', 'is-ready-discard');
      if (!keepLaunchVars) {
        el.style.removeProperty('--drag-x');
        el.style.removeProperty('--drag-y');
        el.style.removeProperty('--drag-rot');
        el.style.removeProperty('--drag-scale');
        el.style.removeProperty('z-index');
      }
      setFlickHud(false, false);
    },
    [setFlickHud],
  );

  // Ignore fresh snapshots with the same tile order. Read positions in one
  // batch before starting animations, including moves across phone rack rows.
  const orderKey = flatIds.join(',');
  useLayoutEffect(() => {
    if (reducedMotionRef.current || document.documentElement.dataset.graphics === 'potato') return;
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
        const prevTop = previousRowRef.current.get(id);
        if (prevLeft !== undefined && prevTop !== undefined) {
          const deltaX = prevLeft - left;
          const deltaY = prevTop - rows.get(id)!;
          if (
            (Math.abs(deltaX) > 3 || Math.abs(deltaY) > 3) &&
            Math.abs(deltaX) < 620 &&
            Math.abs(deltaY) < 160
          ) {
            el.animate(
              [
                { transform: `translate3d(${deltaX}px, ${deltaY}px, 0)` },
                { transform: 'translate3d(0, 0, 0)' },
              ],
              { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
            );
          }
        }
      }
    }
    prevPositionsRef.current = nextPositions;
    previousRowRef.current = rows;
  }, [orderKey]);

  useEffect(() => {
    if (launchingTileId !== null && !tiles.some((t) => t.id === launchingTileId)) {
      setLaunchingTileId(null);
    }
  }, [tiles, launchingTileId]);

  useEffect(() => {
    if (launchingTileId === null) return;
    // Wait until pendingDiscardTileId clears (or 2.6s safety fallback) so slow 4G never snaps the tile back after 480ms.
    if (pendingDiscardTileId === launchingTileId) return;
    const t = window.setTimeout(() => setLaunchingTileId(null), 650);
    return () => window.clearTimeout(t);
  }, [launchingTileId, pendingDiscardTileId]);

  useEffect(() => {
    if (!canDiscard && dragRef.current) {
      clearDragDom(dragRef.current, false);
      dragRef.current = null;
    }
  }, [canDiscard, clearDragDom]);

  const isTileBlocked = useCallback(
    (tileId: number): boolean => {
      if (pendingDiscardTileId !== null && pendingDiscardTileId === tileId) return true;
      if (riichiAllowedTileIds && !riichiAllowedTileIds.has(tileId)) return true;
      if (lockedTileId !== null && canDiscard && tileId !== lockedTileId) return true;
      if (illegalDiscardTileIds && canDiscard && illegalDiscardTileIds.has(tileId)) return true;
      return false;
    },
    [pendingDiscardTileId, riichiAllowedTileIds, lockedTileId, illegalDiscardTileIds, canDiscard],
  );

  // Zero-latency frame-0 flick commit with synchronous haptic inside user activation gesture.
  const triggerFlickDiscard = useCallback(
    (tileId: number) => {
      if (isTileBlocked(tileId)) return;
      soundEngine.haptic(riichiArmingRef.current ? 18 : 10);
      setLaunchingTileId(tileId);
      onSelectTile(null);
      onDiscardTile(tileId);
    },
    [isTileBlocked, onDiscardTile, onSelectTile],
  );

  const handlePointerDown = (tile: TileInstance, e: React.PointerEvent<HTMLButtonElement>) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (!canDiscard || isTileBlocked(tile.id)) return;

    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const now = performance.now();
    dragRef.current = {
      tileId: tile.id,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      el,
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      lastTime: now,
      vx: 0,
      vyUp: 0,
      dragging: false,
      readyToDiscard: false,
    };
  };

  const handlePointerMove = (tile: TileInstance, e: React.PointerEvent<HTMLButtonElement>) => {
    const active = dragRef.current;

    // Balatro-style live 2-axis specular tilt using cached hover DOMRect (mouse only, skipped in Potato mode!)
    if (!active && e.pointerType === 'mouse') {
      if (document.documentElement.dataset.graphics === 'potato') return;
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

    if (!active || active.tileId !== tile.id || active.pointerId !== e.pointerId) return;

    const now = performance.now();
    const dt = Math.max(1, now - active.lastTime);
    const dx = e.clientX - active.startX;
    const rawDy = e.clientY - active.startY;
    const stepX = e.clientX - active.lastX;
    const stepUp = active.lastY - e.clientY;
    active.lastX = e.clientX;
    active.lastY = e.clientY;
    active.lastTime = now;

    // Reset recent velocity if finger paused > 110ms (hold-then-flick stays snappy!).
    const instVyUp = stepUp / dt;
    active.vx = dt > 110 ? 0 : active.vx * 0.55 + stepX * 0.45;
    active.vyUp = dt > 110 ? instVyUp : active.vyUp * 0.45 + instVyUp * 0.55;

    const upward = -rawDy;
    const wasDragging = active.dragging;
    const dragging =
      wasDragging || (upward > DRAG_ACTIVATION_PX && upward > Math.abs(dx) * 0.65);

    if (!dragging) return;

    const dy = Math.min(18, rawDy);
    const readyToDiscard =
      upward >= FLICK_DISTANCE_PX ||
      (upward >= FLICK_MIN_DIST_FOR_VELOCITY_PX && active.vyUp >= FLICK_VELOCITY_PX_PER_MS);

    const wasReady = active.readyToDiscard;
    active.dragging = true;
    active.readyToDiscard = readyToDiscard;

    // Direct-DOM GPU custom properties — zero React re-renders during 60/120Hz touch drag!
    const sway = Math.max(-16, Math.min(16, dx * 0.08 + active.vx * 0.72));
    const scale = readyToDiscard ? 1.1 : 1.045;
    const { el } = active;
    el.style.setProperty('--drag-x', `${(dx * 0.35).toFixed(1)}px`);
    el.style.setProperty('--drag-y', `${dy.toFixed(1)}px`);
    el.style.setProperty('--drag-rot', `${sway.toFixed(1)}deg`);
    el.style.setProperty('--drag-scale', String(scale));
    if (!wasDragging) {
      el.classList.add('is-dragging');
      el.style.zIndex = '40';
    }
    if (readyToDiscard !== wasReady) {
      el.classList.toggle('is-ready-discard', readyToDiscard);
      if (readyToDiscard) {
        soundEngine.playDetentTick();
        soundEngine.haptic(8);
      }
    }
    if (!wasDragging || readyToDiscard !== wasReady) {
      setFlickHud(true, readyToDiscard);
    }
  };

  const finishDrag = (
    tile: TileInstance,
    e: React.PointerEvent<HTMLButtonElement> | null,
    cancelled: boolean,
  ) => {
    const active = dragRef.current;
    if (!active || active.tileId !== tile.id) return;
    if (e && active.pointerId !== e.pointerId) return;

    dragRef.current = null;

    if (e) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
    }

    const endY = e ? e.clientY : active.lastY;
    const endX = e ? e.clientX : active.lastX;
    const upward = -(endY - active.startY);
    const dx = endX - active.startX;
    const now = performance.now();
    const dt = Math.max(1, now - active.lastTime);
    const releaseVyUp = dt > 120 ? 0 : Math.max(active.vyUp, (active.lastY - endY) / dt);

    const wasDragging =
      active.dragging || (upward > DRAG_ACTIVATION_PX && upward > Math.abs(dx) * 0.65);
    const shouldDiscard =
      !cancelled &&
      canDiscard &&
      !isTileBlocked(tile.id) &&
      wasDragging &&
      (upward >= FLICK_DISTANCE_PX ||
        (upward >= FLICK_MIN_DIST_FOR_VELOCITY_PX && releaseVyUp >= FLICK_VELOCITY_PX_PER_MS));

    clearDragDom(active, shouldDiscard);

    if (wasDragging) {
      // Generous 320ms window prevents a delayed synthesized mobile click from re-selecting/discarding after a flick.
      suppressNextClickRef.current = { tileId: tile.id, until: now + 320 };
      if (shouldDiscard) {
        triggerFlickDiscard(tile.id);
      }
    }
  };

  const handleTileClick = (tile: TileInstance) => {
    const sup = suppressNextClickRef.current;
    if (sup && sup.tileId === tile.id && performance.now() <= sup.until) {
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

    const now = performance.now();
    if (selectedTileId === tile.id) {
      // Guard only against accidental duplicate tap bounce (<120ms); otherwise second tap discards anytime
      // (matching Mahjong Soul / desktop so players can pause to inspect waits before tapping again).
      const prevSel = lastSelectAtRef.current;
      if (prevSel && prevSel.tileId === tile.id && now - prevSel.at < DOUBLE_TAP_DEBOUNCE_MS) {
        return;
      }
      if (canDiscard) {
        soundEngine.haptic(riichiArmingRef.current ? 18 : 10);
        setLaunchingTileId(tile.id);
        onSelectTile(null);
        onDiscardTile(tile.id);
      } else {
        soundEngine.playSelect();
        soundEngine.haptic(6);
        onSelectTile(null);
      }
    } else {
      lastSelectAtRef.current = { tileId: tile.id, at: now };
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

  const activeFocusIdx = hoveredIdx !== null ? hoveredIdx : -1;
  const isShortHand = tiles.length <= 7;

  const renderTileButton = (tile: TileInstance, isDrawn: boolean, flatIndex: number) => {
    const isSelected = selectedTileId === tile.id;
    const isHovered = hoveredIdx === flatIndex;
    const isPreDiscard = preDiscardTileId !== null && preDiscardTileId === tile.id;
    const isClaimPreview = Boolean(claimPreviewTileIds?.has(tile.id));
    const isLaunching = launchingTileId === tile.id || pendingDiscardTileId === tile.id;
    const blocked = isTileBlocked(tile.id);
    const isJoker = Boolean(jokerTileKind && tile.kind === jokerTileKind);
    const isProtectedJoker = Boolean(
      isJoker &&
        !(pendingDiscardTileId !== null && pendingDiscardTileId === tile.id) &&
        !(riichiAllowedTileIds && !riichiAllowedTileIds.has(tile.id)) &&
        !(lockedTileId !== null && canDiscard && tile.id !== lockedTileId),
    );
    const showBlockedStyle = blocked && !isProtectedJoker;
    const isDora = Boolean(doraKinds?.has(tile.kind));
    const riichiCandidate = Boolean(riichiAllowedTileIds?.has(tile.id));
    const isSafe = Boolean(safeTileKinds?.has(tile.kind));
    const isCoachPick = coachRecommendedTileId !== null && coachRecommendedTileId === tile.id;
    const seenCount = visibleTileCounts?.get(tile.kind) ?? 0;

    // Balatro Neighbor Parting on fine-pointer hover only (avoids cross-row shift on 2-row phone grids!).
    let neighborShiftPx = 0;
    if (activeFocusIdx >= 0 && activeFocusIdx !== flatIndex) {
      const dist = flatIndex - activeFocusIdx;
      if (Math.abs(dist) === 1) neighborShiftPx = dist > 0 ? 4.5 : -4.5;
      else if (Math.abs(dist) === 2) neighborShiftPx = dist > 0 ? 1.5 : -1.5;
    }

    const tileStyle =
      neighborShiftPx !== 0
        ? ({ '--part-x': `${neighborShiftPx}px` } as React.CSSProperties)
        : undefined;

    return (
      <button
        key={tile.id}
        ref={(el) => {
          if (el) buttonRefs.current.set(tile.id, el);
          else buttonRefs.current.delete(tile.id);
        }}
        type="button"
        disabled={showBlockedStyle}
        aria-disabled={blocked || undefined}
        className={[
          'mj-rack-tile-btn',
          isSelected ? 'is-selected' : '',
          isPreDiscard ? 'is-pre-discard' : '',
          isClaimPreview ? 'is-claim-preview' : '',
          isDrawn ? 'is-drawn-slot' : '',
          isLaunching ? 'is-launching' : '',
          showBlockedStyle ? 'is-blocked' : '',
          isJoker ? 'is-orama-joker' : '',
          isProtectedJoker ? 'is-protected-joker' : '',
          isDora ? 'is-dora-tile' : '',
          riichiCandidate ? 'is-riichi-candidate' : '',
          isCoachPick ? `is-coach-pick is-coach-${coachMode ?? 'sensei'}` : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={tileStyle}
        aria-pressed={isSelected || isPreDiscard}
        aria-label={`${formatTileName(tile.kind)}${isProtectedJoker ? ' (Joker — cannot discard)' : ''}${isDora ? ' (Dora)' : ''}${isDrawn ? ' (Newly drawn)' : ''}${isSafe ? ' (Safe)' : ''}${isPreDiscard ? ' (Queued discard)' : ''}${isSelected ? ' (Selected — tap again to discard)' : ''}`}
        title={
          isProtectedJoker
            ? `${formatTileName(tile.kind)} · Joker (cannot discard) · ${seenCount}/4 seen`
            : `${formatTileName(tile.kind)}${isDora ? ' · Dora (+1 Han)' : ''} · ${seenCount}/4 seen${!canDiscard && onTogglePreDiscard ? ' · Click to queue pre-discard' : ''}`
        }
        data-tile-id={tile.id}
        data-tile-kind={tile.kind}
        onPointerDown={(e) => handlePointerDown(tile, e)}
        onPointerMove={(e) => handlePointerMove(tile, e)}
        onPointerUp={(e) => finishDrag(tile, e, false)}
        onPointerCancel={(e) => finishDrag(tile, e, true)}
        onLostPointerCapture={() => finishDrag(tile, null, true)}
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
        onClick={() => handleTileClick(tile)}
        onKeyDown={(e) => handleKeyDown(tile, e)}
      >
        {isJoker ? (
          <span
            className="mj-joker-badge"
            title="Joker (cannot discard)"
          >
            JOKER
          </span>
        ) : isPreDiscard ? (
          <span className="mj-prediscard-badge" title="Queued for instant discard on your turn">
            QUEUE
          </span>
        ) : isDrawn && isSafe ? (
          <span
            className="mj-drawn-badge mj-drawn-pill is-safe-combo"
            title="Newly drawn and guaranteed safe against Riichi"
          >
            NEW·SAFE
          </span>
        ) : isDrawn ? (
          <span className="mj-drawn-badge mj-drawn-pill">NEW</span>
        ) : isSafe ? (
          <span className="mj-safe-badge" title="Guaranteed safe against Riichi">
            SAFE
          </span>
        ) : null}
        {isDora && (
          <span
            className="mj-dora-pip"
            title="Dora (+1 Han)"
            aria-label="Dora bonus tile"
            style={{
              position: 'absolute',
              top: '4px',
              left: '4px',
              width: '7px',
              height: '7px',
              borderRadius: '999px',
              background:
                'radial-gradient(circle at 35% 35%, #fff3b0 0%, #f59e0b 58%, #b45309 100%)',
              boxShadow: '0 0 0 1px rgba(18, 12, 6, 0.72), 0 0 6px rgba(245, 158, 11, 0.85)',
              pointerEvents: 'none',
              zIndex: 5,
            }}
          />
        )}
        {isCoachPick && (
          <span
            className={`mj-coach-pip is-${coachMode ?? 'sensei'}`}
            title={coachMode === 'devil' ? 'Gambler recommendation' : 'Scholar recommendation'}
          >
            {coachMode === 'devil' ? '賭' : '師'}
          </span>
        )}
        {(isSelected || isHovered) && seenCount > 0 && (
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
    <div ref={wrapperRef} className="mj-rack-wrapper">
      <div ref={flickZoneRef} className="mj-flick-zone" aria-hidden="true">
        <span ref={flickLabelRef}>
          {riichiAllowedTileIds ? 'Flick Up to Declare Riichi' : 'Flick Up to Discard'}
        </span>
      </div>

      <div
        className={`mj-rack ${canDiscard ? 'is-my-turn' : ''} ${riichiAllowedTileIds ? 'is-riichi-arming' : ''} ${isSixteenTile || tiles.length >= 15 ? 'is-sixteen-tile' : ''} ${isShortHand ? 'is-short-hand' : ''}`}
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
