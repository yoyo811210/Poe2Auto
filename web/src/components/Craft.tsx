// Crafting guide: how to make one item of a build (usually the goal build) step by step.
// Facts come from game data PoB ships (mod groups and tiers per base, the item level each tier
// needs, which essence guarantees which mod). GGG does not publish PoE2's mod weights, so the
// "chance per roll" is an equal-weight estimate and is labelled as one.
import { useEffect, useState } from 'react';
import type { BuildGoal, CraftMod, CraftPlan } from '../../../shared/types.ts';
import { craftPlan } from '../api.ts';
import { t, useLang } from '../i18n.ts';
import { baseName, itemName, modLine, slotLabel } from '../names.ts';
import { TRADE_SLOT_ORDER, TradeButton } from './Trade.tsx';
import { CraftSolver } from './toolbox/CraftTab.tsx';

const pc = (p: number) => (p >= 0.1 ? `${(p * 100).toFixed(0)}%` : p > 0 ? `${(p * 100).toFixed(1)}%` : '0%');

export function CraftPanel({ code, mainSkill, goal }: { code: string; mainSkill?: number; goal?: BuildGoal }) {
  useLang();
  const [useGoal, setUseGoal] = useState(!!goal?.code);
  const [slot, setSlot] = useState('Body Armour');
  const [plan, setPlan] = useState<CraftPlan>();
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);
  const src = useGoal && goal?.code ? goal.code : code;
  useEffect(() => {
    let live = true;
    setPlan(undefined); setErr(undefined); setBusy(true);
    craftPlan({ code: src, mainSkill: src === code ? mainSkill : undefined, slot })
      .then(p => { if (live) setPlan(p); })
      .catch(e => { if (live) setErr((e as Error).message); })
      .finally(() => { if (live) setBusy(false); });
    return () => { live = false; };
  }, [src, slot, code, mainSkill]);

  return (
    <div className="craft">
      <p className="muted small">{t('選一個欄位，看看怎麼把那件裝備做出來：要什麼底材和物品等級、哪條詞綴可以用精髓保證、剩下的要靠擲多少次。',
        'Pick a slot to see how to make that item: the base and item level, which mod an essence guarantees, and what is left to roll.')}</p>
      <div className="craft-top">
        {goal?.code && (
          <label className="small"><input type="checkbox" checked={useGoal} onChange={e => setUseGoal(e.target.checked)} />
            {t('做目標「{n}」的裝備', 'Craft the goal "{n}" gear', { n: goal.name })}</label>
        )}
        <div className="seg">
          {TRADE_SLOT_ORDER.map(s => <button key={s} className={slot === s ? 'on' : ''} onClick={() => setSlot(s)}>{slotLabel(s)}</button>)}
        </div>
      </div>
      {busy && <p className="muted small">{t('計算中…', 'Working it out…')}</p>}
      {err && <p className="error small">{err}</p>}
      {plan && <PlanView plan={plan} />}
    </div>
  );
}

function essenceStep(m: CraftMod) {
  const e = [...(m.essences ?? [])].sort((a, b) => a.tierLevel - b.tierLevel)[0];
  return e;
}

function PlanView({ plan }: { plan: CraftPlan }) {
  if (plan.unique) {
    return (
      <section className="craft-card">
        <h3>{itemName({ name: plan.name ?? '', title: plan.name, base: plan.base, rarity: 'UNIQUE' })}</h3>
        <p>{t('這是傳奇裝備，不能自己做，只能掉落或在市集買。', 'This is a unique: it cannot be crafted, only found or bought.')}</p>
        <TradeButton target={{ slot: plan.slot, label: plan.slot, unique: plan.name }} unique />
      </section>
    );
  }
  const doable = plan.mods.filter(m => !m.impossible);
  const impossible = plan.mods.filter(m => m.impossible);
  // The hardest mod an essence can guarantee goes first; the rest are rolled.
  const withEss = doable.filter(m => essenceStep(m)).sort((a, b) => a.chanceType - b.chanceType);
  const essMod = withEss[0];
  const rest = doable.filter(m => m !== essMod);
  const pre = rest.filter(m => m.type === 'Prefix');
  const suf = rest.filter(m => m.type === 'Suffix');
  const expected = (list: CraftMod[]) => list.reduce((a, m) => a + (m.chanceType > 0 ? 1 / m.chanceType : Infinity), 0);
  const steps: string[] = [];
  steps.push(t('買一個白色（普通）底材「{b}」，物品等級至少 {l}（物品等級不夠，高階詞綴根本擲不出來）。', 'Buy a white (normal) "{b}" with item level {l} or higher (lower item levels cannot roll the tiers you need).',
    { b: baseName(plan.base), l: plan.ilvl ?? 1 }));
  if (essMod) {
    const e = essenceStep(essMod)!;
    steps.push(t('用蛻變石把它變成魔法物品，再用「{e}」把它升成稀有物品，保證得到「{m}」。這條最難擲，所以先用精髓鎖定。', 'Use an Orb of Transmutation to make it magic, then "{e}" to upgrade it to rare with "{m}" guaranteed. That is the hardest mod to roll, so lock it in first.',
      { e: e.name, m: essMod.lines.map(modLine).join(' / ') }));
  } else {
    steps.push(t('用蛻變石、增幅石做出魔法物品，再用富豪石升成稀有（這幾步便宜，多試幾次挑一個開頭有用詞綴的）。', 'Use Transmutation and Augmentation for a magic item, then a Regal Orb to make it rare (cheap steps: retry until it starts with a useful mod).'));
  }
  if (pre.length) steps.push(t('前綴還要：{m}。用崇高石加詞綴；只差前綴時搭配「左旋崇高預兆」（Omen of Sinistral Exaltation）只加前綴。', 'Prefixes still needed: {m}. Add mods with Exalted Orbs; when only prefixes are missing use an Omen of Sinistral Exaltation (prefix only).',
    { m: pre.map(m => m.lines.map(modLine).join(' / ')).join(t('、', ', ')) }));
  if (suf.length) steps.push(t('後綴還要：{m}。只差後綴時搭配「右旋崇高預兆」（Omen of Dextral Exaltation）只加後綴。', 'Suffixes still needed: {m}. When only suffixes are missing use an Omen of Dextral Exaltation (suffix only).',
    { m: suf.map(m => m.lines.map(modLine).join(' / ')).join(t('、', ', ')) }));
  if (rest.length) steps.push(t('擲到沒用的詞綴：用混沌石（隨機拿掉一條、再加一條）或無效石（隨機拿掉一條）清掉，再繼續加。', 'If you roll a useless mod, use a Chaos Orb (removes one at random and adds one) or an Orb of Annulment (removes one at random), then keep adding.'));
  const exP = expected(pre), exS = expected(suf);
  return (
    <>
      <section className="craft-card">
        <h3>{t('要做的裝備', 'The item to make')}: {baseName(plan.base)} <span className="faint small">{slotLabel(plan.slot)}</span></h3>
        <table className="up-table">
          <thead><tr><th>{t('詞綴', 'Mod')}</th><th>{t('類型', 'Type')}</th><th className="num">{t('需物品等級', 'Item level')}</th>
            <th className="num" title={t('GGG 沒有公開 PoE2 的詞綴權重，這裡假設每個可擲出的詞綴機率相同，只是粗估', 'GGG does not publish PoE2 mod weights; this assumes every mod that can roll is equally likely, so it is only a rough estimate')}>{t('每次加詞綴擲中（粗估）', 'Per roll (rough)')}</th>
            <th>{t('精髓保證', 'Essence')}</th></tr></thead>
          <tbody>
            {plan.mods.map((m, i) => (
              <tr key={i} className={m.impossible ? 'neg' : ''}>
                <td>{m.lines.map((l, j) => <div key={j}>{modLine(l)}</div>)}</td>
                <td>{m.type === 'Prefix' ? t('前綴', 'Prefix') : t('後綴', 'Suffix')}</td>
                <td className="num">{m.impossible ? t('擲不出', 'cannot roll') : m.needLevel}</td>
                <td className="num">{m.impossible ? '—' : pc(m.chanceType)}</td>
                <td className="small">{m.essences?.length ? m.essences.map(e => e.name).join(t('、', ', '))
                  : m.essencesLower?.length ? <span className="faint">{t('只有較低階：', 'Lower tier only: ')}{m.essencesLower.map(e => e.name).join(t('、', ', '))}</span> : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {plan.unmatched.length > 0 && <p className="faint small">{t('這些詞綴不是這個底材能擲出的一般詞綴（可能是符文、腐化或特殊來源），不列入做法：', 'These are not ordinary mods of this base (runes, corruption or special sources) and are left out: ')}{plan.unmatched.map(modLine).join(t('、', ', '))}</p>}
        {impossible.length > 0 && <p className="warn-text small">{t('有 {n} 條的數值超過這個底材能擲出的最高階，照抄做不出來；以最高階為目標即可。', '{n} mod(s) exceed the best tier this base can roll; aim for the best tier instead.', { n: impossible.length })}</p>}
      </section>
      <section className="craft-card">
        <h3>{t('建議做法', 'Suggested steps')}</h3>
        <ol>{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
        {(pre.length > 0 || suf.length > 0) && (
          <p className="small">{t('粗估要加詞綴的次數：前綴約 {p} 次、後綴約 {s} 次（每條期望 1 ÷ 擲中率，加總；權重未公開，實際可能差很多）。', 'Rough number of added mods: about {p} for prefixes and {s} for suffixes (1 ÷ chance per mod, summed; weights are not published, so the real number can differ a lot).',
            { p: Number.isFinite(exP) ? Math.round(exP) : '∞', s: Number.isFinite(exS) ? Math.round(exS) : '∞' })}</p>
        )}
        <p className="small">{t('最便宜的判斷：如果上面次數很多，直接在市集買接近的成品通常比較便宜；先用精髓鎖最難的一條，再買只差一兩條的半成品自己補，也常是最省的路。', 'Cheapest route: if the counts above are high, buying a close finished item is usually cheaper; locking the hardest mod with an essence, or buying a base missing only one or two mods and finishing it, is often the cheapest path.')}</p>
        <TradeButton target={{ slot: plan.slot, label: plan.slot }} />
        <p className="faint small">{t('物品等級、階級與精髓來自遊戲資料；「擲中率」是假設等機率的粗估，因為 GGG 沒有公開 PoE2 的詞綴權重。', 'Item levels, tiers and essences come from game data; the per-roll chance assumes equal weights because GGG does not publish PoE2 mod weights.')}</p>
      </section>
      {doable.length > 0 && (
        <section className="craft-card">
          <h3>{t('精算：最佳步驟與花費', 'Solver: best steps and cost')}</h3>
          <p className="muted small">{t('用社群推估的詞綴權重和通貨價格，算出每一步該用什麼、平均要花多少、運氣差時要花多少。已經帶入這件裝備的底材、物品等級和詞綴，可以刪掉不需要的詞綴或改「最差可接受階級」再算。',
            'Uses community-estimated mod weights and currency prices to work out what to use at each step, the average cost and the unlucky-case cost. The base, item level and mods of this item are filled in; remove mods you do not need or change the worst acceptable tier, then plan.')}</p>
          <CraftSolver base={plan.base} ilvl={plan.ilvl ?? undefined} targets={doable.map(m => m.lines[0]).filter(Boolean)} />
        </section>
      )}
    </>
  );
}
