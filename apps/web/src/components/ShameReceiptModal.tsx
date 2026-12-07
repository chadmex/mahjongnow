import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Share2, X } from 'lucide-react';
import { formatTileShort, getStakeTier } from '@mahjongnow/engine';
import type { ClientRoomState, SeatIndex, TileKind } from '@mahjongnow/engine';
import { getTileFaceTexture } from './three/tileTextures';

interface ShameReceiptModalProps {
  open: boolean;
  room: ClientRoomState;
  onClose: () => void;
  onReplaySeed?: (seed: string, rulesetId: ClientRoomState['rulesetId']) => void;
}

function drawSerratedReceiptPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  toothW = 18,
  toothH = 10,
) {
  const cols = Math.floor(w / toothW);
  const step = w / cols;
  ctx.beginPath();
  ctx.moveTo(x, y + toothH);
  for (let i = 0; i < cols; i += 1) {
    ctx.lineTo(x + i * step + step / 2, y);
    ctx.lineTo(x + (i + 1) * step, y + toothH);
  }
  ctx.lineTo(x + w, y + h - toothH);
  for (let i = cols - 1; i >= 0; i -= 1) {
    ctx.lineTo(x + i * step + step / 2, y + h);
    ctx.lineTo(x + i * step, y + h - toothH);
  }
  ctx.closePath();
}

function drawEngravedReceiptTile(
  ctx: CanvasRenderingContext2D,
  kind: TileKind,
  x: number,
  y: number,
  w: number,
  h: number,
  highlight = false,
) {
  ctx.save();
  ctx.fillStyle = 'rgba(26, 18, 12, 0.24)';
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 4, w, h, 5);
  ctx.fill();

  const tex = getTileFaceTexture(kind, false, 1);
  const img = tex.image as HTMLCanvasElement | undefined;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.clip();
  if (img) {
    ctx.drawImage(img, x, y, w, h);
  } else {
    ctx.fillStyle = '#fbf5e8';
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = highlight ? '#b82a20' : '#bda98a';
  ctx.lineWidth = highlight ? 2.6 : 1.2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 5);
  ctx.stroke();
  ctx.restore();
}

export function ShameReceiptModal({
  open,
  room,
  onClose,
  onReplaySeed,
}: ShameReceiptModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  const result = room.hand?.result ?? null;
  const seed = room.hand?.handSeed ?? '';
  const stakeMeta = getStakeTier(room.stakeTier);

  const hostDisplay = useMemo(() => {
    if (typeof window === 'undefined') return 'MAHJONGNOW';
    return window.location.host.toUpperCase();
  }, []);

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    if (!seed) return window.location.origin;
    const params = new URLSearchParams({ seed, ruleset: room.rulesetId });
    return `${window.location.origin}/?${params.toString()}`;
  }, [seed, room.rulesetId]);

  const shareCaption = useMemo(() => {
    if (!result) return '';
    if (result.type === 'win') {
      const winner = room.seats[result.winner].name;
      const feeder = result.fromSeat !== null ? room.seats[result.fromSeat].name : null;
      const line2 = feeder
        ? `Settled by ${feeder} (Deal-In)`
        : 'Clean Self-Draw Sweep (自摸)';
      const topFans = result.fans
        .slice(0, 3)
        .map((f) => f.name)
        .join(' · ');
      return [
        `MAHJONGNOW PARLOR BILL — ${room.rulesetShortName} (${stakeMeta.chinese})`,
        `${winner}: ${result.cappedFan} ${result.unitLabel} (${result.basePoints} pts) · ${line2}`,
        topFans,
        seed ? `Replay Wall #${seed}: ${shareUrl}` : shareUrl,
      ]
        .filter(Boolean)
        .join('\n');
    }
    return `MAHJONGNOW PARLOR BILL — Exhaustive Draw (${room.rulesetShortName})\n${seed ? `Replay Wall #${seed}: ${shareUrl}` : shareUrl}`;
  }, [result, room.seats, room.rulesetShortName, stakeMeta.chinese, seed, shareUrl]);

  useEffect(() => {
    if (!open || !result || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 720;
    const H = 1280;
    canvas.width = W;
    canvas.height = H;

    // 1. Warm Charred Rosewood Backdrop (zero synthetic neon blobs)
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#16100c');
    bg.addColorStop(0.5, '#1f1611');
    bg.addColorStop(1, '#0e0a07');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle inlaid brass border on backdrop
    ctx.strokeStyle = 'rgba(212, 166, 83, 0.22)';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, W - 40, H - 40);

    // 2. Serrated 1990s Hong Kong Cha Chaan Teng / Parlor Receipt Paper
    const cardX = 52;
    const cardY = 56;
    const cardW = W - 104;
    const cardH = H - 112;

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    ctx.fillStyle = '#f5eddc';
    drawSerratedReceiptPath(ctx, cardX, cardY, cardW, cardH);
    ctx.fill();
    ctx.restore();

    // Fine carbon-paper grain texture lines
    ctx.save();
    drawSerratedReceiptPath(ctx, cardX, cardY, cardW, cardH);
    ctx.clip();
    ctx.fillStyle = 'rgba(72, 54, 34, 0.025)';
    for (let ry = cardY; ry < cardY + cardH; ry += 6) {
      ctx.fillRect(cardX, ry, cardW, 1);
    }
    ctx.restore();

    // Masthead
    ctx.fillStyle = '#1b140f';
    ctx.font = '900 32px "Noto Serif TC", Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('九龍雀館 · MAHJONGNOW', W / 2, cardY + 64);

    ctx.fillStyle = '#6e5c45';
    ctx.font = '600 17px "IBM Plex Mono", monospace';
    ctx.fillText(
      `${room.rulesetShortName.toUpperCase()} · ${stakeMeta.chinese} · HAND #${room.hand?.handNumber ?? 1}${seed ? ` · #${seed}` : ''}`,
      W / 2,
      cardY + 96,
    );

    // Double archival hairline rule
    const drawDoubleRule = (yy: number) => {
      ctx.strokeStyle = '#c5b293';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cardX + 34, yy);
      ctx.lineTo(cardX + cardW - 34, yy);
      ctx.moveTo(cardX + 34, yy + 4);
      ctx.lineTo(cardX + cardW - 34, yy + 4);
      ctx.stroke();
    };
    drawDoubleRule(cardY + 114);

    const isWin = result.type === 'win';
    const winnerName = isWin ? room.seats[result.winner].name : 'WALL EXHAUSTED';
    const feederSeat = isWin && result.fromSeat !== null ? room.seats[result.fromSeat] : null;

    // 3. Headline + Tilted Vermilion Ink Chop Stamp
    let y = cardY + 174;
    ctx.fillStyle = '#1d140f';
    ctx.font = '700 46px "Cormorant Garamond", Georgia, serif';
    ctx.fillText(isWin ? `${winnerName.slice(0, 16)}` : 'Exhaustive Draw', W / 2, y);

    y += 38;
    ctx.fillStyle = '#a8231c';
    ctx.font = '700 22px "IBM Plex Mono", monospace';
    ctx.fillText(
      isWin
        ? `${result.cappedFan} ${result.unitLabel.toUpperCase()}  ·  ${result.basePoints} PTS${result.tierLabel ? ` · ${result.tierLabel.toUpperCase()}` : ''}`
        : 'NO WINNER · WALL EMPTY',
      W / 2,
      y,
    );

    // Tilted Red Rubber Chop Box
    y += 28;
    ctx.save();
    ctx.translate(W / 2, y + 36);
    ctx.rotate(-0.025);
    ctx.strokeStyle = feederSeat ? '#b5281f' : '#1b6446';
    ctx.lineWidth = 2.6;
    ctx.strokeRect(-250, -30, 500, 62);
    ctx.strokeStyle = feederSeat ? 'rgba(181,40,31,0.35)' : 'rgba(27,100,70,0.35)';
    ctx.lineWidth = 1;
    ctx.strokeRect(-245, -25, 490, 52);

    ctx.fillStyle = feederSeat ? '#b5281f' : '#1b6446';
    ctx.font = '800 21px "IBM Plex Mono", monospace';
    ctx.fillText(
      feederSeat
        ? `放銃 SETTLED BY ${feederSeat.name.toUpperCase().slice(0, 14)}`
        : isWin
          ? '自摸 CLEAN SELF-DRAW SWEEP'
          : '流局 EXHAUSTIVE DRAW',
      0,
      -2,
    );
    ctx.fillStyle = '#5c4b37';
    ctx.font = '600 15px "IBM Plex Sans", sans-serif';
    ctx.fillText(
      feederSeat?.seatWallet?.rivalWhisper
        ? `Parlor Ledger · ${feederSeat.seatWallet.rivalWhisper}`
        : feederSeat
          ? 'Paid in full across the baize.'
          : 'All seats settled on the draw.',
      0,
      20,
    );
    ctx.restore();

    // 4. Real Engraved Tile Artwork Row
    y += 106;
    if (isWin) {
      const flatKinds: TileKind[] = [];
      for (const grp of result.melds) {
        for (const k of grp.kinds) flatKinds.push(k);
      }
      const tileW = flatKinds.length > 14 ? 54 : 60;
      const tileH = Math.round(tileW * 1.34);
      const gap = 6;
      const rows: TileKind[][] =
        flatKinds.length <= 9
          ? [flatKinds]
          : [
              flatKinds.slice(0, Math.ceil(flatKinds.length / 2)),
              flatKinds.slice(Math.ceil(flatKinds.length / 2)),
            ];

      for (const row of rows) {
        const totalW = row.length * tileW + (row.length - 1) * gap;
        let tx = W / 2 - totalW / 2;
        for (const k of row) {
          drawEngravedReceiptTile(ctx, k, tx, y, tileW, tileH, k === result.winningTile.kind);
          tx += tileW + gap;
        }
        y += tileH + 12;
      }

      ctx.fillStyle = '#755c3e';
      ctx.font = '700 15px "IBM Plex Mono", monospace';
      ctx.fillText(`WINNING TILE: ${formatTileShort(result.winningTile.kind)}`, W / 2, y + 10);
      y += 32;
    } else {
      y += 30;
    }

    // 5. Itemized Fan / Yaku Ledger
    drawDoubleRule(y);
    y += 34;

    if (isWin && result.fans.length > 0) {
      const shownFans = result.fans.slice(0, 6);
      for (const f of shownFans) {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#201812';
        ctx.font = '600 20px "IBM Plex Sans", sans-serif';
        ctx.fillText(`${f.name} · ${f.chinese}`, cardX + 40, y);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#a8231c';
        ctx.font = '700 20px "IBM Plex Mono", monospace';
        ctx.fillText(`+${f.fan} ${result.unitLabel}`, cardX + cardW - 40, y);
        y += 34;
      }
      if (result.fans.length > 6) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#7c6a53';
        ctx.font = '600 16px "IBM Plex Mono", monospace';
        ctx.fillText(`+ ${result.fans.length - 6} additional patterns`, W / 2, y);
        y += 28;
      }
    }

    // 6. Four-Wind Seat Tally
    y = Math.max(y + 12, cardY + cardH - 270);
    drawDoubleRule(y);
    y += 36;

    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const p = room.seats[s];
      const delta = result.scoreDeltas[s];
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1e1610';
      ctx.font = '700 20px "IBM Plex Mono", monospace';
      ctx.fillText(p.name.slice(0, 16), cardX + 40, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = delta > 0 ? '#186346' : delta < 0 ? '#a8231c' : '#6e5e4b';
      ctx.font = '700 20px "IBM Plex Mono", monospace';
      const deltaStr = delta > 0 ? `+${delta}` : String(delta);
      ctx.fillText(`${p.score.toLocaleString()} (${deltaStr})`, cardX + cardW - 40, y);
      y += 34;
    }

    // 7. Dynamic Host Footer
    ctx.textAlign = 'center';
    ctx.fillStyle = '#7c6a53';
    ctx.font = '600 15px "IBM Plex Mono", monospace';
    ctx.fillText(`KOWLOON PARLOR LEDGER · ${hostDisplay}`, W / 2, cardY + cardH - 34);
  }, [open, result, room, seed, stakeMeta.chinese, hostDisplay]);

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

  if (!open || !result) return null;

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `mahjongnow-bill-${seed || room.roomCode}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setDownloaded(true);
    window.setTimeout(() => setDownloaded(false), 2000);
  };

  const handleCopyShare = async () => {
    try {
      await navigator.clipboard.writeText(shareCaption);
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="mj-modal-backdrop mj-receipt-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="9:16 Parlor Bill"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-receipt-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <Share2 size={18} />
            <div>
              <h2>Parlor Settlement Bill</h2>
              <p>9:16 archival thermal receipt{seed ? ` · Wall #${seed}` : ''}</p>
            </div>
          </div>
          <button type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close receipt">
            <X size={18} />
          </button>
        </div>

        <div className="mj-receipt-preview-wrap">
          <canvas ref={canvasRef} className="mj-receipt-canvas" />
        </div>

        <div className="mj-receipt-actions">
          <button type="button" className="mj-btn mj-btn--primary" onClick={handleDownloadPng}>
            {downloaded ? <Check size={15} /> : <Download size={15} />}
            <span>{downloaded ? 'Saved 9:16 PNG' : 'Save 9:16 Bill'}</span>
          </button>
          <button type="button" className="mj-btn mj-btn--secondary" onClick={() => void handleCopyShare()}>
            {copiedText ? <Check size={15} /> : <Copy size={15} />}
            <span>{copiedText ? 'Copied Summary' : 'Copy Summary'}</span>
          </button>
          {seed && onReplaySeed && (
            <button
              type="button"
              className="mj-btn mj-btn--ghost"
              onClick={() => {
                onClose();
                onReplaySeed(seed, room.rulesetId);
              }}
            >
              <RefreshCw size={15} />
              <span>Replay Wall</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
