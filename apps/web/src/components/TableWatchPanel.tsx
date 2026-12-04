import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Tv,
  MonitorUp,
  Play,
  Pause,
  Square,
  RefreshCw,
  Volume2,
  VolumeX,
  Maximize2,
  Minimize2,
  GripHorizontal,
  Link2,
  X,
} from 'lucide-react';
import type { RoomWatchState } from '@mahjongnow/engine';

export interface TableWatchPanelProps {
  watch: RoomWatchState;
  watchError: string | null;
  onClearWatchError: () => void;
  onSetWatch: (input: { url?: string; source?: 'screen_share'; title?: string }) => void;
  onControlWatch: (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => void;
  screenShare: {
    isHostingScreen: boolean;
    localStream: MediaStream | null;
    remoteStream: MediaStream | null;
    viewerStatus: 'idle' | 'requesting' | 'connecting' | 'live';
    screenError: string | null;
    startScreenShare: () => Promise<void>;
    stopScreenShare: () => void;
    reconnectScreen: () => void;
    clearScreenError: () => void;
  };
}

function extractYouTubeId(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.hostname.includes('youtu.be')) {
      return parsed.pathname.slice(1).split('/')[0] || null;
    }
    const v = parsed.searchParams.get('v');
    if (v) return v;
    const match = /\/(embed|shorts|live)\/([^/?]+)/.exec(parsed.pathname);
    return match?.[2] ?? null;
  } catch {
    return null;
  }
}

function getLiveWatchPosSec(watch: RoomWatchState): number {
  if (!watch.isPlaying) return Math.max(0, watch.positionSec);
  return Math.max(0, watch.positionSec + (Date.now() - watch.startedAt) / 1000);
}

type PipSize = 'sm' | 'md' | 'lg';

export function TableWatchPanel({
  watch,
  watchError,
  onClearWatchError,
  onSetWatch,
  onControlWatch,
  screenShare,
}: TableWatchPanelProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [pipSize, setPipSize] = useState<PipSize>('md');
  const [urlInput, setUrlInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [needsVideoTap, setNeedsVideoTap] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 18, y: 66 });

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytRef = useRef<HTMLIFrameElement | null>(null);
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  const active = watch.source !== 'none';
  const activeStream = screenShare.isHostingScreen
    ? screenShare.localStream
    : screenShare.remoteStream;

  // Auto-unminimize when a new video or screen share starts
  useEffect(() => {
    if (watch.source !== 'none') {
      setMinimized(false);
      setMenuOpen(false);
    }
  }, [watch.source, watch.url, watch.hostGuestId]);

  // Attach WebRTC MediaStream to <video> with mobile autoplay fallback
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (activeStream) {
      el.srcObject = activeStream;
      el.muted = screenShare.isHostingScreen || muted;
      setNeedsVideoTap(false);
      void el.play().catch(() => {
        // Browsers often block unmuted autoplay for remote streams — fall back cleanly to muted + tap-to-unmute!
        el.muted = true;
        setMuted(true);
        void el.play().catch(() => setNeedsVideoTap(true));
      });
    } else {
      el.srcObject = null;
      setNeedsVideoTap(false);
    }
  }, [activeStream, screenShare.isHostingScreen, muted]);

  const ytVideoId = useMemo(
    () => (watch.source === 'youtube' ? extractYouTubeId(watch.url) : null),
    [watch.source, watch.url],
  );

  const ytEmbedUrl = useMemo(() => {
    if (!ytVideoId) return null;
    const startSec = Math.floor(getLiveWatchPosSec(watch));
    const params = new URLSearchParams({
      enablejsapi: '1',
      autoplay: watch.isPlaying ? '1' : '0',
      start: String(startSec),
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    });
    return `https://www.youtube.com/embed/${encodeURIComponent(ytVideoId)}?${params.toString()}`;
  }, [ytVideoId]);

  const sendYtCmd = (func: string, args: unknown[] = []) => {
    const win = ytRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  };

  useEffect(() => {
    if (watch.source !== 'youtube' || !ytVideoId) return;
    const sync = () => {
      const target = getLiveWatchPosSec(watch);
      if (target > 2) sendYtCmd('seekTo', [target, true]);
      sendYtCmd(muted ? 'mute' : 'unMute');
      sendYtCmd(watch.isPlaying ? 'playVideo' : 'pauseVideo');
    };
    sync();
    const t = window.setTimeout(sync, 950);
    return () => window.clearTimeout(t);
  }, [watch.source, ytVideoId, watch.isPlaying, watch.version, muted]);

  const handleSubmitYoutube = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    onSetWatch({ url: urlInput.trim() });
    setUrlInput('');
  };

  // Smooth PiP Dragging so the user can move the theater anywhere around their Mahjong tiles
  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const nx = Math.max(8, Math.min(window.innerWidth - 240, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
    const ny = Math.max(54, Math.min(window.innerHeight - 160, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
    setPos({ x: nx, y: ny });
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragRef.current = null;
  };

  const cycleSize = () => {
    setPipSize((prev) => (prev === 'sm' ? 'md' : prev === 'md' ? 'lg' : 'sm'));
  };

  const combinedErr = watchError ?? screenShare.screenError;

  return (
    <div className="mj-media-anchor">
      <button
        type="button"
        className={`mj-media-pill ${active ? 'is-live' : ''} ${menuOpen ? 'is-open' : ''}`}
        onClick={() => {
          if (active && minimized) {
            setMinimized(false);
          } else {
            setMenuOpen((o) => !o);
          }
        }}
        aria-expanded={menuOpen}
        aria-label="Watch Together & Screen Share"
        title="Watch YouTube together or share your screen live"
      >
        <Tv size={14} />
        <span className="mj-media-pill__label">
          {watch.source === 'screen_share'
            ? 'Screen Live'
            : watch.source === 'youtube'
              ? 'Watch Party'
              : 'Watch'}
        </span>
      </button>

      {menuOpen && (
        <div
          className="mj-media-popover mj-watch-popover"
          role="dialog"
          aria-label="Watch Together & Screen Share"
        >
          <div className="mj-popover-head">
            <div className="mj-popover-title">
              <Tv size={15} />
              <span>Watch Together</span>
            </div>
            <button
              type="button"
              className="mj-icon-btn mj-icon-btn--xs"
              onClick={() => setMenuOpen(false)}
              aria-label="Close Watch menu"
            >
              <X size={14} />
            </button>
          </div>

          <div className="mj-dj-card">
            <div className="mj-dj-card__text">
              <strong>Live Screen / Tab Share</strong>
              <span>
                Share a live match, show, Twitch stream, or YouTube video in a draggable theater window while you play.
              </span>
            </div>
            {screenShare.isHostingScreen ? (
              <button
                type="button"
                className="mj-btn mj-btn--danger mj-btn--sm"
                onClick={screenShare.stopScreenShare}
              >
                <Square size={12} />
                <span>Stop Screen Share</span>
              </button>
            ) : (
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--sm"
                onClick={() => void screenShare.startScreenShare()}
              >
                <MonitorUp size={14} />
                <span>Share My Screen / Tab</span>
              </button>
            )}
          </div>

          <form className="mj-music-form" onSubmit={handleSubmitYoutube}>
            <div className="mj-music-input-wrap">
              <Link2 size={14} className="mj-music-input-icon" />
              <input
                type="url"
                className="mj-input mj-input--sm mj-music-input"
                placeholder="Paste YouTube video link…"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (watchError) onClearWatchError();
                }}
                aria-label="YouTube Watch Together URL"
              />
            </div>
            <button type="submit" className="mj-btn mj-btn--secondary mj-btn--sm">
              Watch
            </button>
          </form>

          {combinedErr && (
            <div className="mj-popover-error" role="alert">
              <span>{combinedErr}</span>
              <button
                type="button"
                className="mj-toast-close"
                onClick={() => {
                  onClearWatchError();
                  screenShare.clearScreenError();
                }}
                aria-label="Dismiss error"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {active && (
            <div className="mj-watch-menu-footer">
              <button
                type="button"
                className="mj-btn mj-btn--ghost mj-btn--sm"
                onClick={() => {
                  setMinimized(false);
                  setMenuOpen(false);
                }}
              >
                Show Theater Window
              </button>
              <button
                type="button"
                className="mj-btn mj-btn--danger mj-btn--sm"
                onClick={() => {
                  if (screenShare.isHostingScreen) screenShare.stopScreenShare();
                  else onControlWatch('stop');
                  setMenuOpen(false);
                }}
              >
                End for Table
              </button>
            </div>
          )}
        </div>
      )}

      {/* Draggable Floating PiP Watch Together Theater */}
      {active && !minimized && (
        <div
          className={`mj-watch-pip mj-watch-pip--${pipSize}`}
          style={{ left: pos.x, top: pos.y }}
          role="region"
          aria-label="Watch Together Theater"
        >
          <div
            className="mj-watch-pip__bar"
            onPointerDown={handleDragStart}
            onPointerMove={handleDragMove}
            onPointerUp={handleDragEnd}
            onPointerCancel={handleDragEnd}
            title="Drag anywhere on screen"
          >
            <div className="mj-watch-pip__title">
              <GripHorizontal size={14} className="mj-watch-grip" />
              <span>
                {watch.source === 'screen_share' ? 'LIVE' : 'WATCH'} · {watch.title}
              </span>
            </div>

            <div className="mj-watch-pip__actions">
              {watch.source === 'youtube' && (
                <>
                  <button
                    type="button"
                    className="mj-pip-btn"
                    onClick={() => onControlWatch(watch.isPlaying ? 'pause' : 'play')}
                    title={watch.isPlaying ? 'Pause for everyone' : 'Play for everyone'}
                    aria-label={watch.isPlaying ? 'Pause video' : 'Play video'}
                  >
                    {watch.isPlaying ? <Pause size={12} /> : <Play size={12} />}
                  </button>
                  <button
                    type="button"
                    className="mj-pip-btn"
                    onClick={() => {
                      sendYtCmd('seekTo', [getLiveWatchPosSec(watch), true]);
                      sendYtCmd(watch.isPlaying ? 'playVideo' : 'pauseVideo');
                    }}
                    title="Re-sync to room"
                    aria-label="Re-sync video"
                  >
                    <RefreshCw size={12} />
                  </button>
                </>
              )}

              <button
                type="button"
                className="mj-pip-btn"
                onClick={() => setMuted((m) => !m)}
                title={muted ? 'Unmute theater' : 'Mute theater'}
                aria-label={muted ? 'Unmute theater' : 'Mute theater'}
              >
                {muted ? <VolumeX size={12} /> : <Volume2 size={12} />}
              </button>

              <button
                type="button"
                className="mj-pip-btn"
                onClick={cycleSize}
                title="Resize window (Small / Medium / Large)"
                aria-label="Resize theater window"
              >
                <Maximize2 size={12} />
              </button>

              <button
                type="button"
                className="mj-pip-btn"
                onClick={() => setMinimized(true)}
                title="Minimize (keeps playing)"
                aria-label="Minimize theater window"
              >
                <Minimize2 size={12} />
              </button>

              <button
                type="button"
                className="mj-pip-btn is-close"
                onClick={() => {
                  if (screenShare.isHostingScreen) screenShare.stopScreenShare();
                  else onControlWatch('stop');
                }}
                title="Close Watch Together for everyone"
                aria-label="Stop Watch Together"
              >
                <X size={12} />
              </button>
            </div>
          </div>

          <div className="mj-watch-pip__stage">
            {watch.source === 'screen_share' ? (
              activeStream ? (
                <>
                  <video
                    ref={videoRef}
                    className="mj-watch-video"
                    autoPlay
                    playsInline
                    controls={!screenShare.isHostingScreen}
                    muted={screenShare.isHostingScreen || muted}
                  />
                  {needsVideoTap && (
                    <button
                      type="button"
                      className="mj-watch-tap-play"
                      onClick={() => {
                        const el = videoRef.current;
                        if (el) {
                          el.muted = false;
                          setMuted(false);
                          void el.play().then(() => setNeedsVideoTap(false)).catch(() => {});
                        }
                      }}
                    >
                      <Play size={16} />
                      <span>Tap to Play Screen</span>
                    </button>
                  )}
                </>
              ) : (
                <div className="mj-watch-connecting">
                  <span>
                    {screenShare.viewerStatus === 'connecting'
                      ? `Handshaking video with ${watch.updatedBy}…`
                      : `Connecting to ${watch.updatedBy}’s live screen…`}
                  </span>
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    onClick={screenShare.reconnectScreen}
                  >
                    <RefreshCw size={12} />
                    <span>Retry Stream</span>
                  </button>
                </div>
              )
            ) : ytEmbedUrl ? (
              <iframe
                ref={ytRef}
                className="mj-watch-iframe"
                title="Watch Together YouTube"
                src={ytEmbedUrl}
                allow="autoplay; encrypted-media; fullscreen"
                allowFullScreen
                frameBorder="0"
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
