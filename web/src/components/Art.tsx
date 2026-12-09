// Icons for items and gems, with a hover hint (one floating tooltip per window,
// rendered on top of everything so scroll containers never clip it).
import { useEffect, useState, type ReactNode } from 'react';
import type { Art } from '../art.ts';
import { t } from '../i18n.ts';
import { baseName, gemName, gemText, itemName, modLines } from '../names.ts';

type TipState = { content: ReactNode; x: number; y: number } | null;
let setTipGlobal: ((t: TipState) => void) | undefined;

/** Spread onto any element: shows `content` near the mouse while hovering. */
export function tip(content: ReactNode) {
  const show = (e: React.MouseEvent) => setTipGlobal?.({ content, x: e.clientX, y: e.clientY });
  return {
    onMouseEnter: show,
    onMouseMove: show,
    onMouseLeave: () => setTipGlobal?.(null),
  };
}

/** For canvases and other places that hit-test themselves. */
export function showTip(content: ReactNode, x: number, y: number): void {
  setTipGlobal?.({ content, x, y });
}
export function hideTip(): void {
  setTipGlobal?.(null);
}

/** Render once per window (App, GuideApp). */
export function TooltipLayer() {
  const [t, setT] = useState<TipState>(null);
  useEffect(() => {
    setTipGlobal = setT;
    const hide = () => setT(null);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    return () => {
      setTipGlobal = undefined;
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
    };
  }, []);
  if (!t) return null;
  // Keep it inside the window: flip to the left / above near the edges.
  const style: React.CSSProperties = {};
  if (t.x > window.innerWidth - 320) style.right = window.innerWidth - t.x + 12; else style.left = t.x + 14;
  if (t.y > window.innerHeight - 200) style.bottom = window.innerHeight - t.y + 12; else style.top = t.y + 16;
  return <div className="hint" style={style} role="tooltip">{t.content}</div>;
}

/** 固定大小的圖框:沒圖、載入失敗(離線無快取)時是同樣大小的虛線佔位框,版面不跳。名稱由旁邊的文字或滑過提示提供。 */
export function FixedArt({ src, label, size, onFail }: { src?: string; label: string; size: number; onFail?: () => void }) {
  const [failed, setFailed] = useState<string>();
  const ok = !!src && failed !== src;
  return (
    <span className={`fixed-art ${ok ? '' : 'empty'}`} style={{ width: size, height: size }} title={label}>
      {ok && <img src={src} alt={label} draggable={false} onError={() => { setFailed(src); onFail?.(); }} />}
    </span>
  );
}

const CELL = 26;

/** Item picture sized by its inventory footprint; falls back to a labelled box (or, for small boxes, a placeholder glyph: the name is in the hover hint). */
export function ItemIcon({ art, label, scale = 1, className = '', hint, onFail }: {
  art?: Art;
  label: string;
  scale?: number;
  className?: string;
  hint?: ReactNode;
  onFail?: () => void;
}) {
  // 記住失敗的是哪張圖:同一個框換了物品時要重新載入。
  const [failed, setFailed] = useState<string>();
  const w = (art?.w ?? 2) * CELL * scale;
  const h = (art?.h ?? 2) * CELL * scale;
  return (
    <span className={`item-icon ${className}`} style={{ width: w, height: h }} {...tip(hint ?? label)}>
      {art && failed !== art.src
        ? <img src={art.src} alt={label} draggable={false} onError={() => { setFailed(art.src); onFail?.(); }} />
        : Math.min(w, h) <= 2 * CELL && label.length > 1
          ? <svg className="icon-placeholder" viewBox="0 0 24 24" role="img" aria-label={label}><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="1.8" /><path d="M4 18l5-5 4 4 3-3 4 4" /></svg>
          : <span className="icon-fallback">{label}</span>}
    </span>
  );
}

/** 金額後面的幣別圖:圖拿不到時改顯示幣別名稱,不然看不出單位。 */
export function UnitIcon({ art, word, scale }: { art?: Art; word: string; scale: number }) {
  const [failed, setFailed] = useState<string>();
  return art && failed !== art.src
    ? <ItemIcon art={art} label={word} scale={scale} className="ec-ico" onFail={() => setFailed(art.src)} />
    : <small> {word}</small>;
}

export function GemIcon({ src, name, size = 34, badge, className = '', hint, dim }: {
  src?: string;
  name: string;
  size?: number;
  badge?: ReactNode;
  className?: string;
  hint?: ReactNode;
  dim?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <span className={`gem-icon ${dim ? 'dim' : ''} ${className}`} style={{ width: size, height: size }} {...tip(hint ?? name)}>
      {src && !failed
        ? <img src={src} alt={name} draggable={false} onError={() => setFailed(true)} />
        : <span className="icon-fallback">{name.split(/\s+/).map(w => w[0]).join('').slice(0, 3)}</span>}
      {badge !== undefined && badge !== null && <span className="gem-badge">{badge}</span>}
    </span>
  );
}

const RARITY_CLASS: Record<string, string> = { UNIQUE: 'unique', RARE: 'rare', MAGIC: 'magic', NORMAL: 'normal', RELIC: 'unique' };
export const rarityClass = (r?: string) => `rarity-${RARITY_CLASS[r ?? ''] ?? 'normal'}`;

/**
 * Game-style tooltip: a framed header (colour by rarity / gem / passive kind) with the name and an
 * optional second line, then the body. Items, gems and passive nodes all use it.
 */
export function PoeTip({ kind, head, sub, children }: { kind: string; head: ReactNode; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className={`poe-tip poe-tip-${kind}`}>
      <div className="poe-tip-head">
        <div className="poe-tip-name">{head}</div>
        {sub && <div className="poe-tip-sub">{sub}</div>}
      </div>
      {children && <div className="poe-tip-body">{children}</div>}
    </div>
  );
}

/** Tooltip body for an item: name (rarity colour), base, mod lines. */
export function ItemHint({ name, rarity, base, lines, sub }: {
  name: string;
  rarity?: string;
  base?: string;
  lines?: string[];
  sub?: string;
}) {
  const shown = itemName({ name, base, rarity });
  const shownBase = baseName(base);
  const title = shownBase && shown.endsWith(shownBase) && shown !== shownBase ? shown.slice(0, -shownBase.length).replace(/[，,]s*$/, '') : shown;
  const showBase = shownBase && shownBase !== title;
  const kind = (rarityClass(rarity).replace('rarity-', '')) || 'normal';
  return (
    <PoeTip kind={kind} head={title} sub={showBase ? shownBase : undefined}>
      {sub && <div className="poe-tip-meta">{sub}</div>}
      {lines && lines.length > 0 && <ul className="poe-tip-mods">{modLines(lines).map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </PoeTip>
  );
}

export function GemHint({ name, level, quality, support, extra }: {
  name: string;
  level?: number;
  quality?: number;
  support?: boolean;
  extra?: ReactNode;
}) {
  return (
    <PoeTip kind={support ? 'gem-support' : 'gem'} head={gemName(name)} sub={support ? t('輔助寶石', 'Support gem') : t('技能寶石', 'Skill gem')}>
      {(level || quality) ? (
        <div className="poe-tip-meta">
          {level ? t(`等級 ${level}`, `Level ${level}`) : ''}
          {level && quality ? ' · ' : ''}
          {quality ? t(`品質 ${quality}%`, `Quality ${quality}%`) : ''}
        </div>
      ) : null}
      {extra ?? (gemText(name) && <div className="faint small gem-desc">{gemText(name)}</div>)}
    </PoeTip>
  );
}
