import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Music,
  Play,
  Pause,
  Square,
  Volume2,
  VolumeX,
  Radio,
  Link2,
  RefreshCw,
  ExternalLink,
  Cast,
  X,
} from 'lucide-react';
import type { AmbientPresetId, RoomMusicState } from '@mahjongnow/engine';
import { AMBIENT_STATIONS, ambientRadio } from '../lib/ambientRadio';

const FEATURED_SOUNDCLOUD_TRACKS = [
  {
    url: 'https://soundcloud.com/user-659932746/lbi-jumping-machine-tiao-lou?in=mhh-476601951/sets/top-chinese-songs-2026-best',
    title: 'LBI — 跳樓機 Jumping Machine',
    subtitle: 'Top Chinese Songs 2026 · Default Table Playlist',
  },
];

export interface TableMusicPanelProps {
  music: RoomMusicState;
  musicError: string | null;
  onClearMusicError: () => void;
  onSetMusic: (input: {
    url?: string;
    presetId?: AmbientPresetId;
    title?: string;
    source?: 'tab_stream';
  }) => void;
  onControlMusic: (command: 'play' | 'pause' | 'seek' | 'stop', positionSec?: number) => void;
  tabDj: {
    isDj: boolean;
    isListening: boolean;
    streamError: string | null;
    needsAudioUnlock: boolean;
    startTabShare: () => Promise<void>;
    stopTabShare: () => void;
    setListenerVolume: (vol: number, muted: boolean) => void;
    unlockListenerAudio: () => void;
    clearStreamError: () => void;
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

function buildSpotifyEmbedUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    const match = /^\/(?:intl-[a-z-]+\/)?(track|playlist|album|episode)\/([a-zA-Z0-9]+)/.exec(
      parsed.pathname,
    );
    if (!match) return null;
    return `https://open.spotify.com/embed/${match[1]!}/${match[2]!}?utm_source=generator&theme=0`;
  } catch {
    return null;
  }
}

function getLivePositionSec(music: RoomMusicState): number {
  if (!music.isPlaying) return Math.max(0, music.positionSec);
  return Math.max(0, music.positionSec + (Date.now() - music.startedAt) / 1000);
}

export function TableMusicPanel({
  music,
  musicError,
  onClearMusicError,
  onSetMusic,
  onControlMusic,
  tabDj,
}: TableMusicPanelProps) {
  const [open, setOpen] = useState(false);
  const [urlInput, setUrlInput] = useState('');
  const [localVolume, setLocalVolume] = useState(0.55);
  const [localMuted, setLocalMuted] = useState(false);

  const scIframeRef = useRef<HTMLIFrameElement | null>(null);
  const ytIframeRef = useRef<HTMLIFrameElement | null>(null);
  const localVolRef = useRef({ vol: localVolume, muted: localMuted });
  localVolRef.current = { vol: localVolume, muted: localMuted };

  const soundCloudEmbedSrc = useMemo(() => {
    if (music.source !== 'soundcloud' || !music.url) return null;
    const params = new URLSearchParams({
      url: music.url,
      auto_play: music.isPlaying ? 'true' : 'false',
      color: '#d86634',
      hide_related: 'true',
      show_comments: 'false',
      show_user: 'true',
      show_reposts: 'false',
      show_teaser: 'false',
      visual: 'false',
    });
    return `https://w.soundcloud.com/player/?${params.toString()}`;
  }, [music.source, music.url]);

  const spotifyEmbedSrc = useMemo(() => {
    if (music.source !== 'spotify' || !music.url) return null;
    return buildSpotifyEmbedUrl(music.url);
  }, [music.source, music.url]);

  const youtubeVideoId = useMemo(
    () => (music.source === 'youtube' ? extractYouTubeId(music.url) : null),
    [music.source, music.url],
  );

  const youtubeEmbedSrc = useMemo(() => {
    if (!youtubeVideoId) return null;
    const startSec = Math.floor(getLivePositionSec(music));
    const params = new URLSearchParams({
      enablejsapi: '1',
      autoplay: music.isPlaying ? '1' : '0',
      start: String(startSec),
      rel: '0',
      modestbranding: '1',
      playsinline: '1',
      origin: typeof window !== 'undefined' ? window.location.origin : '',
    });
    return `https://www.youtube.com/embed/${encodeURIComponent(youtubeVideoId)}?${params.toString()}`;
  }, [youtubeVideoId]);

  const sendScCommand = (method: string, value?: number) => {
    const win = scIframeRef.current?.contentWindow;
    if (!win) return;
    const payload = value !== undefined ? { method, value } : { method };
    win.postMessage(JSON.stringify(payload), '*');
  };

  const sendYtCommand = (func: string, args: unknown[] = []) => {
    const win = ytIframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
  };

  // Sync personal volume to Ambient Radio & Live Tab DJ Listener
  useEffect(() => {
    ambientRadio.setVolume(localVolume, localMuted);
    tabDj.setListenerVolume(localVolume, localMuted);
  }, [localVolume, localMuted, tabDj]);

  // Sync Ambient Parlor Radio with room music state
  useEffect(() => {
    if (music.source === 'ambient' && music.presetId && music.isPlaying) {
      const stepOffset = Math.floor(getLivePositionSec(music) / 3.2);
      ambientRadio.start(music.presetId, stepOffset);
    } else {
      ambientRadio.stop();
    }
  }, [music.source, music.presetId, music.isPlaying, music.version]);

  useEffect(() => {
    return () => {
      ambientRadio.stop();
    };
  }, []);

  // Sync SoundCloud Widget play / pause / seek (decoupled from volume slider to prevent stutter!)
  useEffect(() => {
    if (music.source !== 'soundcloud') return;
    const applySync = () => {
      const { vol, muted } = localVolRef.current;
      sendScCommand('setVolume', muted ? 0 : Math.round(vol * 100));
      const targetMs = Math.round(getLivePositionSec(music) * 1000);
      if (targetMs > 1500) {
        sendScCommand('seekTo', targetMs);
      }
      sendScCommand(music.isPlaying ? 'play' : 'pause');
    };
    applySync();
    const retry = window.setTimeout(applySync, 900);
    return () => window.clearTimeout(retry);
  }, [music.source, music.url, music.isPlaying, music.version]);

  // Smooth volume-only update for SoundCloud (zero seekTo!)
  useEffect(() => {
    if (music.source !== 'soundcloud') return;
    sendScCommand('setVolume', localMuted ? 0 : Math.round(localVolume * 100));
  }, [music.source, localVolume, localMuted]);

  // Sync YouTube IFrame play / pause / seek (decoupled from volume slider!)
  useEffect(() => {
    if (music.source !== 'youtube' || !youtubeVideoId) return;
    const applySync = () => {
      const { vol, muted } = localVolRef.current;
      sendYtCommand('setVolume', [muted ? 0 : Math.round(vol * 100)]);
      const targetSec = getLivePositionSec(music);
      if (targetSec > 2) {
        sendYtCommand('seekTo', [targetSec, true]);
      }
      sendYtCommand(music.isPlaying ? 'playVideo' : 'pauseVideo');
    };
    applySync();
    const retry = window.setTimeout(applySync, 1000);
    return () => window.clearTimeout(retry);
  }, [music.source, youtubeVideoId, music.isPlaying, music.version]);

  // Smooth volume-only update for YouTube (zero seekTo!)
  useEffect(() => {
    if (music.source !== 'youtube' || !youtubeVideoId) return;
    sendYtCommand('setVolume', [localMuted ? 0 : Math.round(localVolume * 100)]);
  }, [music.source, youtubeVideoId, localVolume, localMuted]);

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    onSetMusic({ url: urlInput.trim() });
    setUrlInput('');
  };

  const handleManualSync = () => {
    const pos = getLivePositionSec(music);
    if (music.source === 'soundcloud') {
      sendScCommand('setVolume', localMuted ? 0 : Math.round(localVolume * 100));
      sendScCommand('seekTo', Math.round(pos * 1000));
      sendScCommand(music.isPlaying ? 'play' : 'pause');
    } else if (music.source === 'youtube') {
      sendYtCommand('setVolume', [localMuted ? 0 : Math.round(localVolume * 100)]);
      sendYtCommand('seekTo', [pos, true]);
      sendYtCommand(music.isPlaying ? 'playVideo' : 'pauseVideo');
    } else if (music.source === 'ambient' && music.presetId && music.isPlaying) {
      ambientRadio.start(music.presetId, Math.floor(pos / 3.2));
    } else if (music.source === 'tab_stream') {
      tabDj.unlockListenerAudio();
    }
  };

  const hasTrack = music.source !== 'none';
  const combinedError = musicError ?? tabDj.streamError;

  const sourceLabel =
    music.source === 'tab_stream'
      ? 'Live DJ Tab'
      : music.source === 'spotify_jam'
        ? 'Spotify Jam'
        : music.source === 'spotify'
          ? 'Spotify'
          : music.source === 'soundcloud'
            ? 'SoundCloud'
            : music.source === 'youtube'
              ? 'YouTube'
              : 'Parlor Radio';

  return (
    <div className="mj-media-anchor">
      <button
        type="button"
        className={`mj-media-pill ${hasTrack && music.isPlaying ? 'is-live' : ''} ${tabDj.needsAudioUnlock ? 'is-warn' : ''} ${open ? 'is-open' : ''}`}
        onClick={() => {
          if (music.source === 'tab_stream' && !tabDj.isDj && tabDj.needsAudioUnlock) {
            tabDj.unlockListenerAudio();
            return;
          }
          setOpen((o) => !o);
        }}
        aria-expanded={open}
        aria-label="Table Music Player"
        title={
          tabDj.needsAudioUnlock
            ? 'Tap to unlock live DJ audio'
            : hasTrack
              ? `Table Music: ${music.title}`
              : 'Shared Table Music (Spotify / SoundCloud / Live DJ)'
        }
      >
        <Music size={14} />
        <span className="mj-media-pill__label">
          {tabDj.needsAudioUnlock
            ? 'Tap DJ'
            : music.source === 'tab_stream'
              ? 'Live DJ'
              : music.source === 'spotify_jam'
                ? 'Spotify Jam'
                : hasTrack
                  ? music.isPlaying
                    ? 'Music'
                    : 'Paused'
                  : 'Music'}
        </span>
        {hasTrack && music.isPlaying && (
          <span className="mj-eq-bars" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        )}
      </button>

      {/* Keep embeds alive in DOM with 1px keep-alive (NO visibility:hidden so Chrome never pauses audio!) */}
      <div
        className={`mj-media-popover mj-music-popover ${open ? 'is-visible' : 'is-hidden-keep-audio'}`}
        role="dialog"
        aria-label="Shared Table Music"
      >
        <div className="mj-popover-head">
          <div className="mj-popover-title">
            <Music size={15} />
            <span>Shared Table Music</span>
          </div>
          <button
            type="button"
            className="mj-icon-btn mj-icon-btn--xs"
            onClick={() => setOpen(false)}
            aria-label="Close music panel"
          >
            <X size={14} />
          </button>
        </div>

        {/* #1 BEST OPTION: Stream ANY Spotify / YouTube / Apple Music browser tab live over WebRTC */}
        <div className="mj-dj-card">
          <div className="mj-dj-card__text">
            <strong>Live DJ — Stream Your Spotify / YouTube Tab</strong>
            <span>
              Zero embed blocks. Friends hear your exact music in real-time stereo without needing Spotify Premium.
            </span>
          </div>
          {tabDj.isDj ? (
            <button
              type="button"
              className="mj-btn mj-btn--danger mj-btn--sm"
              onClick={tabDj.stopTabShare}
            >
              <Square size={12} />
              <span>Stop DJ Stream</span>
            </button>
          ) : (
            <button
              type="button"
              className="mj-btn mj-btn--primary mj-btn--sm"
              onClick={() => void tabDj.startTabShare()}
            >
              <Cast size={13} />
              <span>Stream Tab Audio</span>
            </button>
          )}
        </div>

        {/* Listener unlock button if browser blocked WebRTC autoplay */}
        {music.source === 'tab_stream' && !tabDj.isDj && tabDj.needsAudioUnlock && (
          <button
            type="button"
            className="mj-btn mj-btn--gold mj-btn--sm"
            onClick={tabDj.unlockListenerAudio}
          >
            <Volume2 size={14} />
            <span>Tap to Hear {music.updatedBy}’s Music Stream</span>
          </button>
        )}

        {/* Now Playing Bar */}
        {hasTrack && (
          <div className="mj-now-playing">
            <div className="mj-now-playing__info">
              <span className="mj-now-playing__source">
                {sourceLabel}
                {music.updatedBy ? ` · by ${music.updatedBy}` : ''}
              </span>
              <strong className="mj-now-playing__title">{music.title}</strong>
            </div>

            <div className="mj-now-playing__controls">
              {music.source !== 'tab_stream' && music.source !== 'spotify_jam' && (
                <>
                  <button
                    type="button"
                    className="mj-icon-btn"
                    onClick={() => onControlMusic(music.isPlaying ? 'pause' : 'play')}
                    aria-label={music.isPlaying ? 'Pause for table' : 'Play for table'}
                    title={music.isPlaying ? 'Pause for everyone' : 'Play for everyone'}
                  >
                    {music.isPlaying ? <Pause size={14} /> : <Play size={14} />}
                  </button>
                  <button
                    type="button"
                    className="mj-icon-btn"
                    onClick={handleManualSync}
                    aria-label="Sync audio to table"
                    title="Re-sync audio"
                  >
                    <RefreshCw size={14} />
                  </button>
                </>
              )}
              <button
                type="button"
                className="mj-icon-btn"
                onClick={() => {
                  if (tabDj.isDj) tabDj.stopTabShare();
                  else onControlMusic('stop');
                }}
                aria-label="Stop music for table"
                title="Stop for everyone"
              >
                <Square size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Spotify Jam 1-Click Shared Room Card */}
        {music.source === 'spotify_jam' && music.url && (
          <a
            href={music.url}
            target="_blank"
            rel="noopener noreferrer"
            className="mj-spotify-jam-card"
          >
            <div>
              <strong>Join {music.updatedBy}’s Spotify Jam</strong>
              <span>Opens directly in Spotify so everyone listens together</span>
            </div>
            <ExternalLink size={15} />
          </a>
        )}

        {/* Official Spotify Dark Compact Embed */}
        {spotifyEmbedSrc && (
          <div className="mj-embed-box">
            <iframe
              title="Spotify Table Player"
              width="100%"
              height="152"
              allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
              src={spotifyEmbedSrc}
              frameBorder="0"
            />
          </div>
        )}

        {/* Official SoundCloud Widget */}
        {soundCloudEmbedSrc && (
          <div className="mj-embed-box">
            <iframe
              ref={scIframeRef}
              title="SoundCloud Table Player"
              width="100%"
              height="112"
              allow="autoplay"
              src={soundCloudEmbedSrc}
              frameBorder="0"
            />
          </div>
        )}

        {/* YouTube Embed (with helpful note if label blocks embedding) */}
        {youtubeEmbedSrc && (
          <>
            <div className="mj-embed-box">
              <iframe
                ref={ytIframeRef}
                title="YouTube Table Player"
                width="100%"
                height="135"
                allow="autoplay; encrypted-media"
                src={youtubeEmbedSrc}
                frameBorder="0"
              />
            </div>
            <p className="mj-embed-note">
              Some music labels block YouTube embeds — if YouTube says “Watch on YouTube”, use{' '}
              <strong>Stream Tab Audio</strong> above to broadcast it cleanly to everyone.
            </p>
          </>
        )}

        {/* Paste Spotify / Spotify Jam / SoundCloud / YouTube URL */}
        <form className="mj-music-form" onSubmit={handleSubmitUrl}>
          <div className="mj-music-input-wrap">
            <Link2 size={14} className="mj-music-input-icon" />
            <input
              type="url"
              className="mj-input mj-input--sm mj-music-input"
              placeholder="Paste Spotify, Jam, SoundCloud, or YouTube link…"
              value={urlInput}
              onChange={(e) => {
                setUrlInput(e.target.value);
                if (musicError) onClearMusicError();
                if (tabDj.streamError) tabDj.clearStreamError();
              }}
              aria-label="Spotify, SoundCloud, or YouTube URL"
            />
          </div>
          <button type="submit" className="mj-btn mj-btn--secondary mj-btn--sm">
            Share
          </button>
        </form>

        {combinedError && (
          <div className="mj-popover-error" role="alert">
            <span>{combinedError}</span>
            <button
              type="button"
              className="mj-toast-close"
              onClick={() => {
                onClearMusicError();
                tabDj.clearStreamError();
              }}
              aria-label="Dismiss error"
            >
              <X size={12} />
            </button>
          </div>
        )}

        {/* Default SoundCloud Playlist Picks */}
        <div className="mj-radio-section">
          <div className="mj-radio-label">
            <Music size={12} />
            <span>Default SoundCloud Playlist</span>
          </div>
          <div className="mj-radio-list">
            {FEATURED_SOUNDCLOUD_TRACKS.map((tr) => {
              const active = music.source === 'soundcloud' && music.url === tr.url && music.isPlaying;
              return (
                <button
                  key={tr.url}
                  type="button"
                  className={`mj-radio-btn ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    if (active) {
                      onControlMusic('pause');
                    } else if (music.source === 'soundcloud' && music.url === tr.url) {
                      onControlMusic('play');
                    } else {
                      onSetMusic({ url: tr.url, title: tr.title });
                    }
                  }}
                >
                  <div>
                    <strong>{tr.title}</strong>
                    <span>{tr.subtitle}</span>
                  </div>
                  {active ? <Pause size={13} /> : <Play size={13} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Built-in Instant Parlor Radio Stations */}
        <div className="mj-radio-section">
          <div className="mj-radio-label">
            <Radio size={12} />
            <span>Instant Parlor Radio (Built-in)</span>
          </div>
          <div className="mj-radio-list">
            {AMBIENT_STATIONS.map((st) => {
              const active = music.source === 'ambient' && music.presetId === st.id && music.isPlaying;
              return (
                <button
                  key={st.id}
                  type="button"
                  className={`mj-radio-btn ${active ? 'is-active' : ''}`}
                  onClick={() => {
                    if (active) {
                      onControlMusic('pause');
                    } else if (music.source === 'ambient' && music.presetId === st.id) {
                      onControlMusic('play');
                    } else {
                      onSetMusic({ presetId: st.id, title: st.title });
                    }
                  }}
                >
                  <div>
                    <strong>{st.title}</strong>
                    <span>{st.subtitle}</span>
                  </div>
                  {active ? <Pause size={13} /> : <Play size={13} />}
                </button>
              );
            })}
          </div>
        </div>

        {/* Personal Local Volume */}
        <div className="mj-local-vol-row">
          <button
            type="button"
            className="mj-icon-btn mj-icon-btn--xs"
            onClick={() => setLocalMuted((m) => !m)}
            aria-label={localMuted ? 'Unmute my music' : 'Mute my music'}
          >
            {localMuted || localVolume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <span className="mj-local-vol-label">My Volume</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={localMuted ? 0 : localVolume}
            onChange={(e) => {
              const v = Number(e.target.value);
              setLocalVolume(v);
              if (v > 0 && localMuted) setLocalMuted(false);
            }}
            className="mj-vol-slider"
            aria-label="Personal music volume"
          />
        </div>
      </div>
    </div>
  );
}
