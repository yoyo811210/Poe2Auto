import { useEffect, useState } from 'react';
import { t } from '../i18n.ts';
import { splitNotices, type Notice } from '../notices.ts';

/** 載入後的提示區:同一時間只顯示 1 條完整橫幅,其餘折疊,展開後才逐條列出。 */
export function NoticeArea({ notices }: { notices: Notice[] }) {
  const [open, setOpen] = useState(false);
  const { top, rest } = splitNotices(notices);
  const topKey = top?.key;
  const restCount = rest.length;
  // 沒有折疊提示或最高優先提示換了,展開狀態一律回到折疊。
  useEffect(() => { setOpen(false); }, [topKey, restCount === 0]);
  if (!top) return null;
  return (
    <div className="notice-area">
      <div key={top.key} className="notice-top">{top.node}</div>
      {rest.length > 0 && (
        <button type="button" className="link notice-more" aria-expanded={open} onClick={() => setOpen(o => !o)}>
          {open
            ? t('收起其他提示', 'Hide other notices')
            : t('還有 {n} 則提示', '{n} more notice(s)', { n: rest.length })}
        </button>
      )}
      {open && rest.map(n => <div key={n.key} className="notice-extra">{n.node}</div>)}
    </div>
  );
}
