// About: version, third-party software and data, what goes over the network, problem report.
import { useState } from 'react';
import { t } from '../i18n.ts';
import { useAppUpdate } from './AppUpdate.tsx';

const THIRD_PARTY: Array<{ name: string; license: string; what: [string, string] }> = [
  { name: 'poe2brain (lifan-builds)', license: 'GPL-3.0-only', what: ['知識庫、正則、做裝求解、物價、過濾器工坊、去水審計等功能與資料（移植並修改）', 'Knowledge base, regexes, crafting solver, prices, filter workshop, de-inflation audit and their data (ported and modified)'] },
  { name: 'NeverSink Filter for PoE2', license: 'MIT', what: ['過濾器工坊的底稿', 'Base filter for the filter workshop'] },
  { name: 'poe2scout', license: '', what: ['通貨與傳奇物價（公開 API）', 'Currency and unique prices (public API)'] },
  { name: 'Path of Building Community (PoE2)', license: 'MIT', what: ['所有傷害與防禦計算（內建並自動更新）', 'All damage and defence calculations (bundled and auto-updated)'] },
  { name: 'LuaJIT', license: 'MIT', what: ['執行 PoB 計算引擎', 'Runs the PoB engine'] },
  { name: 'Electron', license: 'MIT', what: ['桌面程式框架', 'Desktop app framework'] },
  { name: 'React', license: 'MIT', what: ['介面', 'User interface'] },
  { name: 'Exiled Exchange 2', license: 'MIT', what: ['繁體中文物品與詞綴名稱資料', 'Traditional Chinese item and mod names'] },
  { name: 'pathofexile-dat', license: 'MIT', what: ['讀取官方遊戲資料（寶石說明、天賦、職業名稱）', 'Reads the official game data (gem text, passives, class names)'] },
  { name: 'RePoE2 / poe2db', license: '', what: ['物品與天賦圖示（只取圖片）', 'Item and passive art (images only)'] },
  { name: 'Cinzel · Inter · JetBrains Mono', license: 'SIL OFL 1.1', what: ['字型', 'Fonts'] },
];

export function AboutDialog({ onClose }: { onClose: () => void }) {
  const s = useAppUpdate();
  const [note, setNote] = useState<string>();
  async function report() {
    const r = await window.poe2auto?.exportReport();
    if (!r) return;
    if (!r.ok) setNote(r.error);
    else if (r.value) setNote(t('已儲存：{p}', 'Saved: {p}', { p: r.value }));
  }
  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal about-modal" role="dialog" aria-modal="true" aria-labelledby="about-title">
        <header>
          <h3 id="about-title">{t('關於 Poe2Auto', 'About Poe2Auto')}</h3>
          <button className="icon" onClick={onClose} aria-label={t('關閉', 'Close')}>✕</button>
        </header>
        <p><b>Poe2Auto {s?.current ?? ''}</b> · {t('Path of Exile 2 的 build 分析工具', 'A build analyser for Path of Exile 2')}</p>
        <p className="small">Based on poe2brain by lifan-builds (<a href="https://github.com/lifan-builds/poe2brain" target="_blank" rel="noreferrer">https://github.com/lifan-builds/poe2brain</a>) · {t('以 GPL-3.0-only 授權釋出，是修改過的版本。', 'Released under GPL-3.0-only; a modified version.')}</p>
        <p className="muted small">{t('這是粉絲製作的工具，與 Grinding Gear Games 無關，也未獲其認可。遊戲名稱、資料與圖像版權屬於 Grinding Gear Games。本程式不會修改或讀取遊戲程式本身。',
          'A fan-made tool, not affiliated with or endorsed by Grinding Gear Games. Game names, data and art belong to Grinding Gear Games. The app never modifies or reads the game client.')}</p>

        <h4>{t('隱私：會連到哪裡', 'Privacy: what goes over the network')}</h4>
        <ul className="small about-list">
          <li>{t('官方市集（pathofexile.com / pathofexile.tw）：只有你按搜尋時送出物品查詢條件；請求帶有開發者聯絡信箱，這是 GGG 對第三方工具的要求。', 'Official trade site (pathofexile.com / pathofexile.tw): only the item query, when you search; requests carry the developer\x27s contact address, as GGG asks of third-party tools.')}</li>
          <li>{t('GitHub：檢查並下載程式更新與 PoB 計算引擎更新（下載後驗證 SHA-256）。', 'GitHub: checks and downloads app updates and PoB engine updates (verified by SHA-256).')}</li>
          <li>{t('圖示與中文名稱資料：每天最多更新一次（RePoE2、Exiled Exchange 2、poe2db 圖片）。', 'Art and Chinese name data: refreshed at most once a day (RePoE2, Exiled Exchange 2, poe2db images).')}</li>
          <li>{t('分享連結（pobb.in、Maxroll、Pastebin、Rentry、poe2db）：只在你貼上連結時下載那個 build。', 'Share links (pobb.in, Maxroll, Pastebin, Rentry, poe2db): only downloaded when you paste the link.')}</li>
          <li>{t('poe2scout（api.poe2scout.com）：只在你查物價、套利、刷圖策略，或在做裝求解勾「用即時物價」時下載公開的價格資料。', 'poe2scout (api.poe2scout.com): public price data, only when you check prices, arbitrage or farming strategies, or tick “live prices” in the craft solver.')}</li>
          <li>{t('NeverSink 過濾器（GitHub）：只在你用過濾器工坊時下載底稿。', 'NeverSink filter (GitHub): the base filter, only when you use the filter workshop.')}</li>
          <li>{t('GGG 官方天梯（pathofexile.com）：只在你在知識庫按「讀取官方天梯」時下載公開排行。', 'Official GGG ladder (pathofexile.com): the public ranking, only when you press "Load the official ladder" in the knowledge base.')}</li>
          <li>{t('你的 build、角色、存檔和剪貼簿內容都不會上傳到任何地方。', 'Your builds, characters, saves and clipboard are never uploaded anywhere.')}</li>
        </ul>

        <h4>{t('使用的第三方軟體與資料', 'Third-party software and data')}</h4>
        <table className="small about-table">
          <tbody>
            {THIRD_PARTY.map(x => (
              <tr key={x.name}><td><b>{x.name}</b></td><td className="muted">{x.license}</td><td>{t(...x.what)}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="faint small">{t('完整授權文字在安裝資料夾的 resources\\THIRD-PARTY-NOTICES.txt 與 engine\\PathOfBuilding-PoE2\\LICENSE.md。', 'Full licence texts are in the install folder: resources\\THIRD-PARTY-NOTICES.txt and engine\\PathOfBuilding-PoE2\\LICENSE.md.')}</p>

        {window.poe2auto && (
          <>
            <h4>{t('遇到問題？', 'Having a problem?')}</h4>
            <p className="small muted">{t('問題報告是一個文字檔，內容是版本、系統資訊和最近的錯誤紀錄（不含你的 build）。存好後由你決定要不要傳給別人。', 'A problem report is a text file with the version, system info and recent error log (no builds). You decide whether to send it to anyone.')}</p>
            <div className="about-actions">
              <button className="primary small" onClick={() => void report()}>{t('匯出問題報告', 'Save problem report')}</button>
              <button className="ghost small" onClick={() => void window.poe2auto!.openLogs()}>{t('開啟紀錄資料夾', 'Open log folder')}</button>
            </div>
            {note && <p className="small">{note}</p>}
          </>
        )}
      </div>
    </div>
  );
}
