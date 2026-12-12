import React, { useEffect, useRef } from 'react';
import { X, Volume2, VolumeX, RotateCcw, SlidersHorizontal, ZoomIn, ZoomOut } from 'lucide-react';
import { useTheme } from '../theme/ThemeContext';
import { APP_LANGUAGE_OPTIONS, useLocale } from '../lib/i18n';
import {
  DEPTH_LEVEL_VARS,
  FELT_LIST,
  SIGNATURE_TABLES,
  TILE_BACK_PRESETS,
  MAX_TABLE_ZOOM,
  MIN_TABLE_ZOOM,
  TEXT_SCALE_VARS,
  THEME_LIST,
  TILE_BACK_LIST,
  clampTableZoom,
} from '../theme/themes';
import type { DepthLevel, TextScaleId, TileStyleId } from '../theme/themes';
import { soundEngine } from '../lib/sound';
import { MahjongTile } from './MahjongTile';
import '../theme/signature.css';

interface TableSettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export function TableSettingsModal({ open, onClose }: TableSettingsModalProps) {
  const { theme, themeId, setThemeId, prefs, updatePrefs, resetPrefs } = useTheme();
  const { language, setLanguage, t } = useLocale();
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const doneRef = useRef<HTMLButtonElement>(null);

  // Keep the focus lifecycle independent of the parent's inline onClose callback.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement;
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey) return;
      // Close and Done are always present, even as options appear or become disabled.
      const active = document.activeElement;
      const boundary = e.shiftKey ? closeRef.current : doneRef.current;
      if (active === boundary || !panelRef.current?.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? doneRef.current : closeRef.current)?.focus();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  if (!open) return null;

  const handleTileStyle = (tileStyle: TileStyleId) => {
    updatePrefs({ tileStyle });
    soundEngine.playSelect();
  };

  const handleDepth = (depthLevel: DepthLevel) => {
    updatePrefs({ depthLevel });
    soundEngine.playSelect();
  };

  return (
    <div
      className="mj-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="3D Tiles and Table Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div ref={panelRef} className="mj-modal mj-settings-modal">
        <div className="mj-modal-header">
          <div className="mj-modal-title">
            <SlidersHorizontal size={18} />
            <div>
              <h2>{t('Table & 3D Tile Settings', 'Pengaturan Meja & Ubin 3D', '牌桌與 3D 牌面設定')}</h2>
              <p>
                {t(
                  'Changes apply live without interrupting your hand or selected tile.',
                  'Perubahan diterapkan langsung tanpa mengganggu permainan Anda.',
                  '設定即時生效，不中斷當前牌局。',
                )}
              </p>
            </div>
          </div>
          <button ref={closeRef} type="button" className="mj-icon-btn" onClick={onClose} aria-label="Close settings">
            <X size={18} />
          </button>
        </div>

        {/* Live 3D Tile Tray Preview */}
        <div className="mj-settings-preview" aria-label="Live tile preview">
          <div className="mj-settings-preview__felt">
            <div className="mj-settings-preview__tiles">
              <MahjongTile kind="1m" size="md" />
              <MahjongTile kind="5p" size="md" />
              <MahjongTile kind="1s" size="md" />
              <MahjongTile kind="C" size="md" selected />
              <MahjongTile faceDown size="md" />
            </div>
            <span className="mj-settings-preview__caption">
              {prefs.tileStyle === 'sculpted-3d' ? 'Sculpted 3D Acrylic' : 'Classic Flat'} ·{' '}
              {TILE_BACK_LIST.find((b) => b.id === prefs.tileBack)?.label}
            </span>
          </div>
        </div>

        <div className="mj-settings-grid">
          {/* 0. Language Preference (English default / Bahasa Indonesia / Chinese) */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>{t('Language', 'Bahasa', '語言')}</strong>
              <span>
                {t(
                  'Interface and rules guide language (defaults to English)',
                  'Bahasa antarmuka dan panduan aturan (bawaan English)',
                  '介面與規則說明語言（預設英文）',
                )}
              </span>
            </div>
            <div className="mj-seg-control" role="radiogroup" aria-label="Language">
              {APP_LANGUAGE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="radio"
                  aria-checked={language === opt.id}
                  className={`mj-seg-btn ${language === opt.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setLanguage(opt.id);
                    soundEngine.playSelect();
                  }}
                >
                  {opt.nativeLabel}
                </button>
              ))}
            </div>
          </div>

          {/* 0a. Text & UI Size */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>Text &amp; UI Size</strong>
              <span>Make words, badges, chat, and rules bigger and easier to read</span>
            </div>
            <div className="mj-seg-control" role="radiogroup" aria-label="Text and UI Size">
              {(['normal', 'large', 'xlarge'] as TextScaleId[]).map((scaleId) => (
                <button
                  key={scaleId}
                  type="button"
                  role="radio"
                  aria-checked={prefs.textScale === scaleId}
                  className={`mj-seg-btn ${prefs.textScale === scaleId ? 'is-active' : ''}`}
                  onClick={() => {
                    updatePrefs({ textScale: scaleId });
                    soundEngine.playSelect();
                  }}
                >
                  {TEXT_SCALE_VARS[scaleId].label}
                </button>
              ))}
            </div>
          </div>

          {/* 0b. Table Camera / Board Zoom */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>Table Zoom ({Math.round(prefs.tableZoom * 100)}%)</strong>
              <span>Zoom closer into tiles &amp; table (or scroll mouse wheel / pinch)</span>
            </div>
            <div className="mj-zoom-settings-bar">
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                disabled={prefs.tableZoom <= MIN_TABLE_ZOOM}
                onClick={() => {
                  updatePrefs({ tableZoom: clampTableZoom(prefs.tableZoom - 0.1) });
                  soundEngine.playSelect();
                }}
                aria-label="Zoom out table"
              >
                <ZoomOut size={14} />
              </button>
              <input
                type="range"
                className="mj-zoom-slider"
                min={Math.round(MIN_TABLE_ZOOM * 100)}
                max={Math.round(MAX_TABLE_ZOOM * 100)}
                step={5}
                value={Math.round(prefs.tableZoom * 100)}
                aria-label="Table zoom percentage"
                onChange={(e) => {
                  updatePrefs({ tableZoom: clampTableZoom(Number(e.target.value) / 100) });
                }}
              />
              <button
                type="button"
                className="mj-btn mj-btn--secondary mj-btn--sm"
                disabled={prefs.tableZoom >= MAX_TABLE_ZOOM}
                onClick={() => {
                  updatePrefs({ tableZoom: clampTableZoom(prefs.tableZoom + 0.1) });
                  soundEngine.playSelect();
                }}
                aria-label="Zoom in table"
              >
                <ZoomIn size={14} />
              </button>
              {prefs.tableZoom !== 1 && (
                <button
                  type="button"
                  className="mj-btn mj-btn--ghost mj-btn--sm"
                  onClick={() => {
                    updatePrefs({ tableZoom: 1 });
                    soundEngine.playSelect();
                  }}
                >
                  100%
                </button>
              )}
            </div>
          </div>

          {/* 1. Table View / Theme Mode */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>Table View Mode</strong>
              <span>Parlor Classic, Backroom Chaos 3D, or optional 2D Club / Zen boards</span>
            </div>
            <div className="mj-seg-control" role="radiogroup" aria-label="Table View Mode">
              {THEME_LIST.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={themeId === t.id}
                  className={`mj-seg-btn ${themeId === t.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setThemeId(t.id);
                    soundEngine.playSelect();
                  }}
                >
                  {t.name}
                </button>
              ))}
            </div>
          </div>

          {/* A finish can change without switching the player's view or camera. */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>{t('Signature tables', 'Meja pilihan', '精選牌桌')}</strong>
              <span>{t(
                'Pick a felt, frame and matching tile backs. Your view stays the same.',
                'Pilih kain, bingkai dan warna belakang ubin tanpa mengubah tampilan.',
                '一鍵搭配桌布、桌框與牌背，保留目前視角。',
              )}</span>
            </div>
            <div className="mj-signatures">
              {Object.values(SIGNATURE_TABLES).map((table) => (
                <button key={table.id} type="button"
                  aria-pressed={prefs.feltColor === table.id}
                  className="mj-signature"
                  onClick={() => {
                    updatePrefs({ feltColor: table.id, tileBack: table.tileBack });
                    soundEngine.playSelect();
                  }}>
                  <span aria-hidden="true" className="mj-signature__sample" style={{
                    background: `radial-gradient(ellipse, ${table.centerHex}, ${table.edgeHex})`,
                    borderColor: table.woodHex,
                    boxShadow: `inset 0 0 0 1px ${table.trimHex}`,
                  }}>
                    <span style={{ background: TILE_BACK_PRESETS[table.tileBack].backTop }} />
                  </span>
                  {table.label}
                </button>
              ))}
            </div>
            <div className="mj-swatch-group" role="group" aria-label="Standard surfaces">
              {theme.perspective !== 'webgl-3d' ? (
                <button type="button" className="mj-swatch-btn"
                  aria-pressed={FELT_LIST.some(felt => felt.id === prefs.feltColor)}
                  onClick={() => updatePrefs({ feltColor: 'crimson' })}>
                  {t('Original surface', 'Permukaan asli', '原始桌面')}
                </button>
              ) : FELT_LIST.map((felt) => {
                const active = prefs.feltColor === felt.id;
                return (
                  <button
                    key={felt.id}
                    type="button"
                    aria-pressed={active}
                    className={`mj-swatch-btn ${active ? 'is-active' : ''}`}
                    onClick={() => {
                      updatePrefs({ feltColor: felt.id });
                      soundEngine.playSelect();
                    }}
                  >
                    <span className="mj-swatch-dot" style={{ background: felt.swatch }} />
                    <span>{felt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Tile Geometry: 3D Sculpted vs Classic Flat */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>Tile Geometry</strong>
              <span>Two-tone beveled 3D blocks or crisp flat tiles</span>
            </div>
            <div className="mj-seg-control" role="radiogroup" aria-label="Tile Geometry">
              <button
                type="button"
                role="radio"
                aria-checked={prefs.tileStyle === 'sculpted-3d'}
                className={`mj-seg-btn ${prefs.tileStyle === 'sculpted-3d' ? 'is-active' : ''}`}
                onClick={() => handleTileStyle('sculpted-3d')}
              >
                3D Sculpted
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={prefs.tileStyle === 'classic-flat'}
                className={`mj-seg-btn ${prefs.tileStyle === 'classic-flat' ? 'is-active' : ''}`}
                onClick={() => handleTileStyle('classic-flat')}
              >
                Classic Flat
              </button>
            </div>
          </div>

          {/* 3. Tile Back Material */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>Tile Back Material</strong>
              <span>Color of the tile backing slab and opponent walls</span>
            </div>
            <div className="mj-swatch-group" role="radiogroup" aria-label="Tile Back Material">
              {TILE_BACK_LIST.map((mat) => {
                const active = prefs.tileBack === mat.id;
                return (
                  <button
                    key={mat.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`mj-swatch-btn ${active ? 'is-active' : ''}`}
                    onClick={() => {
                      updatePrefs({ tileBack: mat.id });
                      soundEngine.playSelect();
                    }}
                  >
                    <span className="mj-swatch-dot" style={{ background: mat.swatch }} />
                    <span>{mat.label.split(' ')[1] ?? mat.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. 3D Depth & Tilt Intensity */}
          <div className="mj-setting-row">
            <div className="mj-setting-label">
              <strong>3D Depth &amp; Camera Tilt</strong>
              <span>Extrusion thickness and parlor perspective angle</span>
            </div>
            <div className="mj-seg-control" role="radiogroup" aria-label="3D Depth Intensity">
              {(['subtle', 'standard', 'deep'] as DepthLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  role="radio"
                  aria-checked={prefs.depthLevel === lvl}
                  className={`mj-seg-btn ${prefs.depthLevel === lvl ? 'is-active' : ''}`}
                  onClick={() => handleDepth(lvl)}
                >
                  {DEPTH_LEVEL_VARS[lvl].label}
                </button>
              ))}
            </div>
          </div>

          {/* 5. Corner Indices Toggle */}
          <div className="mj-setting-row mj-setting-row--inline">
            <div className="mj-setting-label">
              <strong>Corner Tile Labels (1W · 5D · 9B)</strong>
              <span>Hide for pure traditional carved tile faces</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={prefs.showTileIndices}
              className={`mj-toggle ${prefs.showTileIndices ? 'is-on' : ''}`}
              onClick={() => {
                updatePrefs({ showTileIndices: !prefs.showTileIndices });
                soundEngine.playSelect();
              }}
            >
              <span className="mj-toggle__thumb" />
            </button>
          </div>

          {/* 6. Tactile Tile Audio */}
          <div className="mj-setting-row mj-setting-row--inline">
            <div className="mj-setting-label">
              <strong>Table Sound Effects</strong>
              <span>Synthesized tile clacks, draws, calls, and chimes</span>
            </div>
            <div className="mj-sound-controls">
              <button
                type="button"
                className="mj-btn mj-btn--ghost mj-btn--sm"
                disabled={!prefs.soundEnabled}
                onClick={() => soundEngine.playDiscard()}
              >
                Test Clack
              </button>
              <button
                type="button"
                role="switch"
                aria-checked={prefs.soundEnabled}
                className={`mj-toggle ${prefs.soundEnabled ? 'is-on' : ''}`}
                onClick={() => {
                  const next = !prefs.soundEnabled;
                  updatePrefs({ soundEnabled: next });
                  soundEngine.setEnabled(next);
                  if (next) soundEngine.playDiscard();
                }}
              >
                <span className="mj-toggle__thumb" />
              </button>
            </div>
          </div>
        </div>

        <div className="mj-modal-footer mj-modal-footer--split">
          <button
            type="button"
            className="mj-btn mj-btn--ghost mj-btn--sm"
            onClick={() => {
              resetPrefs();
              soundEngine.playSelect();
            }}
          >
            <RotateCcw size={14} />
            <span>Reset Defaults</span>
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="mj-muted-inline mj-saved-note">
              {prefs.soundEnabled ? <Volume2 size={13} /> : <VolumeX size={13} />}
              Saved automatically
            </span>
            <button ref={doneRef} type="button" className="mj-btn mj-btn--primary" onClick={onClose}>
              Done
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
