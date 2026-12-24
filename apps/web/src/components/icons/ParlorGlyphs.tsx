import React from 'react';
import type { RankTierId } from '@mahjongnow/engine';
import { getRankTierById } from '@mahjongnow/engine/ranking';

interface SealProps {
  tierId: RankTierId;
  size?: number;
  className?: string;
}

/**
 * Handcrafted SVG Kowloon Wax/Jade Seal (段位印章) — zero OS emojis.
 * Distinct silhouette & metallic inlay per rank tier from Tea Regular -> Kowloon Saint.
 */
export const KowloonSealBadge: React.FC<SealProps> = ({ tierId, size = 24, className }) => {
  const tier = getRankTierById(tierId);
  const isHigh =
    tierId === 'kowloon_boss' || tierId === 'crimson_master' || tierId === 'kowloon_saint';
  const isSaint = tierId === 'kowloon_saint';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {isSaint ? (
        <>
          <polygon
            points="16,2 28,9 28,23 16,30 4,23 4,9"
            fill="#1f1409"
            stroke={tier.colorHex}
            strokeWidth="1.8"
          />
          <polygon
            points="16,5.2 25,10.5 25,21.5 16,26.8 7,21.5 7,10.5"
            fill="none"
            stroke={tier.accentHex}
            strokeWidth="0.9"
            opacity="0.85"
          />
        </>
      ) : isHigh ? (
        <>
          <rect
            x="3"
            y="3"
            width="26"
            height="26"
            rx="4"
            fill="#1a100c"
            stroke={tier.colorHex}
            strokeWidth="1.7"
          />
          <rect
            x="5.8"
            y="5.8"
            width="20.4"
            height="20.4"
            rx="2"
            fill="none"
            stroke={tier.accentHex}
            strokeWidth="0.9"
          />
        </>
      ) : (
        <>
          <rect
            x="3.5"
            y="3.5"
            width="25"
            height="25"
            rx="3"
            fill="#17120e"
            stroke={tier.colorHex}
            strokeWidth="1.5"
          />
          <rect
            x="6.2"
            y="6.2"
            width="19.6"
            height="19.6"
            rx="1.5"
            fill="none"
            stroke={tier.colorHex}
            strokeWidth="0.7"
            opacity="0.45"
          />
        </>
      )}
      <text
        x="16"
        y="21.2"
        textAnchor="middle"
        fill={tier.colorHex}
        fontFamily="'Noto Serif TC', serif"
        fontWeight="900"
        fontSize="14.5"
      >
        {tier.sealChar}
      </text>
    </svg>
  );
};

/**
 * Square Vermilion / Jade Hanko Chop Stamp (印章) for game state & collector badges.
 */
export const HankoStamp: React.FC<{
  char: string;
  tone?: 'vermilion' | 'jade' | 'brass' | 'ink';
  size?: number;
  className?: string;
}> = ({ char, tone = 'vermilion', size = 22, className }) => {
  const palette = {
    vermilion: { fg: '#c43025', bg: 'rgba(196, 48, 37, 0.14)', border: 'rgba(196, 48, 37, 0.72)' },
    jade: { fg: '#39a37b', bg: 'rgba(30, 117, 86, 0.16)', border: 'rgba(57, 163, 123, 0.65)' },
    brass: { fg: '#d4a653', bg: 'rgba(212, 166, 83, 0.14)', border: 'rgba(212, 166, 83, 0.68)' },
    ink: { fg: '#231a14', bg: 'rgba(35, 26, 20, 0.08)', border: 'rgba(35, 26, 20, 0.55)' },
  }[tone];

  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: size,
        height: size,
        minWidth: size,
        borderRadius: 3,
        border: `1.5px solid ${palette.border}`,
        background: palette.bg,
        color: palette.fg,
        fontFamily: "'Noto Serif TC', serif",
        fontWeight: 900,
        fontSize: Math.round(size * (char.length > 1 ? 0.42 : 0.6)),
        lineHeight: 1,
        letterSpacing: char.length > 1 ? '-0.04em' : 0,
        boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.06)',
        userSelect: 'none',
      }}
      aria-hidden="true"
    >
      {char}
    </span>
  );
};

/**
 * Engraved Brass Parlor Chip Stack Glyph (replaces generic coin emojis).
 */
export const ChipStackGlyph: React.FC<{ size?: number; className?: string }> = ({
  size = 18,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <ellipse cx="12" cy="17.5" rx="8.5" ry="3.2" fill="#8b6424" stroke="#d4a653" strokeWidth="1.3" />
    <ellipse cx="12" cy="13.5" rx="8.5" ry="3.2" fill="#a87c32" stroke="#e4be73" strokeWidth="1.3" />
    <ellipse cx="12" cy="9.5" rx="8.5" ry="3.2" fill="#d4a653" stroke="#f5dfa8" strokeWidth="1.3" />
    <rect x="9.8" y="8.2" width="4.4" height="2.6" rx="0.5" fill="#17110d" opacity="0.85" />
  </svg>
);

/**
 * Physical Wooden Cashier Chip Rack Artwork for the 4 Cashier Cage store tiers.
 */
export const CashierRackArtwork: React.FC<{
  tierIndex: number;
  className?: string;
}> = ({ tierIndex, className }) => {
  const stacks = Math.min(4, Math.max(1, tierIndex + 1));
  const chipColor =
    tierIndex === 0
      ? '#4c9477'
      : tierIndex === 1
        ? '#c44b3b'
        : tierIndex === 2
          ? '#d4a653'
          : '#f0c86d';
  const rimColor =
    tierIndex === 3 ? '#fff0c2' : tierIndex === 2 ? '#f3d896' : '#e8dec8';

  return (
    <svg
      width="84"
      height="52"
      viewBox="0 0 84 52"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Wooden lacquer tray base */}
      <rect
        x="4"
        y="34"
        width="76"
        height="14"
        rx="3"
        fill="#2b1b12"
        stroke="#9a7239"
        strokeWidth="1.2"
      />
      <line x1="8" y1="37" x2="76" y2="37" stroke="#d4a653" strokeOpacity="0.35" strokeWidth="1" />
      {Array.from({ length: stacks }).map((_, sIdx) => {
        const cx = 42 - ((stacks - 1) * 16) / 2 + sIdx * 16;
        const count = 3 + tierIndex;
        return (
          <g key={sIdx}>
            {Array.from({ length: count }).map((__, cIdx) => {
              const cy = 33 - cIdx * 3.8;
              return (
                <ellipse
                  key={cIdx}
                  cx={cx}
                  cy={cy}
                  rx="7.2"
                  ry="2.5"
                  fill={chipColor}
                  stroke={rimColor}
                  strokeWidth="0.9"
                />
              );
            })}
          </g>
        );
      })}
    </svg>
  );
};

/**
 * Bamboo Kau Cim Fortune Stick Tube Glyph (replaces Mario Kart ? Box).
 */
export const KauCimTubeGlyph: React.FC<{ size?: number; className?: string }> = ({
  size = 24,
  className,
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 28 28"
    fill="none"
    className={className}
    aria-hidden="true"
  >
    <path d="M9 11L11 4M14 11L14.3 3M19 11L17.4 4.5" stroke="#c43025" strokeWidth="1.7" strokeLinecap="round" />
    <rect x="7" y="10" width="14" height="15" rx="2" fill="#3a2315" stroke="#d4a653" strokeWidth="1.4" />
    <line x1="7" y1="14" x2="21" y2="14" stroke="#d4a653" strokeWidth="1.1" />
    <line x1="7" y1="21" x2="21" y2="21" stroke="#d4a653" strokeWidth="1.1" />
    <text
      x="14"
      y="19.6"
      textAnchor="middle"
      fill="#f3ead8"
      fontFamily="'Noto Serif TC', serif"
      fontWeight="900"
      fontSize="6.5"
    >
      籤
    </text>
  </svg>
);

/**
 * Engraved Brass Rank Tablet (I / II / III / IV) replacing OS medal emojis.
 */
export const RankTabletBadge: React.FC<{ rank: 1 | 2 | 3 | 4; className?: string }> = ({
  rank,
  className,
}) => {
  const styles = {
    1: { bg: '#3b2b10', border: '#e5be67', fg: '#f6d88b', label: 'I' },
    2: { bg: '#262320', border: '#bfb6a6', fg: '#e5dfd2', label: 'II' },
    3: { bg: '#2e1e15', border: '#c48352', fg: '#e5aa7d', label: 'III' },
    4: { bg: '#1b1714', border: 'rgba(243,234,216,0.2)', fg: '#8f816d', label: 'IV' },
  }[rank];

  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 22,
        height: 20,
        padding: '0 5px',
        borderRadius: 3,
        border: `1px solid ${styles.border}`,
        background: styles.bg,
        color: styles.fg,
        fontFamily: "'Cormorant Garamond', Georgia, serif",
        fontWeight: 700,
        fontSize: 13,
        lineHeight: 1,
      }}
    >
      {styles.label}
    </span>
  );
};
