import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eraser, Trash2, X } from 'lucide-react';
import type { WhiteboardStroke } from '@mahjongnow/engine';
import { soundEngine } from '../lib/sound';
import '../styles/whiteboard.css';

interface WhiteboardOverlayProps {
  open: boolean;
  strokes: readonly WhiteboardStroke[];
  localGuestId: string;
  localName: string;
  onStroke: (stroke: Omit<WhiteboardStroke, 'guestId' | 'name'>) => void;
  onLiveStrokePreview?: (stroke: WhiteboardStroke | null) => void;
  onClear: () => void;
  onClose: () => void;
}

const BOARD_BG = '#fbf9f3';

const COLORS = [
  { hex: '#141418', label: 'Ink Charcoal' },
  { hex: '#d1241c', label: 'Vermilion Red' },
  { hex: '#0e744c', label: 'Jade Green' },
  { hex: '#1d4ed8', label: 'Porcelain Blue' },
  { hex: '#c2780a', label: 'Brass Gold' },
  { hex: BOARD_BG, label: 'Eraser' },
] as const;

const STAMPS = ['中', '發', '糊', '♠', '♥', '💀', '🧢', '🔥'] as const;

function drawStrokeToCtx(ctx: CanvasRenderingContext2D, s: WhiteboardStroke, w: number, h: number) {
  if (s.stamp && s.points[0]) {
    const [nx, ny] = s.points[0];
    ctx.save();
    const scale = w / 920;
    ctx.font = `900 ${Math.round((42 + s.width * 2.8) * scale)}px "Noto Serif TC", "Apple Color Emoji", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = s.color;
    ctx.fillText(s.stamp, nx * w, ny * h);
    ctx.restore();
    return;
  }
  if (s.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  ctx.lineWidth = Math.max(3.2, s.width * (w / 620));
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  if (s.points.length === 1) {
    const [nx, ny] = s.points[0]!;
    ctx.beginPath();
    ctx.arc(nx * w, ny * h, ctx.lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.moveTo(s.points[0]![0] * w, s.points[0]![1] * h);
    for (let i = 1; i < s.points.length - 1; i += 1) {
      const xc = ((s.points[i]![0] + s.points[i + 1]![0]) * 0.5) * w;
      const yc = ((s.points[i]![1] + s.points[i + 1]![1]) * 0.5) * h;
      ctx.quadraticCurveTo(s.points[i]![0] * w, s.points[i]![1] * h, xc, yc);
    }
    const last = s.points[s.points.length - 1]!;
    ctx.lineTo(last[0] * w, last[1] * h);
    ctx.stroke();
  }
  ctx.restore();
}

export function WhiteboardOverlay({
  open,
  strokes,
  localGuestId,
  localName,
  onStroke,
  onLiveStrokePreview,
  onClear,
  onClose,
}: WhiteboardOverlayProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [color, setColor] = useState<string>('#18181b');
  const [brushWidth, setBrushWidth] = useState<number>(6);
  const [activeStamp, setActiveStamp] = useState<string | null>(null);
  const drawingRef = useRef<WhiteboardStroke | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const backdropDownRef = useRef<boolean>(false);

  const repaint = (live: WhiteboardStroke | null = drawingRef.current) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const W = canvas.width;
    const H = canvas.height;

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#fdfcf8');
    grad.addColorStop(1, '#f3eee2');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(138, 102, 48, 0.34)';
    ctx.lineWidth = 3;
    ctx.strokeRect(18, 18, W - 36, H - 36);
    ctx.fillStyle = 'rgba(42, 30, 18, 0.07)';
    for (let y = 64; y < H - 32; y += 64) {
      for (let x = 64; x < W - 32; x += 64) {
        ctx.fillRect(x, y, 3, 3);
      }
    }

    for (const s of strokes) drawStrokeToCtx(ctx, s, W, H);
    if (live) drawStrokeToCtx(ctx, live, W, H);
  };

  useEffect(() => {
    if (!open) {
      drawingRef.current = null;
      activePointerIdRef.current = null;
      backdropDownRef.current = false;
      onLiveStrokePreview?.(null);
      return;
    }
    repaint();
  }, [open, strokes]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const getNormPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
    return [Number(nx.toFixed(4)), Number(ny.toFixed(4))];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (activePointerIdRef.current !== null) return;
    e.preventDefault();
    const pt = getNormPoint(e);

    if (activeStamp) {
      soundEngine.playSelect();
      const stampStroke: Omit<WhiteboardStroke, 'guestId' | 'name'> = {
        id: `wb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        color: color === BOARD_BG ? '#18181b' : color,
        width: brushWidth,
        points: [pt],
        stamp: activeStamp,
      };
      onStroke(stampStroke);
      return;
    }

    activePointerIdRef.current = e.pointerId;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture failures on synthetic / touch edge cases
    }

    const stroke: WhiteboardStroke = {
      id: `wb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      guestId: localGuestId,
      name: localName,
      color,
      width: color === BOARD_BG ? Math.max(18, brushWidth * 2.6) : brushWidth,
      points: [pt],
    };
    drawingRef.current = stroke;
    repaint(stroke);
    onLiveStrokePreview?.(stroke);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = drawingRef.current;
    if (!cur || activePointerIdRef.current !== e.pointerId) return;
    if (e.pointerType === 'mouse' && (e.buttons & 1) === 0) {
      finishStroke(e);
      return;
    }
    const pt = getNormPoint(e);
    const last = cur.points[cur.points.length - 1];
    if (last && Math.hypot(pt[0] - last[0], pt[1] - last[1]) < 0.004) return;
    cur.points.push(pt);
    if (cur.points.length >= 130) {
      // Flush long strokes seamlessly in chunks (optimistically stored immediately so zero blink!)
      const flush = { ...cur, points: [...cur.points] };
      onStroke({ id: flush.id, color: flush.color, width: flush.width, points: flush.points });
      drawingRef.current = {
        ...cur,
        id: `wb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        points: [pt],
      };
    }
    repaint(drawingRef.current);
    onLiveStrokePreview?.(drawingRef.current);
  };

  const finishStroke = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const cur = drawingRef.current;
    if (!cur) return;
    if (activePointerIdRef.current !== null && activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    drawingRef.current = null;
    // Commit optimistic stroke FIRST so it stays rendered on 2D + 3D canvases with zero blank flash!
    onStroke({
      id: cur.id,
      color: cur.color,
      width: cur.width,
      points: cur.points,
    });
    onLiveStrokePreview?.(null);
  };

  const modalNode = (
    <div
      className="mj-wb-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Parlor Back-Wall Whiteboard"
      onPointerDown={(e) => {
        backdropDownRef.current = e.target === e.currentTarget;
      }}
      onClick={(e) => {
        if (backdropDownRef.current && e.target === e.currentTarget) {
          backdropDownRef.current = false;
          onClose();
        }
      }}
    >
      <div className="mj-wb-card">
        <div className="mj-wb-head">
          <div className="mj-wb-title">
            <strong>Parlor Whiteboard · 雀館白板</strong>
            <span>Draw notes &amp; stamps live — synced on the table wall for everyone seated</span>
          </div>
          <button
            type="button"
            className="mj-icon-btn"
            onClick={onClose}
            aria-label="Close whiteboard"
          >
            <X size={16} />
          </button>
        </div>

        <canvas
          ref={canvasRef}
          width={1840}
          height={920}
          className="mj-wb-canvas"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          onLostPointerCapture={finishStroke}
          onContextMenu={(e) => e.preventDefault()}
        />

        <div className="mj-wb-tools">
          <div className="mj-wb-colors" role="radiogroup" aria-label="Marker colors">
            {COLORS.map((c) => {
              const isEraser = c.hex === BOARD_BG;
              const active = !activeStamp && color === c.hex;
              return (
                <button
                  key={c.hex}
                  type="button"
                  className={`mj-wb-swatch ${active ? 'is-active' : ''} ${isEraser ? 'is-eraser' : ''}`}
                  style={{ backgroundColor: c.hex }}
                  title={c.label}
                  aria-label={c.label}
                  onClick={() => {
                    setActiveStamp(null);
                    setColor(c.hex);
                    soundEngine.playSelect();
                  }}
                >
                  {isEraser && <Eraser size={13} color="#18181b" />}
                </button>
              );
            })}
          </div>

          <div className="mj-wb-sizes">
            {[
              { v: 3, lbl: 'S' },
              { v: 6, lbl: 'M' },
              { v: 13, lbl: 'L' },
            ].map((sz) => (
              <button
                key={sz.v}
                type="button"
                className={`mj-wb-chip ${brushWidth === sz.v ? 'is-active' : ''}`}
                onClick={() => setBrushWidth(sz.v)}
              >
                {sz.lbl}
              </button>
            ))}
          </div>

          <div className="mj-wb-stamps">
            {STAMPS.map((st) => (
              <button
                key={st}
                type="button"
                className={`mj-wb-chip ${activeStamp === st ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveStamp((prev) => (prev === st ? null : st));
                  soundEngine.playSelect();
                }}
                title={`Stamp ${st}`}
              >
                {st}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="mj-btn mj-btn--danger mj-btn--sm"
            onClick={() => {
              soundEngine.playSelect();
              onClear();
            }}
          >
            <Trash2 size={13} />
            <span>Clear</span>
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
