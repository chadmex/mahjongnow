import React, { useState } from 'react';
import { Mic, MicOff, PhoneOff, Headphones, Volume2, VolumeX, X } from 'lucide-react';
import { SEAT_WINDS, WIND_LABELS } from '@mahjongnow/engine';
import type { VoiceParticipant } from '@mahjongnow/engine';

export interface TableVoicePanelProps {
  localGuestId: string;
  voiceParticipants: VoiceParticipant[];
  inVoice: boolean;
  isMuted: boolean;
  joining: boolean;
  voiceError: string | null;
  speakingGuestIds: Set<string>;
  mutedPeerIds: Set<string>;
  onJoinVoice: () => void;
  onLeaveVoice: () => void;
  onToggleMute: () => void;
  onTogglePeerLocalMute: (guestId: string) => void;
  onClearVoiceError: () => void;
}

export function TableVoicePanel({
  localGuestId,
  voiceParticipants,
  inVoice,
  isMuted,
  joining,
  voiceError,
  speakingGuestIds,
  mutedPeerIds,
  onJoinVoice,
  onLeaveVoice,
  onToggleMute,
  onTogglePeerLocalMute,
  onClearVoiceError,
}: TableVoicePanelProps) {
  const [open, setOpen] = useState(false);
  const count = voiceParticipants.length;

  return (
    <div className="mj-media-anchor">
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

          {count === 0 ? (
            <p className="mj-popover-hint">
              Talk directly with friends at this table — peer-to-peer WebRTC voice with zero sign-in or Discord needed.
            </p>
          ) : (
            <ul className="mj-voice-list">
              {voiceParticipants.map((vp) => {
                const isMe = vp.guestId === localGuestId;
                const isSpeaking = speakingGuestIds.has(vp.guestId);
                const locallyMuted = mutedPeerIds.has(vp.guestId);
                const seatWind = vp.seat !== null ? WIND_LABELS[SEAT_WINDS[vp.seat]].zh : null;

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
                        <span>
                          {vp.muted
                            ? 'Mic muted'
                            : isSpeaking
                              ? 'Speaking…'
                              : 'Connected'}
                        </span>
                      </div>
                    </div>

                    <div className="mj-voice-item__right">
                      {vp.muted && <MicOff size={13} className="mj-voice-muted-icon" />}
                      {!isMe && (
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
              <button
                type="button"
                className="mj-btn mj-btn--primary mj-btn--sm"
                style={{ width: '100%' }}
                disabled={joining}
                onClick={onJoinVoice}
              >
                <Mic size={14} />
                <span>{joining ? 'Connecting Mic…' : 'Join Table Voice'}</span>
              </button>
            ) : (
              <div className="mj-voice-footer-row">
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
