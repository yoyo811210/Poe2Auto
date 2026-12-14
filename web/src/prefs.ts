// 工具偏好(#334):主題、導覽已看過、最近用過頁面。存在 localStorage(桌面版與網頁版相同),
// 彈窗/置頂攻略視窗共用同一個來源,所以切換主題時全部一起換。
import { useSyncExternalStore } from 'react';

export type Theme = 'dark' | 'contrast';
const K_THEME = 'poe2auto:theme';
const K_TOUR = 'poe2auto:tour-seen';
const K_RECENT = 'poe2auto:recent';
const K_SHOW_RECENT = 'poe2auto:show-recent';
export const RECENT_MAX = 3;

// 沒有 localStorage(單元測試、隱私模式)時退回記憶體,功能照常、只是不跨重啟。
const mem = new Map<string, string>();
function read(key: string): string | null {
  try { const v = localStorage.getItem(key); return v ?? mem.get(key) ?? null; } catch { return mem.get(key) ?? null; }
}
function write(key: string, value: string): void {
  mem.set(key, value);
  try { localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

const listeners = new Set<() => void>();
const emit = () => { listeners.forEach(fn => fn()); };
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
// 另一個視窗(置頂攻略、物品彈窗)改了設定:同步過來。
if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', e => { if (e.key?.startsWith('poe2auto:')) { applyTheme(); emit(); } });
}

/** 把「最近用過」加進清單:最新在前、不重複、最多 3 個、總覽不記。 */
export function pushRecent(list: readonly string[], id: string, max = RECENT_MAX): string[] {
  if (id === 'overview') return [...list];
  return [id, ...list.filter(x => x !== id)].slice(0, max);
}

export function getTheme(): Theme { return read(K_THEME) === 'contrast' ? 'contrast' : 'dark'; }
export function applyTheme(): void {
  if (typeof document === 'undefined') return;
  if (getTheme() === 'contrast') document.documentElement.dataset.theme = 'contrast';
  else delete document.documentElement.dataset.theme;
}
export function setTheme(theme: Theme): void { write(K_THEME, theme); applyTheme(); emit(); }
applyTheme();

export const getTourSeen = (): boolean => read(K_TOUR) === '1';
export function setTourSeen(seen: boolean): void { write(K_TOUR, seen ? '1' : '0'); emit(); }

export const getShowRecent = (): boolean => read(K_SHOW_RECENT) !== '0';
export function setShowRecent(on: boolean): void { write(K_SHOW_RECENT, on ? '1' : '0'); emit(); }

function parseRecent(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, RECENT_MAX) : [];
  } catch { return []; }
}
export const getRecent = (): string[] => parseRecent(read(K_RECENT));
export function recordRecent(id: string): void {
  const cur = getRecent();
  const next = pushRecent(cur, id);
  if (next.join() === cur.join()) return;
  write(K_RECENT, JSON.stringify(next));
  emit();
}

// useSyncExternalStore 的快照必須是穩定值:用字串,再在外面解析。
const useStr = (fn: () => string) => useSyncExternalStore(subscribe, fn);
export const useTheme = (): Theme => useStr(getTheme) as Theme;
export const useTourSeen = (): boolean => useStr(() => String(getTourSeen())) === 'true';
export const useShowRecent = (): boolean => useStr(() => String(getShowRecent())) === 'true';
export const useRecent = (): string[] => parseRecent(useStr(() => read(K_RECENT) ?? '[]'));
