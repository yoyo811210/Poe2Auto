# #331 補件報告(退件後)

## 本次改動
- `desktop/src/smoke.ts`:
  - 新增實機量測「可見金實心按鈕數」(`previewGold` 於流派庫預覽橫幅顯示時、`pobGold` 於 PoB 來源列/剪貼簿提示情境),斷言 ≤ 1。
  - 新增斷言 `previewBannerPrimaryBtns == 0`(預覽橫幅內無 .primary,按鈕皆 ghost)。
  - 新增 `libraryBack` 不得為 "no button" 的斷言。
- `shots/331/*.png` 與 `smoke.json` 以最新 HEAD 重跑 smoke 後覆蓋(不再含 b6093b1 修正前的舊值)。

## 驗證(實跑)
- `npm run typecheck`:通過。
- `npm test`:core/web/desktop 皆 fail 0。
- `npm run smoke`:`SMOKE OK`;shots/331/smoke.json 內 `previewGold: 0`、`pobGold: 0`、`previewBannerPrimaryBtns: 0`、`libraryBack: "Ranger Level 90 · ..."`(回到自己配裝成功)。
- 規格數值逐項對照由 `web/src/spec-values.test.ts` 自動比對 docs/ui-optimization-plan.md 與 styles.css :root(已於 a50fbb1 提交,npm test 內含)。
- 預覽橫幅截圖:`shots/331/smoke-library-loaded.png`。

## 備註
- 工作目錄根目錄的 d*.json、review*.json 等為未追蹤的暫存檔,未納入 commit。
