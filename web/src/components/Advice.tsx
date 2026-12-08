// Notes on how the boss DPS was worked out where PoB alone would be wrong (shown on the check-up page).
import type { ReactNode } from 'react';
import { breakdownMatters, DpsBreakdownView } from './DpsBreakdown.tsx';
import type { Archetype } from '../../../shared/types.ts';
import { compact } from '../format.ts';
import { t } from '../i18n.ts';
import { gemName } from '../names.ts';

/** How the boss number was worked out where PoB alone would be wrong (all shown, nothing hidden). */
export function DpsNotes({ a }: { a: Archetype }) {
  const lines: ReactNode[] = [];
  if (a.onKillDps) lines.push(t('敵人死亡才觸發的傷害（例如炙熱之死、屍體爆炸）約 {d}，打單隻首領時不會發生，已從首領 DPS 扣除；清圖時仍有效。',
    'On-kill damage (Fiery Death, corpse explosions) of about {d} never happens against a single boss, so it is left out of boss DPS; it still counts for mapping.', { d: compact(a.onKillDps) }));
  if (a.infernalLegionDps) lines.push(t('煉獄軍團：召喚物以「最大生命 × 比例」當火焰基礎傷害點燃周圍敵人，PoB 沒有計算，這裡依官方說明加上約 {d} 的點燃 DPS（同一敵人只算最強的一個點燃）。',
    'Infernal Legion: minions ignite nearby enemies as though dealing fire damage equal to a share of their maximum life. PoB has no calculation for it; about {d} of ignite DPS is added from the official text (only the strongest ignite on an enemy counts).', { d: compact(a.infernalLegionDps) }));
  if (a.apparitionDps) lines.push(t('深淵幻影（庫勒馬克的管家）：主法術每次施放再以 {f}% 的傷害重放一次，PoB 沒有計算，已加上約 {d}。假設每次施放都有暴擊球可用，實際取決於你產生暴擊球的速度。',
    'Abyssal Apparition (Steward of Kulemak): your spell is cast again at {f}% damage; PoB has no calculation for it, about {d} is added. Assumes a Power Charge for every cast; the real rate depends on how fast you gain them.', { d: compact(a.apparitionDps), f: 100 + (a.apparitionFinal ?? -50) }));
  for (const g of a.metaTrigger?.groups ?? []) {
    const d = g.detail;
    if (g.kind === 'ailment') {
      lines.push(t('元素異常施放（官方公式）：點燃得到「敵人威力 {p} × 點燃總傷害占異常門檻的比例」、感電得到「威力 × 1」、冰凍得到「威力 × 10」的能量，再乘 (1 + {gen}%)；存滿 {max} 能量觸發 {s}，且傷害少 20%。依 {src} 每秒 {h} 次命中：點燃機率 {ic}%（每次 {ir}% 門檻）、感電機率 {sc}%、每秒冰凍 {fz} 次，對首領約每秒觸發 {r} 次。冰凍沒算累積值衰退和冰凍後的免疫，是上限。',
        "Cast on Elemental Ailment (official formula): an Ignite gives Power {p} × (the Ignite's total damage as a share of the ailment threshold), a Shock Power × 1, a Freeze Power × 10 energy, times (1 + {gen}%); at {max} energy it triggers {s}, which deal 20% less damage. From {src} with {h} hits/s: {ic}% ignite chance ({ir}% of the threshold each), {sc}% shock chance, {fz} freezes/s — about {r} triggers per second on a boss. Freeze build-up decay and freeze immunity are not counted, so this is an upper bound.", {
          p: a.metaTrigger?.power ?? 20, gen: g.gen, max: Math.round(g.maxEnergy), s: g.spells.map(gemName).join(t('、', ', ')) || '—', src: gemName(a.metaTrigger?.source ?? ''),
          h: d ? d.hitsPerSec.toFixed(2) : '?', ic: d ? (d.igniteChance ?? 0).toFixed(1) : '?', ir: d ? ((d.igniteRatio ?? 0) * 100).toFixed(1) : '?',
          sc: d ? (d.shockChance ?? 0).toFixed(1) : '?', fz: d ? (d.freezesPerSec ?? 0).toFixed(3) : '?', r: g.triggersPerSec.toFixed(4),
        }));
      continue;
    }
    lines.push(t('暴擊施放（官方公式）：每次暴擊得到「敵人威力 {p} × (1 + {gen}%) × 暴擊傷害占敵人異常門檻的比例」的能量，存滿 {max} 能量（被觸發法術基礎施放時間每 0.1 秒 10 點）就觸發 {s}，且傷害少 20%。依 {src} 每秒 {h} 次命中、暴擊率 {c}%、暴擊傷害 {hit} ÷ 門檻 {th}，對首領約每秒觸發 {r} 次（每 {sec} 秒一次）。PoB 原本把被觸發法術當成自己施放，會高估很多。',
      "Cast on Critical (official formula): each crit gives Power {p} × (1 + {gen}%) × (crit damage as a share of the enemy's ailment threshold) energy; at {max} energy (10 per 0.1 s of the spells' base cast time) it triggers {s}, which deal 20% less damage. From {src} with {h} hits/s, {c}% crit chance and a {hit} crit against a {th} threshold, that is about {r} triggers per second on a boss (one every {sec} s). PoB counted the triggered spells as self-cast, far too high.", {
        p: a.metaTrigger?.power ?? 20, gen: g.gen, max: Math.round(g.maxEnergy), s: g.spells.map(gemName).join(t('、', ', ')), src: gemName(a.metaTrigger?.source ?? ''),
        h: d ? d.hitsPerSec.toFixed(2) : '?', c: d ? (d.critChance ?? 0).toFixed(0) : '?', hit: d ? compact(d.critHit) : '?', th: d ? compact(d.threshold) : '?',
        r: g.triggersPerSec.toFixed(3), sec: g.triggersPerSec > 0 ? (1 / g.triggersPerSec).toFixed(1) : '∞',
      }));
  }
  if (a.minionRotation) {
    const r = a.minionRotation;
    lines.push(t('召喚物輪流用技能：{list}。假設每個指令技能冷卻一好就下指令（PoB 每個只算一個）{basic}；指令技能占用 {busy}% 的時間{over}，合計約 {d}。',
      'Minion rotation: {list}. Assumes each commanded skill is used whenever it is ready (PoB counts only one){basic}; commanded skills take {busy}% of its time{over}, about {d} in total.', {
        list: r.skills.map(x => `${gemName(x.name)} ${compact(x.dps)}${x.auto ? '' : ` (${t('每秒 {n} 次', '{n}/s', { n: x.rate.toFixed(2) })})`}`).join(t('、', ', ')),
        basic: r.basic ? t('，其餘時間用「{b}」', ', with "{b}" in the time left', { b: gemName(r.basic) }) : '',
        busy: Math.round(r.busy * 100), over: r.busy > 1 ? t('（超過 100%，已按比例縮小）', ' (over 100%, scaled down)') : '', d: compact(r.total),
      }));
  }
  if (a.metaTrigger?.unmodelled?.length) lines.push(t('{g}：觸發次數取決於你的操作（用護符、翻滾、召喚物死亡、格擋…），從配裝數字算不出來；被觸發的法術目前照 PoB 當成自己施放，這部分 DPS 偏高，只套用了官方的「傷害少 20%」。',
    '{g}: how often it triggers depends on play (charm use, dodge rolls, minion deaths, blocks…) and cannot be worked out from the build; the triggered spells still count as self-cast as in PoB, so that part is too high (only the official 20% less damage is applied).', { g: a.metaTrigger.unmodelled.map(gemName).join(t('、', ', ')) }));
  if (a.metaTrigger && !a.metaTrigger.boss) lines.push(t('暴擊施放的觸發率只在首領情境下計算；清圖數字仍是 PoB 的估計（偏高）。', "Cast on Critical trigger rate is only modelled against a boss; mapping numbers are PoB's estimate (too high)."));
  if (a.glory) lines.push(t('澤菲的惡名：技能需要 {r} 榮耀才能使用，只有花費生命時累積（生命花費的 {g}%）。主技能每次花費 {l} 生命，只夠用 {f}% 的次數，DPS 已按此打折。要用這個輔助，需要大量花費生命的技能。',
    "Zerphi's Infamy: the skill needs {r} Glory, built only from Life spent ({g}% of it). The main skill spends {l} Life per use, enough for {f}% of its uses; DPS is scaled down to match. It needs skills that spend a lot of Life.", { r: a.glory.required, g: a.glory.genPct, l: Math.round(a.glory.lifeCost), f: (a.glory.factor * 100).toFixed(1) }));
  if (a.inexorableSeconds !== undefined) lines.push(t('無情暴擊：暴擊率依「距離上次暴擊的秒數」上升。PoB 預設為 10 秒（全滿），這裡改用你的平均暴擊間隔約 {s} 秒。',
    'Inexorable Critical: crit chance grows with the seconds since your last crit. PoB assumes 10 s (full); this uses your average time between crits, about {s} s.', { s: a.inexorableSeconds }));
  if (a.minionSustain) lines.push(a.minionSustain.to
    ? t('召喚物技能：「{from}」要下指令且遊戲資料沒有冷卻時間，PoB 會當成每次施法都放（高估），所以改算能持續施放的「{to}」。', "Minion skill: \"{from}\" is commanded and the game data has no cooldown, so PoB would count a use every cast (too high); \"{to}\", which can be kept up, is used instead.", { from: a.minionSustain.from, to: a.minionSustain.to })
    : t('召喚物技能：「{from}」要下指令且遊戲資料沒有冷卻時間，無法算出持續 DPS，以 0 計（PoB 原本算 {v}）。', "Minion skill: \"{from}\" is commanded and the game data has no cooldown, so it has no sustained DPS and counts as 0 (PoB had {v}).", { from: a.minionSustain.from, v: Math.round(a.minionSustain.before ?? 0).toLocaleString() }));
  const bd = a.dpsBreakdown;
  const showBd = !!bd && breakdownMatters(bd.pob, bd.final);
  if (!lines.length && !showBd) return null;
  return (
    <details className="dps-notes small" open>
      <summary>{t('首領 DPS 的特殊計算', 'How the boss DPS was worked out')}</summary>
      {showBd && <DpsBreakdownView title={t('目前戰鬥設定下', 'In the current combat settings')} pob={bd!.pob} final={bd!.final} steps={bd!.steps} />}
      {lines.length > 0 && <ul>{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </details>
  );
}
