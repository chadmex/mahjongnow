import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { AppLanguage, RulesetId } from '@mahjongnow/engine';

const LANGUAGE_STORAGE_KEY = 'mahjongnow:language-v2';

export const APP_LANGUAGE_OPTIONS: ReadonlyArray<{
  id: AppLanguage;
  label: string;
  nativeLabel: string;
}> = [
  { id: 'en', label: 'English', nativeLabel: 'English' },
  { id: 'id', label: 'Bahasa Indonesia', nativeLabel: 'Bahasa' },
  { id: 'zh', label: 'Chinese', nativeLabel: '中文' },
];

function readSavedLanguage(): AppLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved === 'en' || saved === 'id' || saved === 'zh') return saved;
  } catch {
    // ignore storage errors
  }
  // Always default to English unless user explicitly changes Language in Settings
  return 'en';
}

export interface LocaleContextValue {
  language: AppLanguage;
  isIndo: boolean;
  isChinese: boolean;
  setLanguage: (next: AppLanguage) => void;
  /** Translate inline copy across English (default), Bahasa Indonesia, and Chinese */
  t: (en: string, id?: string, zh?: string) => string;
  /** Alias for t(en, id, zh) */
  pick: (en: string, id?: string, zh?: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<AppLanguage>(() => readSavedLanguage());

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang =
        language === 'id' ? 'id' : language === 'zh' ? 'zh-Hant' : 'en';
      // Load full Noto Serif TC CJK font only when Chinese UI is explicitly enabled (~150-350KB saved for EN/ID!)
      if (language === 'zh' && !document.getElementById('mj-full-cjk-font')) {
        const link = document.createElement('link');
        link.id = 'mj-full-cjk-font';
        link.rel = 'stylesheet';
        link.href = 'https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@700&display=swap';
        document.head.appendChild(link);
      }
    }
  }, [language]);

  const setLanguage = useCallback((next: AppLanguage) => {
    setLanguageState(next);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const t = useCallback(
    (en: string, id?: string, zh?: string) => {
      if (language === 'id') return id ?? en;
      if (language === 'zh') return zh ?? en;
      return en;
    },
    [language],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      language,
      isIndo: language === 'id',
      isChinese: language === 'zh',
      setLanguage,
      t,
      pick: t,
    }),
    [language, setLanguage, t],
  );

  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): LocaleContextValue {
  const ctx = useContext(LocaleContext);
  if (!ctx) {
    return {
      language: 'en',
      isIndo: false,
      isChinese: false,
      setLanguage: () => {},
      t: (en) => en,
      pick: (en) => en,
    };
  }
  return ctx;
}

/** Ruleset ordering: Indonesia language spotlights PB ORAMA 108 first; English/Chinese start with HK Classic */
export function getRegionalRulesetOrder(isIndo: boolean): readonly RulesetId[] {
  return isIndo
    ? ['orama-18', 'hk-136-v1', 'sg-my', 'tw-16', 'riichi', 'hk-new18', 'mcr']
    : ['hk-136-v1', 'hk-new18', 'riichi', 'tw-16', 'sg-my', 'mcr', 'orama-18'];
}
