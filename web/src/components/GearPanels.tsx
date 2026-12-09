import { useEffect, useState } from 'react';
import type { AnalyzeResult, ItemInfo, StatChange, SupportReport, SupportSuggestion } from '../../../shared/types.ts';
import { asList, changeLine } from '../outputStats.ts';
import { gemArt, itemArt } from '../art.ts';
import { GemHint, GemIcon, ItemHint, rarityClass, tip } from './Art.tsx';
import { t } from '../i18n.ts';
import { arrow, compact } from '../format.ts';
import { baseName, gemName, gemText, itemName, slotLabel, modLine } from '../names.ts';

/**
 * Every skill with its own damage (each one calculated as if it were the main skill), strongest
 * first, so the main attack is obvious. Clicking a skill shows its numbers in the overview above.
 */
export function SkillsPanel({ result, onMainSkill, busy, code }: {
  result: AnalyzeResult;
  code: string;
  onMainSkill: (index: number) => void;
  busy: boolean;
}) {
  const skills = [...result.info.skills].sort((a, b) => (b.dps ?? -1) - (a.dps ?? -1) || a.index - b.index);
  const maxDps = Math.max(0, ...skills.map(g => g.dps ?? 0));
  const [supportGroup, setSupportGroup] = useState<number>();
  return (
    <>
      {result.info.autoMain && (
        <p className="muted small">{t('這個配裝存的主技能沒有傷害，已改為顯示傷害最高的技能。', 'The build\x27s saved main skill deals no damage, so the strongest skill is shown instead.')}</p>
      )}
      <div className="skills">
        {skills.map(g => {
          const active = g.gems.find(x => !x.support);
          const others = g.gems.filter(x => x !== active);
          const isMain = g.index === result.info.mainSocketGroup;
          const damaging = (g.dps ?? 0) > 0;
          const pick = () => { if (!isMain && !busy && g.enabled) onMainSkill(g.index); };
          return (
            <div key={g.index}
              className={`skill-group ${isMain ? 'main' : ''} ${g.enabled ? '' : 'disabled'} ${damaging ? 'damaging' : ''} ${!isMain && g.enabled ? 'pickable' : ''}`}
              onClick={pick} role={!isMain && g.enabled ? 'button' : undefined}
              title={!isMain && g.enabled ? t('點一下讓總覽改算這個技能', 'Click to show this skill\x27s numbers in the overview') : undefined}>
              <div className="skill-head">
                <b>{(!g.label || g.label === active?.name) && active ? gemName(active.name) : g.label ?? t('技能組 {n}', 'Skill set {n}', { n: g.index })}</b>
                {g.slot && <span className="muted"> · {slotLabel(g.slot)}</span>}
                {isMain && <span className="tag">{t('總覽顯示中', 'In overview')}</span>}
                {damaging && <button className="link small support-btn" onClick={e => { e.stopPropagation(); setSupportGroup(g.index); }}>{t('輔助建議', 'Support ideas')}</button>}
              </div>
              <div className="skill-dps">
                {damaging ? (
                  <>
                    <span className="skill-dps-value">{compact(g.dps)}</span>
                    <span className="muted small"> DPS</span>
                    {g.triggered && <span className="tag" title={t('被觸發的技能依 PoB 模擬的觸發頻率算出的 DPS（Full DPS 的一部分）', 'DPS of the triggered skills at the trigger rate PoB simulates (part of Full DPS)')}>{t('觸發', 'Triggered')}</span>}
                    {g.minion && <span className="tag" title={t('這是召喚物的 DPS', 'This is your minions\x27 DPS')}>{t('召喚物', 'Minions')}</span>}
                    {(g.dotDps ?? 0) > 0 && (g.hitDps ?? 0) > 0 && (
                      <span className="faint small"> · {t('擊中 {h} + 持續 {d}', 'hit {h} + DoT {d}', { h: compact(g.hitDps), d: compact(g.dotDps) })}</span>
                    )}
                    {(g.speed ?? 0) > 0 && <span className="faint small"> · {t('每秒 {n} 次', '{n}/s', { n: (g.speed ?? 0).toFixed(2) })}</span>}
                    <span className="skill-dps-bar"><span style={{ width: `${maxDps > 0 ? ((g.dps ?? 0) / maxDps) * 100 : 0}%` }} /></span>
                  </>
                ) : (
                  <span className="faint small">{g.enabled ? t('沒有直接傷害（光環、增益、位移等）', 'No direct damage (aura, buff, movement…)') : t('已停用', 'Disabled')}</span>
                )}
              </div>
              <div className="gem-row">
                {active && (
                  <GemIcon
                    src={gemArt(active.gameId, active.skillId)} name={active.name} size={44}
                    badge={active.level} dim={!active.enabled}
                    className={active.unknown ? 'unknown' : ''}
                    hint={<GemHint name={active.name} level={active.level} quality={active.quality}
                      extra={active.unknown && <div className="warn-text small">{t('PoB 不認得這個寶石名稱，計算時會被忽略', 'PoB does not recognize this gem name; it is ignored in calculations')}</div>} />}
                  />
                )}
                <span className="gem-supports">
                  {others.map((gem, i) => (
                    <GemIcon
                      key={i} src={gemArt(gem.gameId, gem.skillId)} name={gem.name} size={32}
                      badge={gem.level && gem.level > 1 ? gem.level : undefined}
                      dim={!gem.enabled} className={gem.unknown ? 'unknown' : ''}
                      hint={<GemHint name={gem.name} level={gem.level} quality={gem.quality} support={gem.support}
                        extra={gem.unknown && <div className="warn-text small">{t('PoB 不認得這個寶石名稱，計算時會被忽略', 'PoB does not recognize this gem name; it is ignored in calculations')}</div>} />}
                    />
                  ))}
                </span>
              </div>
            </div>
          );
        })}
      </div>
      {supportGroup !== undefined && (
        <SupportSuggestions key={supportGroup} code={code} group={supportGroup}
          skillName={gemName(result.info.skills.find(g => g.index === supportGroup)?.gems.find(x => !x.support)?.name)}
          onClose={() => setSupportGroup(undefined)} />
      )}
    </>
  );
}

function Changes({ list }: { list: StatChange[] }) {
  if (!list.length) return null;
  return (
    <span className="support-changes">
      {list.map(c => {
        const x = changeLine(c);
        return <span key={c.key} className={c.better ? 'pos' : 'neg'} title={x.detail}>{arrow(c.after - c.before)}{x.label} {x.diff}</span>;
      })}
    </span>
  );
}

// Numbers that are part of DPS: when one of these rises, it is *why* the DPS went up.
const DPS_DRIVERS = new Set(['Speed', 'CritChance', 'CritMultiplier', 'HitChance', 'TotalDot', 'SkillTriggerRate']);

/** Short plain-language reason a support is suggested, from the numbers PoB saw change. */
function supportReason(c: SupportSuggestion, utility?: boolean): string {
  const better = asList(c.changes).filter(x => x.better);
  const labels = (xs: StatChange[]) => xs.slice(0, 2).map(x => changeLine(x).label).join(t('、', ', '));
  if (!utility) {
    const drivers = better.filter(x => DPS_DRIVERS.has(x.key));
    return drivers.length
      ? t('提高{what}，讓 DPS 上升', 'Raises {what}, which raises DPS', { what: labels(drivers) })
      : t('直接提高這個技能的傷害', 'Directly raises this skill\x27s damage');
  }
  const other = better.filter(x => !DPS_DRIVERS.has(x.key));
  return other.length ? t('改善{what}', 'Improves {what}', { what: labels(other) }) : t('功能型效果', 'Utility effect');
}

function SupportTable({ list, utility }: { list: SupportSuggestion[]; utility?: boolean }) {
  return (
    <table className="up-table support-table">
      <thead><tr><th>{t('輔助寶石', 'Support')}</th><th className="num">{t('多插一顆', 'Add')}</th><th>{t('原因', 'Why')}</th><th>{t('其他效果', 'Other effects')}</th><th>{t('替換', 'Swap')}</th></tr></thead>
      <tbody>
        {list.map(c => (
          <tr key={c.name}>
            <td><span className="support-name"><GemIcon src={gemArt(c.gameId)} name={c.name} size={26}
              hint={<GemHint name={c.name} support extra={(gemText(c.name) ?? c.description) && <div className="faint small">{gemText(c.name) ?? c.description}</div>} />} />{gemName(c.name)}
              {c.lineage && <span className="support-tag" title={t('血統輔助寶石只能從特定首領取得，數量稀少、價格高', 'Lineage supports only drop from specific bosses; rare and expensive')}>{t('血統（稀有）', 'Lineage (rare)')}</span>}
              {c.conditional && <span className="support-tag warn" title={t('這個輔助有使用條件（例如移動一段距離後才生效），PoB 會當成一直有效，實際效果可能較低', 'This support only works under a condition (e.g. after moving some distance); PoB counts it as always on, so the real gain may be lower')}>{t('有使用條件', 'Conditional')}</span>}</span></td>
            <td className={`num ${c.pct > 0.05 ? 'pos' : 'faint'}`}>{Math.abs(c.pct) < 0.05 ? '—' : `${arrow(c.pct)}${c.pct > 0 ? '+' : ''}${c.pct.toFixed(1)}%`}</td>
            <td className="small support-reason" title={gemText(c.name) ?? c.description}>{supportReason(c, utility)}</td>
            <td className="small"><Changes list={asList(c.changes).filter(x => utility || x.better)} /></td>
            <td className="small">{c.swap ? <>{t('換掉 {name}', 'replace {name}', { name: gemName(c.swap.replace) })} <b className={c.swap.pct > 0 ? 'pos' : 'neg'}>{arrow(c.swap.pct)}{c.swap.pct > 0 ? '+' : ''}{c.swap.pct.toFixed(1)}%</b>
              {c.swap.losesUtility && <span className="warn-text"> {t('（會失去它的功能效果）', '(loses its utility)')}</span>}</> : '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** Which supports help this skill most (PoB tries every compatible support gem). */
function SupportSuggestions({ code, group, skillName, onClose }: { code: string; group: number; skillName: string; onClose: () => void }) {
  const [report, setReport] = useState<SupportReport>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let cancelled = false;
    if (!window.poe2auto) { setError(t('只有桌面版可以試算輔助寶石。', 'Support suggestions need the desktop app.')); return; }
    void window.poe2auto.supportSuggestions({ code, group }).then(r => { if (!cancelled) { if (r.ok) setReport(r.value); else setError(r.error); } });
    return () => { cancelled = true; };
  }, [code, group]);
  return (
    <section className="support-report">
      <div className="support-head">
        <h3>{t('「{name}」的輔助寶石建議', 'Support gems for {name}', { name: skillName })}</h3>
        <button className="link" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
      </div>
      {error && <div className="error">{error}</div>}
      {!report && !error && <p className="muted small">{t('PoB 正在試算每個可用的輔助寶石（一般 5–15 秒，召喚物配裝約 20 秒）…', 'PoB is trying every compatible support gem (usually 5–15 s, about 20 s for minion builds)…')}</p>}
      {report && (
        <div className="support-cols">
          <div>
            <h4>{t('目前的輔助寶石', 'Current supports')}</h4>
            <ul className="support-list">
              {report.supports.map(s => (
                <li key={s.name}>
                  <GemIcon src={gemArt(s.gameId)} name={s.name} size={28} hint={<GemHint name={s.name} support extra={(gemText(s.name) ?? s.description) && <div className="faint small">{gemText(s.name) ?? s.description}</div>} />} />
                  <span>{gemName(s.name)}{s.utility && <span className="support-tag">{t('功能', 'Utility')}</span>}
                    {!s.utility && s.pct < -1 && <span className="support-tag warn" title={t('拿掉它 DPS 反而會變高：這顆輔助在拖累傷害（除非你是為了它的其他效果）', 'DPS goes up without it: this support costs damage (unless you use it for something else)')}>{t('拖累傷害', 'Costs damage')}</span>}</span>
                  <span className={s.pct > 0 ? 'pos' : 'faint'}>DPS {arrow(s.pct)}{s.pct > 0 ? '+' : ''}{s.pct.toFixed(1)}%</span>
                  <Changes list={asList(s.changes).filter(c => c.better)} />
                </li>
              ))}
            </ul>
            <p className="faint small">{t('拿掉它會少掉的 DPS，以及它提供的其他效果（範圍、持續時間、連鎖…）。標「功能」的不建議只看 DPS 換掉。', 'DPS lost if it were removed, and what else it gives (area, duration, chains…). Ones marked "Utility" should not be judged by DPS alone.')}</p>
          </div>
          <div>
            <h4>{t('提升傷害的輔助寶石', 'Supports that add damage')}</h4>
            {report.base <= 0 ? <p className="muted small">{
              report.reason === 'onKill' ? t('這個技能的傷害只在敵人死亡時觸發（例如屍體爆炸、炙熱之死），打單隻首領時不會發生，所以首領設定下 DPS 是 0、無法比較。到「戰鬥設定」把敵人改成非首領就能比較清圖時的效果。', 'This skill only deals damage when enemies die (corpse explosions, Fiery Death), which never happens against a single boss, so its boss DPS is 0. Set the enemy to a non-boss under "Combat settings" to compare supports for clearing.')
              : report.reason === 'noSkill' ? t('這個技能組沒有可用的主動技能（寶石停用、或是裝備給的技能找不到），無法比較。', 'This group has no usable active skill (disabled gem or missing item skill), so supports can\x27t be compared.')
              : t('這個技能本身沒有傷害（光環、詛咒、增益、位移…），輔助寶石的效果沒辦法用它的 DPS 衡量；請到主技能看輔助建議，光環／增益的效果會反映在主技能的 DPS 上。', 'This skill deals no damage itself (aura, curse, buff, movement…), so its supports can\x27t be judged by its DPS; check the main skill instead, where an aura or buff shows up in the DPS.')
            }</p>
              : report.candidates.length === 0 ? <p className="muted small">{t('沒有找到能提升 DPS 的輔助寶石。', 'No support raises DPS.')}</p> : (
              <SupportTable list={report.candidates} />
            )}
            {!!report.upgrades?.length && (
              <>
                <h4>{t('升級成更高階的同系列寶石', 'Higher tiers of supports you use')}</h4>
                <p className="faint small">{t('換成同系列的另一階（例如 II → III），直接取代原本那顆，不用多一個孔。', 'Another tier of the same family (e.g. II → III), in place of the one you have, so no extra socket is needed.')}</p>
                <table className="up-table support-table">
                  <thead><tr><th>{t('輔助寶石', 'Support')}</th><th>{t('取代', 'Replaces')}</th><th className="num">DPS</th><th>{t('其他效果', 'Other effects')}</th></tr></thead>
                  <tbody>
                    {report.upgrades.map(c => (
                      <tr key={c.name}>
                        <td><span className="support-name"><GemIcon src={gemArt(c.gameId)} name={c.name} size={26} hint={<GemHint name={c.name} support />} />{gemName(c.name)}</span></td>
                        <td className="small">{c.replace ? gemName(c.replace) : '—'}</td>
                        <td className="num pos">+{c.pct.toFixed(1)}%</td>
                        <td className="small"><Changes list={asList(c.changes).filter(x => x.better)} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {!!report.rare?.length && (
              <>
                <h4>{t('稀有或有條件的輔助寶石', 'Rare or conditional supports')}</h4>
                <p className="faint small">{t('血統輔助只從特定首領掉落、數量少價格高；有條件的輔助（例如移動後才生效）PoB 當成一直有效，實際效果會比較低。所以分開列，不和上面一起排名。', 'Lineage supports only drop from specific bosses and are rare and expensive; conditional ones (e.g. only after moving) are counted as always on by PoB, so the real gain is lower. Listed apart, not ranked with the ones above.')}</p>
                <SupportTable list={report.rare} />
              </>
            )}
            {!!report.utility?.length && (
              <>
                <h4>{t('功能型輔助寶石（不加或少加 DPS）', 'Utility supports (little or no DPS)')}</h4>
                <p className="faint small">{t('這些主要改善範圍、持續時間、投射物、連鎖、消耗、異常狀態等。要不要用看你的玩法（清怪還是打王）。', 'These mainly improve area, duration, projectiles, chains, cost or ailments. Whether they are worth it depends on how you play (clearing vs bossing).')}</p>
                <SupportTable list={report.utility} utility />
              </>
            )}
            <p className="faint small">{t('試了 {n} 個輔助寶石，花了 {s} 秒。每個輔助寶石全身只能插一次，其他技能已在用的不列出（{u} 個；停用的不算）；{x} 個不能輔助這個技能。同一系列（例如 I／II／III）只列最好的一顆，技能已經有的系列改列在「升級成更高階」；「多插一顆」需要技能還有空的輔助孔；「替換」會換掉目前最弱的純傷害輔助。先用 PoB 的快速試算篩選全部，再把前幾名用完整計算（含召喚物持續施放、觸發頻率、擊殺才觸發的扣除）重算一次。有些效果 PoB 只在戰鬥設定符合時才算（例如「孤立的敵人」），可到「戰鬥設定」調整。',
              'Tried {n} supports in {s} s. Each support can only be socketed once, so the {u} used by other skills are skipped (disabled ones don\x27t count); {x} can\x27t support this skill. Only the best tier of a family (I / II / III) is listed; families the skill already has are under "Higher tiers"; "Add" needs a free support socket; "Swap" replaces the weakest pure-damage support. All are screened with PoB\x27s fast calculator, then the best are measured again in full (minion sustain, trigger rates, on-kill damage). Some effects only count when the combat settings match (e.g. isolated enemies); change them under "Combat settings".',
              { n: report.tried, s: Math.max(1, Math.round(report.seconds)), u: report.excluded?.used ?? 0, x: report.excluded?.incompatible ?? 0 })}
              {report.fullDps && t(' DPS 用的是 PoB 的 Full DPS。', ' DPS is PoB\'s Full DPS.')}</p>
          </div>
        </div>
      )}
    </section>
  );
}

// In-game inventory layout, in grid units (x, y, w, h).
const DOLL: Record<string, [number, number, number, number]> = {
  'Weapon 1': [0, 0.5, 2, 4], Helmet: [3.25, 0, 2, 2], 'Weapon 2': [6.5, 0.5, 2, 4],
  Amulet: [5.5, 1.25, 1, 1], 'Body Armour': [3.25, 2.25, 2, 3],
  'Ring 1': [2.05, 3.25, 1, 1], 'Ring 2': [5.5, 3.25, 1, 1], 'Ring 3': [2.05, 2.1, 1, 1],
  Gloves: [0.75, 4.75, 2, 2], Belt: [3.25, 5.5, 2, 1], Boots: [5.75, 4.75, 2, 2],
  'Flask 1': [1.9, 6.75, 1, 2], 'Charm 1': [3.05, 6.95, 0.9, 0.9], 'Charm 2': [3.8, 7.75, 0.9, 0.9],
  'Charm 3': [4.55, 6.95, 0.9, 0.9], 'Flask 2': [5.6, 6.75, 1, 2],
};
const OPTIONAL = new Set(['Ring 3', 'Charm 1', 'Charm 2', 'Charm 3']);
const UNIT = 50;

/** The runes / soul cores socketed in an item, empty sockets counted, and what they add. */
function RuneLine({ item }: { item: ItemInfo }) {
  const runes = item.runes ?? [];
  const filled = runes.filter(r => r && r !== 'None');
  const empty = runes.length - filled.length;
  const counts = new Map<string, number>();
  for (const r of filled) counts.set(r, (counts.get(r) ?? 0) + 1);
  const names = [...counts].map(([r, n]) => `${baseName(r)}${n > 1 ? ` ×${n}` : ''}`);
  return (
    <div className="small gear-row-runes">
      <span className="gear-rune-label">{t('符文 {n} 孔', '{n} sockets', { n: runes.length })}</span>
      {names.length > 0 ? names.join(t('、', ', ')) : null}
      {empty > 0 && <span className="neg">{t('{e}空 {n} 孔', '{e}{n} empty', { n: empty, e: names.length ? '・' : '' })}</span>}
      {!!item.runeMods?.length && <span className="faint">{t('（{x}）', ' ({x})', { x: item.runeMods.map(modLine).join(' · ') })}</span>}
    </div>
  );
}

/** Gear laid out like the in-game character panel; hover an item for its tooltip. */
export function ItemsPanel({ result }: { result: AnalyzeResult }) {
  if (result.items.length === 0) return <p className="muted">{t('這個配裝沒有裝備。', 'This build has no items.')}</p>;
  const bySlot = new Map(result.items.map(it => [it.slot, it]));
  const others = result.items.filter(it => !DOLL[it.slot]);
  const hint = (it: ItemInfo) => <ItemHint name={it.name} rarity={it.rarity} base={it.base} sub={slotLabel(it.slot)} lines={it.mods} />;
  return (
    <div className="gear-view">
      <div className="paper-doll" style={{ width: 8.5 * UNIT + 24, height: 8.75 * UNIT + 24 }}>
        {Object.entries(DOLL).map(([slot, [x, y, w, h]]) => {
          const it = bySlot.get(slot);
          if (!it && OPTIONAL.has(slot)) return null;
          const art = it ? itemArt({ base: it.base, title: it.title, rarity: it.rarity }) : undefined;
          return (
            <div key={slot} className={`doll-slot ${it ? rarityClass(it.rarity) : 'empty'}`}
              style={{ left: 12 + x * UNIT, top: 12 + y * UNIT, width: w * UNIT, height: h * UNIT }}
              {...tip(it ? hint(it) : t('{s}（空）', '{s} (empty)', { s: slotLabel(slot) }))}>
              {it && art ? <img src={art.src} alt={it.name} draggable={false} />
                : <span className="doll-label">{it ? itemName(it) : slotLabel(slot)}</span>}
            </div>
          );
        })}
      </div>
      <div className="gear-list">
        {result.items.map(it => (
          <div key={it.slot} className="gear-row" {...tip(hint(it))}>
            <span className="faint small">{slotLabel(it.slot)}</span>
            <div className="gear-row-body">
              <span className={rarityClass(it.rarity)}>{itemName(it)}</span>
              {!!it.mods?.length && <div className="faint small gear-row-mods">{it.mods.slice(0, 5).map(modLine).join(' · ')}{it.mods.length > 5 ? ' …' : ''}</div>}
              {!!it.runes?.length && <RuneLine item={it} />}
            </div>
          </div>
        ))}
        {others.length > 0 && <p className="faint small">{t('珠寶等其他欄位只列在這裡。', 'Jewels and other slots are only listed here.')}</p>}
      </div>
    </div>
  );
}
