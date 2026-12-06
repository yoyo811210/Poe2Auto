// Combat settings (PoB config options) the user sets once in the app; applied on top of every
// build by the engine. Stored in localStorage and pushed to the main process on start and change.
import { useSyncExternalStore } from 'react';

export type ConfigValue = boolean | number | string;
export type CombatConfig = Record<string, ConfigValue>;

const KEY = 'poe2auto:config';
const listeners = new Set<() => void>();

function load(): CombatConfig {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return v && typeof v === 'object' ? v as CombatConfig : {};
  } catch {
    return {};
  }
}

let config = load();
let version = 0;

function push(): void {
  void window.poe2auto?.setConfig?.(config);
}
push();

/** Sets one option; undefined goes back to the build's own value. */
export function setConfigValue(key: string, value: ConfigValue | undefined): void {
  const next = { ...config };
  if (value === undefined) delete next[key]; else next[key] = value;
  config = next;
  version++;
  try { localStorage.setItem(KEY, JSON.stringify(config)); } catch { /* storage unavailable */ }
  push();
  listeners.forEach(fn => fn());
}

export function resetConfig(): void {
  config = {};
  version++;
  try { localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
  push();
  listeners.forEach(fn => fn());
}

const subscribe = (fn: () => void) => { listeners.add(fn); return () => listeners.delete(fn); };
export const useCombatConfig = () => useSyncExternalStore(subscribe, () => config);
/** Changes whenever a setting changes (used to recalculate). */
export const useConfigVersion = () => useSyncExternalStore(subscribe, () => version);
