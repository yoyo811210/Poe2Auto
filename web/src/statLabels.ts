// Chinese labels for Path of Building's sidebar ("All stats"). PoB sends English labels with colour
// codes ("^xE05030Total Life:"); statLabel keeps the colour and swaps the words.
// Source list: PathOfBuilding-PoE2/src/Modules/BuildDisplayStats.lua (every `label = "..."`).
import { getLang } from './i18n.ts';
import { gemName, itemName } from './names.ts';

const ZH: Record<string, string> = {
  '%Inc Armour from Tree': '天賦樹的護甲增加%', '%Inc ES from Tree': '天賦樹的能量護盾增加%',
  '%Inc Evasion from Tree': '天賦樹的閃避增加%', '%Inc Life': '生命增加%', '%Inc Mana from Tree': '天賦樹的魔力增加%',
  'Activations per Brand': '每個烙印觸發次數', 'Active Minion Limit': '召喚物上限', 'AoE Radius': '範圍半徑',
  'Armour': '護甲', 'Attachment Range': '附著範圍', 'Attack Dodge Chance': '攻擊閃躲機率', 'Attack Rate': '攻擊速度',
  'Attack/Cast Rate': '攻擊／施放速度', 'Aura Duration': '光環持續時間', 'Aura Effect Mod': '光環效果',
  'Average Burst Damage': '平均爆發傷害', 'Average Damage': '平均傷害', 'Average Hit': '平均擊中傷害',
  'Avg. Mines per Throw': '每次投擲平均地雷數', 'Avg. Traps per Throw': '每次投擲平均陷阱數',
  'Bleed DPS': '流血 DPS', 'Block Chance': '格擋機率', 'Bounces Count': '彈跳次數', 'Burning Ground DPS': '燃燒地面 DPS',
  'Cast Rate': '施放速度', 'Cast Time': '施放時間', 'Caustic Ground DPS': '腐蝕地面 DPS', 'Channel Time': '引導時間',
  'Chaos Max Hit': '混沌最大承受傷害', 'Chaos Res. Over Max': '混沌抗性溢出', 'Chaos Resistance': '混沌抗性',
  'Cold Max Hit': '冰冷最大承受傷害', 'Cold Res. Over Max': '冰冷抗性溢出', 'Cold Resistance': '冰冷抗性',
  'Combined DPS': '合計 DPS', 'Combined Total Damage': '合計總傷害', 'Corrupting Blood DPS': '腐化之血 DPS',
  'Crit Bifurcate Chance': '暴擊分歧機率', 'Crit Chance': '暴擊率', 'Crit Multiplier': '暴擊傷害加成', 'Culling DPS': '終結 DPS',
  'Curse Effect Mod': '詛咒效果', 'Damage inc. Impale': '含穿刺傷害', 'Decay DPS': '腐朽 DPS', 'Deflect Chance': '偏斜機率',
  'Deflection Rating': '偏斜值', 'Devotion': '奉獻', 'Dexterity Required': '敏捷需求', 'Dexterity': '敏捷', 'DoT DPS': '持續傷害 DPS',
  'ES Cost per second': '每秒能量護盾消耗', 'ES Leech/Gain per Hit': '每次擊中的能量護盾偷取／獲得',
  'ES Leech/On Hit Rate': '能量護盾偷取／擊中回復速率', 'ES Recovery': '能量護盾回復', 'ES Regen': '能量護盾再生',
  'Effective Crit Chance': '有效暴擊率', 'Effective Hit Pool': '有效生命', 'Effective Trigger Rate': '有效觸發頻率',
  'Elemental Max Hit': '元素最大承受傷害', 'Enemy Life Equivalent': '相當敵人生命', 'Energy Shield Cost': '能量護盾消耗',
  'Energy Shield': '能量護盾', 'Evade Chance': '閃避機率', 'Evasion rating': '閃避值', 'Fire Max Hit': '火焰最大承受傷害',
  'Fire Res. Over Max': '火焰抗性溢出', 'Fire Resistance': '火焰抗性', 'Firing Rate': '射擊速度', 'Fork Count': '分岔次數',
  'Full DPS': '全部 DPS', 'Full Dot DPS': '全部持續傷害 DPS', 'Hit Chance': '命中率', 'Hit DPS': '擊中 DPS', 'Hit Rate': '擊中頻率',
  'Ignite DPS': '點燃 DPS', 'Impale DPS': '穿刺 DPS', 'Impale Damage': '穿刺傷害', 'Intelligence Required': '智慧需求',
  'Intelligence': '智慧', 'Item Quantity': '物品數量', 'Item Rarity': '物品稀有度', 'Life Cost per second': '每秒生命消耗',
  'Life Cost': '生命消耗', 'Life Leech/Gain per Hit': '每次擊中的生命偷取／獲得', 'Life Leech/On Hit Rate': '生命偷取／擊中回復速率',
  'Life Recoverable': '可回復生命', 'Life Recovery': '生命回復', 'Life Regen': '生命再生', 'Lightning Max Hit': '閃電最大承受傷害',
  'Lightning Res. Over Max': '閃電抗性溢出', 'Lightning Resistance': '閃電抗性', 'MH Accuracy': '主手命中值',
  'Mana Cost per second': '每秒魔力消耗', 'Mana Cost': '魔力消耗', 'Mana Leech/Gain per Hit': '每次擊中的魔力偷取／獲得',
  'Mana Leech/On Hit Rate': '魔力偷取／擊中回復速率', 'Mana Recovery': '魔力回復', 'Mana Regen': '魔力再生',
  'Max Chain Count': '最大連鎖次數', 'Max Number of Seals': '最大封印數', 'Melee Evade Chance': '近戰閃避機率',
  'Mine Throwing Time': '地雷投擲時間', 'Mirage Burning Ground DPS': '幻影燃燒地面 DPS', 'Mirage Caustic Ground DPS': '幻影腐蝕地面 DPS',
  'Movement Speed Modifier': '移動速度', 'Net ES Recovery': '能量護盾淨回復', 'Net Life Recovery': '生命淨回復',
  'Net Mana Recovery': '魔力淨回復', 'Net Runic Ward Recovery': '符文結界淨回復', 'OH Accuracy': '副手命中值',
  'Phys Max Hit': '物理最大承受傷害', 'Phys. Damage Reduction': '物理傷害減免', 'Pierce Count': '穿透次數', 'Poison DPS': '中毒 DPS',
  'Presence Radius': '存在範圍', 'Proj, Split Count': '投射物分裂數', 'Proj. Speed Mod': '投射物速度', 'Projectile Count': '投射物數量',
  'Projectile Evade Chance': '投射物閃避機率', 'PvP Average Damage': 'PvP 平均傷害', 'PvP Average Hit': 'PvP 平均擊中',
  'PvP Hit DPS': 'PvP 擊中 DPS', 'PvP Hit Taken': 'PvP 承受擊中', 'Quantity Multiplier': '數量倍率', 'Rage Cost per second': '每秒怒火消耗',
  'Rage Cost': '怒火消耗', 'Rage Regen': '怒火再生', 'Rage': '怒火', 'Recoverable ES': '可回復能量護盾', 'Reload Time': '裝填時間',
  'Reservation DPS': '保留技能 DPS', 'Reserve Duration': '保留持續時間', 'Reserved Darkness': '保留的黑暗', 'Runic Ward Cost / s': '每秒符文結界消耗',
  'Runic Ward Cost': '符文結界消耗', 'Runic Ward Recovery': '符文結界回復', 'Runic Ward Regen': '符文結界再生', 'Runic Ward': '符文結界',
  'Seal Gain Frequency': '封印獲得頻率', 'Secondary Duration': '次要持續時間', 'Skill Cooldown': '技能冷卻', 'Skill DPS': '技能 DPS',
  'Skill Duration': '技能持續時間', 'Skill Movement Speed': '使用技能時移動速度', 'Soul Cost': '靈魂消耗', 'Soul Gain Prevent.': '靈魂獲得阻止',
  'Spell Block Chance': '法術格擋機率', 'Spell Dodge Chance': '法術閃躲機率', 'Spell Evade Chance': '法術閃避機率',
  'Spell Proj. Evade Chance': '法術投射物閃避機率', 'Spell Suppression Chance': '法術壓制機率', 'Stored Uses': '儲存次數',
  'Strength Required': '力量需求', 'Strength': '力量', 'Sustainable Trauma': '可維持創傷', 'Time to Gain Max Seals': '獲得最大封印時間',
  'Total DPS inc. Bleed': '總 DPS（含流血）', 'Total DPS inc. DoT': '總 DPS（含持續傷害）', 'Total DPS inc. Ignite': '總 DPS（含點燃）',
  'Total DPS inc. Impale': '總 DPS（含穿刺）', 'Total DPS inc. Poison': '總 DPS（含中毒）', 'Total Damage per Bleed': '每次流血總傷害',
  'Total Damage per Ignite': '每次點燃總傷害', 'Total Damage per Poison': '每次中毒總傷害', 'Total Darkness': '總黑暗',
  'Total Degen': '總持續流失', 'Total DoT DPS': '總持續傷害 DPS', 'Total Explode Chance': '總爆炸機率', 'Total Life': '總生命',
  'Total Mana': '總魔力', 'Total Mirage DPS': '幻影總 DPS', 'Total Net Recovery': '總淨回復', 'Total Spirit': '總精魂',
  'Total Wisp DPS': '幽魂總 DPS', 'Totem Placement Time': '圖騰放置時間', 'Trap Cooldown': '陷阱冷卻', 'Trap Throwing Time': '陷阱投擲時間',
  'Tribute': '貢品', 'Uncap. Hit Chance': '未封頂命中率', 'Unreserved Life': '未保留生命', 'Unreserved Mana': '未保留魔力',
  'Unreserved Spirit': '未保留精魂',
};

const SPLIT = /^((?:\^x[0-9A-Fa-f]{6}|\^\d)*)(.*?)(:?)\s*$/;

/** "^xE05030Total Life:" -> "^xE05030總生命：" when the interface is Chinese. */
export function statLabel(label: string): string {
  if (getLang() !== 'zh') return label;
  const m = SPLIT.exec(label);
  if (!m) return label;
  const zh = ZH[m[2].trim()];
  return zh ? `${m[1]}${zh}${m[3] ? '：' : ''}` : label;
}

/** For tests: how many labels have a translation. */
export const STAT_LABEL_COUNT = Object.keys(ZH).length;

const ATTR: Record<string, string> = { Strength: '力量', Dexterity: '敏捷', Intelligence: '智慧' };
const POOL: Record<string, string> = { Mana: '魔力', Life: '生命', 'Energy Shield': '能量護盾', 'Energy Shield and Mana': '能量護盾與魔力', Spirit: '精魂', Rage: '怒火' };
// What carries the requirement: a gem, or an item written as "Title, Base".
const requirer = (x: string) => { const g = gemName(x); return g !== x ? g : itemName({ name: x }); };
const WARNINGS: Array<[RegExp, (...m: string[]) => string]> = [
  [/^You do not meet the (Strength|Dexterity|Intelligence) requirement of (.+)$/, (a, x) => `${ATTR[a]}不足，無法滿足「${requirer(x)}」的需求`],
  [/^You have too many passive points allocated$/, () => '點的天賦超過可用點數'],
  [/^You have too many ascendancy points allocated$/, () => '點的昇華超過可用點數'],
  [/^You have too many secondary ascendancy points allocated$/, () => '點的第二昇華超過可用點數'],
  [/^You have allocated (\d+) too many weapon set (\d) passives$/, (n, s) => `武器組 ${s} 的天賦多點了 ${n} 點`],
  [/^You have (\d+) Weapon set (\d) passives available$/, (n, s) => `武器組 ${s} 還有 ${n} 點天賦可以點`],
  [/^You do not have enough (.+?)(%?) to use: (.+)$/, (p, pct, x) => `${POOL[p] ?? p}${pct ? '（%）' : ''}不足，無法使用：${x}`],
  [/^You are exceeding jewel limit with the jewel (.+)$/, x => `珠寶「${x}」超過可插數量上限`],
  [/^You are exceeding augment limit with: (.+)$/, x => `超過強化物上限：${x}`],
  [/^You have too many gems in your (.+) socket group$/, x => `「${x}」技能組的寶石太多`],
  [/^You have too many gem groups allocated\. Max allowed is (\d+)\. You have (\d+) .*$/, (a, b) => `技能組太多：上限 ${a} 組，目前 ${b} 組`],
  [/^You have too many (.+) lineage support gems allocated\. Max allowed is (\d+)\.(.*)$/, (x, n) => `「${x}」傳承輔助寶石太多，上限 ${n} 個`],
];

/** PoB's build warnings in Chinese when the interface is Chinese (unknown ones stay as they are). */
export function buildWarning(w: string): string {
  const { text, swap } = splitSwap(w);
  const zh = getLang() === 'zh';
  let out = text;
  if (zh) {
    for (const [re, f] of WARNINGS) {
      const m = re.exec(text.trim());
      if (m) { out = f(...m.slice(1)); break; }
    }
  }
  if (swap) out += zh ? `（切換到武器組 ${swap} 時就滿足）` : ` (met with weapon set ${swap} active)`;
  return out;
}

/** The engine marks a warning PoB raises on the active weapon set but that the other set meets. */
function splitSwap(w: string): { text: string; swap?: string } {
  const m = / \|\|swap:(\d)$/.exec(w);
  return m ? { text: w.slice(0, m.index), swap: m[1] } : { text: w };
}

/**
 * Not a problem, just something to know: met on the other weapon set, or weapon-set passives
 * still free to allocate.
 */
export function isWarningInfo(w: string): boolean {
  return !!splitSwap(w).swap || /^You have \d+ Weapon set \d passives available$/.test(w.trim());
}
