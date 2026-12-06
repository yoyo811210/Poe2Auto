// The comparable numbers of an analysed build (used by the Compare page: current build vs a PoB save).
import type { AnalyzeResult } from '../../shared/types.ts';

export interface Snapshot {
  id: string;
  name: string;
  savedAt: string;
  code: string;
  mainSkill?: number;
  mainSkillName?: string;
  title: string;
  level: number;
  passives: number;
  stats: Record<string, number>;
  /** slot -> item display fields */
  items: Record<string, { name: string; title?: string; base?: string; rarity?: string }>;
  /** Number of combat settings that were changed from the build's own values. */
  configCount: number;
}

/** Stats kept in a snapshot, in display order. */
export const SNAPSHOT_STATS: Array<{ key: string; zh: string; en: string; pct?: boolean; dec?: number }> = [
  { key: 'DPS', zh: '可持續 DPS（Poe2Auto）', en: 'Sustained DPS (Poe2Auto)' },
  { key: 'PobDPS', zh: 'PoB 原始 DPS（同 PoB／poe.ninja）', en: 'Raw PoB DPS (as PoB / poe.ninja)' },
  { key: 'TotalEHP', zh: '有效生命池 EHP', en: 'Effective HP' },
  { key: 'Life', zh: '生命', en: 'Life' },
  { key: 'EnergyShield', zh: '能量護盾', en: 'Energy Shield' },
  { key: 'Mana', zh: '魔力', en: 'Mana' },
  { key: 'Spirit', zh: '精魂', en: 'Spirit' },
  { key: 'Armour', zh: '護甲', en: 'Armour' },
  { key: 'Evasion', zh: '閃避值', en: 'Evasion' },
  { key: 'FireResist', zh: '火焰抗性', en: 'Fire res.', pct: true },
  { key: 'ColdResist', zh: '冰冷抗性', en: 'Cold res.', pct: true },
  { key: 'LightningResist', zh: '閃電抗性', en: 'Lightning res.', pct: true },
  { key: 'ChaosResist', zh: '混沌抗性', en: 'Chaos res.', pct: true },
  { key: 'CritChance', zh: '暴擊率', en: 'Crit chance', pct: true, dec: 2 },
  { key: 'Speed', zh: '每秒次數', en: 'Uses per second', dec: 2 },
  { key: 'MovementSpeedMod', zh: '移動速度', en: 'Movement speed', dec: 2 },
];

/** The comparable numbers of an analysis result. */
export function statsOf(r: AnalyzeResult): Record<string, number> {
  const o = r.overview;
  const out: Record<string, number> = {};
  // Same number as the overview card: Poe2Auto's sustained DPS, PoB's raw one beside it.
  const bd = r.archetype?.dpsBreakdown;
  const raw = Number(o.FullDPS) || Number(o.CombinedDPS) || Number(o.TotalDPS) || Number(o.MinionDPS) || 0;
  out.DPS = bd?.final ?? raw;
  out.PobDPS = bd?.pob ?? raw;
  for (const s of SNAPSHOT_STATS) {
    if (s.key === 'DPS' || s.key === 'PobDPS') continue;
    const v = Number(o[s.key]);
    if (Number.isFinite(v) && o[s.key] !== undefined) out[s.key] = v;
  }
  return out;
}

export function makeSnapshot(r: AnalyzeResult, code: string, name: string, configCount: number): Snapshot {
  const info = r.info;
  const main = info.skills.find(g => g.index === info.mainSocketGroup)?.gems.find(g => !g.support)?.name;
  const items: Snapshot['items'] = {};
  for (const it of r.items) items[it.slot] = { name: it.name, title: it.title, base: it.base, rarity: it.rarity };
  return {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name, savedAt: new Date().toISOString(), code,
    mainSkill: info.mainSocketGroup, mainSkillName: main,
    title: (info.ascendancy && info.ascendancy !== 'None' ? info.ascendancy : info.class) ?? '',
    level: info.level, passives: info.passives,
    stats: statsOf(r), items, configCount,
  };
}
