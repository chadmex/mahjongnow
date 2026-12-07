import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { LocalePair, RulesetId } from '@mahjongnow/engine';

const LOCALE_STORAGE_KEY = 'mahjongnow-locale-pair';

const INDO_TIMEZONES = new Set([
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
  'Asia/Pontianak',
]);

function detectClientLocalePair(): LocalePair {
  if (typeof window === 'undefined') return 'en-zh';
  try {
    const saved = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'id-en' || saved === 'en-zh') return saved;
  } catch {
    // ignore storage errors
  }
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && INDO_TIMEZONES.has(tz)) return 'id-en';
  } catch {
    // ignore
  }
  try {
    const lang = (window.navigator.language || '').toLowerCase();
    if (lang === 'id' || lang.startsWith('id-')) return 'id-en';
  } catch {
    // ignore
  }
  return 'en-zh';
}

export interface LocaleContextValue {
  localePair: LocalePair;
  isIndo: boolean;
  setLocalePair: (next: LocalePair) => void;
  toggleLocalePair: () => void;
  /** Applies server geo-IP hint (e.g. x-vercel-ip-country: ID) unless user manually pinned a locale */
  applyServerLocaleHint: (suggested?: LocalePair | null) => void;
  /** Quick inline translator: returns Bahasa Indonesia / English copy when in ID mode, else Global EN/中文 */
  pick: (globalText: string, indoText: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [localePair, setLocalePairState] = useState<LocalePair>(() => detectClientLocalePair());

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = localePair === 'id-en' ? 'id' : 'en';
    }
  }, [localePair]);

  const setLocalePair = useCallback((next: LocalePair) => {
    setLocalePairState(next);
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const toggleLocalePair = useCallback(() => {
    setLocalePairState((prev) => {
      const next: LocalePair = prev === 'id-en' ? 'en-zh' : 'id-en';
      try {
        window.localStorage.setItem(LOCALE_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const applyServerLocaleHint = useCallback((suggested?: LocalePair | null) => {
    if (suggested !== 'id-en' && suggested !== 'en-zh') return;
    try {
      const manual = window.localStorage.getItem(LOCALE_STORAGE_KEY);
      if (manual === 'id-en' || manual === 'en-zh') return;
    } catch {
      // ignore
    }
    setLocalePairState(suggested);
  }, []);

  const pick = useCallback(
    (globalText: string, indoText: string) => (localePair === 'id-en' ? indoText : globalText),
    [localePair],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      localePair,
      isIndo: localePair === 'id-en',
      setLocalePair,
      toggleLocalePair,
      applyServerLocaleHint,
      pick,
    }),
    [localePair, setLocalePair, toggleLocalePair, applyServerLocaleHint, pick],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      localePair: 'en-zh',
      isIndo: false,
      setLocalePair: () => {},
      toggleLocalePair: () => {},
      applyServerLocaleHint: () => {},
      pick: (globalText) => globalText,
    };
  }
  return ctx;
}

/** Ruleset ordering tailored by region: Indonesia visitors see PB ORAMA 108 first! */
export function getRegionalRulesetOrder(isIndo: boolean): readonly RulesetId[] {
  return isIndo
    ? ['orama-18', 'hk-136-v1', 'sg-my', 'tw-16', 'riichi', 'hk-new18', 'mcr']
    : ['hk-136-v1', 'hk-new18', 'riichi', 'tw-16', 'sg-my', 'mcr', 'orama-18'];
}
