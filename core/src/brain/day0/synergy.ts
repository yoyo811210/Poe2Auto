// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Day-0 structural synergy analyzer from poe2brain knowledge/day0.py (analyze_ascendancy_synergies):
// tags every ascendancy notable from its stat text alone (no ladder data, no prices).
// Not ported: compute_patch_novelty_matrix and build_day0_trigger_and_enabler_catalog.
import type { AscendancyDetail, AscendancyNotable } from '../knowledge/meta.ts';

export interface Text { zh: string; en: string }

export type Day0Tag =
  | 'resource_replacement' | 'ailment_bridge' | 'universal_chassis' | 'crit_engine' | 'meta_or_cd_engine'
  | 'companion_totem_minion' | 'defense_layer' | 'friction_tax' | 'granted_skill_payload';

/** Short label and advisory for each tag. */
export const DAY0_TAGS: Record<Day0Tag, { label: Text; advisory: Text }> = {
  resource_replacement: {
    label: { zh: '資源替代', en: 'Resource replacement' },
    advisory: {
      zh: '改用其他資源支付技能，可消除魔力瓶頸，讓元技能高速循環（暴擊施放、元素異常施放、格擋施放），或解鎖不需精魂的傳奇；要搭配防禦裝備或基石一起評估，不能只看自身消耗。',
      en: 'Resource replacement can remove Mana bottlenecks for rapid Meta-Trigger loops (Cast on Critical / Cast on Elemental Ailment / Cast on Block) or unlock zero-Spirit uniques; evaluate paired with mitigation gear/keystones, not only raw self-cost.',
    },
  },
  ailment_bridge: {
    label: { zh: '異常狀態橋接', en: 'Ailment bridge' },
    advisory: {
      zh: '讓不同元素的傷害也能造成異常狀態，可自我循環元素異常施放、三位一體、雙異常，或對不同類型的技能做全畫面控場。',
      en: 'Cross-element ailment bridge enables self-looping Cast on Elemental Ailment / Trinity / Double-Ailment or screen-wide CC locks across non-matching skill types.',
    },
  },
  universal_chassis: {
    label: { zh: '通用骨架', en: 'Universal chassis' },
    advisory: {
      zh: '通用的多技能與防禦配裝骨架：法術、攻擊與專家模式交易裝備都適用，不要只綁定單一開荒流派。',
      en: 'Universal multi-skill & defensive gearing chassis — evaluate across Spells, Attacks, and HC trade gear rather than pigeonholing into one starter archetype.',
    },
  },
  crit_engine: {
    label: { zh: '暴擊引擎', en: 'Crit engine' },
    advisory: {
      zh: '高乘算暴擊引擎：必須用有暴擊裝備（或暴擊施放）的模板評估，零暴擊的裸裝測試會嚴重低估真實傷害成長。',
      en: 'High multiplicative Crit engine — must be evaluated on geared Crit/CoC templates (bare 0%-crit probes severely under-report true DPS scaling).',
    },
  },
  meta_or_cd_engine: {
    label: { zh: '元技能／冷卻引擎', en: 'Meta / cooldown engine' },
    advisory: {
      zh: '元技能觸發、冷卻或回響類加成：單技能的 PoB 靜態測試常常只算到一部分，請自行確認觸發頻率與冷卻回復的效果。',
      en: 'Meta-trigger / Cooldown / Echo multiplier — often partially unmodeled in single-skill static PoB2 probes; verify trigger cadence and CDR scaling.',
    },
  },
  companion_totem_minion: {
    label: { zh: '同伴／圖騰／召喚物', en: 'Companion / totem / minion' },
    advisory: {
      zh: '同伴、圖騰、召喚物的加成：注意多個單位的傷害轉移、替你承受攻擊的有效生命，以及 PoB 對每個單位或同伴少算的情況。',
      en: 'Companion / Totem / Minion scaling — check multi-body damage transfer, hit-redirection EHP, and PoB2 per-body/companion under-counting caveats.',
    },
  },
  defense_layer: {
    label: { zh: '防禦層', en: 'Defence layer' },
    advisory: {
      zh: '直接減傷或提高最大承受傷害的防禦層：同時確認有效生命的數字，以及和專家模式交易裝備的搭配。',
      en: 'Direct mitigation / max-hit survival layer — verify both raw EHP and synergy with HC trade gear.',
    },
  },
  friction_tax: {
    label: { zh: '硬性限制', en: 'Friction tax' },
    advisory: {
      zh: '硬性機制限制或代價：確認它會不會妨礙開荒或自力（SSF）玩法，或能否用特定裝備、構築方式避開。',
      en: 'Hard mechanical constraint or friction tax — check whether it restricts Day-0/SSF adoption or can be bypassed via specific gear/build structure.',
    },
  },
  granted_skill_payload: {
    label: { zh: '給予技能', en: 'Granted skill' },
    advisory: { zh: '這個天賦會給予一個技能。', en: 'This notable grants a skill.' },
  },
};

const TAG_PATTERNS: Array<[Day0Tag, RegExp]> = [
  ['resource_replacement', /(?:replace\s+mana|instead\s+of\s+mana|have\s+no\s+spirit|gain\s+life\s+costs|costs?\s+also\s+life|spend\s+life\s+instead|infernal\s+flame|blood\s+magic|maximum\s+darkness)/i],
  ['ailment_bridge', /(?:all\s+damage.*(?:contributes?\s+to|can)\s+(?:flammability|ignite|freeze|shock|chill|electrocute|poison|bleed|pin)|damage\s+can\s+(?:ignite|shock|freeze|pin)|apply\s+an\s+additional\s+(?:shock|ignite|curse)|projectile\s+damage\s+builds\s+pin)/i],
  ['universal_chassis', /(?:additional\s+rune(?:-only)?\s+sockets?|tattoo\s+runes?|transformed\s+into\s+more\s+powerful\s+related\s+modifiers|upgraded\s+into\s+stronger|additional\s+ring\s+slot|additional\s+charm|allocate\s+passives?\s+from|starting\s+point|attribute\s+passive\s+skills\s+can\s+instead\s+grant|\+\d+\s+to\s+level\s+of\s+all|effect\s+of\s+small\s+passive\s+skills|bonded\s+modifiers?|gem\s+quality\s+grants\s+socketed\s+skills|secondary\s+quality|alternate\s+quality|weapon\s+set\s+skill\s+points|equip.*staff.*focus)/i],
  ['crit_engine', /(?:more\s+critical\s+damage\s+bonus|critical\s+hit\s+chance\s+is\s+\d+|inevitable\s+crit|reroll.*critical|critical\s+hits?\s+ignore|base\s+critical\s+hit\s+chance|critical\s+weakness|excess\s+chance\s+to\s+hit.*critical)/i],
  ['meta_or_cd_engine', /(?:meta\s+skill|cooldown\s+recovery|reset.*cooldown|chance\s+to\s+echo|chance\s+to\s+repeat|trigger\s+socketed|energy\s+gained|persistent\s+buff.*reservation|command\s+skills?)/i],
  ['companion_totem_minion', /(?:companion|totem\s+limit|maximum.*totems?|minion|djinn|offering|manifest\s+weapon|ancestral\s+spirits?|unholy\s+might|beasts?\s+in\s+your)/i],
  ['defense_layer', /(?:maximum\s+(?:fire|cold|lightning|chaos|all\s+elemental)\s+resistance|damage.*taken\s+as\s+(?:fire|cold|lightning|chaos)|block\s+chance|less\s+damage\s+taken|take\s+\d+%\s+less\s+damage|cannot\s+change\s+while\s+you\s+have\s+energy\s+shield|extra\s+damage\s+from\s+critical\s+hits|deflection|sorcery\s+ward|energy\s+shield\s+recharge|overflow.*(?:life|energy\s+shield)|taken\s+from\s+mana\s+before\s+life|prevented.*over\s+\d+\s+seconds|added\s+to\s+armour|more\s+maximum\s+life|more\s+armour)/i],
  ['friction_tax', /(?:-\d+%\s+to\s+(?:all\s+)?elemental\s+resistances|\d+%\s+less\s+(?:armour|evasion|spirit|maximum\s+mana|maximum\s+life|movement\s+speed|poison\s+duration)|you\s+have\s+no\s+spirit|normal\s+body\s+armour|lose.*when\s+hit|cannot\s+gain\s+spirit\s+from)/i],
];

export interface NotableSynergyTag {
  notable: string;
  zh: string | null;
  minPoints: number | null;
  prereqNotables: string[];
  tags: Day0Tag[];
  advisories: Text[];
}

export interface AscendancySynergyProfile {
  ascendancy: string;
  className: string;
  maxNotablesIn8pt: number;
  gatewayCount: number;
  payloadHighlights: Text[];
  synergyFlags: Day0Tag[];
  advisories: Text[];
  notableTags: NotableSynergyTag[];
}

export function notableFullText(n: Pick<AscendancyNotable, 'name' | 'stats' | 'choice_options'>): string {
  const parts = [n.name, ...n.stats];
  for (const o of n.choice_options) parts.push(o.name, ...o.stats);
  return parts.join(' | ');
}

type BudgetNotable = Pick<AscendancyNotable, 'name' | 'min_points' | 'prereq_notables'>;

/** Exact maximum number of notables reachable within `budget` ascendancy points. */
export function maxNotablesInBudget(notables: BudgetNotable[], budget = 8): number {
  const byName = new Map(notables.map(n => [n.name, n]));
  const incCost = new Map<string, number>();
  for (const n of notables) {
    const mp = n.min_points ?? 2;
    if (n.prereq_notables.length) {
      let parent = 0;
      for (const p of n.prereq_notables) { const pm = byName.get(p)?.min_points; if (pm !== null && pm !== undefined) parent = Math.max(parent, pm); }
      incCost.set(n.name, Math.max(1, mp - parent));
    } else incCost.set(n.name, Math.max(1, mp));
  }
  // poe2brain sorts by `min_points or 2` (a 0-point free entry sorts as 2), then name.
  const names = [...byName.keys()].sort((a, b) => ((byName.get(a)!.min_points || 2) - (byName.get(b)!.min_points || 2)) || (a < b ? -1 : a > b ? 1 : 0));
  let best = 0;
  const dfs = (idx: number, chosen: Set<string>, spent: number): void => {
    if (chosen.size > best) best = chosen.size;
    if (idx >= names.length || spent >= budget) return;
    if (chosen.size + (names.length - idx) <= best) return;
    const nm = names[idx]!;
    const req = new Set([nm, ...byName.get(nm)!.prereq_notables]);
    const fresh = [...req].filter(x => !chosen.has(x) && incCost.has(x));
    const add = fresh.reduce((s, x) => s + incCost.get(x)!, 0);
    if (spent + add <= budget) dfs(idx + 1, new Set([...chosen, ...fresh]), spent + add);
    dfs(idx + 1, chosen, spent);
  };
  dfs(0, new Set(), 0);
  return best;
}

const fmtNum = (v: number): string => (Number.isInteger(v) ? v.toFixed(1) : String(v));

/** Classify every notable of an ascendancy by its stat text. */
export function analyzeAscendancySynergies(detail: AscendancyDetail): AscendancySynergyProfile {
  const granted = new Map(detail.granted_skill_details.map(g => [g.name.toLowerCase(), g]));
  const notableTags: NotableSynergyTag[] = [];
  const flags: Day0Tag[] = [];
  const advisories: Text[] = [];
  const addAdvisory = (t: Text): void => { if (!advisories.some(a => a.en === t.en)) advisories.push(t); };

  for (const n of detail.notables) {
    const text = notableFullText(n);
    const tags: Day0Tag[] = [];
    const advs: Text[] = [];
    for (const [tag, re] of TAG_PATTERNS) {
      if (re.test(text)) {
        tags.push(tag);
        advs.push(DAY0_TAGS[tag].advisory);
        if (!flags.includes(tag)) flags.push(tag);
        addAdvisory(DAY0_TAGS[tag].advisory);
      }
    }
    const matched = [...n.granted_skills, n.name].map(s => granted.get(s.toLowerCase())).filter(g => g !== undefined);
    if (matched.length) {
      if (!tags.includes('granted_skill_payload')) tags.push('granted_skill_payload');
      if (!flags.includes('granted_skill_payload')) flags.push('granted_skill_payload');
      for (const g of matched) {
        const bits = [g.name];
        if (g.base_effectiveness !== null) bits.push(`baseEff=${fmtNum(g.base_effectiveness)}`);
        if (g.base_multiplier_l20 !== null) bits.push(`L20Mult=${fmtNum(g.base_multiplier_l20)}x`);
        if (g.cooldown !== null) bits.push(`CD=${fmtNum(g.cooldown)}s`);
        advs.push({ zh: `給予技能：${bits.join(' | ')}`, en: `Granted skill payload: ${bits.join(' | ')}` });
      }
    }
    notableTags.push({ notable: n.name, zh: n.zh, minPoints: n.min_points, prereqNotables: [...n.prereq_notables], tags, advisories: advs });
  }

  const maxNotables = maxNotablesInBudget(detail.notables, 8);
  const gateways = detail.notables.filter(n => !n.prereq_notables.length).length;
  if (maxNotables <= 3) {
    advisories.push({
      zh: `點數限制：必經的入口天賦讓 8 點最多只能拿 ${maxNotables} 個核心天賦（小心需要 9 點的不合法組合）。`,
      en: `Point-economy constraint: mandatory gateway caps 8-point builds at ${maxNotables} total notables (verify illegal 9-point branch combinations!).`,
    });
  } else if (maxNotables >= 5) {
    advisories.push({
      zh: `點數優勢：1 點的天賦讓 8 點最多可拿 ${maxNotables} 個核心天賦。`,
      en: `Point-economy advantage: 1-point nodes allow up to ${maxNotables} notables within 8 ascendancy points.`,
    });
  }

  const payload: Text[] = [];
  for (const g of detail.granted_skill_details) {
    if (g.base_effectiveness !== null && g.base_effectiveness >= 2.0) {
      const ratio = Math.round((g.base_effectiveness / 4.0) * 100) / 100;
      payload.push({
        zh: `${g.name}（法術基礎效用 ${fmtNum(g.base_effectiveness)}，約一般法術的 ${ratio} 倍）`,
        en: `${g.name} (spell baseEff=${fmtNum(g.base_effectiveness)}, ${ratio}x median spell)`,
      });
    } else if (g.base_multiplier_l20 !== null && g.base_multiplier_l20 >= 1.5) {
      const ratio = Math.round((g.base_multiplier_l20 / 1.8) * 100) / 100;
      payload.push({
        zh: `${g.name}（20 級攻擊倍率 ${fmtNum(g.base_multiplier_l20)} 倍，約一般攻擊的 ${ratio} 倍）`,
        en: `${g.name} (attack L20Mult=${fmtNum(g.base_multiplier_l20)}x, ${ratio}x median attack)`,
      });
    }
  }

  return {
    ascendancy: detail.name, className: detail.class_name, maxNotablesIn8pt: maxNotables, gatewayCount: gateways,
    payloadHighlights: payload, synergyFlags: flags, advisories, notableTags,
  };
}
