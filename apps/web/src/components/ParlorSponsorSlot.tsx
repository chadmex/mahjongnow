import React from 'react';
import { Minus } from 'lucide-react';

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
  const src = customSrc?.trim() || AADS_ADAPTIVE_SRC;
  const isAads = !customSrc?.trim();

  const label =
    variant === 'intermission'
      ? 'SPONSOR · 茶歇贊助'
      : variant === 'table'
        ? 'SPONSOR · 贊助'
        : variant === 'ledger'
          ? 'PARLOR SPONSOR · 雀館贊助'
          : 'PARLOR SPONSOR · 雀館贊助';

  const note =
    variant === 'intermission'
      ? 'Free tables'
      : variant === 'table'
        ? null
        : 'Supports free servers';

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
        style={{ width: '100%', margin: 'auto', position: 'relative', zIndex: 2 }}
      >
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
      </div>
    </aside>
  );
}
