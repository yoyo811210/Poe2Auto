// Item check: an item (or waystone) copied in game with Ctrl+C, checked against this build.
// Also the small always-on-top popup the item watch shows (#itempopup).
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { CheckChange, ItemEvaluation, ItemPopupData, MapCheck, SurvivalCheck } from '../../../shared/types.ts';
import { evaluateItem, mapCheck, setItemWatch } from '../api.ts';
import { t, useLang } from '../i18n.ts';
import { baseName, itemName, modLine, slotLabel } from '../names.ts';
import { compact } from '../format.ts';
import { DefChanges, SurvivalChecks, checkText } from './Survival.tsx';
import { itemArt } from '../art.ts';
import { FixedArt } from './Art.tsx';
import { TradeButton } from './Trade.tsx';

const ICON = { ok: '✔', warn: '!', bad: '✖' } as const;

function Pct({ v }: { v: number }) {
  if (Math.abs(v) < 0.05) return <span className="faint">±0%</span>;
  return <span className={v > 0 ? 'pos' : 'neg'}>{v > 0 ? '▲ +' : '▼ '}{v.toFixed(1)}%</span>;
}

export function CheckChanges({ list }: { list?: CheckChange[] }) {
  if (!list?.length) return null;
  return (
    <ul className="check-changes">
      {list.map(c => {
        const title = checkText({ id: c.id, group: 'survival', status: c.to, value: c.after, type: c.type } as SurvivalCheck).title;
        const better = (c.to === 'ok' && c.from !== 'ok') || (c.to === 'warn' && c.from === 'bad');
        return (
          <li key={c.id} className={better ? 'pos' : 'neg'}>
            <span className={`check-icon ${c.from}`}>{ICON[c.from]}</span>→<span className={`check-icon ${c.to}`}>{ICON[c.to]}</span> {title}
          </li>
        );
      })}
    </ul>
  );
}

const currentName = (s: ItemEvaluation['slots'][number]) => (s.current
  ? itemName({ name: s.current, title: s.current, base: s.currentBase, rarity: s.currentRarity }) : undefined);

/** What an item does in each slot it fits. */
export function ItemEvalView({ res, compactView }: { res: ItemEvaluation; compactView?: boolean }) {
  const best = res.slots[0];
  const shown = itemName({ name: res.name, title: res.name, base: res.base, rarity: res.rarity });
  const tooHigh = res.levelReq > (res.characterLevel || 100);
  const baseLabel = baseName(res.base);
  return (
    <div className="item-eval">
      <div className="item-eval-head">
        <b className={`rarity-${(res.rarity || 'normal').toLowerCase()}`}>{shown}</b>
        {baseLabel && !shown.includes(baseLabel) && <span className="faint small"> · {baseLabel}</span>}
        {res.levelReq > 0 && <span className={`small ${tooHigh ? 'warn-text' : 'faint'}`}> · {t('需求等級 {n}', 'Level {n}', { n: res.levelReq })}{tooHigh ? t('（你還不能裝）', ' (too high for you)') : ''}</span>}
      </div>
      <div className="item-versus">
        <figure>
          <FixedArt src={itemArt({ base: res.base, title: res.name, rarity: res.rarity })?.src} label={shown} size={48} />
          <figcaption><span className="faint">{t('貼上的物品', 'Pasted item')}</span><span>{shown}</span></figcaption>
        </figure>
        {best && (
          <>
            <span aria-hidden>⇄</span>
            <figure>
              <FixedArt src={best.current ? itemArt({ base: best.currentBase, title: best.current, rarity: best.currentRarity })?.src : undefined}
                label={currentName(best) ?? t('（空）', '(empty)')} size={48} />
              <figcaption><span className="faint">{t('被替換：{s}', 'Replaced: {s}', { s: slotLabel(best.slot) })}</span><span>{currentName(best) ?? t('（空）', '(empty)')}</span></figcaption>
            </figure>
          </>
        )}
      </div>
      {res.slots.length === 0 && <p className="muted">{t('這件物品放不進這個配裝的任何欄位（例如沒有空的珠寶插槽）。', 'This item fits no slot of this build (e.g. no jewel socket).')}</p>}
      {best && (
        <div className={`item-verdict ${best.dpsPct + best.ehpPct > 0.5 ? 'up' : best.dpsPct + best.ehpPct < -0.5 ? 'down' : 'same'}`}>
          {best.dpsPct + best.ehpPct > 0.5
            ? t('換到「{s}」是升級', 'An upgrade in {s}', { s: slotLabel(best.slot) })
            : best.dpsPct + best.ehpPct < -0.5 ? t('比你現在的差', 'Worse than what you wear') : t('差不多', 'About the same')}
        </div>
      )}
      <table className="up-table item-eval-table">
        <thead><tr><th>{t('欄位', 'Slot')}</th><th className="num">DPS</th><th className="num">EHP</th><th>{t('變化', 'Changes')}</th></tr></thead>
        <tbody>
          {res.slots.map(s => (
            <tr key={s.slot}>
              <td>
                <b>{slotLabel(s.slot)}</b>
                {s.current && <div className="faint small">{t('換掉：{n}', 'Replaces: {n}', { n: itemName({ name: s.current, title: s.current, rarity: s.currentRarity }) })}</div>}
              </td>
              <td className="num"><Pct v={s.dpsPct} />{!compactView && <div className="faint small">{s.dps > 0 ? '+' : ''}{compact(Math.round(s.dps))}</div>}</td>
              <td className="num"><Pct v={s.ehpPct} /></td>
              <td className="small">
                <DefChanges def={s.def} max={compactView ? 3 : 5} />
                <CheckChanges list={s.checkChanges} />
                {s.attrShort[1] > s.attrShort[0] && <div className="warn-text">{t('裝上後屬性不夠 {n} 點', 'Attributes {n} short with it', { n: Math.round(s.attrShort[1] - s.attrShort[0]) })}</div>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {res.unsupported.length > 0 && (
        <div className="small">
          <span className="support-tag warn">{t('PoB 未計算', 'Not modelled')}</span>
          <ul className="unique-special">{res.unsupported.map((l, i) => <li key={i}>{modLine(l)}</li>)}</ul>
        </div>
      )}
      {res.noEffect && res.noEffect.length > 0 && (
        <div className="small">
          <span className="support-tag">{t('不影響 DPS／EHP', 'No DPS / EHP effect')}</span>
          <ul className="unique-special faint">{res.noEffect.map((l, i) => <li key={i}>{modLine(l)}</li>)}</ul>
        </div>
      )}
      {res.dropped && res.dropped.length > 0 && (
        <div className="small warn-text">
          {t('這幾行中文詞綴對不到英文，計算時沒有算進去：', 'These lines could not be translated and are left out:')}
          <ul>{res.dropped.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
      )}
      {!compactView && res.rarity === 'UNIQUE' && <TradeButton unique target={{ unique: res.name, label: res.name }} />}
    </div>
  );
}

const LEVEL = {
  danger: ['危險', 'Dangerous'], warn: ['注意', 'Careful'], info: ['影響不大', 'Minor'], ok: ['沒問題', 'Fine'], unknown: ['未判斷', 'Not judged'],
} as const;

/** Waystone mods against the build. */
export function MapCheckView({ res, compactView }: { res: MapCheck; compactView?: boolean }) {
  const verdict = res.verdict === 'danger' ? t('這顆換界石對你很危險', 'This map is dangerous for you')
    : res.verdict === 'warn' ? t('可以打，但要注意', 'Doable, but be careful') : t('可以打', 'Fine to run');
  return (
    <div className="map-check">
      <div className={`item-verdict ${res.verdict === 'danger' ? 'down' : res.verdict === 'warn' ? 'same' : 'up'}`}>{verdict}</div>
      <ul className="map-mods">
        {res.mods.map((m, i) => (
          <li key={i} className={`map-mod ${m.level}`}>
            <span className="map-level">{t(LEVEL[m.level][0], LEVEL[m.level][1])}</span>
            <span className="map-line">{modLine(m.line)}</span>
            {m.reason && <div className="faint small">{m.reason}</div>}
          </li>
        ))}
      </ul>
      {res.afterChanges && res.afterChanges.length > 0 && (
        <div className="small">
          {t('玩家詞綴套用後：', 'With the player mods applied:')}
          <CheckChanges list={res.afterChanges} />
          {res.ehpPct !== undefined && Math.abs(res.ehpPct) >= 0.5 && <div>EHP <Pct v={res.ehpPct} /> <DefChanges def={res.def} max={3} /></div>}
        </div>
      )}
      {!compactView && res.after && <SurvivalChecks checks={res.after} compactView />}
      {res.dropped && res.dropped.length > 0 && (
        <div className="small warn-text">{t('對不到英文的詞綴（未判斷）：', 'Untranslated lines (not judged):')} {res.dropped.join(t('、', ', '))}</div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Item watch setting (shared by the page and App, which re-sends the build when it changes).
// ---------------------------------------------------------------------------
const WATCH_KEY = 'poe2auto:itemWatch';
const watchListeners = new Set<() => void>();
let watchOn = (() => { try { return localStorage.getItem(WATCH_KEY) === '1'; } catch { return false; } })();

export function useItemWatch(): [boolean, (v: boolean) => void] {
  const on = useSyncExternalStore(fn => { watchListeners.add(fn); return () => watchListeners.delete(fn); }, () => watchOn);
  return [on, (v: boolean) => {
    watchOn = v;
    try { localStorage.setItem(WATCH_KEY, v ? '1' : '0'); } catch { /* storage unavailable */ }
    watchListeners.forEach(fn => fn());
  }];
}

/** Keeps the main process' item watch in step with the setting and the analysed build. */
export function useItemWatchSync(code: string, mainSkill?: number): void {
  const [on] = useItemWatch();
  useEffect(() => {
    if (!window.poe2auto) return;
    setItemWatch({ enabled: on && !!code, code: code || undefined, mainSkill }).catch(() => { /* engine not ready yet */ });
  }, [on, code, mainSkill]);
}

const isWaystone = (s: string) => /(Waystone Tier|換界石階級|Map Tier|地圖 階級):/.test(s);

export function ItemCheckPanel({ code, mainSkill }: { code: string; mainSkill?: number }) {
  useLang();
  const [text, setText] = useState('');
  const [item, setItem] = useState<ItemEvaluation>();
  const [map, setMap] = useState<MapCheck>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [watch, setWatch] = useItemWatch();

  async function check(src = text) {
    if (!src.trim()) return;
    setBusy(true);
    setError(undefined);
    try {
      if (isWaystone(src)) { setItem(undefined); setMap(await mapCheck({ code, mainSkill, text: src })); }
      else { setMap(undefined); setItem(await evaluateItem({ code, mainSkill, text: src })); }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={`item-check ${busy ? 'loading' : ''}`}>
      <p className="muted small">
        {t('在遊戲裡把滑鼠指著物品按 Ctrl+C（遊戲內建的複製功能），貼到下面就能看它換到哪個欄位、DPS／EHP 和各項檢查會怎麼變；台服的中文物品也可以。貼換界石會檢查詞綴對你的配裝危不危險。',
          'In game, hover an item and press Ctrl+C (the game\x27s own copy), then paste it below: see which slot it suits and how DPS, EHP and the checks change. Taiwan client items work too. Paste a waystone to see which of its mods are dangerous for your build.')}
      </p>
      <label className="item-watch small">
        <input type="checkbox" checked={watch} onChange={e => setWatch(e.target.checked)} />
        {' '}{t('自動檢查：在遊戲裡按 Ctrl+C 複製物品時，跳出小視窗顯示結果', 'Auto check: when you copy an item in game (Ctrl+C), show the result in a small popup')}
        <div className="faint">{t('只讀剪貼簿裡的物品文字，不會操作遊戲、不會傳到網路；遊戲要用視窗或無邊框模式才看得到小視窗。', 'Only reads item text from the clipboard; it never touches the game or sends anything online. The game must be windowed or borderless to see the popup.')}</div>
      </label>
      <textarea className="item-text" rows={8} value={text} spellCheck={false}
        placeholder={t('貼上物品或換界石文字（遊戲內 Ctrl+C）', 'Paste item or waystone text (Ctrl+C in game)')}
        onChange={e => setText(e.target.value)}
        onPaste={e => { const v = e.clipboardData.getData('text'); if (v) { e.preventDefault(); setText(v); void check(v); } }} />
      <div className="row">
        <button className="primary" disabled={busy || !text.trim()} onClick={() => void check()}>{busy ? t('計算中…', 'Calculating…') : t('檢查', 'Check')}</button>
        <button className="ghost small" disabled={busy || !text} onClick={() => { setText(''); setItem(undefined); setMap(undefined); }}>{t('清除', 'Clear')}</button>
      </div>
      {error && <div className="error">{error}</div>}
      {item && <ItemEvalView res={item} />}
      {map && <MapCheckView res={map} />}
    </div>
  );
}

/** The item watch popup window. */
export function ItemPopupApp() {
  useLang();
  const [data, setData] = useState<ItemPopupData | null>(null);
  useEffect(() => {
    window.poe2auto?.getItemPopup().then(r => { if (r.ok && r.value) setData(r.value); });
    return window.poe2auto?.onItemPopup(setData);
  }, []);
  const close = () => { void window.poe2auto?.closeItemPopup(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="item-popup">
      <div className="item-popup-bar">
        <span className="brand-mark">◆</span> <b>{t('物品檢查', 'Item check')}</b>
        <button className="link small" onClick={close} title={t('關閉（Esc）', 'Close (Esc)')}>✕</button>
      </div>
      <div className="item-popup-body">
        {!data && <p className="muted small">{t('在遊戲裡按 Ctrl+C 複製物品…', 'Copy an item in game with Ctrl+C…')}</p>}
        {data?.kind === 'error' && <div className="error">{data.error}</div>}
        {data?.kind === 'item' && <ItemEvalView res={data.result} compactView />}
        {data?.kind === 'map' && <MapCheckView res={data.result} compactView />}
      </div>
    </div>
  );
}
