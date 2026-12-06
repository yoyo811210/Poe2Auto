// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Pinnacle boss / trial entry cost vs chase drop EV (trade/economy_bosses.py).
import type { CurrencyQuote } from './economy.ts';
import { type Text, pyRound, t } from './util.ts';
import { twName } from './zh.ts';

export const VARIABLE_ROLL_FLOOR_WARNING = t('僅為底價：熱門頂級詞綴的成品可賣到數倍以上', 'Floor price only — top meta rolls sell for multiples higher');
export const TEMPORALIS_NO_HIT_NOTE = t('需要「最後的火焰」傳奇聖物的無傷通關', 'Requires The Last Flame Unique Relic no-hit run');
export const STANDARD_UNIQUE_QUOTE_NOTE = t('一般流通傳奇報價', 'Standard liquid unique quote');

export interface BossSpec {
  id: string;
  name: Text;
  tickets: Array<[string, number]>;
  drops: Array<[string, boolean]>;
  variance: 'low' | 'medium' | 'high';
  tip: Text;
}

export const ENDGAME_BOSS_SPECS: readonly BossSpec[] = [
  {
    id: 'arbiter_of_ash', name: t('灰燼仲裁者（燃燒巨石）', 'Arbiter of Ash (The Burning Monolith)'),
    tickets: [['Faded Crisis Fragment', 1], ['Ancient Crisis Fragment', 1], ['Weathered Crisis Fragment', 1]],
    drops: [['Morior Invictus', false], ['Sacred Flame', false], ['Prism of Belief', true]], variance: 'high',
    tip: t('每次挑戰需要 3 個危機碎片。信念稜鏡的底價反映冷門技能；+3 熱門技能的成品可賣 15–80+ 神聖石。',
      '3 Crisis Fragments required per attempt. Prism of Belief floor price reflects off-meta skills; +3 meta skill rolls sell for 15–80+ Divine.'),
  },
  {
    id: 'xesht_breach', name: t('賽西特，吾等合一（扭曲領域）', 'Xesht, We That Are One (Twisted Domain)'),
    tickets: [['Breachstone', 1]], drops: [['Controlled Metamorphosis', true], ['Hand of Wisdom and Action', false]], variance: 'medium',
    tip: t('穩定的中等變異度首領農場；受控變形戒指的範圍（巨大／非常大）決定頂級大獎。',
      'Consistent mid-variance boss farm; Controlled Metamorphosis ring radius (Massive / Very Large) drives top-end jackpots.'),
  },
  {
    id: 'simulacrum_kosis', name: t('幻像（寇西斯與恐懼萬物）', 'Simulacrum (Kosis & Omniphobia)'),
    tickets: [['Simulacrum', 1]], drops: [['Megalomaniac', true], ['Melting Maelstrom', false]], variance: 'high',
    tip: t('狂妄者的底價是爛天賦組合；2–3 個最佳核心天賦組合與萃取情緒才是真正的期望值。',
      'Megalomaniac floor price is for bricked notables; 2–3 BIS notable combos and Distilled Liquid Emotions supply the real EV.'),
  },
  {
    id: 'king_in_the_mists', name: t('迷霧之王（虛無之境／祭祀）', 'The King in the Mists (Crux of Nothingness / Ritual)'),
    tickets: [['An Audience with the King', 1]], drops: [['From Nothing', true], ['Ingenuity', false]], variance: 'low',
    tip: t('本賽季入場成本低；靠近頂級天賦群的「無中生有」基石與高詞綴「獨創」腰帶帶來上限。在首領祭祀地圖中，先擊殺地圖首領，讓它在之後的祭壇重生。',
      'Low entry cost in Forbidden Rites; From Nothing keystones near top clusters and high-roll Ingenuity belts drive upside. In Boss Ritual maps, kill the map boss first so it respawns in subsequent Ritual altars.'),
  },
  {
    id: 'olroth_expedition', name: t('歐洛斯，墮落之源（探險日誌）', 'Olroth, Origin of the Fall (Expedition Logbook)'),
    tickets: [['Expedition Logbook', 1]], drops: [["Olroth's Resolve", false], ['Svalinn', false]], variance: 'medium',
    tip: t('入場成本低，固定詞綴的高價掉落（歐洛斯的決心、斯瓦林）加上維瑞西姆與異域錢幣等額外戰利品。',
      "Low ticket cost with huge fixed-roll chase drops (Olroth's Resolve, Svalinn) plus Verisium & Exotic Coinage side-loot."),
  },
  {
    id: 'sekhema_zarokh', name: t('時光者札洛克（賽克瑪試煉）', 'Zarokh, the Temporal (Trial of the Sekhemas)'),
    tickets: [['Djinn Barya', 1]], drops: [['Against the Darkness', true], ['Temporalis', false]], variance: 'low',
    tip: t('堆到 75%+ 榮耀抗性與 120%+ 怪物聖物數量，讓札洛克掉落雙倍傳奇聖物（追「最後的火焰」→ 時光之刃），同時有保底的「對抗黑暗」與昇華代打收入。',
      'Stack 75%+ Honour Resistance + 120%+ Monster Relic Quantity so Zarokh drops double Unique Relics (hunting The Last Flame -> Temporalis) alongside guaranteed Against the Darkness & ascendancy carry income.'),
  },
  {
    id: 'trial_of_chaos', name: t('試煉大師（混沌試煉）', 'The Trialmaster (Trial of Chaos)'),
    tickets: [['Inscribed Ultimatum', 1]], drops: [['The Adorned', false], ["Mahuxotl's Machination", false]], variance: 'medium',
    tip: t('每 10 個房間保底掉落魂核與命運，在收集致命／勝利／怯懦命運合成「裝飾者」時降低變異。',
      'Guaranteed Soul Core & Fate drops per 10-room run buffer variance while assembling Deadly/Victorious/Cowardly Fates for The Adorned.'),
  },
];

export function dropPricingNote(dropName: string, isVariableRoll: boolean): Text {
  if (isVariableRoll) return VARIABLE_ROLL_FLOOR_WARNING;
  if (dropName === 'Temporalis') return TEMPORALIS_NO_HIT_NOTE;
  return STANDARD_UNIQUE_QUOTE_NOTE;
}

export interface BossTicketRow { name: string; nameZh: string | null; quantity: number; unitExalted: number | null; unitDivine: number | null }
export interface BossDropRow { name: string; nameZh: string | null; exalted: number | null; divine: number | null; isVariableRoll: boolean; pricingNote: Text }
export interface BossEncounter {
  id: string;
  name: Text;
  entryTickets: BossTicketRow[];
  entryCostExalted: number | null;
  entryCostDivine: number | null;
  chaseDrops: BossDropRow[];
  topStandardDrop: string | null;
  topStandardDropDivine: number | null;
  jackpotToTicketRatio: number | null;
  variance: string;
  strategyTip: Text;
}
export interface BossEvResult { league: string; divineExalted: number; encounters: BossEncounter[] }

export async function calculateBossEv(
  league: string,
  o: { divineExalted: number; getPrice: (name: string) => Promise<CurrencyQuote | null>; encounter?: string | null; bossSpecs?: readonly BossSpec[] },
): Promise<BossEvResult> {
  const divEx = Math.max(1, o.divineExalted || 450);
  const encFilter = (o.encounter ?? '').trim().toLowerCase();
  const out: BossEncounter[] = [];
  for (const spec of o.bossSpecs ?? ENDGAME_BOSS_SPECS) {
    if (encFilter && !spec.id.includes(encFilter) && !spec.name.en.toLowerCase().includes(encFilter) && !spec.name.zh.includes(encFilter)) continue;
    const tickets: BossTicketRow[] = [];
    let entryEx = 0;
    let entryPriced = true;
    for (const [name, qty] of spec.tickets) {
      const q = await o.getPrice(name);
      const unit = q && q.exalted > 0 ? pyRound(q.exalted, 2) : null;
      if (unit === null) entryPriced = false;
      else entryEx += unit * qty;
      tickets.push({ name, nameZh: twName(name) ?? null, quantity: qty, unitExalted: unit, unitDivine: unit !== null ? pyRound(unit / divEx, 3) : null });
    }
    const drops: BossDropRow[] = [];
    let bestEx = 0;
    let bestName: string | null = null;
    for (const [name, isVar] of spec.drops) {
      const q = await o.getPrice(name);
      const dEx = q && q.exalted > 0 ? pyRound(q.exalted, 2) : null;
      if (dEx !== null && name !== 'Temporalis' && dEx > bestEx) { bestEx = dEx; bestName = name; }
      drops.push({ name, nameZh: twName(name) ?? null, exalted: dEx, divine: dEx !== null ? pyRound(dEx / divEx, 3) : null, isVariableRoll: isVar, pricingNote: dropPricingNote(name, isVar) });
    }
    const ratio = entryPriced && entryEx > 0 && bestEx > 0 ? pyRound(bestEx / entryEx, 1) : null;
    out.push({
      id: spec.id, name: spec.name, entryTickets: tickets,
      entryCostExalted: entryPriced ? pyRound(entryEx, 2) : null, entryCostDivine: entryPriced ? pyRound(entryEx / divEx, 3) : null,
      chaseDrops: drops, topStandardDrop: bestName, topStandardDropDivine: bestEx > 0 ? pyRound(bestEx / divEx, 2) : null,
      jackpotToTicketRatio: ratio, variance: spec.variance, strategyTip: spec.tip,
    });
  }
  out.sort((a, b) => Number(b.jackpotToTicketRatio !== null) - Number(a.jackpotToTicketRatio !== null) || (b.jackpotToTicketRatio ?? 0) - (a.jackpotToTicketRatio ?? 0));
  return { league, divineExalted: pyRound(divEx, 2), encounters: out };
}
