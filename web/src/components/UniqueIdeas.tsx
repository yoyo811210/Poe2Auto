// Uniques for one gear slot: what PoB measures (DPS / EHP) plus the special lines that are often
// the real reason a unique is worn — PoB doesn't model all of them.
import { arrow } from '../format.ts';
import { useEffect, useState } from 'react';
import type { UniqueIdea, UniqueIdeasReport } from '../../../shared/types.ts';
import { tradeSearch, uniqueIdeas } from '../api.ts';
import { itemArt } from '../art.ts';
import { ItemHint, ItemIcon } from './Art.tsx';
import { t } from '../i18n.ts';
import { itemName, rangedModLine, slotLabel } from '../names.ts';
import { TradeButton, TRADE_SLOT_ORDER, currencyName, useTradeSettings } from './Trade.tsx';
import { DefChanges } from './Survival.tsx';

const WORD_ZH: Record<string, string> = {
  projectile: '投射物', cold: '冰冷', lightning: '閃電', fire: '火焰', chaos: '混沌', physical: '物理',
  critical: '暴擊', minion: '召喚物', totem: '圖騰', bow: '弓', spear: '長矛', melee: '近戰', strike: '打擊',
  slam: '猛擊', warcry: '戰吼', trap: '陷阱', mine: '地雷', curse: '詛咒', aura: '光環', herald: '先鋒',
  channelling: '引導', nova: '新星', chaining: '連鎖', ailment: '異常狀態', bleed: '流血', poison: '中毒',
  ignite: '點燃', shock: '感電', freeze: '冰凍', chill: '冰緩', storm: '風暴', wind: '風', mark: '印記',
  crossbow: '十字弓', ammunition: '彈藥', quarterstaff: '細杖', mace: '錘', sceptre: '權杖', wand: '法杖',
  staff: '長杖', grenade: '手榴彈', barrage: '連發', invocation: '祈願', meta: '元技能', sustained: '持續', shapeshift: '變形',
};
const word = (w: string) => t(WORD_ZH[w] ?? w, w);

function Pct({ v }: { v: number }) {
  if (Math.abs(v) < 0.05) return <span className="faint">—</span>;
  return <span className={v > 0 ? 'pos' : 'neg'}>{arrow(v)}{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>;
}

/** Cheapest listings of a unique on the official trade site (on demand: rate limits are strict). */
function PriceCheck({ code, name }: { code: string; name: string }) {
  const s = useTradeSettings();
  const [state, setState] = useState<{ busy?: boolean; text?: string; error?: string }>({});
  async function check() {
    setState({ busy: true });
    try {
      const r = await tradeSearch({ code, unique: name, server: s.server, league: s.league || undefined, status: 'online', priceCurrency: 'any' });
      const priced = (r.listings ?? []).filter(l => l.price);
      if (!priced.length) { setState({ text: r.total ? t('有 {n} 件但都沒標價', '{n} listed, none priced', { n: r.total }) : t('市集上沒有', 'None listed') }); return; }
      // The cheapest few in the most common currency (the first one is often a price-fixer).
      const byCur = new Map<string, number[]>();
      for (const l of priced.slice(0, 10)) byCur.set(l.price!.currency, [...(byCur.get(l.price!.currency) ?? []), l.price!.amount]);
      const [cur, list] = [...byCur.entries()].sort((a, b) => b[1].length - a[1].length)[0];
      list.sort((a, b) => a - b);
      const mid = list[Math.floor((list.length - 1) / 2)];
      setState({ text: t('約 {p} {c}（最低 {m}，{n} 件在線上）', '~{p} {c} (lowest {m}, {n} online)', { p: mid, m: list[0], c: currencyName(cur), n: r.total }) });
    } catch (e) {
      setState({ error: (e as Error).message });
    }
  }
  if (state.text) return <div className="small price-check">{state.text}</div>;
  return (
    <div className="small">
      <button className="link small" disabled={state.busy} onClick={() => void check()} title={t('查官方市集上線上賣家的價格', 'Check prices of online sellers on the official trade site')}>
        {state.busy ? t('查價中…', 'Checking…') : t('查價', 'Price')}
      </button>
      {state.error && <div className="error small">{state.error}</div>}
    </div>
  );
}

/** Measurably better here, or a special effect that names this build's skill / element. */
const helps = (u: UniqueIdea) => !u.tooHigh && (u.dpsPct >= 1 || u.ehpPct >= 2 || (u.dpsPct > -3 && u.ehpPct > -3 && !!u.matches));
const gain = (u: UniqueIdea) => u.dpsPct + 0.5 * u.ehpPct + (u.matches ? 3 * u.matches.length : 0);

/** Every gear slot tried in turn: the uniques that would improve this build, best first. */
function BestUniques({ code, mainSkill, onSlot }: { code: string; mainSkill?: number; onSlot: (slot: string) => void }) {
  const [state, setState] = useState<{ busy: boolean; done: number; list: Array<{ u: UniqueIdea; slot: string }>; error?: string; ran: boolean }>({ busy: false, done: 0, list: [], ran: false });
  async function run() {
    setState({ busy: true, done: 0, list: [], ran: true });
    const found: Array<{ u: UniqueIdea; slot: string }> = [];
    let i = 0;
    try {
      // One slot at a time: the engine pool stays free for the rest of the app.
      for (const slot of TRADE_SLOT_ORDER) {
        const r = await uniqueIdeas({ code, slot, mainSkill });
        for (const u of r.uniques) if (helps(u)) found.push({ u, slot });
        i++;
        setState(st => ({ ...st, done: i, list: [...found].sort((a, b) => gain(b.u) - gain(a.u)) }));
      }
      setState(st => ({ ...st, busy: false }));
    } catch (e) {
      setState(st => ({ ...st, busy: false, error: (e as Error).message }));
    }
  }
  const top = state.list.slice(0, 15);
  return (
    <div className="best-uniques">
      <p className="muted small">{t('把每個欄位能穿的傳奇都換上你的配裝試算，只留下「DPS 或 EHP 真的有提升」或「特殊效果和你的技能、元素有關」的，依提升幅度排序。',
        'Every unique that fits each slot is tried on your build; only the ones that measurably raise DPS or EHP, or whose special effect names your skill or element, are kept, best first.')}</p>
      <button className="primary small" disabled={state.busy} onClick={() => void run()}>
        {state.busy ? t('試算中… {d}/{n} 個欄位', 'Trying… {d}/{n} slots', { d: state.done, n: TRADE_SLOT_ORDER.length })
          : state.ran ? t('重新試算', 'Run again') : t('找出能提升我的傳奇（約 20–60 秒）', 'Find uniques that improve my build (about 20–60 s)')}
      </button>
      {state.error && <div className="error small">{state.error}</div>}
      {state.ran && !state.busy && top.length === 0 && !state.error && <p className="muted small">{t('沒有找到比你目前裝備更好的傳奇；你的裝備在這些欄位已經比傳奇強。', 'No unique beats your current gear in any slot.')}</p>}
      {top.length > 0 && (
        <table className="up-table unique-table">
          <thead><tr><th>{t('傳奇（欄位）', 'Unique (slot)')}</th><th className="num">DPS</th><th className="num">EHP</th><th>{t('特殊效果', 'Special effects')}</th><th /></tr></thead>
          <tbody>{top.map(({ u, slot }) => <Row key={slot + u.name} u={u} slot={slot} code={code} showSlot />)}</tbody>
        </table>
      )}
      {top.length > 0 && <p className="faint small">{t('想看某個欄位的全部傳奇，點下面的欄位。', 'To see every unique for one slot, pick the slot below.')}{' '}
        <button className="link small" onClick={() => onSlot(top[0].slot)}>{slotLabel(top[0].slot)} →</button></p>}
    </div>
  );
}

function Row({ u, slot, code, showSlot }: { u: UniqueIdea; slot: string; code: string; showSlot?: boolean }) {
  const shown = itemName({ name: u.title ?? u.name, title: u.title ?? u.name, base: u.base, rarity: 'UNIQUE' });
  const unsupported = new Set(u.unsupported ?? []);
  const noEffect = new Set(u.noEffect ?? []);
  const ruled = new Map((u.ruled ?? []).map(r => [r.line, r] as const));
  const modelled = Math.abs(u.dpsPct) >= 0.05 || Math.abs(u.ehpPct) >= 0.05;
  return (
    <tr className={u.tooHigh ? 'dim' : ''}>
      <td>
        <span className="unique-name">
          <ItemIcon art={itemArt({ base: u.base, title: u.title ?? u.name, rarity: 'UNIQUE' })} label={u.name} scale={0.55} className="unique"
            hint={<ItemHint name={u.name} rarity="UNIQUE" base={u.base} sub={slotLabel(slot)} lines={u.mods} />} />
          <span>
            <b className="unique">{shown}</b>
            <div className="faint small">
              {showSlot && <span className="unique-slot-tag">{slotLabel(slot)}</span>}
              {u.reqLevel ? t('需求等級 {n}', 'Level {n}', { n: u.reqLevel }) : ''}
              {u.tooHigh && <span className="warn-text"> {t('（等級不夠）', '(level too low)')}</span>}
            </div>
          </span>
        </span>
      </td>
      <td className="num"><Pct v={u.dpsPct} /></td>
      <td className="num"><Pct v={u.ehpPct} /><DefChanges def={u.def} max={3} /></td>
      <td className="small">
        {u.matches && <div className="unique-match">{t('和你的配裝有關：', 'Relevant to your build: ')}{u.matches.map(word).join(t('、', ', '))}</div>}
        <ul className="unique-special">
          {u.special.map((line, i) => (
            <li key={i} className={unsupported.has(line) ? 'unsupported' : ''}>
              {rangedModLine(line)}
              {unsupported.has(line) && <span className="support-tag warn" title={t('PoB 沒有計算這條效果，上面的 DPS／EHP 不含它，請自己判斷', 'PoB does not model this line; the DPS / EHP above leave it out')}>{t('PoB 未計算', 'Not modelled')}</span>}
              {noEffect.has(line) && <span className="support-tag" title={t('這條是移動、掉落、藥劑觸發之類的效果，本來就不會改變 DPS 或 EHP', 'Movement, loot, flask triggers and the like: it never changes DPS or EHP')}>{t('不影響 DPS／EHP', 'No DPS / EHP effect')}</span>}
              {ruled.has(line) && <span className="support-tag ok" title={ruled.get(line)!.estimate
                ? t('PoB 原本不會計算，Poe2Auto 依假設的持續時間估算後算進上面的數字', 'PoB does not model it; Poe2Auto adds an estimate (assumed uptime) to the numbers above')
                : t('PoB 原本不會計算，Poe2Auto 補上規則後已算進上面的數字', 'PoB does not model it; Poe2Auto calculates it in the numbers above')}>
                {ruled.get(line)!.estimate ? t('Poe2Auto 估算', 'Poe2Auto estimate') : t('Poe2Auto 補算', 'Calculated by Poe2Auto')}</span>}
            </li>
          ))}
          {u.special.length === 0 && <li className="faint">{t('只有一般數值詞綴', 'Plain stats only')}</li>}
        </ul>
        {!modelled && u.special.length > 0 && <div className="faint">{t('PoB 算不出數值差異，價值在特殊效果上。', 'PoB shows no change; its value is in the special effect.')}</div>}
      </td>
      <td className="num"><TradeButton unique target={{ unique: u.title ?? u.name, label: u.title ?? u.name }} /><PriceCheck code={code} name={u.title ?? u.name} /></td>
    </tr>
  );
}

export function UniqueIdeas({ code, mainSkill }: { code: string; mainSkill?: number }) {
  const [slot, setSlot] = useState('Helmet');
  const [report, setReport] = useState<UniqueIdeasReport>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [onlyRelevant, setOnlyRelevant] = useState(true);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    uniqueIdeas({ code, slot, mainSkill })
      .then(r => { if (!cancelled) setReport(r); })
      .catch(e => { if (!cancelled) setError((e as Error).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [code, slot, mainSkill]);

  const list = (report?.uniques ?? []).filter(u => !onlyRelevant || helps(u));
  return (
    <div className={`unique-ideas ${loading ? 'loading' : ''}`}>
      <p className="muted small">
        {t('傳奇裝備很多時候不是為了數值，而是為了它的特殊效果。這裡把每件能放進這個欄位的傳奇都換上去試算，並列出它的特殊效果；PoB 沒有計算的效果會標「PoB 未計算」，需要自己判斷。和你的技能、元素有關的特殊效果會排前面。',
          'Uniques are often worn for a special effect rather than their stats. Every unique that fits this slot is tried in place of your item and its special lines are listed; lines PoB does not model are marked "Not modelled". Special effects that mention your skill or element are ranked higher.')}
      </p>
      <BestUniques code={code} mainSkill={mainSkill} onSlot={setSlot} />
      <h4>{t('單一欄位', 'One slot')}</h4>
      <div className="unique-slots">
        {TRADE_SLOT_ORDER.map(s => (
          <button key={s} className={s === slot ? 'active' : ''} onClick={() => setSlot(s)}>{slotLabel(s)}</button>
        ))}
        <label className="small muted"><input type="checkbox" checked={onlyRelevant} onChange={e => setOnlyRelevant(e.target.checked)} /> {t('只看能提升的', 'Only improvements')}</label>
      </div>
      {error && <div className="error">{error}</div>}
      {!report && !error && <p className="muted small">{t('試算中…', 'Calculating…')}</p>}
      {report && (
        <>
          <p className="faint small">
            {t('試了 {n} 件傳奇（{s} 秒）。', 'Tried {n} uniques ({s}s). ', { n: report.tried, s: report.seconds.toFixed(1) })}
            {report.current && t('目前：{name}。', 'Current: {name}. ', { name: itemName({ name: report.current.name, rarity: report.current.rarity, title: report.current.name.split(',')[0] }) })}
            {report.words.length > 0 && t('你的配裝關鍵字：{w}。', 'Your build\x27s keywords: {w}.', { w: report.words.map(word).join(t('、', ', ')) })}
            {slot.startsWith('Weapon') && t('武器只列出和目前同類型的，換類型會讓技能不能用。', ' Weapons are limited to your current weapon type, since other types would disable your skills.')}
          </p>
          {list.length === 0 ? <p className="muted">{onlyRelevant ? t('這個欄位沒有比你目前裝備更好的傳奇（取消勾選「只看能提升的」可以看全部）。', 'No unique beats your current item in this slot (untick "Only improvements" to see all).') : t('沒有找到。', 'Nothing found.')}</p> : (
            <table className="up-table unique-table">
              <thead><tr><th>{t('傳奇', 'Unique')}</th><th className="num">DPS</th><th className="num">EHP</th><th>{t('特殊效果', 'Special effects')}</th><th /></tr></thead>
              <tbody>{list.map(u => <Row key={u.name} u={u} slot={slot} code={code} />)}</tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
