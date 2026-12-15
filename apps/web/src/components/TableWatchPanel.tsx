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
  const [pipSize, setPipSize] = useState<PipSize>(() =>
    typeof window !== 'undefined' && (window.innerWidth <= 680 || window.innerHeight <= 500)
      ? 'sm'
      : 'md',
  );
  const [urlInput, setUrlInput] = useState('');
  const [muted, setMuted] = useState(false);
  const [needsVideoTap, setNeedsVideoTap] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 18, y: 66 });

  const anchorRef = useRef<HTMLDivElement | null>(null);
  const pipRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const ytRef = useRef<HTMLIFrameElement | null>(null);
  const ytReadyRef = useRef(false);
  const watchRef = useRef(watch);
  watchRef.current = watch;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const dragRef = useRef<{ startX: number; startY: number; origX: number; origY: number } | null>(
    null,
  );

  // Outside-click & Escape dismiss when Watch menu popover is open
  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (anchorRef.current && target && !anchorRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [menuOpen]);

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

  // Bind WebRTC MediaStream to <video> ONLY when stream or host role changes (never on mute toggle!)
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (activeStream) {
      if (el.srcObject !== activeStream) {
        el.srcObject = activeStream;
      }
      el.muted = screenShare.isHostingScreen || mutedRef.current;
      setNeedsVideoTap(false);
      void el.play().catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        // Browsers often block unmuted autoplay for remote streams — fall back cleanly to muted + tap-to-unmute!
        el.muted = true;
        setMuted(true);
        void el.play().catch((e2: unknown) => {
          if (e2 instanceof Error && e2.name === 'AbortError') return;
          setNeedsVideoTap(true);
        });
      });
    } else {
      el.srcObject = null;
      setNeedsVideoTap(false);
    }
  }, [activeStream, screenShare.isHostingScreen, watch.source]);

  // Separate effect for toggling local mute without reloading <video> or fighting AbortError!
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeStream) return;
    el.muted = screenShare.isHostingScreen || muted;
    if (el.paused) {
      void el.play().catch((err: unknown) => {
        if (err instanceof Error && err.name === 'AbortError') return;
        if (!el.muted) {
          el.muted = true;
          setMuted(true);
        }
      });
    }
  }, [muted, screenShare.isHostingScreen, activeStream, watch.source]);

  // Re-ensure video keeps playing smoothly if restored from minimized
  useEffect(() => {
    if (!minimized && activeStream && videoRef.current && videoRef.current.paused) {
      void videoRef.current.play().catch(() => {});
    }
  }, [minimized, activeStream]);

  // Clamp PiP position inside viewport on resize / size cycle (only when active!)
  useEffect(() => {
    if (!active) return;
    const clampPos = () => {
      const rect = pipRef.current?.getBoundingClientRect();
      const w = rect?.width || 240;
      const h = rect?.height || 160;
      setPos((p) => ({
        x: Math.max(8, Math.min(Math.max(8, window.innerWidth - w - 8), p.x)),
        y: Math.max(54, Math.min(Math.max(54, window.innerHeight - h - 8), p.y)),
      }));
    };
    clampPos();
    window.addEventListener('resize', clampPos);
    return () => window.removeEventListener('resize', clampPos);
  }, [pipSize, active, minimized]);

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
    ytReadyRef.current = false;
  }, [ytVideoId, watch.source]);

  // Listen for YouTube 'onReady' handshake strictly when YouTube watch party is active
  useEffect(() => {
    if (watch.source !== 'youtube') return;
    const onMessage = (ev: MessageEvent) => {
      if (typeof ev.data !== 'string') return;
      if (!ytRef.current?.contentWindow || ev.source !== ytRef.current.contentWindow) return;
      let parsed: { event?: string } | null = null;
      try {
        parsed = JSON.parse(ev.data) as { event?: string };
      } catch {
        return;
      }
      if (parsed?.event === 'onReady' && watchRef.current.source === 'youtube') {
        ytReadyRef.current = true;
        const target = getLiveWatchPosSec(watchRef.current);
        if (target > 2) sendYtCmd('seekTo', [target, true]);
        sendYtCmd(mutedRef.current ? 'mute' : 'unMute');
        sendYtCmd(watchRef.current.isPlaying ? 'playVideo' : 'pauseVideo');
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [watch.source]);

  useEffect(() => {
    if (watch.source !== 'youtube' || !ytVideoId || !ytReadyRef.current) return;
    const target = getLiveWatchPosSec(watch);
    if (target > 2) sendYtCmd('seekTo', [target, true]);
    sendYtCmd(mutedRef.current ? 'mute' : 'unMute');
    sendYtCmd(watch.isPlaying ? 'playVideo' : 'pauseVideo');
  }, [watch.source, ytVideoId, watch.isPlaying, watch.version]);

  useEffect(() => {
    if (watch.source !== 'youtube' || !ytVideoId) return;
    sendYtCmd(muted ? 'mute' : 'unMute');
  }, [watch.source, ytVideoId, muted]);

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
    const rect = pipRef.current?.getBoundingClientRect();
    const w = rect?.width || 240;
    const h = rect?.height || 160;
    const maxX = Math.max(8, window.innerWidth - w - 8);
    const maxY = Math.max(54, window.innerHeight - h - 8);
    const nx = Math.max(8, Math.min(maxX, dragRef.current.origX + (e.clientX - dragRef.current.startX)));
    const ny = Math.max(54, Math.min(maxY, dragRef.current.origY + (e.clientY - dragRef.current.startY)));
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
    <div ref={anchorRef} className="mj-media-anchor mj-media-anchor--watch">
      <button
        type="button"
        data-media-trigger="watch"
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

      {/* Draggable Floating PiP Watch Together Theater — stay mounted in DOM while minimized so <video> / YouTube NEVER lose stream or restart! */}
      {active && (
        <div
          ref={pipRef}
          className={`mj-watch-pip mj-watch-pip--${pipSize} ${minimized ? 'is-hidden-keep-audio' : ''}`}
          style={{ left: pos.x, top: pos.y }}
          role="region"
          aria-label="Watch Together Theater"
          aria-hidden={minimized}
          inert={minimized}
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
                  if (screenShare.isHostingScreen) {
                    screenShare.stopScreenShare();
                  } else {
                    // Viewers closing their PiP mute & hide it locally instead of nuking the stream for everyone!
                    setMuted(true);
                    setMinimized(true);
                  }
                }}
                title={
                  screenShare.isHostingScreen
                    ? 'Stop Screen Share for everyone'
                    : 'Hide Theater (open Watch menu to End for Table)'
                }
                aria-label={
                  screenShare.isHostingScreen ? 'Stop Screen Share' : 'Hide Watch Together window'
                }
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
                      ? `Tuning in to ${watch.updatedBy}’s screen…`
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
                key={ytVideoId ?? watch.url}
                ref={ytRef}
                className="mj-watch-iframe"
                title="Watch Together YouTube"
                src={ytEmbedUrl}
                allow="autoplay; encrypted-media; fullscreen"
                allowFullScreen
                frameBorder="0"
                onLoad={() => {
                  const win = ytRef.current?.contentWindow;
                  if (win) {
                    win.postMessage(JSON.stringify({ event: 'listening', id: 2 }), '*');
                  }
                }}
              />
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
