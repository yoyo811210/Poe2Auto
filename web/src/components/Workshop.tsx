// Gear workshop: the mod pool of a base (what can roll at an item level and what each mod is
// worth to this build in the slot), and a custom item to try out before buying or crafting.
import { arrow } from '../format.ts';
import { useEffect, useState } from 'react';
import type { ItemEvaluation, ItemModPool, ModGroup } from '../../../shared/types.ts';
import { evaluateItem, itemMods } from '../api.ts';
import { t, useLang } from '../i18n.ts';
import { baseName, modLine, slotLabel } from '../names.ts';
import { DefChanges } from './Survival.tsx';
import { ItemEvalView } from './ItemCheck.tsx';
import { TRADE_SLOT_ORDER } from './Trade.tsx';

function Pct({ v }: { v?: number }) {
  if (v === undefined || Math.abs(v) < 0.05) return <span className="faint">—</span>;
  return <span className={v > 0 ? 'pos' : 'neg'}>{arrow(v)}{v > 0 ? '+' : ''}{v.toFixed(1)}%</span>;
}

const blankItem = (base: string, ilvl: number) => `Rarity: RARE\nCustom Item\n${base}\nItem Level: ${ilvl}\n`;

function GroupTable({ title, groups, total, onAdd }: { title: string; groups: ModGroup[]; total: number; onAdd: (lines: string[]) => void }) {
  const [open, setOpen] = useState<string>();
  return (
    <>
      <h3>{title} <span className="faint small">({groups.length})</span></h3>
      <table className="up-table mod-pool">
        <thead><tr><th>{t('詞綴（這個物品等級最高階）', 'Mod (best tier at this item level)')}</th><th className="num">DPS</th><th className="num">EHP</th><th className="num" title={t('假設每種詞綴出現機率相同的粗估；GGG 沒有公開 PoE2 的真實權重', 'Rough estimate assuming every mod group is equally likely; GGG does not publish PoE2\x27s real weights')}>{t('粗估機率', 'Rough chance')}</th><th /></tr></thead>
        <tbody>
          {groups.map(g => {
            const top = g.tiers[0];
            const key = `${g.type}|${g.group}`;
            return (
              <tr key={key}>
                <td>
                  {top.best.map((l, i) => <div key={i}>{modLine(l)}</div>)}
                  <div className="faint small">
                    {t('{n} 階，最高階需物品等級 {l}', '{n} tiers; best needs item level {l}', { n: g.tiers.length, l: top.level })}
                    {g.tiers.length > 1 && <button className="link small" onClick={() => setOpen(open === key ? undefined : key)}>{open === key ? t('收起', 'Hide') : t('看各階', 'Tiers')}</button>}
                    {g.unsupported && <span className="support-tag warn">{t('PoB 未計算', 'Not modelled')}</span>}
                  </div>
                  {open === key && (
                    <ul className="tier-list small">
                      {g.tiers.map(tr => (
                        <li key={tr.id}>
                          T{tr.tier} <span className="faint">({t('物等', 'ilvl')} {tr.level})</span> {tr.lines.map(modLine).join(' / ')}
                          <button className="link small" onClick={() => onAdd(tr.best)}>{t('加入', 'Add')}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                </td>
                <td className="num"><Pct v={g.dpsPct} /></td>
                <td className="num"><Pct v={g.ehpPct} /><DefChanges def={g.def} max={2} /></td>
                <td className="num faint small">{total > 0 ? `${(100 / total).toFixed(1)}%` : ''}</td>
                <td className="num"><button className="ghost small" onClick={() => onAdd(top.best)}>{t('加入', 'Add')}</button></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

export function WorkshopPanel({ code, mainSkill }: { code: string; mainSkill?: number }) {
  useLang();
  const [slot, setSlot] = useState('Helmet');
  const [base, setBase] = useState<string>();
  const [ilvl, setIlvl] = useState(82);
  const [pool, setPool] = useState<ItemModPool>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [text, setText] = useState('');
  const [result, setResult] = useState<ItemEvaluation>();
  const [evaluating, setEvaluating] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    itemMods({ code, mainSkill, slot, base, ilvl })
      .then(p => {
        if (cancelled) return;
        setPool(p);
        // Start from the equipped item when it is the chosen base, else from a blank one.
        setText(p.current && p.currentBase === p.base ? p.current : blankItem(p.base, p.ilvl));
        setResult(undefined);
      })
      .catch(e => { if (!cancelled) setError((e as Error).message); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [code, mainSkill, slot, base, ilvl]);

  const total = (pool?.prefixes.length ?? 0) + (pool?.suffixes.length ?? 0);
  const add = (lines: string[]) => setText(v => `${v.replace(/\s+$/, '')}\n${lines.join('\n')}\n`);

  async function evaluate() {
    setEvaluating(true);
    setError(undefined);
    try { setResult(await evaluateItem({ code, mainSkill, text, slot })); } catch (e) { setError((e as Error).message); } finally { setEvaluating(false); }
  }

  return (
    <div className={`workshop ${loading ? 'loading' : ''}`}>
      <p className="muted small">
        {t('選欄位和底材，看這個物品等級能出現哪些詞綴、每一條（最高階）對你的配裝值多少；也可以在右邊自己組一件裝備試算，再決定要買還是自己做。',
          'Pick a slot and base to see which mods can roll at an item level and what each (best tier) is worth to your build; build a custom item on the right to try it before buying or crafting.')}
      </p>
      <div className="unique-slots">
        {TRADE_SLOT_ORDER.map(s => <button key={s} className={s === slot ? 'active' : ''} onClick={() => { setSlot(s); setBase(undefined); }}>{slotLabel(s)}</button>)}
      </div>
      <div className="row workshop-controls">
        <label className="small">{t('底材', 'Base')}{' '}
          <select value={pool?.base ?? ''} onChange={e => setBase(e.target.value)}>
            {(pool?.bases ?? []).map(b => <option key={b.name} value={b.name}>{baseName(b.name)}{b.level ? ` (${t('等級', 'lvl')} ${b.level})` : ''}</option>)}
          </select>
        </label>
        <label className="small">{t('物品等級', 'Item level')}{' '}
          <input type="number" min={1} max={100} value={ilvl} onChange={e => setIlvl(Math.max(1, Math.min(100, Number(e.target.value) || 82)))} style={{ width: 64 }} />
        </label>
        {pool?.implicit && <span className="faint small">{t('固定詞綴：', 'Implicit: ')}{modLine(pool.implicit)}</span>}
      </div>
      {error && <div className="error">{error}</div>}
      <p className="faint small">
        {t('「粗估機率」是每加一條隨機詞綴時打中這一種的機率，假設每種詞綴機率相同。PoE2 的遊戲資料裡每條詞綴的權重都是 1，GGG 沒有公開真正的權重，實際機率會不同（高階詞綴通常比較難出），只能當參考。',
          '"Rough chance" is the chance that one random new mod is this one, assuming all mod groups are equally likely. Every weight in PoE2\x27s game data is 1 (GGG does not publish the real weights), so real odds differ (high tiers are usually rarer): use it as a rough guide only.')}
      </p>
      <div className="workshop-grid">
        <div>
          {pool && <GroupTable title={t('前綴', 'Prefixes')} groups={pool.prefixes} total={total} onAdd={add} />}
          {pool && <GroupTable title={t('後綴', 'Suffixes')} groups={pool.suffixes} total={total} onAdd={add} />}
        </div>
        <div className="workshop-item">
          <h3>{t('自訂裝備', 'Custom item')}</h3>
          <p className="faint small">{t('PoB 的物品文字，一行一條詞綴；可以直接改數字，或從左邊加入詞綴。稀有裝備最多 3 個前綴、3 個後綴。', 'PoB item text, one mod per line; edit numbers directly or add mods from the left. Rares have up to 3 prefixes and 3 suffixes.')}</p>
          <textarea className="item-text" rows={14} value={text} spellCheck={false} onChange={e => setText(e.target.value)} />
          <div className="row">
            <button className="primary" disabled={evaluating || !text.trim()} onClick={() => void evaluate()}>{evaluating ? t('計算中…', 'Calculating…') : t('試算', 'Try it')}</button>
            <button className="ghost small" onClick={() => pool && setText(pool.current && pool.currentBase === pool.base ? pool.current : blankItem(pool.base, pool.ilvl))}>{t('還原', 'Reset')}</button>
            <button className="ghost small" onClick={() => pool && setText(blankItem(pool.base, pool.ilvl))}>{t('空白底材', 'Blank base')}</button>
          </div>
          {result && <ItemEvalView res={result} />}
        </div>
      </div>
    </div>
  );
}
