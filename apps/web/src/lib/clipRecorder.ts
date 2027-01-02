import { soundEngine } from './sound';

export interface ActiveClipRecorder {
  stop: () => void;
}

/**
 * Built-in 9:16 TikTok / Reels "Clip 15s" Video Recorder!
 * Crops the live 3D WebGL canvas to vertical 720×1280 + mixes Web Audio SFX,
 * stamps a clean MahjongNOW watermark, and downloads a ready-to-share .webm clip!
 */
export function startVerticalClipRecording(
  sourceCanvas: HTMLCanvasElement,
  options: {
    roomCode: string;
    rulesetName: string;
    brandTitle?: string;
    getCaption?: () => string | null;
    maxSeconds?: number;
    onTick?: (elapsedSec: number) => void;
    onComplete?: (status: 'downloaded' | 'unsupported' | 'error', message?: string) => void;
  },
): ActiveClipRecorder | null {
  if (typeof MediaRecorder === 'undefined' || typeof sourceCanvas.captureStream !== 'function') {
    options.onComplete?.('unsupported', 'Video recording requires Chrome, Edge, or Firefox.');
    return null;
  }

  const maxSec = options.maxSeconds ?? 15;
  const outCanvas = document.createElement('canvas');
  outCanvas.width = 720;
  outCanvas.height = 1280;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) {
    options.onComplete?.('error', 'Could not initialize 9:16 recording canvas.');
    return null;
  }

  let running = true;
  let rafId = 0;

  const drawFrame = () => {
    if (!running) return;
    rafId = window.requestAnimationFrame(drawFrame);

    ctx.fillStyle = '#0e0b09';
    ctx.fillRect(0, 0, outCanvas.width, outCanvas.height);

    const sw = sourceCanvas.width || 1;
    const sh = sourceCanvas.height || 1;
    // Center-crop / cover the 3D table cleanly into 9:16 vertical frame
    const scale = Math.max(outCanvas.width / sw, outCanvas.height / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (outCanvas.width - dw) / 2;
    const dy = (outCanvas.height - dh) / 2;
    ctx.drawImage(sourceCanvas, dx, dy, dw, dh);

    // Subtle top & bottom TikTok vignette + crisp watermark badge
    const topGrad = ctx.createLinearGradient(0, 0, 0, 140);
    topGrad.addColorStop(0, 'rgba(10, 8, 7, 0.72)');
    topGrad.addColorStop(1, 'rgba(10, 8, 7, 0)');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, outCanvas.width, 140);

    ctx.fillStyle = 'rgba(20, 14, 10, 0.8)';
    ctx.beginPath();
    ctx.roundRect(24, 28, 380, 52, 26);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 182, 106, 0.7)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#ffd166';
    ctx.font = '800 21px system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(`${options.brandTitle ?? '🀄 MahjongNOW'} · ${options.rulesetName}`, 42, 54);

    // Live TikTok Viral Meme Caption Banner baked into the 9:16 video!
    const liveCap = options.getCaption?.();
    if (liveCap) {
      ctx.save();
      ctx.font = '900 28px system-ui, sans-serif';
      const padX = 28;
      const textW = Math.min(outCanvas.width - 72, ctx.measureText(liveCap).width + padX * 2);
      const boxX = (outCanvas.width - textW) / 2;
      const boxY = outCanvas.height - 170;
      ctx.fillStyle = 'rgba(18, 12, 9, 0.86)';
      ctx.beginPath();
      ctx.roundRect(boxX, boxY, textW, 64, 16);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 209, 102, 0.85)';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.fillStyle = '#fff5d6';
      ctx.textAlign = 'center';
      ctx.fillText(liveCap, outCanvas.width / 2, boxY + 33, textW - 24);
      ctx.restore();
    }
  };
  drawFrame();

  const videoStream = outCanvas.captureStream(30);
  const audioStream = soundEngine.getCaptureAudioStream();
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];
  if (audioStream) {
    for (const at of audioStream.getAudioTracks()) {
      combinedTracks.push(at);
    }
  }
  const combined = new MediaStream(combinedTracks);

  const mimeCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4',
  ];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';

  let recorder: MediaRecorder;
  try {
    recorder = mimeType
      ? new MediaRecorder(combined, { mimeType, videoBitsPerSecond: 3_500_000 })
      : new MediaRecorder(combined);
  } catch {
    running = false;
    window.cancelAnimationFrame(rafId);
    options.onComplete?.('error', 'Browser declined MediaRecorder setup.');
    return null;
  }

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const startedAt = Date.now();
  const tickInterval = window.setInterval(() => {
    const elapsed = Math.min(maxSec, Math.floor((Date.now() - startedAt) / 1000));
    options.onTick?.(elapsed);
  }, 250);

  const cleanup = () => {
    running = false;
    window.cancelAnimationFrame(rafId);
    window.clearInterval(tickInterval);
    for (const vt of videoStream.getTracks()) vt.stop();
  };

  recorder.onstop = () => {
    cleanup();
    try {
      const blobType = mimeType || 'video/webm';
      const fileExt = blobType.includes('mp4') ? 'mp4' : 'webm';
      const blob = new Blob(chunks, { type: blobType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `mahjongnow-${options.roomCode.toLowerCase()}-clip.${fileExt}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      options.onComplete?.('downloaded');
    } catch {
      options.onComplete?.('error', 'Failed to export video clip.');
    }
  };

  recorder.start(300);
  const autoStopTimer = window.setTimeout(() => {
    if (recorder.state === 'recording') {
      recorder.stop();
    }
  }, maxSec * 1000);

  return {
    stop() {
      window.clearTimeout(autoStopTimer);
      if (recorder.state === 'recording') {
        recorder.stop();
      } else {
        cleanup();
      }
    },
  };
}
