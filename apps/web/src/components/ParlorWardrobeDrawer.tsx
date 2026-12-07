import React from 'react';
import type { VrAvatarFace, VrAvatarHat, VrAvatarStyle } from '@mahjongnow/engine';

export const WARDROBE_HATS: ReadonlyArray<{ id: VrAvatarHat; label: string; chop: string }> = [
  { id: 'straw', label: 'Kopitiam Straw', chop: '笠' },
  { id: 'dragon_tile', label: 'Red Dragon Cap', chop: '中' },
  { id: 'crown', label: 'Brass Crown', chop: '王' },
  { id: 'propeller', label: 'Spinner Cap', chop: '風' },
  { id: 'cone', label: 'Party Cone', chop: '慶' },
  { id: 'frog', label: 'Jade Frog', chop: '蛙' },
];

export const WARDROBE_FACES: ReadonlyArray<{ id: VrAvatarFace; label: string }> = [
  { id: 'shades', label: 'Kowloon Shades' },
  { id: 'stache', label: 'Uncle Mustache' },
  { id: 'googly', label: 'Wide-Eyed' },
  { id: 'clown', label: 'Opera Paint' },
];

export const WARDROBE_JACKETS: readonly string[] = [
  '#b8322a',
  '#1d6e52',
  '#5b4b8a',
  '#b67926',
  '#264b7a',
  '#8c3450',
  '#23211e',
];

interface ParlorWardrobeProps {
  value: VrAvatarStyle;
  onChange: (next: VrAvatarStyle) => void;
  compact?: boolean;
}

/**
 * Single unified Parlor Table Attire selector (replaces duplicated Lobby & 3D emoji pickers).
 * Includes a crisp bespoke SVG bust preview so players see their hat, eyewear & jacket live.
 */
export function ParlorWardrobeSelector({ value, onChange, compact = false }: ParlorWardrobeProps) {
  return (
    <div className={`mj-wardrobe ${compact ? 'is-compact' : ''}`}>
      <div className="mj-wardrobe__preview" aria-hidden="true">
        <svg viewBox="0 0 88 92" width={compact ? 56 : 74} height={compact ? 58 : 78}>
          {/* Jacket shoulders */}
          <path
            d="M14 90 C14 66, 26 58, 44 58 C62 58, 74 66, 74 90 Z"
            fill={value.shirtHex}
            stroke="rgba(212,166,83,0.45)"
            strokeWidth="1.5"
          />
          {/* Collar trim */}
          <path d="M35 58 L44 70 L53 58" fill="none" stroke="#f3ead8" strokeWidth="1.8" />
          {/* Head */}
          <circle cx="44" cy="40" r="16" fill="#edd1b0" stroke="#8a6845" strokeWidth="1.2" />
          {/* Hat */}
          {value.hat === 'straw' && (
            <>
              <ellipse cx="44" cy="27" rx="25" ry="5" fill="#c9a55b" stroke="#7c5d26" strokeWidth="1.2" />
              <path d="M30 26 C32 16, 56 16, 58 26 Z" fill="#d9b76f" stroke="#7c5d26" strokeWidth="1.2" />
            </>
          )}
          {value.hat === 'crown' && (
            <path
              d="M29 27 L31 15 L39 22 L44 12 L49 22 L57 15 L59 27 Z"
              fill="#d4a653"
              stroke="#7e5a1d"
              strokeWidth="1.2"
            />
          )}
          {value.hat === 'dragon_tile' && (
            <>
              <rect x="31" y="10" width="26" height="17" rx="2.5" fill="#fbf5e6" stroke="#c43025" strokeWidth="1.4" />
              <text
                x="44"
                y="23"
                textAnchor="middle"
                fill="#c43025"
                fontFamily="'Noto Serif TC', serif"
                fontWeight="900"
                fontSize="12"
              >
                中
              </text>
            </>
          )}
          {value.hat === 'cone' && (
            <path d="M32 27 L44 8 L56 27 Z" fill="#c43025" stroke="#d4a653" strokeWidth="1.3" />
          )}
          {value.hat === 'frog' && (
            <>
              <path d="M28 28 C30 16, 58 16, 60 28 Z" fill="#2d7a57" stroke="#184732" strokeWidth="1.2" />
              <circle cx="36" cy="18" r="4" fill="#f3ead8" stroke="#184732" strokeWidth="1" />
              <circle cx="52" cy="18" r="4" fill="#f3ead8" stroke="#184732" strokeWidth="1" />
              <circle cx="36" cy="18" r="1.8" fill="#17120e" />
              <circle cx="52" cy="18" r="1.8" fill="#17120e" />
            </>
          )}
          {value.hat === 'propeller' && (
            <>
              <path d="M29 27 C31 16, 57 16, 59 27 Z" fill="#264b7a" stroke="#d4a653" strokeWidth="1.2" />
              <line x1="34" y1="14" x2="54" y2="14" stroke="#d4a653" strokeWidth="2.5" strokeLinecap="round" />
              <circle cx="44" cy="14" r="2.2" fill="#c43025" />
            </>
          )}
          {/* Face */}
          {value.face === 'shades' && (
            <>
              <rect x="31" y="35" width="11" height="7" rx="1.5" fill="#16110e" stroke="#d4a653" strokeWidth="1" />
              <rect x="46" y="35" width="11" height="7" rx="1.5" fill="#16110e" stroke="#d4a653" strokeWidth="1" />
              <line x1="42" y1="38" x2="46" y2="38" stroke="#d4a653" strokeWidth="1.2" />
            </>
          )}
          {value.face === 'stache' && (
            <>
              <circle cx="38" cy="38" r="2" fill="#1b1410" />
              <circle cx="50" cy="38" r="2" fill="#1b1410" />
              <path d="M34 46 Q44 41 54 46 Q44 49 34 46 Z" fill="#2a1e18" />
            </>
          )}
          {value.face === 'googly' && (
            <>
              <circle cx="37" cy="38" r="4.5" fill="#fffdf8" stroke="#1b1410" strokeWidth="1" />
              <circle cx="51" cy="38" r="4.5" fill="#fffdf8" stroke="#1b1410" strokeWidth="1" />
              <circle cx="38" cy="37" r="2" fill="#1b1410" />
              <circle cx="50" cy="39" r="2" fill="#1b1410" />
            </>
          )}
          {value.face === 'clown' && (
            <>
              <circle cx="38" cy="37" r="2" fill="#1b1410" />
              <circle cx="50" cy="37" r="2" fill="#1b1410" />
              <circle cx="44" cy="43" r="3.4" fill="#c43025" />
            </>
          )}
        </svg>
      </div>

      <div className="mj-wardrobe__controls">
        <div className="mj-wardrobe__row">
          <span className="mj-wardrobe__label">Headwear</span>
          <div className="mj-wardrobe__chips">
            {WARDROBE_HATS.map((h) => (
              <button
                key={h.id}
                type="button"
                className={`mj-wardrobe-chip ${value.hat === h.id ? 'is-active' : ''}`}
                onClick={() => onChange({ ...value, hat: h.id })}
              >
                <span className="mj-wardrobe-chip__chop">{h.chop}</span>
                <span>{h.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mj-wardrobe__row">
          <span className="mj-wardrobe__label">Expression</span>
          <div className="mj-wardrobe__chips">
            {WARDROBE_FACES.map((f) => (
              <button
                key={f.id}
                type="button"
                className={`mj-wardrobe-chip ${value.face === f.id ? 'is-active' : ''}`}
                onClick={() => onChange({ ...value, face: f.id })}
              >
                <span>{f.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="mj-wardrobe__row">
          <span className="mj-wardrobe__label">Jacket</span>
          <div className="mj-wardrobe__swatches">
            {WARDROBE_JACKETS.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`mj-wardrobe-swatch ${value.shirtHex === hex ? 'is-active' : ''}`}
                style={{ backgroundColor: hex }}
                onClick={() => onChange({ ...value, shirtHex: hex })}
                aria-label={`Jacket color ${hex}`}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
