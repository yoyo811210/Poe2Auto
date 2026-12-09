// Compare page: the build analysed now against another build picked from the Path of Building saves
// (or pasted as a PoB code) — stats, main skill and the gear that differs.
import { useMemo, useState } from 'react';
import type { AnalyzeResult } from '../../../shared/types.ts';
import { analyze } from '../api.ts';
import { t } from '../i18n.ts';
import { compact } from '../format.ts';
import { classLabel, gemName, itemName, slotLabel } from '../names.ts';
import { FixedArt, rarityClass } from './Art.tsx';
import { Portrait } from './Portrait.tsx';
import { itemArt } from '../art.ts';
import { PobBuildList } from './PobBuilds.tsx';
import { makeSnapshot, SNAPSHOT_STATS, type Snapshot } from '../snapshots.ts';

function fmt(v: number | undefined, s: (typeof SNAPSHOT_STATS)[number]): string {
  if (v === undefined) return '—';
  if (s.pct) return `${v.toFixed(s.dec ?? 0)}%`;
  if (s.dec) return v.toFixed(s.dec);
  return Math.abs(v) >= 10000 ? compact(v) : String(Math.round(v));
}

export function ComparePanel({ result, code, configCount, onLoad }: {
  result: AnalyzeResult;
  code: string;
  configCount: number;
  /** Analyse the other build as the main one. */
  onLoad: (code: string) => void;
}) {
  const mine = useMemo(() => makeSnapshot(result, code, t('目前分析中', 'Analysed now'), configCount), [result, code, configCount]);
  const [other, setOther] = useState<Snapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [paste, setPaste] = useState('');

  const load = async (c: string, name: string) => {
    if (!c.trim()) return;
    setBusy(true); setError(undefined);
    try {
      const r = await analyze({ code: c.trim() });
      setOther(makeSnapshot(r, c.trim(), name, 0));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const before = mine, after = other;
  const slots = after ? [...new Set([...Object.keys(before.items), ...Object.keys(after.items)])].sort() : [];
  const changed = after ? slots.filter(sl => before.items[sl]?.name !== after.items[sl]?.name) : [];

  return (
    <div className="snapshots compare">
      <p className="muted small">{t('選一個 Path of Building 存檔（或貼上 PoB 分享碼），和目前分析中的配裝比較數值與裝備。', 'Pick a Path of Building save (or paste a PoB code) to compare it with the build analysed now.')}</p>
      <div className="compare-pick">
        <div className="compare-saves">
          <PobBuildList compact busy={busy} onPick={(c, n) => void load(c, n)} />
        </div>
        <div className="compare-paste">
          <textarea rows={3} value={paste} onChange={e => setPaste(e.target.value)} placeholder={t('或貼上 PoB 分享碼…', 'Or paste a PoB build code…')} />
          <button className="primary" disabled={busy || !paste.trim()} onClick={() => void load(paste, t('貼上的配裝', 'Pasted build'))}>
            {busy ? t('計算中…', 'Calculating…') : t('比較', 'Compare')}
          </button>
        </div>
      </div>
      {error && <div className="error">{error}</div>}

      {after && (
        <div className="snap-cols">
          <table className="up-table snap-table">
            <thead><tr><th>{t('數值', 'Stat')}</th><th className="num"><Portrait ascendancy={before.title} size={64} /><br />{t('目前的配裝', 'Current build')}</th><th className="num"><Portrait ascendancy={after.title} size={64} /><br />{after.name}</th><th className="num">{t('差異', 'Difference')}</th></tr></thead>
            <tbody>
              <tr><td>{t('職業', 'Class')}</td><td className="num">{classLabel(before.title)}</td><td className="num">{classLabel(after.title)}</td><td /></tr>
              <tr><td>{t('主技能', 'Main skill')}</td><td className="num">{gemName(before.mainSkillName) || '—'}</td><td className="num">{gemName(after.mainSkillName) || '—'}</td><td /></tr>
              <tr><td>{t('等級／天賦點', 'Level / passives')}</td><td className="num">{before.level} / {before.passives}</td><td className="num">{after.level} / {after.passives}</td><td /></tr>
              {SNAPSHOT_STATS.filter(s => before.stats[s.key] !== undefined || after.stats[s.key] !== undefined).map(s => {
                const x = before.stats[s.key], y = after.stats[s.key];
                const d = x !== undefined && y !== undefined ? y - x : undefined;
                const rel = d !== undefined && !s.pct && x ? (d / Math.abs(x)) * 100 : undefined;
                return (
                  <tr key={s.key}>
                    <td>{t(s.zh, s.en)}</td>
                    <td className="num">{fmt(x, s)}</td>
                    <td className="num">{fmt(y, s)}</td>
                    <td className={`num ${d === undefined || Math.abs(d) < 1e-9 ? 'faint' : d > 0 ? 'pos' : 'neg'}`}>
                      {d === undefined || Math.abs(d) < 1e-9 ? '—'
                        : `${d > 0 ? '▲' : '▼'} ` + (rel !== undefined ? `${rel > 0 ? '+' : ''}${rel.toFixed(1)}%`
                          : `${d > 0 ? '+' : ''}${d.toFixed(s.dec ?? 0)}${s.pct ? '%' : ''}`)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div>
            <h4>{t('不同的裝備', 'Different gear')}</h4>
            {changed.length === 0 ? <p className="muted small">{t('裝備相同。', 'Same gear.')}</p> : (
              <ul className="snap-gear">
                {changed.map(sl => {
                  const x = before.items[sl], y = after.items[sl];
                  return (
                    <li key={sl}>
                      <b>{slotLabel(sl)}</b>
                      <span className={x ? rarityClass(x.rarity) : 'faint'}><FixedArt src={x && itemArt(x)?.src} label={x ? itemName(x) : t('（空）', '(empty)')} size={48} />{x ? itemName(x) : t('（空）', '(empty)')}</span>
                      <span aria-hidden>→</span>
                      <span className={y ? rarityClass(y.rarity) : 'faint'}><FixedArt src={y && itemArt(y)?.src} label={y ? itemName(y) : t('（空）', '(empty)')} size={48} />{y ? itemName(y) : t('（空）', '(empty)')}</span>
                    </li>
                  );
                })}
              </ul>
            )}
            {configCount > 0 && (
              <p className="faint small">{t('注意：目前的配裝有改過 {n} 項戰鬥設定，另一個配裝用它自己的設定。', 'Note: {n} combat settings are changed on the current build; the other build uses its own.', { n: configCount })}</p>
            )}
            <button className="ghost small" onClick={() => onLoad(after.code)}>{t('改成分析「{n}」', 'Analyse "{n}" instead', { n: after.name })}</button>
          </div>
        </div>
      )}
    </div>
  );
}
