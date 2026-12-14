# #333 Phase 2a 報告(市集摺疊與限流提示、總覽分層、首頁精簡)

分支 feature/task-333,3 個邏輯單元各 1 次 commit(市集、總覽、首頁+smoke)。

## 改了什麼
**市集(web/src/components/Trade.tsx、web/src/tradeGuard.ts、styles.css)**
- 外露 3 欄:上架狀態、最高價格(含幣別)、排序(排序現在一開始就看得到)+金色「搜尋市集」。
- 伺服器/聯盟/優先/只找能裝的收進「進階▾」;摺疊狀態存 localStorage(`poe2auto:trade-advanced`);摺疊時顯示「進階：」+非預設值摘要(例:國際服 · 只看 DPS)。
- 每筆預設 4 欄:名稱+前 2 條詞綴、價格、DPS/EHP 提升、賣家狀態;「密語」「複製」常駐;其餘(變化明細、屬性、完整詞綴、加入預算組合)收進「詳細」。「再看 10 筆」續載。
- 空結果:「這個條件沒有找到物品。可以試試：提高最高價格、改成「全部」上架狀態。」
- §3.5 介面防護(只在畫面層,未改 desktop/src/tradeApi.ts 的節流):送出即停用顯示「搜尋中…」;1 秒內同條件(或進行中)合併成同一次;完成後 2 秒冷卻顯示「再搜尋（N）」;限流訊息解析秒數:≤10 秒顯示「官方限流中，約 N 秒後自動繼續」並只再試一次(不會迴圈),>10 秒顯示規格文字(含分鐘)並停用按鈕到倒數結束。「再看 10 筆」同樣受冷卻/倒數。沒有輪詢或自動重複搜尋。

**總覽(Overview.tsx、StatList.tsx、format.ts)**
- 4 張重點卡:DPS、生命／護盾、最弱抗性(取火/冰/電最低)、最大問題;單位「萬/億」(英文介面維持 K/M);算不出來顯示「—」並附原因,不顯示 0。
- 一句話「最該先處理：…」+「去體檢」;原 3 件事清單、EHP 與其他卡移到「詳細數值與檢查」內。
- 屬性預設 12 行,「顯示全部屬性（還有 N 行）」展開。

**首頁(App.tsx、styles.css)**
- 3 張大卡片:貼分享碼(讀剪貼簿貼進輸入框並聚焦,不自動分析)、開啟 PoB 存檔(桌面版;網頁版卡片顯示「桌面版才能讀取 PoB 存檔」並停用)、試用範例。.build 拖入改小字;說明與 PoB 引擎文字收進「了解更多」。

**smoke(desktop/src/smoke.ts、main.ts)**:更新選擇器,新增 #333 斷言(連點 5 次=1 次請求由主行程計數假搜尋、冷卻文字、進階預設摺疊且外露 4 個控制項[3 欄含幣別選單]、首頁 3 卡不捲動、總覽 4 卡、屬性 ≤12 行)。smoke 模式的搜尋本來就回假結果,不會連官方 API。

## 怎麼驗證(實際跑過)
- `npm run typecheck -w web`、`npm run typecheck`(全 workspace):無錯誤(結束碼 0)。
- `npm test -w web`:35 項全過(含新增 trade-guard.test.ts 6 項:連點 5 次只呼叫 1 次(假回應)、1 秒合併、失敗後釋放、限流秒數解析、倒數、進階摘要;overview-values.test.ts 2 項:萬/億與「—」、12 行上限)。
- `npm run build -w web`、`npm run build:main -w desktop`:成功。
- 專案沒有 lint 指令(package.json 無 lint script)。

## 未完成 / 未驗證(如實)
- **Windows 實機 smoke 失敗(結束碼 1)**:`node desktop/scripts/smoke.mjs shots/333/smoke.png` 只輸出 `SMOKE FAILED (exit 1)`,沒有檢查名稱,我來不及查出原因(可能是我改的 smoke 頁面腳本在某步逾時,或首頁選擇器)。因此**沒有 smoke.json,也沒有 4 張截圖**(市集摺疊/展開、總覽、首頁)與 1280×800 不捲動的實機證據。程式內的 `__SHOT__` 截圖點(home、market-folded、market-open)已加,下次修好 smoke 即會產出。
- 網頁版(無 window.poe2auto)未實機截圖;程式碼共用,PoB 存檔卡片會停用。
- 「首頁文字量少 50%」未做字數比對。

## 風險
- smoke 新增步驟(尤其首頁開 PoB 對話框、連點 5 次)未被實機驗證,可能是 smoke 失敗原因;需先看 smoke 輸出。
- 「複製」按鈕目前複製「物品名稱＋價格」,「密語」複製密語文字;若企劃另有定義需調整。
- 限流自動繼續只在畫面層解析 tradeApi 的中英文訊息(tradeGuard.rateLimitWait),若該訊息改寫需同步。
