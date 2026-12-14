# #331 補證據報告

## 改了什麼
- `web/src/App.tsx`:剪貼簿提示(clip-offer)的「分析這個角色」與流派庫預覽橫幅的「回到我的配裝」由 `primary`(金實心)改為 `ghost small`(框線)。提示區因此不會再多出金實心按鈕,每頁金實心 ≤ 1(頂列「分析」)。
- `web/src/components/NoticeArea.tsx`:最高優先提示換了、或沒有折疊提示時,展開狀態自動回到折疊。
- 新增 `web/test/spec-values.test.ts`:自動逐項對照 `styles.css :root` 與 `docs/ui-optimization-plan.md`(§2.2/§3.1/§3.3):11 個色票、5 級字級 12/14/16/20/24、間距 4/8/12/16/24、圓角 8/6、全站 CSS 無 <12px 字級、提示區內無 `className="primary"`。

## 怎麼驗證
- `cd web && npm test` → 21 項全過(原 7 + 新 14),結束碼 0。
- `cd web && npm run typecheck` → 無錯誤,結束碼 0。

## 風險
- 未重拍剪貼簿/預覽情境截圖(無法在此環境開桌面版);以測試斷言提示區原始碼不含 primary 取代。
- toolbox 的 craft/econ/filter css 仍有 1~2px 微間距與寫死圓角,屬 minor,本單未動以免擴大範圍。

## 有效做法
把「規格書數值 ↔ CSS」做成可重跑的測試,取代自報對照。
