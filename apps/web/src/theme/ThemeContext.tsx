import React, { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_TABLE_PREFERENCES,
  DEFAULT_THEME_ID,
  DEPTH_LEVEL_VARS,
  FELT_PRESETS,
  TEXT_SCALE_VARS,
  THEME_CONFIGS,
  THEME_LIST,
  TILE_BACK_PRESETS,
  clampTableZoom,
} from './themes';
import type { GraphicsQualityPref, TablePreferences, ThemeConfig, ThemeId } from './themes';
import { soundCore } from '../lib/soundCore';
import { applyDocumentGraphicsTier, estimateGraphicsTier } from '../lib/graphicsTier';

const THEME_STORAGE_KEY = 'mahjongnow:theme-v3';
const PREFS_STORAGE_KEY = 'mahjongnow:table-prefs-v2';

interface ThemeContextValue {
  themeId: ThemeId;
  theme: ThemeConfig;
  setThemeId: (id: ThemeId, opts?: { persist?: boolean }) => void;
  toggleTheme: () => void;
  prefs: TablePreferences;
  updatePrefs: (patch: Partial<TablePreferences>) => void;
  resetPrefs: () => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function readInitialTheme(): ThemeId {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (stored === 'table-3d' || stored === 'vr-chaos' || stored === 'club' || stored === 'zen') {
      return stored;
    }
  } catch {
    // ignore storage errors
  }
  // Instant zero-WebGL default on compact touch mobile devices AND potato-tier PCs
  // (0 KB Three.js, 0ms WebGL compile, instant 60fps 2D Parlor)
  if (
    typeof window !== 'undefined' &&
    ((Boolean(window.matchMedia?.('(pointer: coarse)').matches) && window.innerWidth <= 820) ||
      estimateGraphicsTier('auto') === 'potato')
  ) {
    return 'club';
  }
  return DEFAULT_THEME_ID;
}

function readInitialPrefs(): TablePreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_TABLE_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<TablePreferences>;
    return {
      tileStyle: parsed.tileStyle === 'classic-flat' ? 'classic-flat' : 'sculpted-3d',
      tileBack:
        parsed.tileBack && parsed.tileBack in TILE_BACK_PRESETS
          ? parsed.tileBack
          : DEFAULT_TABLE_PREFERENCES.tileBack,
      feltColor:
        parsed.feltColor && parsed.feltColor in FELT_PRESETS
          ? parsed.feltColor
          : DEFAULT_TABLE_PREFERENCES.feltColor,
      depthLevel:
        parsed.depthLevel && parsed.depthLevel in DEPTH_LEVEL_VARS
          ? parsed.depthLevel
          : DEFAULT_TABLE_PREFERENCES.depthLevel,
      showTileIndices:
        typeof parsed.showTileIndices === 'boolean'
          ? parsed.showTileIndices
          : DEFAULT_TABLE_PREFERENCES.showTileIndices,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean'
          ? parsed.soundEnabled
          : DEFAULT_TABLE_PREFERENCES.soundEnabled,
      textScale:
        parsed.textScale && parsed.textScale in TEXT_SCALE_VARS
          ? parsed.textScale
          : DEFAULT_TABLE_PREFERENCES.textScale,
      tableZoom:
        typeof parsed.tableZoom === 'number'
          ? clampTableZoom(parsed.tableZoom)
          : DEFAULT_TABLE_PREFERENCES.tableZoom,
      graphicsQuality:
        parsed.graphicsQuality === 'auto' ||
        parsed.graphicsQuality === 'high' ||
        parsed.graphicsQuality === 'balanced' ||
        parsed.graphicsQuality === 'potato'
          ? (parsed.graphicsQuality as GraphicsQualityPref)
          : DEFAULT_TABLE_PREFERENCES.graphicsQuality,
    };
  } catch {
    return DEFAULT_TABLE_PREFERENCES;
  }
}

function applyThemeAndPrefsToDom(config: ThemeConfig, prefs: TablePreferences): void {
  const root = document.documentElement;
  root.dataset.theme = config.id;
  root.dataset.perspective = config.perspective;
  root.dataset.tileStyle = prefs.tileStyle;
  root.dataset.tileBack = prefs.tileBack;
  root.dataset.feltColor = prefs.feltColor;
  root.dataset.depth = prefs.depthLevel;
  root.dataset.textScale = prefs.textScale;

  const textScaleVar = TEXT_SCALE_VARS[prefs.textScale] ?? TEXT_SCALE_VARS.normal;
  root.style.setProperty('--mj-text-scale', String(textScaleVar.scale));
  root.style.setProperty('--mj-table-zoom', String(clampTableZoom(prefs.tableZoom)));

  for (const [key, value] of Object.entries(config.tokens)) {
    root.style.setProperty(key, value);
  }

  if (config.id === 'table-3d' || config.id === 'vr-chaos') {
    const felt = FELT_PRESETS[prefs.feltColor];
    root.style.setProperty('--table-felt-bg', felt.swatch);
    root.style.setProperty(
      '--table-felt-pattern',
      `radial-gradient(ellipse at 50% 42%, ${felt.centerHex} 0%, ${felt.swatch} 58%, ${felt.edgeHex} 100%)`,
    );
  }

  const backPreset = TILE_BACK_PRESETS[prefs.tileBack];
  const depthVars = DEPTH_LEVEL_VARS[prefs.depthLevel];

  root.style.setProperty('--tile-depth-color', backPreset.depthColor);
  root.style.setProperty('--tile-depth-edge', backPreset.depthEdge);
  root.style.setProperty(
    '--tile-back-bg',
    `linear-gradient(150deg, ${backPreset.backTop} 0%, ${backPreset.backBottom} 100%)`,
  );
  root.style.setProperty('--tile-back-border', backPreset.backBorder);
  root.style.setProperty('--tile-3d-rack-depth', depthVars.rackDepth);
  root.style.setProperty('--tile-3d-table-depth', depthVars.tableDepth);
  root.style.setProperty('--table-3d-tilt', depthVars.tiltDeg);
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', config.id === 'zen' ? '#f2ede3' : config.id === 'club' ? '#121614' : '#0c0907');
  }
}

export function ThemeProvider({ children, practice }: { children: React.ReactNode; practice?: boolean }) {
  const [savedTheme, setSavedTheme] = useState<ThemeId>(readInitialTheme);
  const [practiceTheme, setPracticeTheme] = useState<ThemeId>('club');
  const [themeId, setThemeIdState] = practice ? [practiceTheme, setPracticeTheme] : [savedTheme, setSavedTheme];
  const skipNextThemePersistRef = useRef(false);
  const [prefs, setPrefsState] = useState<TablePreferences>(readInitialPrefs);
  const theme = THEME_CONFIGS[themeId];

  useLayoutEffect(() => {
    applyThemeAndPrefsToDom(theme, prefs);
    applyDocumentGraphicsTier(estimateGraphicsTier(prefs.graphicsQuality));
    soundCore.setEnabled(prefs.soundEnabled);
    const shouldPersistTheme = !practice && !skipNextThemePersistRef.current;
    skipNextThemePersistRef.current = false;
    try {
      if (shouldPersistTheme) window.localStorage.setItem(THEME_STORAGE_KEY, themeId);
      window.localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // ignore
    }
  }, [theme, themeId, prefs, practice]);

  const setThemeId = useCallback((nextId: ThemeId, opts?: { persist?: boolean }) => {
    skipNextThemePersistRef.current = opts?.persist === false;
    setThemeIdState(nextId);
  }, [setThemeIdState]);

  const toggleTheme = useCallback(() => {
    setThemeIdState((prev) => {
      const idx = THEME_LIST.findIndex((t) => t.id === prev);
      return THEME_LIST[(idx + 1) % THEME_LIST.length]!.id;
    });
  }, [setThemeIdState]);

  const updatePrefs = useCallback((patch: Partial<TablePreferences>) => {
    setPrefsState((prev) => ({ ...prev, ...patch }));
  }, []);

  const resetPrefs = useCallback(() => {
    setPrefsState(DEFAULT_TABLE_PREFERENCES);
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ themeId, theme, setThemeId, toggleTheme, prefs, updatePrefs, resetPrefs }),
    [themeId, theme, setThemeId, toggleTheme, prefs, updatePrefs, resetPrefs],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
