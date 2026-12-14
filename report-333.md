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

## 本輪(退件修正)
- Enter 防護:`Trade.tsx` 價格欄 `onKeyDown` 為 `if (e.key==='Enter' && !blocked && searchCode) void search()`(commit a8fe74f);新增 smoke 斷言「冷卻中按 Enter 不送出」(smoke 內對價格欄送 Enter keydown,主行程假搜尋計數不增加)。
- smoke 失敗原因:上輪 smoke.log 只有結束碼 1、無細節。本輪在 PAGE_SCRIPT 加 `__STEP__`(home/pob-modal/sample/market/five-clicks/429)並讓 catch 印 message+stack、連點段按鈕為 null 時不丟 TypeError;重建 `build:main` 後實機重跑即通過(上輪失敗最可能是未重建的 dist/main.cjs 與新 smoke 不同步,本輪未再重現)。
- 視窗:smoke 以 `win.setSize(1280,800)` 固定外框,頁面實測 home.window=1280x800(內容區與規格一致)。
- 兩項 info:`rateLimitWait` 依訊息文字解析秒數(已知限制,tradeApi 訊息若改需同步,測試涵蓋中英文);「複製」複製物品名稱＋價格、「密語」複製密語文字,與規格「密語、複製常駐」一致。
- shots/333/*.log(build/smoke)已移出版本控制。

## 怎麼驗證(實際跑過,結束碼皆 0)
- `npm run typecheck` → 0
- `npm test -w web` → 35 項全過;`npm test -w desktop` → 9 項全過
- `npm run build -w web`、`npm run build:main -w desktop` → 0
- `npm run smoke -w desktop -- ../shots/333/smoke.png` → `SMOKE OK`,結束碼 0(輸出 shots/333/smoke.run.log、smoke.json)。smoke.json:home={cards:3,inView:true,scrolls:false,window:"1280x800",learnMoreClosed:true};sentByFiveClicks=1;無 failed checks(含新增 Enter 冷卻斷言)。
- 截圖:shots/333/smoke-home.png(首頁)、smoke-market-folded.png、smoke-market-open.png、smoke-overview.png。
- 網頁版:`node shots/333/serve.cjs` 以靜態伺服器提供 web/dist(web 無 preview script,npx 被擋),再用 `webshot.cjs`(Electron 載入 http://localhost:4173)截 shots/333/web-home.png;web-home.json:hasApi=false、3 張卡、scrolls=false、「開啟 PoB 存檔」按鈕 disabled 且顯示「桌面版才能讀取 PoB 存檔。」。
- 專案沒有 lint script。

## 未完成
- 「首頁文字量少 50%」未做字數比對。
- 網頁版市集摺疊/總覽未另截圖(與桌面版同一份元件)。
