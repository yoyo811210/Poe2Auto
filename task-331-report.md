# 任務 #331 Phase 1a:黑色底色全站視覺規範與統一提示區(退件後修正版)

分支 feature/task-331。已 commit(含先前 4 個 + 本次 3 個)。

## 本次針對退件補做
1. **貼壞碼輸入框仍在(實機)**:`desktop/src/smoke.ts` 新增實機流程(真實 UI+IPC),結果存 `shots/331/smoke.json` 的 `ui331`:
   - 空碼按「分析」→ `✖ 輸入框是空的…請貼上…或按「試用範例配裝」`
   - 壞碼 `this is not a build code !!!` → `✖ 分享碼讀不出來（格式不對或被截斷）…你貼的內容還留在輸入框`,`badKept:true`
   - 連結 `pobb.in/zzzz…`(不存在)→ `✖ 連結讀不到：pobb.in 回應 404…請回到原頁面確認…或改貼分享碼本身`,`linkKept:true`
   - 截圖:`shots/331/smoke-badcode.png`
2. **自動化測試**:新增 `core/test/friendlyErrors.test.ts`(5 種錯誤:空碼、格式錯、引擎未就緒的 zh/en 原因+下一步;連結讀不到(main.ts)與市集限流(tradeApi.ts)文字;`App.tsx run()` 的 catch 不碰 setCode)。core 180/180。
3. **多提示只出 1 條(實機)**:載入範例後再貼壞碼→`afterErrorTop:1`(只有 1 個 `.notice-top`)、`afterErrorMore:"還有 1 則提示"`;點開 `expandedExtras:1`、收起 `collapsedExtras:0`。截圖 `shots/331/smoke-notice.png`、`smoke-overview.png`(橫幅+「還有 1 則提示」)。
4. **狀態圖示全站盤點與補齊**(✔ 成功/達標、⚠ 注意、✖ 錯誤/危險、ⓘ 資訊):
   | 元件 | 結果 |
   |---|---|
   | `.error`、calc 警告 `.warnings li`、`.pob-source`、剪貼簿提示 | 先前已有 ✖/⚠/ⓘ |
   | PlanBanner 規劃標籤 | 補 ⓘ(PlanPanel.tsx) |
   | 引擎燈號 `.engine-dot` | 原為純色點 → 改 ✔/ⓘ/✖ 字元(EngineStatus.tsx);`engine-error` 補 ✖ |
   | `.check-badge`(Survival) | ✔、✖ 已有;warn 原為 `!` → 改 ⚠ |
   | 工具箱 `.tb-pill.good/bad/gold` | CSS 補 ✔/✖/⚠(含「達標」✔);CraftTab 重複的 ✓ 移除 |
   | `.ck-big.ok/neg`(可以挑戰/有風險) | 補 ✔/⚠ |
   | 換界石 `.map-mod` 危險/注意/沒問題/影響不大 | 補 ✖/⚠/✔/ⓘ |
   | `.warn-text`、`cr-/ec-/export-warnings`、`rx-hit`、`rx-row-bad`、`support-tag ok/warn`、`p.ok.small`/`span.small.ok`、`advice-card.ok` | 補對應圖示(styles.css 末段,統一 CSS 選擇器) |
   | 純數值正負(`.pos/.neg`、抗性 `.resist-value.neg`) | 不是狀態標籤,已帶 ▲▼/+− 符號;未動 |
   | `.kb-tier-badge` | 以 S/A/C 字母表示,未動 |
   smoke 另有 `statusEls/statusMissing` 在最後頁面逐元件檢查(`statusMissing: []`)。**未涵蓋**:非目前頁面的元件(如工具箱各分頁)只做了程式碼盤點,未逐頁實機截圖。
5. **900px 頂列**:視窗最小內寬量到 916px(無法再縮到 900,`innerWidth:916`),`import` 列 7 個按鈕同一行(`importSingleRow:true`),無水平捲動;品牌/語言/引擎徽章與輸入列分兩行是既有 ≤1180px 版面設計(輸入列獨佔一行,避免按鈕被擠出),非本次改動。截圖 `smoke-900.png`、`smoke-900-loaded.png`(載入後側欄+頂列正常)。「單列」判定 `singleRow:false` 即指這兩行設計,請 QA 知悉。
6. 關於視窗資料版本/日期、缺圖欄位圖示:smoke 內 `enginePanel`=「PoB 0.25.0（內建）…遊戲資料版本」、`libraryFooter`=「Computed with PoB 0.25.0 · 2026-12-13 Update」、`gemIcons 4/4`、`gemFallbacks:1`(缺圖顯示圖示後備)正常;未另做逐格人工截圖。

## 驗證指令(結束碼 0,失敗才會顯示 Exit code)
- `npm run typecheck`(core/web/desktop)通過
- `npm test -w core` 180/180;`npm test -w web` 5/5;`npm test -w desktop` 9/9
- `npm run build -w web` 成功;`npm run build:main -w desktop` 成功(桌面版載入同一份 web/dist)
- `npm run smoke -w desktop -- <out.png>` → `SMOKE OK`
- 專案無 lint 指令。字級:`styles.css`/toolbox css grep `font-size:` 小於 12px 為 0 筆。

## 風險/未完成
- 工具箱/對話框內 `.primary` 為框線樣式(每頁金實心 ≤1 的規則)。
- 間距收斂為自動轉換,細部位移需人工掃。
- 市集限流、引擎未就緒的訊息只有文字/原始碼級測試,未實機觸發(不對正式 API 壓測)。
- `deliv.json`、`review.json` 為執行器留下的未追蹤檔,未納入。

---
## 第 3 次退件補件(#331)
1. **圓角 CSS 變數**:`web/src/styles.css` `:root` 內已有 `--radius-btn: 6px`、`--radius: 8px`(第 29、38 行);面板/按鈕/輸入框/提示區皆 `border-radius: var(--radius)`(第 64–88 行)。圓角依規格書定稿為 6/8 兩級,其餘 2~4px 僅用於進度條、小標籤等小元件。
2. **市集限流(429)實機觸發**:smoke 在市集頁按「搜尋市集」,主行程對該次請求回假 429(`Retry-After: 30`,不連 GGG 正式 API),走真實 UI → IPC → `tradeApi.limited()`。`smoke.json.rateLimitText` = 「市集暫時限制查詢…請等 30 秒再按搜尋…」,截圖 `shots/331/smoke-ratelimit.png`。**實機發現並修正**:該提示原本沒有 ✖ 圖示,已在 `styles.css` 補 `.trade-result.error::before { content:'✖' }`,smoke 斷言 `rateLimitIcon` 含 ✖。
3. **引擎未就緒實機觸發**:smoke 最後真的關閉 PoB 引擎池,貼範例碼按「分析」→ 「✖ The calculation engine is not ready yet…按「Analyze」…」,輸入框內容保留(`ev331.engine.kept:true`),截圖 `smoke-engine-down.png`。
4. **關於視窗截圖**:`shots/331/smoke-about.png`(引擎徽章展開:Poe2Auto 1.1.0、遊戲資料版本 PoB 0.25.0(bundled)、上次檢查、自動更新選項;含黑底)。資料日期 `2026-12-13 Update` 在資料庫頁尾(`smoke-library.png`),關於視窗本身不顯示日期,為既有設計。
5. **工具箱各分頁**:`smoke-toolbox-0..4.png` 已逐頁實機截圖(smoke 自動分頁擷取)。
6. 驗證:typecheck 通過;core 180/180、web 5/5、desktop 9/9;`npm run build -w web` 成功;`npm run smoke` → `SMOKE OK`(含新增兩條斷言)。
7. 改動檔:desktop/src/smoke.ts(新增證據階段、429 假回應鉤子)、desktop/src/main.ts(smoke 模式才生效的 429 旗標與關引擎回呼)、web/src/styles.css(✖)。正式使用不受影響。
