import React, { useEffect, useState } from 'react';
import { Minus } from 'lucide-react';
import { useLocale } from '../lib/i18n';

export const AADS_UNIT_ID = '2464603';
export const AADS_ADAPTIVE_SRC = `https://acceptable.a-ads.com/${AADS_UNIT_ID}/?size=Adaptive`;

export type ParlorSponsorVariant = 'banner' | 'intermission' | 'table' | 'ledger';

interface ParlorSponsorSlotProps {
  /**
   * - 'banner': Landing & Lobby parlor plaque
   * - 'intermission': Boss Ah Fatt's 24h Tea Break player
   * - 'table': Desktop in-game top-left corner plaque (auto-hidden on mobile)
   * - 'ledger': Compact warm-paper footer strip inside Post-Hand Settlement Ledger
   */
  variant?: ParlorSponsorVariant;
  /** Optional override URL (e.g. from VITE_REWARDED_AD_TAG_URL) */
  customSrc?: string;
  /** Optional minimize callback for the active-table corner plaque */
  onMinimize?: () => void;
  className?: string;
}

const IFRAME_HEIGHT_BY_VARIANT: Record<ParlorSponsorVariant, string> = {
  banner: '90px',
  intermission: '120px',
  table: '76px',
  ledger: '84px',
};

/**
 * Diegetic Kowloon Parlor Sponsor plaque wrapping A-ADS Adaptive Ad Unit #2464603.
 * Only one instance mounts on screen at a time across Landing, Lobby, Table, Ledger & Tea Break.
 */
export function ParlorSponsorSlot({
  variant = 'banner',
  customSrc,
  onMinimize,
  className = '',
}: ParlorSponsorSlotProps) {
  const { pick } = useLocale();
  const src = customSrc?.trim() || AADS_ADAPTIVE_SRC;
  const isAads = !customSrc?.trim();
  const [iframeReady, setIframeReady] = useState(variant === 'intermission');

  // Defer third-party ad iframe hydration by 750ms on Landing/Table/Ledger so it never competes
  // with first paint, WebSocket handshake, or WebGL table initialization!
  useEffect(() => {
    if (variant === 'intermission') {
      setIframeReady(true);
      return;
    }
    setIframeReady(false);
    const id = window.setTimeout(() => setIframeReady(true), 750);
    return () => window.clearTimeout(id);
  }, [variant, src]);

  const label =
    variant === 'intermission'
      ? pick('SPONSOR · 茶歇贊助', 'SPONSOR · JEDA TEH')
      : variant === 'table'
        ? pick('SPONSOR · 贊助', 'SPONSOR · MEJA')
        : pick('PARLOR SPONSOR · 雀館贊助', 'SPONSOR · MEJA GRATIS');

  const note =
    variant === 'intermission'
      ? pick('Free tables', 'Meja gratis')
      : variant === 'table'
        ? null
        : pick('Supports free servers', 'Dukung server gratis');

  return (
    <aside
      className={`mj-sponsor-plaque mj-sponsor-plaque--${variant} ${className}`.trim()}
      aria-label="Parlor sponsor"
    >
      <div className="mj-sponsor-plaque__head">
        <span className="mj-sponsor-plaque__label">{label}</span>
        <div className="mj-sponsor-plaque__head-right">
          {note && <span className="mj-sponsor-plaque__note">{note}</span>}
          {onMinimize && (
            <button
              type="button"
              className="mj-sponsor-plaque__min"
              onClick={onMinimize}
              title="Minimize sponsor card"
              aria-label="Minimize sponsor card"
            >
              <Minus size={11} />
            </button>
          )}
        </div>
      </div>

      {/* A-ADS AD UNIT 2464603 */}
      <div
        id="frame"
        className="mj-sponsor-plaque__frame"
        style={{
          width: '100%',
          margin: 'auto',
          position: 'relative',
          zIndex: 2,
          minHeight: IFRAME_HEIGHT_BY_VARIANT[variant],
        }}
      >
        {iframeReady ? (
          <iframe
            {...(isAads ? { 'data-aa': AADS_UNIT_ID } : {})}
            src={src}
            title="Parlor Sponsor Advertisement"
            loading="lazy"
            referrerPolicy="no-referrer-when-downgrade"
            className="mj-sponsor-plaque__iframe"
            style={{
              border: 0,
              padding: 0,
              width: '100%',
              height: IFRAME_HEIGHT_BY_VARIANT[variant],
              overflow: 'hidden',
              display: 'block',
              margin: 'auto',
            }}
          />
        ) : (
          <div
            style={{
              height: IFRAME_HEIGHT_BY_VARIANT[variant],
              width: '100%',
            }}
            aria-hidden="true"
          />
        )}
      </div>
    </aside>
  );
}
