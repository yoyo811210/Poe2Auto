# #332 Phase 1b:頂列、角色列、左側導覽與工具箱整理

分支 feature/task-332(commit:41175cb 頂列/角色列、8ec867a 做裝合併與工具箱、427d283 導覽,另有 smoke 選擇器與測試 commit)。

## 改了什麼
- **頂列**(App.tsx):輸入框 + 金色「分析」(空白時停用,title 與旁邊小字顯示「先貼上分享碼」)+「來源▾」+「工具箱」+ 語言 + 引擎。
  來源▾(新元件 `PopMenu.tsx`)每項附一行說明。桌面版:匯入 .build / PoB 存檔 / poe2db 角色 / 流派庫;網頁版只列「匯入 .build」(用檔案選擇器),不列桌面專屬項目。
- **角色列**:常駐「複製分享碼」「⋯ 更多」(poe.ninja 同類配裝、置頂攻略〔僅桌面版〕、匯出 .build)。`SetsBar` 移到角色列正下方獨立一列,元件本身未改(多組才顯示)。
- **左側導覽**:常駐 9 項 = 總覽、技能、裝備、天賦樹、戰鬥設定 / 體檢與加強、換裝備(小字「原:市集」)、做裝 / 換流派。「更多▾」收 物品檢查、練功路線、比較、裝備工坊。
  「換流派」永遠顯示;沒有目標(無 goal 也無 plan)時灰色 + 🔒,點擊顯示「換流派——先在流派庫選一個「設為目標」才能使用」;有目標後進入頁面,頁內 3 子分頁(目標與路線/目標裝備/還缺什麼,條件不足的子分頁灰色並附原因)。目前頁面左側 3px 金色條沿用 `.side-nav button.active`。
  未載入配裝時也顯示精簡導覽,只有「做裝」可點。
- **做裝合併**(`CraftPage.tsx`):兩個子分頁「依這個配裝做裝」(原 CraftPanel,原封不動)與「做裝求解」(原 CraftTab,原封不動)。無配裝時只有「做裝求解」。工具箱移除「做裝求解」,剩 4 項(知識庫、正則・碑牌・聖物、物價與搬磚、過濾器工坊),hint 縮至 20 字內。
- `desktop/src/smoke.ts`:選擇器改成新結構(.more-menu / .source-menu / .xxx-item / .switch-tab),navPages 斷言改為 `總覽,技能,裝備`。

## 做裝兩處子功能清單對照(合併前列出、逐項確認都還在)
| 原「做裝指南」(Craft.tsx) | 合併後 |
|---|---|
| 要做的裝備(欄位選擇、目標詞綴)、建議做法、精煉/精華步驟、精算(CraftSolver) | 「依這個配裝做裝」子分頁,同一個 `CraftPanel` |

| 原工具箱「做裝求解」(CraftTab.tsx) | 合併後 |
|---|---|
| 做裝規劃、手上這件、單步機率、物等甜蜜點、預兆、利潤掃描、即時物價開關、幣別選擇 | 「做裝求解」子分頁,同一個 `CraftTab`(外加 CurrencyProvider/Picker,與原工具箱相同) |

## 舊功能 2 次點擊內到達
頂列舊 6 項:分析(1)、匯入 .build(來源▾→匯入,2)、PoB 存檔(來源▾→PoB,2)、流派庫(來源▾→流派庫,2)、工具箱(1)、poe2db 角色(來源▾→poe2db,2)。
角色列舊 5 項:配裝版本(下拉直接在細列,2:開下拉+選)、複製分享碼(1)、poe.ninja(⋯更多→,2)、置頂攻略(⋯更多→,2)、匯出 .build(⋯更多→,2)。

## 怎麼驗證(實際跑過)
- `npm run typecheck`(core/web/desktop):通過,結束碼 0。
- `npm test -w web`:27 項全過(含新增 `web/test/nav-structure.test.ts` 6 項:常駐 9 項、更多 4 頁、做裝只出現一次、換裝備舊名、工具箱 4 項、分析空白停用、SetsBar 不在角色列內)。
- 專案沒有 lint 指令(package.json 無 lint script)。

## 未完成 / 風險(照實說明)
- **沒有附 3 張截圖**:本次沒有啟動桌面程式/瀏覽器截圖,驗收的「首頁、載入後總覽、沒目標的導覽」截圖與 smoke 實機執行**都沒跑**,請 QA 實機確認。
- smoke.ts 的選擇器改動未實際執行。另外 smoke 原本不設目標就點「目標與路線」,現在沒目標會被鎖住(依規格),該段會落在 `.side-nav-hint`,後續 goal 頁斷言需要先經流派庫「設為目標」才會跑到,需後續調整。
- 沒有目標時,「目標與路線」頁(含頁內候選流派)只能先從 來源▾→流派庫「設為目標」進入,這是規格的鎖定行為。
- 視窗尺寸(main.ts)未改;⚙ 設定面板依任務說明不做。

---
## 退件修正(#1086)補充
- smoke.ts:舊選擇器改新導覽(「更多▾」展開後才點 比較/物品檢查/裝備工坊/練功路線;「還缺什麼」走換流派子分頁 .missing-sub;選單項目改等待出現)。
- 目標與路線段落:先走正式路徑「來源▾→流派庫→某配裝→設為目標」建立目標,再進 .goal;新增斷言:載入配裝後、無目標時 switchLocked===true 且點擊只顯示說明不換頁(switchHint/switchStayed);設目標後 switchUnlockedAfterGoal 與 switchTabActive 皆 true。
- App.tsx:「換流派」未載入配裝也改用 aria-disabled(不再 disabled),點擊顯示說明(未載入/無目標/無可用子分頁各有文字)。
- 實機 smoke(Windows,`npm run smoke -- shots/332/smoke.png`)退出碼 0;pobGold=1、previewGold=1(金色實心鈕 ≤1);switchLocked/switchHint/switchStayed/switchUnlockedAfterGoal/switchTabActive 皆 true。
- typecheck(`npm run typecheck`)退出碼 0;`npm test -w web` 27/27 通過。
- 截圖:shots/332/smoke-home.png(首頁)、smoke-overview.png(載入後總覽)、smoke-nav-no-goal.png(無目標導覽,由 smoke 暫停時截取)。
- 已知/未改:未載入時進「做裝」後載入配裝,CraftPage 因換版面會重新掛載(做裝求解輸入會重置),屬可接受的小限制。
- 網頁版(非 window.poe2auto)來源▾只列「匯入 .build」由程式邏輯保證(App.tsx sourceItems);本次未另截網頁版圖。
