# 任務 #331 Phase 1a:黑色底色全站視覺規範與統一提示區

## 改了什麼(分支 feature/task-331,4 個 commit)
1. 色票與字級:`web/src/styles.css` :root 改為規格書 §2.2/§3.3 黑色底色(`#0a0a0a`/`#131210`/`#1b1915`/框線 `#2e2a22`,金/狀態色),新增 `--fs-1..5`(12/14/16/20/24)與 `--sp-1..5`(4/8/12/16/24)、`--radius-btn`;全站(styles.css + toolbox/*.css)font-size 一律改用 5 級變數,padding/margin/gap 的 px 值收斂到 4/8/12/16/24(≤2px 的細線不動);移除棕色漸層背景。
2. 按鈕:只剩主要(金實心:頂列「分析」、對話框確認鈕)、次要(框線:`.ghost`、`.cr-btn`、`.ec-btn`,以及頁面內容裡原本的 `.primary`)、文字連結(`.link`)。以 CSS 規則達成每頁金實心 ≤ 1。
3. 提示區:新增 `components/NoticeArea.tsx`、`notices.ts`;App 的錯誤、剪貼簿提示、PoB 來源、方案橫幅、流派庫預覽橫幅、計算警告統一進提示區,依 錯誤>需要動作>狀態>資訊 只顯示 1 條,其餘折成「還有 N 則提示」。狀態前綴 ✖ ⚠ ⓘ。
4. 5 種錯誤改成「原因+下一步」:空碼、格式錯(`core/src/index.ts` friendlyError)、連結讀不到(`desktop/src/main.ts`)、引擎未就緒(friendlyError)、市集限流(`desktop/src/tradeApi.ts`,只改文字,節流邏輯未動)。匯入失敗不會 setCode,輸入框內容保留(空碼按「分析」現在會顯示提示)。
5. `desktop/src/smoke.ts` 加存首頁截圖 `*-home.png`(供截圖驗證)。

## 怎麼驗證(已跑)
- `npm run typecheck`(core/web/desktop):通過(結束碼 0)。
- `npm test`:core 175/175、web 5/5(含新增 `web/test/notices.test.ts`:多提示只取優先序最高 1 條)、desktop 9/9,0 失敗。
- `npm run build -w web`:成功(桌面版載入同一份 web/dist,故兩者皆吃到新樣式)。
- 專案沒有 lint 指令。
- 字級檢查:css 中 font-size 只剩 `var(--fs-1..5)`;tsx 無 fontSize 樣式(僅一個型別欄位)。

## 未完成/風險
- **尚未做**:啟動畫面截圖(首頁、載入範例後總覽)與「兩種以上提示只出現 1 條」「貼壞碼輸入框仍在」的實機驗證——用完回合,smoke 指令(`npm run smoke -w desktop -- <out.png>`)已備好但未成功執行。QA 需跑它並看 `*-home.png` / `*-overview.png`。
- 間距收斂為自動轉換,可能有少數版面細部位移,需實機掃過各頁。
- 工具箱/流派庫等對話框內的 `.primary` 按鈕現在是框線樣式(對話框確認鈕除外),因規則「每頁金實心 ≤ 1」。AppUpdateBanner 未納入提示區。
- 規格書指出的 `#xxxxxx` 硬編碼棕色小面積背景(如 `#2c2416`)未全面替換。
