import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minimize2, MicOff } from 'lucide-react';

interface AvatarVideoBubbleProps {
  stream: MediaStream;
  name: string;
  isSelf?: boolean;
  isSpeaking?: boolean;
  isMuted?: boolean;
  position?: 'top' | 'left' | 'right' | 'bottom';
}

export function AvatarVideoBubble({
  stream,
  name,
  isSelf = false,
  isSpeaking = false,
  isMuted = false,
  position = 'top',
}: AvatarVideoBubbleProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        // Autoplay muted video is allowed across browsers; ignore transient abort during track swap
      });
    }
    return () => {
      if (el.srcObject === stream) {
        el.srcObject = null;
      }
    };
  }, [stream]);

  return (
    <div
      className={[
        'mj-avatar-video-bubble',
        `is-pos-${position}`,
        isSelf ? 'is-self' : '',
        isSpeaking ? 'is-speaking' : '',
        expanded ? 'is-expanded' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={(e) => {
        e.stopPropagation();
        setExpanded((v) => !v);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopPropagation();
          setExpanded((v) => !v);
        }
      }}
      title={`${name} live camera — click to ${expanded ? 'shrink' : 'zoom in'}`}
      aria-label={`${name} live video feed. Click to ${expanded ? 'shrink' : 'enlarge'}.`}
    >
      <video
        ref={videoRef}
        className={`mj-avatar-video-bubble__video ${isSelf ? 'is-mirrored' : ''}`}
        autoPlay
        playsInline
        muted
      />
      <span className="mj-avatar-video-bubble__live" aria-hidden="true" />
      <span className="mj-avatar-video-bubble__zoom" aria-hidden="true">
        {expanded ? <Minimize2 size={10} /> : <Maximize2 size={10} />}
      </span>
      <span className="mj-avatar-video-bubble__label">
        {isMuted && <MicOff size={9} />}
        <span>{isSelf ? 'You' : name.split(' ')[0]}</span>
      </span>
    </div>
  );
}
