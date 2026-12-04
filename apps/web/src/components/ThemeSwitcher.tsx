import React from 'react';
import { Box, Hand, Layers, LayoutGrid } from 'lucide-react';
import { useTheme } from '../theme/ThemeContext';
import { THEME_LIST } from '../theme/themes';

export function ThemeSwitcher({ compact = false }: { compact?: boolean }) {
  const { themeId, setThemeId } = useTheme();

  return (
    <div
      className={`mj-theme-switch ${compact ? 'is-compact' : ''}`}
      role="radiogroup"
      aria-label="Table Theme & View Mode"
    >
      {THEME_LIST.map((cfg) => {
        const active = themeId === cfg.id;
        return (
          <button
            key={cfg.id}
            type="button"
            role="radio"
            aria-checked={active}
            className={`mj-theme-switch__btn ${active ? 'is-active' : ''} ${cfg.id === 'vr-chaos' ? 'is-chaos' : ''}`}
            onClick={() => setThemeId(cfg.id)}
            title={`${cfg.name} (${cfg.viewLabel}) — ${cfg.description}`}
          >
            {cfg.id === 'table-3d' ? (
              <Box size={13} />
            ) : cfg.id === 'vr-chaos' ? (
              <Hand size={13} />
            ) : cfg.id === 'club' ? (
              <Layers size={13} />
            ) : (
              <LayoutGrid size={13} />
            )}
            <span>{cfg.shortLabel}</span>
            {!compact && <span className="mj-theme-switch__sub">{cfg.viewLabel}</span>}
          </button>
        );
      })}
    </div>
  );
}
