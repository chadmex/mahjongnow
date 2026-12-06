import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, RefreshCw, Share2, X } from 'lucide-react';
import { formatTileShort } from '@mahjongnow/engine';
import type { ClientRoomState, SeatIndex, TileKind } from '@mahjongnow/engine';

interface ShameReceiptModalProps {
  open: boolean;
  room: ClientRoomState;
  onClose: () => void;
  onReplaySeed?: (seed: string, rulesetId: ClientRoomState['rulesetId']) => void;
}

const TILE_GLYPHS: Partial<Record<TileKind, { main: string; sub: string; color: string }>> = {
  E: { main: '東', sub: 'E', color: '#1a202c' },
  S: { main: '南', sub: 'S', color: '#1a202c' },
  W: { main: '西', sub: 'W', color: '#1a202c' },
  N: { main: '北', sub: 'N', color: '#1a202c' },
  C: { main: '中', sub: 'R', color: '#c53030' },
  F: { main: '發', sub: 'G', color: '#276749' },
  B: { main: '白', sub: 'W', color: '#2b6cb0' },
};

const WAN_ZH = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];

function drawReceiptTile(
  ctx: CanvasRenderingContext2D,
  kind: TileKind,
  x: number,
  y: number,
  w: number,
  h: number,
  highlight = false,
) {
  ctx.save();
  // Drop shadow
  ctx.fillStyle = 'rgba(0,0,0,0.34)';
  ctx.beginPath();
  ctx.roundRect(x + 2, y + 4, w, h, 6);
  ctx.fill();

  // Tile body
  ctx.fillStyle = highlight ? '#fffbeb' : '#fdfbf4';
  ctx.strokeStyle = highlight ? '#d97706' : '#c8bca6';
  ctx.lineWidth = highlight ? 2.5 : 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 6);
  ctx.fill();
  ctx.stroke();

  const honor = TILE_GLYPHS[kind];
  if (honor) {
    ctx.fillStyle = honor.color;
    ctx.font = `800 ${Math.round(w * 0.62)}px "Noto Serif SC", Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(honor.main, x + w / 2, y + h * 0.56);
  } else {
    const rank = Number(kind[0]);
    const suit = kind[1];
    const color = suit === 'm' ? '#c53030' : suit === 'p' ? '#1e4e8c' : '#226f48';
    ctx.fillStyle = color;
    ctx.font = `900 ${Math.round(w * 0.44)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(rank), x + w / 2, y + h * 0.34);

    ctx.font = `700 ${Math.round(w * 0.34)}px "Noto Serif SC", Georgia, serif`;
    const suitChar = suit === 'm' ? (WAN_ZH[rank - 1] ?? '萬') : suit === 'p' ? '筒' : '索';
    ctx.fillText(suitChar, x + w / 2, y + h * 0.72);
  }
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

  const shareUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'https://mahjongnow.vercel.app';
    if (!seed) return window.location.origin;
    const params = new URLSearchParams({ seed, ruleset: room.rulesetId });
    return `${window.location.origin}/?${params.toString()}`;
  }, [seed, room.rulesetId]);

  const shareCaption = useMemo(() => {
    if (!result) return '';
    if (result.type === 'win') {
      const winner = room.seats[result.winner].name;
      const feeder = result.fromSeat !== null ? room.seats[result.fromSeat].name : null;
      const roast = feeder
        ? `💸 Sponsored by ${feeder} (放銃 Deal-In!)`
        : `👑 Self-Draw Clean Sweep (自摸)!`;
      const topFans = result.fans
        .slice(0, 3)
        .map((f) => f.name)
        .join(' · ');
      return [
        `🧾 MAHJONGNOW RECEIPT — ${room.rulesetShortName}`,
        `🏆 ${winner} won ${result.cappedFan} ${result.unitLabel} (${result.basePoints} pts)!`,
        roast,
        topFans ? `🀄 ${topFans}` : '',
        seed ? `🔁 Replay this exact wall (#${seed}): ${shareUrl}` : shareUrl,
      ]
        .filter(Boolean)
        .join('\n');
    }
    return `🧾 MAHJONGNOW — Exhaustive Draw in ${room.rulesetShortName}!\n${seed ? `🔁 Replay Wall #${seed}: ${shareUrl}` : shareUrl}`;
  }, [result, room.seats, room.rulesetShortName, seed, shareUrl]);

  useEffect(() => {
    if (!open || !result || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 720;
    const H = 1280;
    canvas.width = W;
    canvas.height = H;

    // 1. Deep Kowloon Parlor backdrop gradient
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#101916');
    bg.addColorStop(0.5, '#13241d');
    bg.addColorStop(1, '#0a100e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle neon glow accents
    const glow1 = ctx.createRadialGradient(140, 140, 20, 140, 140, 320);
    glow1.addColorStop(0, 'rgba(218, 60, 74, 0.24)');
    glow1.addColorStop(1, 'rgba(218, 60, 74, 0)');
    ctx.fillStyle = glow1;
    ctx.fillRect(0, 0, W, 500);

    const glow2 = ctx.createRadialGradient(580, 1080, 20, 580, 1080, 340);
    glow2.addColorStop(0, 'rgba(229, 179, 76, 0.22)');
    glow2.addColorStop(1, 'rgba(229, 179, 76, 0)');
    ctx.fillStyle = glow2;
    ctx.fillRect(0, 700, W, 580);

    // 2. Thermal Receipt Paper Card
    const cardX = 48;
    const cardY = 64;
    const cardW = W - 96;
    const cardH = H - 148;
    ctx.fillStyle = '#fbf6ea';
    ctx.beginPath();
    ctx.roundRect(cardX, cardY, cardW, cardH, 24);
    ctx.fill();

    // Decorative serrated receipt teeth top/bottom border accent
    ctx.strokeStyle = '#d4c4a2';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.beginPath();
    ctx.moveTo(cardX + 28, cardY + 114);
    ctx.lineTo(cardX + cardW - 28, cardY + 114);
    ctx.stroke();
    ctx.setLineDash([]);

    // Header brand
    ctx.fillStyle = '#1b1a17';
    ctx.font = '900 38px Georgia, serif';
    ctx.textAlign = 'center';
    ctx.fillText('🀄 MAHJONGNOW PARLOR', W / 2, cardY + 58);

    ctx.fillStyle = '#6b5f4b';
    ctx.font = '700 20px monospace';
    ctx.fillText(
      `${room.rulesetShortName.toUpperCase()}  ·  HAND #${room.hand?.handNumber ?? 1}${seed ? `  ·  WALL #${seed}` : ''}`,
      W / 2,
      cardY + 94,
    );

    const isWin = result.type === 'win';
    const winnerName = isWin ? room.seats[result.winner].name : 'WALL EXHAUSTED';
    const feederName =
      isWin && result.fromSeat !== null ? room.seats[result.fromSeat].name : null;

    // 3. Headline stamp
    let y = cardY + 178;
    ctx.fillStyle = isWin ? '#9b1c1c' : '#4a5568';
    ctx.font = '900 50px system-ui, sans-serif';
    ctx.fillText(isWin ? `${winnerName.slice(0, 14)} WINS!` : 'EXHAUSTIVE DRAW', W / 2, y);

    y += 46;
    ctx.fillStyle = '#1f2937';
    ctx.font = '800 28px monospace';
    ctx.fillText(
      isWin
        ? `${result.cappedFan} ${result.unitLabel.toUpperCase()}  ·  ${result.basePoints} PTS${result.tierLabel ? ` (${result.tierLabel})` : ''}`
        : 'NOBODY ESCAPED THE WALL',
      W / 2,
      y,
    );

    // 4. Feeder Shame Stamp Box!
    y += 38;
    ctx.save();
    ctx.fillStyle = feederName ? '#fee2e2' : '#fef3c7';
    ctx.strokeStyle = feederName ? '#dc2626' : '#d97706';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(cardX + 34, y, cardW - 68, 86, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = feederName ? '#b91c1c' : '#92400e';
    ctx.font = '900 25px system-ui, sans-serif';
    ctx.fillText(
      feederName
        ? `💸 SPONSORED BY ${feederName.toUpperCase()} (放銃)`
        : isWin
          ? '👑 SELF-DRAW CLEAN SWEEP (自摸!)'
          : '⚖️ TENPAI SPLIT / WALL EXHAUSTED',
      W / 2,
      y + 38,
    );
    ctx.fillStyle = '#57534e';
    ctx.font = '600 18px system-ui, sans-serif';
    ctx.fillText(
      feederName
        ? 'Thank you for your generous tile donation 🙏'
        : isWin
          ? 'Everyone at the table pays up!'
          : 'Try replaying this exact wall with friends!',
      W / 2,
      y + 68,
    );
    ctx.restore();

    // 5. Winning Tiles Row
    y += 126;
    if (isWin) {
      const flatKinds: TileKind[] = [];
      for (const grp of result.melds) {
        for (const k of grp.kinds) flatKinds.push(k);
      }
      const maxCols = Math.min(flatKinds.length, 9);
      const tileW = flatKinds.length > 14 ? 52 : 58;
      const tileH = Math.round(tileW * 1.32);
      const gap = 6;

      // Render up to 2 rows neatly
      const rows: TileKind[][] =
        flatKinds.length <= 9
          ? [flatKinds]
          : [flatKinds.slice(0, Math.ceil(flatKinds.length / 2)), flatKinds.slice(Math.ceil(flatKinds.length / 2))];

      for (const row of rows) {
        const totalW = row.length * tileW + (row.length - 1) * gap;
        let tx = W / 2 - totalW / 2;
        for (const k of row) {
          drawReceiptTile(ctx, k, tx, y, tileW, tileH, k === result.winningTile.kind);
          tx += tileW + gap;
        }
        y += tileH + 12;
      }

      // Winning tile label
      ctx.fillStyle = '#92400e';
      ctx.font = '700 17px monospace';
      ctx.fillText(`WINNING TILE: ${formatTileShort(result.winningTile.kind)}`, W / 2, y + 12);
      y += 38;
    } else {
      y += 40;
    }

    // 6. Itemized Fan / Yaku Receipt Lines
    ctx.strokeStyle = '#d4c4a2';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(cardX + 34, y);
    ctx.lineTo(cardX + cardW - 34, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 32;

    if (isWin && result.fans.length > 0) {
      const shownFans = result.fans.slice(0, 6);
      for (const f of shownFans) {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1c1917';
        ctx.font = '700 22px system-ui, sans-serif';
        ctx.fillText(`${f.name} ${f.chinese}`, cardX + 42, y);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#9b1c1c';
        ctx.font = '800 22px monospace';
        ctx.fillText(`+${f.fan} ${result.unitLabel}`, cardX + cardW - 42, y);
        y += 36;
      }
      if (result.fans.length > 6) {
        ctx.textAlign = 'center';
        ctx.fillStyle = '#78716c';
        ctx.font = '600 18px monospace';
        ctx.fillText(`+ ${result.fans.length - 6} more patterns`, W / 2, y);
        y += 30;
      }
    }

    // 7. Scoreboard Ledger
    y = Math.max(y + 12, cardY + cardH - 290);
    ctx.strokeStyle = '#d4c4a2';
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(cardX + 34, y);
    ctx.lineTo(cardX + cardW - 34, y);
    ctx.stroke();
    ctx.setLineDash([]);
    y += 34;

    for (const s of [0, 1, 2, 3] as SeatIndex[]) {
      const p = room.seats[s];
      const delta = result.scoreDeltas[s];
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1c1917';
      ctx.font = '700 22px monospace';
      ctx.fillText(p.name.slice(0, 16), cardX + 44, y);

      ctx.textAlign = 'right';
      ctx.fillStyle = delta > 0 ? '#15803d' : delta < 0 ? '#b91c1c' : '#57534e';
      ctx.font = '800 22px monospace';
      const deltaStr = delta > 0 ? `+${delta}` : String(delta);
      ctx.fillText(`${p.score} (${deltaStr})`, cardX + cardW - 44, y);
      y += 36;
    }

    // 8. Footer Watermark
    ctx.textAlign = 'center';
    ctx.fillStyle = '#78716c';
    ctx.font = '700 18px monospace';
    ctx.fillText('PLAY FREE IN BROWSER · MAHJONGNOW.VERCEL.APP', W / 2, cardY + cardH - 34);
  }, [open, result, room, seed]);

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
    a.download = `mahjongnow-receipt-${seed || room.roomCode}.png`;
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
      aria-label="9:16 Shame Receipt"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="mj-modal mj-receipt-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <Share2 size={18} />
            <div>
              <h2>9:16 Parlor Receipt</h2>
              <p>Post straight to Stories, TikTok, or group chat{seed ? ` · Wall #${seed}` : ''}</p>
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
            <span>{downloaded ? 'Saved 9:16 PNG!' : 'Save 9:16 Image'}</span>
          </button>
          <button type="button" className="mj-btn mj-btn--secondary" onClick={() => void handleCopyShare()}>
            {copiedText ? <Check size={15} /> : <Copy size={15} />}
            <span>{copiedText ? 'Copied Roast + Link!' : 'Copy Roast + Link'}</span>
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
              <span>Replay Wall #{seed}</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
