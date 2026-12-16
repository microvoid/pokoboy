import React, { createContext, useContext, useMemo } from 'react';
import { NativeModules, Platform } from 'react-native';
import { en, type I18nKey } from './en';
import { zhCN } from './zh-CN';

export type SupportedLocale = 'zh-CN' | 'en';
export type LanguagePreference = 'auto' | SupportedLocale;

const DICTIONARIES: Record<SupportedLocale, Record<I18nKey, string>> = {
  'zh-CN': zhCN,
  en,
};

let activeLocale: SupportedLocale = detectSystemLocale();

export function detectSystemLocale(): SupportedLocale {
  try {
    let raw = '';
    if (Platform.OS === 'ios') {
      const settings = NativeModules?.SettingsManager?.settings;
      raw =
        settings?.AppleLocale ||
        (Array.isArray(settings?.AppleLanguages) ? settings.AppleLanguages[0] : '') ||
        '';
    } else if (Platform.OS === 'android') {
      raw = NativeModules?.I18nManager?.localeIdentifier || '';
    }
    if (!raw && typeof Intl !== 'undefined') {
      raw = Intl.DateTimeFormat().resolvedOptions().locale || '';
    }
    return raw.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
  } catch {
    return 'en';
  }
}

export function resolveLocale(pref: LanguagePreference): SupportedLocale {
  return pref === 'auto' ? detectSystemLocale() : pref;
}

export function setActiveLocale(locale: SupportedLocale): void {
  activeLocale = locale;
}

export function getActiveLocale(): SupportedLocale {
  return activeLocale;
}

export function translate(
  locale: SupportedLocale,
  key: I18nKey,
  params?: Record<string, string | number>
): string {
  const dict = DICTIONARIES[locale] ?? en;
  let str = dict[key] ?? en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      str = str.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v));
    }
  }
  return str;
}

/** Non-React translation helper (for services like romService.ts) using current active locale */
export function tGlobal(key: I18nKey, params?: Record<string, string | number>): string {
  return translate(activeLocale, key, params);
}

interface I18nContextValue {
  locale: SupportedLocale;
  t: (key: I18nKey, params?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nContextValue>({
  locale: activeLocale,
  t: (key, params) => translate(activeLocale, key, params),
});

export function I18nProvider({
  locale,
  children,
}: {
  locale: SupportedLocale;
  children: React.ReactNode;
}) {
  setActiveLocale(locale);
  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      t: (key, params) => translate(locale, key, params),
    }),
    [locale]
  );
  return React.createElement(I18nContext.Provider, { value }, children);
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

export type { I18nKey };
