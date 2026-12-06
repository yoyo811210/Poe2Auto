// Names and number formats for the PoB output keys the engine compares (engine/worker.lua
// GEAR_KEYS / SKILL_KEYS), plus a short line describing what changed: "生命 +85（1,607 → 1,692）".
import type { ArchetypeTag, StatChange } from '../../shared/types.ts';
import { t } from './i18n.ts';

interface StatDef { zh: string; en: string; unit?: '%' | 'm' | 's' | '/s'; dec?: number; /** Value is a 0–100 percentage shown as is. */ pctValue?: boolean }

const DEFS: Record<string, StatDef> = {
  Life: { zh: '生命', en: 'Life' },
  EnergyShield: { zh: '能量護盾', en: 'Energy shield' },
  Mana: { zh: '魔力', en: 'Mana' },
  Spirit: { zh: '精魂', en: 'Spirit' },
  SpiritUnreserved: { zh: '未保留精魂', en: 'Unreserved spirit' },
  ManaUnreserved: { zh: '未保留魔力', en: 'Unreserved mana' },
  Armour: { zh: '護甲', en: 'Armour' },
  Evasion: { zh: '閃避', en: 'Evasion' },
  FireResist: { zh: '火焰抗性', en: 'Fire res.', unit: '%', pctValue: true },
  ColdResist: { zh: '冰冷抗性', en: 'Cold res.', unit: '%', pctValue: true },
  LightningResist: { zh: '閃電抗性', en: 'Lightning res.', unit: '%', pctValue: true },
  ChaosResist: { zh: '混沌抗性', en: 'Chaos res.', unit: '%', pctValue: true },
  BlockChance: { zh: '格擋率', en: 'Block', unit: '%', pctValue: true },
  Str: { zh: '力量', en: 'Str' },
  Dex: { zh: '敏捷', en: 'Dex' },
  Int: { zh: '智慧', en: 'Int' },
  MovementSpeedMod: { zh: '移動速度', en: 'Movement speed', unit: '%' },
  Speed: { zh: '每秒施放／攻擊', en: 'Uses per second', unit: '/s', dec: 2 },
  CritChance: { zh: '暴擊率', en: 'Crit chance', unit: '%', pctValue: true, dec: 1 },
  CritMultiplier: { zh: '暴擊加成', en: 'Crit bonus', unit: '%' },
  HitChance: { zh: '命中率', en: 'Hit chance', unit: '%', pctValue: true },
  AreaOfEffectRadiusMetres: { zh: '範圍半徑', en: 'Area radius', unit: 'm', dec: 1 },
  Duration: { zh: '持續時間', en: 'Duration', unit: 's', dec: 2 },
  ProjectileCount: { zh: '投射物數量', en: 'Projectiles' },
  ChainMax: { zh: '連鎖次數', en: 'Chains' },
  PierceCount: { zh: '穿透次數', en: 'Pierces' },
  Cooldown: { zh: '冷卻時間', en: 'Cooldown', unit: 's', dec: 2 },
  ManaCost: { zh: '魔力消耗', en: 'Mana cost' },
  SkillTriggerRate: { zh: '觸發頻率', en: 'Trigger rate', unit: '/s', dec: 2 },
  TotalDot: { zh: '持續傷害 DPS', en: 'DoT DPS' },
  BleedChanceOnHit: { zh: '流血機率', en: 'Bleed chance', unit: '%', pctValue: true },
  PoisonChanceOnHit: { zh: '中毒機率', en: 'Poison chance', unit: '%', pctValue: true },
  IgniteChanceOnHit: { zh: '點燃機率', en: 'Ignite chance', unit: '%', pctValue: true },
  ShockChanceOnHit: { zh: '感電機率', en: 'Shock chance', unit: '%', pctValue: true },
  FreezeChanceOnHit: { zh: '冰凍機率', en: 'Freeze chance', unit: '%', pctValue: true },
  KnockbackChance: { zh: '擊退機率', en: 'Knockback', unit: '%', pctValue: true },
  CullPercent: { zh: '終結門檻', en: 'Culling', unit: '%', pctValue: true },
  ImpaleChance: { zh: '穿刺機率', en: 'Impale chance', unit: '%', pctValue: true },
  TotalEHP: { zh: '有效生命池', en: 'EHP' },
};

export function statName(key: string): string {
  const d = DEFS[key];
  return d ? t(d.zh, d.en) : key;
}

function fmt(v: number, d: StatDef | undefined): string {
  const dec = d?.dec ?? (Math.abs(v) < 10 && v % 1 !== 0 ? 1 : 0);
  const s = Math.abs(v) >= 10000 ? Math.round(v).toLocaleString() : v.toFixed(dec);
  return d?.unit === '%' ? `${s}%` : d?.unit ? `${s}${d.unit}` : s;
}

/** "生命 +85（1,607 → 1,692）" */
export function changeLine(c: StatChange): { label: string; diff: string; detail: string } {
  const d = DEFS[c.key];
  const diff = c.after - c.before;
  // PoB uses 100 pierces for "pierces everything".
  if (c.key === 'PierceCount' && c.after >= 100) return { label: statName(c.key), diff: t('全部穿透', 'pierces all'), detail: `${fmt(c.before, d)} → ∞` };
  const dec = d?.dec ?? (Math.abs(diff) < 10 && diff % 1 !== 0 ? 1 : 0);
  const sign = diff > 0 ? '+' : '';
  const unit = d?.unit ?? '';
  return { label: statName(c.key), diff: `${sign}${diff.toFixed(dec)}${unit}`, detail: `${fmt(c.before, d)} → ${fmt(c.after, d)}` };
}

export const asList = (v: unknown): StatChange[] => (Array.isArray(v) ? v as StatChange[] : []);

// ---------------------------------------------------------------------------
// Build archetype: name of each tag and the stats that matter most for it.
// ---------------------------------------------------------------------------
export const ARCHETYPE_LABEL: Record<ArchetypeTag, [string, string]> = {
  attack: ['攻擊', 'Attack'], spell: ['法術', 'Spell'], minion: ['召喚物', 'Minion'],
  totem: ['圖騰', 'Totem'], trap: ['陷阱', 'Trap'], mine: ['地雷', 'Mine'],
  coc: ['暴擊觸發（CoC）', 'Cast on Critical'], trigger: ['觸發技能', 'Triggers'], crit: ['暴擊', 'Crit'], dot: ['持續傷害', 'Damage over time'],
  es: ['能量護盾', 'Energy shield'], hybrid: ['生命＋護盾', 'Life + ES'], life: ['生命', 'Life'], armour: ['護甲', 'Armour'], evasion: ['閃避', 'Evasion'],
};

/** Stat keys that matter for these tags (highlighted on listings). */
export function keyStats(tags: ArchetypeTag[]): Set<string> {
  const s = new Set<string>(['FireResist', 'ColdResist', 'LightningResist']);
  const has = (x: ArchetypeTag) => tags.includes(x);
  if (has('crit') || has('coc')) { s.add('CritChance'); s.add('CritMultiplier'); }
  if (has('coc') || has('trigger')) { s.add('Speed'); s.add('SkillTriggerRate'); }
  if (has('attack')) { s.add('Speed'); s.add('HitChance'); }
  if (has('spell')) s.add('Speed');
  if (has('es')) s.add('EnergyShield');
  if (has('hybrid')) { s.add('EnergyShield'); s.add('Life'); }
  if (has('life')) s.add('Life');
  if (has('armour')) s.add('Armour');
  if (has('evasion')) s.add('Evasion');
  return s;
}

/** One sentence on what this kind of build should look for on gear. */
export function archetypeAdvice(tags: ArchetypeTag[]): string[] {
  const out: string[] = [];
  const has = (x: ArchetypeTag) => tags.includes(x);
  if (has('coc')) out.push(t('暴擊觸發（CoC）：觸發頻率取決於觸發用攻擊的暴擊率和攻擊速度，暴擊率是最優先的屬性；被觸發的法術吃法術傷害和技能等級。', 'Cast on Critical: the trigger rate comes from the crit chance and speed of the triggering attack, so crit chance comes first; the triggered spells scale with spell damage and skill levels.'));
  else if (has('trigger')) out.push(t('觸發流：觸發條件（暴擊、異常狀態…）的頻率和被觸發技能的傷害都要顧。', 'Trigger build: keep both the trigger condition (crits, ailments…) and the triggered skills\' damage up.'));
  if (has('crit') && !has('coc')) out.push(t('暴擊流：暴擊率和暴擊加成一起堆，暴擊率太低時加成的效果有限。', 'Crit build: raise crit chance and crit bonus together; the bonus is weak while chance is low.'));
  if (has('spell') && !has('coc')) out.push(t('法術：法術傷害、施放速度、+法術技能等級最有效。', 'Spells: spell damage, cast speed and +levels to spell skills work best.'));
  if (has('totem')) out.push(t('圖騰：圖騰放置速度、圖騰數量和技能本身的傷害最重要；圖騰的血量決定牠能撐多久，你自己的攻速／施法速度不影響圖騰。', 'Totems: placement speed, number of totems and the skill’s own damage matter most; totem life decides how long they last, and your own attack/cast speed does not affect them.'));
  if (has('trap') || has('mine')) out.push(t('陷阱／地雷：投擲速度和觸發範圍比施放速度重要。', 'Traps / mines: throwing speed and trigger area matter more than cast speed.'));
  if (has('attack') && !has('coc') && !has('totem')) out.push(t('攻擊：武器本身的傷害最重要，再來是攻擊速度和命中。', 'Attacks: the weapon\'s own damage matters most, then attack speed and accuracy.'));
  if (has('minion')) out.push(t('召喚物：+召喚物技能等級和召喚物傷害、生命最有效，玩家自己的傷害詞綴幾乎沒用。', 'Minions: +minion skill levels, minion damage and minion life; your own damage mods barely help.'));
  if (has('dot')) out.push(t('持續傷害：持續傷害加成和異常狀態效果比擊中傷害重要。', 'Damage over time: DoT multipliers and ailment effect beat hit damage.'));
  if (has('es')) out.push(t('能量護盾為主：護盾和智慧優先，生命詞綴價值低。', 'Energy shield build: ES and intelligence first; life mods are worth little.'));
  return out;
}
