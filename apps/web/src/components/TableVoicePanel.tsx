import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Headphones,
  Volume2,
  VolumeX,
  RefreshCw,
  Video,
  VideoOff,
  X,
} from 'lucide-react';
import { SEAT_WINDS, WIND_LABELS } from '@mahjongnow/engine';
import type { VoiceParticipant } from '@mahjongnow/engine';
import type { VoiceFilterEffect, VoicePeerState } from '../lib/useVoiceChat';

export interface TableVoicePanelProps {
  localGuestId: string;
  voiceParticipants: VoiceParticipant[];
  inVoice: boolean;
  isMuted: boolean;
  isCameraOn?: boolean;
  cameraBusy?: boolean;
  joining: boolean;
  voiceError: string | null;
  audioBlocked: boolean;
  subscribeMicLevel: (listener: (level: number) => void) => () => void;
  peerStates: Record<string, VoicePeerState>;
  txPackets?: number;
  rxPackets?: number;
  forceRelay?: boolean;
  loopbackTesting?: boolean;
  voiceEffect?: VoiceFilterEffect;
  speakingGuestIds: Set<string>;
  mutedPeerIds: Set<string>;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMute: () => void;
  onToggleCamera?: () => void;
  onTogglePeerLocalMute: (guestId: string) => void;
  onToggleForceRelay?: () => void;
  onUnlockAudio: () => void;
  onTestSpeakers: () => void;
  onTestMicLoopback?: () => void;
  onReconnectVoice: () => void;
  onClearVoiceError: () => void;
}

export function TableVoicePanel({
  localGuestId,
  voiceParticipants,
  inVoice,
  isMuted,
  isCameraOn = false,
  cameraBusy = false,
  joining,
  voiceError,
  audioBlocked,
  subscribeMicLevel,
  peerStates,
  txPackets = 0,
  rxPackets = 0,
  forceRelay = false,
  loopbackTesting = false,
  voiceEffect = 'normal',
  speakingGuestIds,
  mutedPeerIds,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onToggleCamera,
  onTogglePeerLocalMute,
  onToggleForceRelay,
  onUnlockAudio,
  onTestSpeakers,
  onTestMicLoopback,
  onReconnectVoice,
  onClearVoiceError,
}: TableVoicePanelProps) {
  const [open, setOpen] = useState(false);
  const [showTroubleshoot, setShowTroubleshoot] = useState(false);
  const anchorRef = useRef<HTMLDivElement | null>(null);
  const micMeterFillRef = useRef<HTMLDivElement | null>(null);
  const count = voiceParticipants.length;

  useEffect(() => {
    if (!open || !inVoice) return;
    return subscribeMicLevel((level) => {
      if (micMeterFillRef.current) {
        micMeterFillRef.current.style.width = `${Math.round(isMuted ? 0 : Math.max(4, level * 100))}%`;
      }
    });
  }, [open, inVoice, isMuted, subscribeMicLevel]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (anchorRef.current && target && !anchorRef.current.contains(target)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={anchorRef} className="mj-media-anchor mj-media-anchor--voice">
      <div className="mj-voice-bar-group">
        {!inVoice ? (
          <button
            type="button"
            className={`mj-media-pill ${count > 0 ? 'has-peers' : ''}`}
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label="Table Voice Chat"
            title="Join live table voice chat"
          >
            <Headphones size={14} />
            <span className="mj-media-pill__label">Voice</span>
            {count > 0 && <span className="mj-media-count">{count}</span>}
          </button>
        ) : (
          <>
            {audioBlocked ? (
              <button
                type="button"
                className="mj-media-pill is-audio-blocked"
                onClick={onUnlockAudio}
                title="Your browser paused voice audio — tap to hear friends!"
              >
                <Volume2 size={14} />
                <span className="mj-media-pill__label">Tap Audio</span>
              </button>
            ) : (
              <button
                type="button"
                className={`mj-media-pill is-live ${isMuted ? 'is-muted' : ''}`}
                onClick={onToggleMute}
                aria-label={isMuted ? 'Unmute microphone (V)' : 'Mute microphone (V)'}
                title={isMuted ? 'Unmute Mic (V)' : 'Mute Mic (V)'}
              >
                {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
                <span className="mj-media-pill__label">{isMuted ? 'Muted' : 'Live'}</span>
              </button>
            )}

            <button
              type="button"
              className={`mj-icon-btn ${open ? 'is-active' : ''}`}
              onClick={() => setOpen((o) => !o)}
              aria-label="Voice channel participants"
              title={`Voice Chat (${count} connected)`}
            >
              <Headphones size={14} />
            </button>
          </>
        )}
        {onToggleCamera && (
          <button
            type="button"
            className={`mj-media-pill mj-cam-pill ${isCameraOn ? 'is-live' : ''}`}
            data-media-trigger="cam"
            disabled={cameraBusy || joining}
            onClick={onToggleCamera}
            aria-pressed={isCameraOn}
            aria-label={isCameraOn ? 'Turn off avatar webcam' : 'Turn on live video call on top of avatar'}
            title={isCameraOn ? 'Camera ON — tap to turn off' : 'Video Call — float your live webcam on top of your avatar!'}
          >
            {isCameraOn ? <Video size={14} /> : <VideoOff size={14} />}
            <span className="mj-media-pill__label">{cameraBusy ? 'Cam…' : isCameraOn ? 'Cam ON' : 'Cam'}</span>
          </button>
        )}
      </div>

      {open && (
        <div className="mj-media-popover mj-voice-popover" role="dialog" aria-label="Table Voice Chat">
          <div className="mj-popover-head">
            <div className="mj-popover-title">
              <Headphones size={15} />
              <span>Table Voice Chat</span>
              <span className="mj-popover-count">{count} in voice</span>
            </div>
            <button
              type="button"
              className="mj-icon-btn mj-icon-btn--xs"
              onClick={() => setOpen(false)}
              aria-label="Close voice panel"
            >
              <X size={14} />
            </button>
          </div>

          {audioBlocked && (
            <button
              type="button"
              className="mj-btn mj-btn--primary mj-btn--sm"
              style={{ width: '100%' }}
              onClick={onUnlockAudio}
            >
              <Volume2 size={14} />
              <span>Tap to Hear Friends (Browser Blocked Autoplay)</span>
            </button>
          )}

          {voiceError && (
            <div className="mj-popover-error" role="alert">
              <span>{voiceError}</span>
              <button
                type="button"
                className="mj-toast-close"
                onClick={onClearVoiceError}
                aria-label="Dismiss voice error"
              >
                <X size={12} />
              </button>
            </div>
          )}

          {inVoice && (
            <div className="mj-voice-mic-meter" aria-label="Your microphone input level">
              <div className="mj-voice-mic-meter__row">
                <span>
                  {isMuted ? 'Mic Muted' : 'Your Mic Live'}
                  {voiceEffect === 'helium'
                    ? ' · High Pitch'
                    : voiceEffect === 'demon'
                      ? ' · Deep Pitch'
                      : ''}
                </span>
                <div className="mj-voice-mic-meter__actions">
                  <button
                    type="button"
                    className="mj-voice-mini-btn"
                    onClick={onReconnectVoice}
                    title="Reconnect voice audio to seated players"
                  >
                    <RefreshCw size={11} />
                    <span>Refresh</span>
                  </button>
                  <button
                    type="button"
                    className={`mj-voice-mini-btn ${showTroubleshoot ? 'is-active' : ''}`}
                    onClick={() => setShowTroubleshoot((v) => !v)}
                  >
                    <span>Audio Help</span>
                  </button>
                </div>
              </div>
              <div className="mj-voice-meter-track">
                <div
                  ref={micMeterFillRef}
                  className={`mj-voice-meter-fill ${isMuted ? 'is-muted' : ''}`}
                  style={{ width: isMuted ? '0%' : '4%' }}
                />
              </div>
              {showTroubleshoot && (
                <div className="mj-voice-troubleshoot">
                  <div className="mj-voice-mic-meter__actions">
                    <button
                      type="button"
                      className="mj-voice-mini-btn"
                      onClick={onTestSpeakers}
                      title="Play test chime and unlock browser audio"
                    >
                      <Volume2 size={11} />
                      <span>Speaker Test</span>
                    </button>
                    {onTestMicLoopback && (
                      <button
                        type="button"
                        className={`mj-voice-mini-btn ${loopbackTesting ? 'is-active' : ''}`}
                        onClick={onTestMicLoopback}
                        disabled={loopbackTesting}
                      >
                        <Mic size={11} />
                        <span>{loopbackTesting ? 'Listening…' : 'Mic Echo'}</span>
                      </button>
                    )}
                    {onToggleForceRelay && (
                      <button
                        type="button"
                        className={`mj-voice-mini-btn ${forceRelay ? 'is-active' : ''}`}
                        onClick={onToggleForceRelay}
                      >
                        <span>{forceRelay ? 'Backup Relay On' : 'Backup Relay'}</span>
                      </button>
                    )}
                  </div>
                  <div className="mj-voice-diag-row mj-tabular">
                    <span>Out: {txPackets > 0 ? 'Active' : 'Idle'}</span>
                    <span>In: {rxPackets > 0 ? 'Active' : 'Listening'}</span>
                    <span>{forceRelay ? 'Server Relay' : 'Direct + Relay'}</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {count === 0 ? (
            <p className="mj-popover-hint">
              Live parlor table audio — click Join to speak with seated players.
            </p>
          ) : (
            <ul className="mj-voice-list">
              {voiceParticipants.map((vp) => {
                const isMe = vp.guestId === localGuestId;
                const isSpeaking = speakingGuestIds.has(vp.guestId);
                const locallyMuted = mutedPeerIds.has(vp.guestId);
                const seatWind = vp.seat !== null ? WIND_LABELS[SEAT_WINDS[vp.seat]].zh : null;
                const peerState = !isMe && inVoice ? peerStates[vp.guestId] : undefined;

                const statusText = isMe
                  ? vp.muted
                    ? 'Mic muted'
                    : isSpeaking
                      ? 'Speaking…'
                      : 'Mic live'
                  : !inVoice
                    ? 'In voice — join to talk'
                    : locallyMuted
                      ? 'Muted for you'
                      : peerState === 'connecting'
                        ? 'Connecting audio…'
                        : peerState === 'retrying'
                          ? 'Reconnecting audio…'
                          : vp.muted
                            ? 'Mic muted'
                            : isSpeaking
                              ? 'Speaking…'
                              : peerState === 'relay'
                                ? 'Live · Relay'
                                : peerState === 'connected'
                                  ? 'Live · Direct'
                                  : 'Connecting…';

                return (
                  <li
                    key={vp.guestId}
                    className={`mj-voice-item ${isSpeaking ? 'is-speaking' : ''}`}
                  >
                    <div className="mj-voice-item__left">
                      <span className={`mj-voice-ring ${isSpeaking ? 'is-speaking' : ''}`}>
                        {seatWind ?? vp.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="mj-voice-item__info">
                        <strong>
                          {vp.name}
                          {isMe && ' (You)'}
                        </strong>
                        <span>{statusText}</span>
                      </div>
                    </div>

                    <div className="mj-voice-item__right">
                      {vp.muted && <MicOff size={13} className="mj-voice-muted-icon" />}
                      {!isMe && inVoice && (
                        <button
                          type="button"
                          className="mj-icon-btn mj-icon-btn--xs"
                          onClick={() => onTogglePeerLocalMute(vp.guestId)}
                          title={locallyMuted ? `Unmute ${vp.name}` : `Mute ${vp.name} for me`}
                          aria-label={locallyMuted ? `Unmute ${vp.name}` : `Mute ${vp.name}`}
                        >
                          {locallyMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="mj-voice-footer">
            {!inVoice ? (
              <div className="mj-voice-footer-row">
                <button
                  type="button"
                  className="mj-btn mj-btn--primary mj-btn--sm"
                  style={{ flex: 1 }}
                  disabled={joining}
                  onClick={onJoinVoice}
                >
                  <Mic size={14} />
                  <span>{joining ? 'Connecting…' : 'Join Voice'}</span>
                </button>
                {onToggleCamera && (
                  <button
                    type="button"
                    className="mj-btn mj-btn--secondary mj-btn--sm"
                    disabled={joining || cameraBusy}
                    onClick={onToggleCamera}
                  >
                    <Video size={14} />
                    <span>Video Call</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="mj-voice-footer-row">
                {onToggleCamera && (
                  <button
                    type="button"
                    className={`mj-btn ${isCameraOn ? 'mj-btn--primary' : 'mj-btn--secondary'} mj-btn--sm`}
                    disabled={cameraBusy}
                    onClick={onToggleCamera}
                  >
                    {isCameraOn ? <Video size={14} /> : <VideoOff size={14} />}
                    <span>{isCameraOn ? 'Cam ON' : 'Cam'}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="mj-btn mj-btn--secondary mj-btn--sm"
                  style={{ flex: 1 }}
                  onClick={onToggleMute}
                >
                  {isMuted ? <MicOff size={14} /> : <Mic size={14} />}
                  <span>{isMuted ? 'Unmute (V)' : 'Mute (V)'}</span>
                </button>
                <button
                  type="button"
                  className="mj-btn mj-btn--danger mj-btn--sm"
                  onClick={() => {
                    onLeaveVoice();
                    setOpen(false);
                  }}
                >
                  <PhoneOff size={14} />
                  <span>Leave</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
