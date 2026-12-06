import type { ItemInfo, PlanImport, PlanTarget } from '../../../shared/types.ts';
import { artFromHint } from '../art.ts';
import { ItemHint, ItemIcon } from './Art.tsx';
import type { ReactNode } from 'react';
import { t } from '../i18n.ts';
import { TradeButton } from './Trade.tsx';
import { itemName, modLines, slotLabel, uniqueName } from '../names.ts';

export interface LoadedPlan {
  /** Raw *.build text, kept so the plan can be re-applied onto other gear. */
  json: string;
  fileName: string;
  data: PlanImport;
  /** True once converted on top of the user's own build (gear kept). */
  applied: boolean;
}

export function PlanBanner({ plan, canApply, busy, onApply, onRestore, onClose }: {
  plan: LoadedPlan;
  canApply: boolean;
  busy: boolean;
  onApply: () => void;
  onRestore: () => void;
  onClose: () => void;
}) {
  const d = plan.data;
  return (
    <section className="panel plan-banner">
      <div className="plan-head">
        <div>
          <div className="plan-title">
            <span className="tag">{t('規劃', 'Plan')}</span> {d.name || plan.fileName}
            {d.author && <span className="muted"> · {d.author}</span>}
          </div>
          <div className="muted small">
            {plan.fileName} · {t('天賦 {n} 點', '{n} passives', { n: d.counts.passives })} · {t('技能 {n} 組', '{n} skill sets', { n: d.counts.skills })} ·{' '}
            {plan.applied
              ? t('已套用到你的裝備', 'Applied to your gear')
              : t('只算天賦與寶石（無裝備，等級 {lv}）', 'Passives and gems only (no gear, level {lv})', { lv: d.level })}
          </div>
        </div>
        <div className="plan-actions">
          {!plan.applied && (
            <button
              className="ghost small apply-btn"
              disabled={busy || !canApply}
              title={canApply
                ? t('保留你目前 build 的裝備、等級與設定，換上這份規劃的天賦與技能', 'Keep your current build\'s gear, level and config, and swap in this plan\'s passives and skills')
                : t('先貼上並分析你自己的 build 分享碼', 'Paste and analyze your own build code first')}
              onClick={onApply}
            >
              {t('套用到我的裝備', 'Apply to my gear')}
            </button>
          )}
          {canApply && (
            <button className="ghost small" disabled={busy} onClick={onRestore}>{t('回到我的 build', 'Back to my build')}</button>
          )}
          <button className="link" disabled={busy} onClick={onClose} title={t('關閉規劃', 'Close plan')}>✕</button>
        </div>
      </div>
      {d.description && <details className="plan-desc"><summary className="muted small">{t('說明', 'Description')}</summary><p>{d.description}</p></details>}
      {d.link && /^https?:\/\//.test(d.link) && (
        <a className="small" href={d.link} target="_blank" rel="noreferrer">{d.link}</a>
      )}
      {d.warnings.length > 0 && (
        <ul className="warnings">
          {d.warnings.map((w, i) => <li key={i}>⚠ {w}</li>)}
        </ul>
      )}
    </section>
  );
}

/** `tradeCode`: build whose gear the weighted search compares against (yours if you have one). */
export function TargetGearPanel({ plan, ownItems, tradeCode }: { plan: LoadedPlan; ownItems?: ItemInfo[]; tradeCode: string }) {
  if (plan.data.targets.length === 0) return <p className="muted">{t('這份規劃沒有裝備建議。', 'This plan has no gear suggestions.')}</p>;
  const mine = new Map((ownItems ?? []).map(i => [i.slot, i.name]));
  return (
    <>
      <div className="targets">
        {plan.data.targets.map((tg, i) => (
          <TargetCard key={i} target={tg} mine={mine.get(tg.slot)}
            action={tg.uniqueName
              ? <TradeButton unique target={{ unique: tg.uniqueName, label: tg.uniqueName, code: tradeCode }} />
              : TRADE_SLOTS.test(tg.slot) ? <TradeButton target={{ slot: tg.slot, label: tg.slot, code: tradeCode }} /> : undefined} />
        ))}
      </div>
    </>
  );
}

// Slots the weighted search supports (charms and flasks have no useful trade weights).
const TRADE_SLOTS = /^(Weapon [12]|Helmet|Body Armour|Gloves|Boots|Amulet|Ring [12]|Belt)$/;

/** One target gear slot: icon (name in the hover hint) and the hint lines. */
export function TargetCard({ target: tg, mine, action }: { target: PlanTarget; mine?: string; action?: ReactNode }) {
  const [title, ...lines] = tg.text.split('\n').filter(l => l.trim());
  const name = tg.uniqueName ?? title ?? tg.slot;
  return (
    <div className="target">
      <ItemIcon
        art={artFromHint(tg.text, tg.uniqueName)} label={name} scale={0.8}
        className={tg.uniqueName ? 'rarity-unique' : ''}
        hint={<ItemHint name={name} rarity={tg.uniqueName ? 'UNIQUE' : 'RARE'} sub={tg.uniqueName && title ? title : tg.slot} lines={lines} />}
      />
      <div className="target-body">
        <div className="target-head">
          <span className="muted">{slotLabel(tg.slot)}</span>
          {mine && <span className="muted small target-mine">{t('你的：{name}', 'Yours: {name}', { name: itemName({ name: mine }) })}</span>}
        </div>
        {action}
        {lines.length > 0 ? <ul>{modLines(lines).map((l, j) => <li key={j}>{l}</li>)}</ul> : <div className="muted small">{tg.uniqueName ? uniqueName(tg.uniqueName) : itemName({ name })}</div>}
      </div>
    </div>
  );
}
