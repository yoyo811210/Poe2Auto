import { t } from './i18n.ts';

export function num(v: unknown, digits = 0): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}

/** 1234567 -> "1.23M" */
export function compact(v: unknown): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(1) + 'K';
  return num(v, a < 100 ? 1 : 0);
}

export const DAMAGE_TYPES = ['Physical', 'Fire', 'Cold', 'Lightning', 'Chaos'] as const;
export type DamageType = (typeof DAMAGE_TYPES)[number];

export const DAMAGE_COLORS: Record<DamageType, string> = {
  Physical: '#c8c8c8',
  Fire: '#e0592e',
  Cold: '#4f8fd8',
  Lightning: '#e0c93a',
  Chaos: '#d02090',
};

export const DAMAGE_ZH: Record<DamageType, string> = {
  Physical: '物理', Fire: '火焰', Cold: '冰冷', Lightning: '閃電', Chaos: '混沌',
};

/** Localized damage type name (call during render). */
export function damageLabel(type: DamageType): string {
  return t(DAMAGE_ZH[type], type);
}

/** 漲跌箭頭:顏色之外也看得出方向(色盲友善)。 */
export const arrow = (v: number) => (v > 0.05 ? '▲ ' : v < -0.05 ? '▼ ' : '');
