// 下拉選單(頂列「來源▾」、角色列「⋯更多」共用):每項一行名稱 + 一行小字說明;點外面或按 Esc 關閉。
import { useEffect, useRef, useState, type ReactNode } from 'react';

export interface PopItem {
  key: string;
  label: string;
  desc?: string;
  disabled?: boolean;
  onClick: () => void;
}

export function PopMenu({ label, className, title, disabled, items, align = 'left' }: {
  label: ReactNode; className: string; title?: string; disabled?: boolean; items: PopItem[]; align?: 'left' | 'right';
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey); };
  }, [open]);
  if (items.length === 0) return null;
  return (
    <div className={`pop-menu ${className}`} ref={root}>
      <button type="button" className="ghost small pop-menu-btn" disabled={disabled} title={title} aria-haspopup="menu" aria-expanded={open}
        onClick={() => setOpen(o => !o)}>{label}</button>
      {open && (
        <div className={`pop-menu-list ${align}`} role="menu">
          {items.map(it => (
            <button key={it.key} type="button" role="menuitem" className={`pop-menu-item ${it.key}-item`} disabled={it.disabled}
              onClick={() => { setOpen(false); it.onClick(); }}>
              <span className="pop-menu-name">{it.label}</span>
              {it.desc && <span className="pop-menu-desc">{it.desc}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
