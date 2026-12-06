// UI language (繁體中文 / English). Strings are written inline in both languages:
//   t('天賦 {n} 點', '{n} passives', { n })      -> string
//   tx(<>中文 <b>x</b></>, <>English <b>x</b></>) -> any value (JSX etc.)
// The choice is stored in localStorage; other windows (the guide) follow via the storage event,
// and the main process is told so engine messages come back in the same language.
import { useSyncExternalStore } from 'react';

export type Lang = 'zh' | 'en';
const KEY = 'poe2auto:lang';
const listeners = new Set<() => void>();

function stored(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'zh' || v === 'en') return v;
  } catch { /* storage unavailable */ }
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

let lang: Lang = stored();

function apply(next: Lang): void {
  lang = next;
  document.documentElement.lang = next === 'zh' ? 'zh-Hant' : 'en';
  void window.poe2auto?.setLang?.(next);
  listeners.forEach(fn => fn());
}

export function getLang(): Lang { return lang; }

export function setLang(next: Lang): void {
  if (next === lang) return;
  try { localStorage.setItem(KEY, next); } catch { /* storage unavailable */ }
  apply(next);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key === KEY && (e.newValue === 'zh' || e.newValue === 'en') && e.newValue !== lang) apply(e.newValue);
  });
  apply(lang);
}

/** Re-render on language change (call once at the root of each window). */
export function useLang(): Lang {
  return useSyncExternalStore(
    fn => { listeners.add(fn); return () => listeners.delete(fn); },
    () => lang,
  );
}

export function t(zh: string, en: string, vars?: Record<string, string | number | undefined>): string {
  const s = lang === 'en' ? en : zh;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s;
}

export function tx<T>(zh: T, en: T): T {
  return lang === 'en' ? en : zh;
}
