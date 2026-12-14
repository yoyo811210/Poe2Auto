# #334 Phase 2b 完成報告

分支 feature/task-334(不 push)。截圖都在 shots/334/,由實機 Electron smoke 產生。

## 驗證指令與結束碼
| 指令 | 結果 |
|---|---|
| `npm run typecheck`(core/web/desktop) | 結束碼 0 |
| `npm test -w web` | 40 通過 / 0 失敗 |
| `npm run build -w web` | 成功 |
| `npm run smoke -w desktop -- C:/StudioWork/work/poe2auto/task-334/shots/334/smoke.png` | **SMOKE OK**,結束碼 0(smoke.json:`layout.combos=9, bad=[]`;`p2` 全部斷言通過);log:smoke-run.log |
| lint | 專案沒有 lint 腳本,未執行 |

本次補強:主題切換 Toast 由「已切換為…」改為「已儲存 ✔」(web/src/components/ToolSettings.tsx),smoke 斷言同步(contrastToast="已儲存 ✔"、darkRestored.toast="已儲存 ✔");smoke 為 9 組尺寸每組都存一張總覽截圖。

## P2-0~P2-3 逐條勾選(截圖檔名在 shots/334/)
| 條目 | 結果 | 截圖 / 證據 |
|---|---|---|
| P2-0 頂列最右 ⚙、右側 360px 面板(外觀/說明/關於) | ✔ drawerWidth=360、在頂列下、drawerSections="外觀,說明,關於" | smoke-contrast-settings.png |
| P2-0 Esc/✕/點外面可關 | ✔ closedByEsc/Outside/X 皆 true | smoke.json p2 |
| P2-0 改動後 Toast「已儲存 ✔」2 秒消失 | ✔ toastOnToggle、contrastToast 皆「已儲存 ✔」;toastGone=true | smoke-contrast-settings.png(Toast 可見) |
| P2-0 標題旁小字提示戰鬥條件到「戰鬥設定」 | ✔ drawerHint="戰鬥條件請到左側「戰鬥設定」" | smoke-contrast-settings.png |
| P2-1 首次導覽 3 步(來源▾/左側導覽/⋯更多)、可略過、只出現一次 | ✔ tourSteps=3、略過後關閉、tourSeen=1、重載不再出現 | smoke-tour-1.png、smoke-tour-2.png、smoke-tour-3.png |
| P2-1 設定→說明可重播 | ✔ smoke 內重播通過 | smoke.json p2 |
| P2-2 最近 3 個(不含總覽、最新在前)、重啟保留、可關、無紀錄整區不顯示 | ✔ 無紀錄 recentAreaBefore=false;4 頁後=體檢與加強,天賦樹,裝備;關→消失、開→3 筆 | smoke-recent.png |
| P2-3 暗色(預設)/高對比兩張卡,1 秒內全站含彈窗、維持、不做淺色 | ✔ contrastMs=0(<1000)、body #000、彈窗 #0a0a0a→高對比、重載維持、可還原暗色 | smoke-contrast-overview.png、smoke-contrast-settings.png、smoke-contrast-checkup.png、smoke-contrast-modal.png |

## 高對比 5 頁 + 彈窗量測(smoke 取全頁文字節點之最低比值,皆 ≥ 4.5:1)
| 頁面 | 量測元素數 | 最低比值 | 最低者 |
|---|---|---|---|
| 總覽 | 272 | 5.05 | 卡片數值(混沌傷害色已改 #ff6ec7;修前 4.05) |
| 技能 | 59 | 8.49 | icon fallback |
| 裝備 | 72(4 個漸層略過) | 11.90 | active 標籤 |
| 體檢與加強 | 128 | 5.98 | 嚴重度「高」 |
| 戰鬥設定 | 89 | 6.76 | ghost small 停用(不透明度 .65;修前 4.37) |
| 彈窗(物品檢查) | 142 | 6.76 | 同上 |
前景/背景:高對比背景 #000(彈窗 #0a0a0a),各最低者前景色為其元素 computed color,完整清單見 smoke.json `p2.contrast`。

## 9 組尺寸/縮放(smoke-layout.json 逐頁 12 頁:總覽/技能/裝備/天賦樹/戰鬥設定/體檢/換裝備/做裝/物品檢查/練功路線/比較/裝備工坊;全部 bad=[])
| # | 視窗 | 縮放 | 結果 | 截圖 |
|---|---|---|---|---|
| 1 | 900×600 | 100% | 通過(無橫捲、無截字、側欄縮圖示) | smoke-size-900-100-overview.png |
| 2 | 900×600 | 125% | 通過 | smoke-size-900-125-overview.png |
| 3 | 900×600 | 150% | 通過(修前換裝備/裝備工坊有橫捲,已修) | smoke-size-900-150-overview.png、-checkup.png、-drawer.png(⚙ 面板) |
| 4 | 1280×800 | 100% | 通過 | smoke-size-1280-100-overview.png |
| 5 | 1280×800 | 125% | 通過 | smoke-size-1280-125-overview.png |
| 6 | 1280×800 | 150% | 通過 | smoke-size-1280-150-overview.png |
| 7 | 1920×1080 | 100% | 通過 | smoke-size-1920-100-overview.png |
| 8 | 1920×1080 | 125% | 通過 | smoke-size-1920-125-overview.png |
| 9 | 1920×1080 | 150% | 通過 | smoke-size-1920-150-overview.png |
⚙ 面板在 9 組皆無橫向捲軸。過長名稱以 … 並帶 `title` Tooltip(smoke 的 ellipsisNoTitle 皆空)。Tooltip 是原生 title,靜態截圖看不到浮出框,以 DOM 檢查為證。

## 未完成 / 誠實說明
- **網頁版獨立截圖未補**:這個環境不允許啟動 vite preview / 無頭瀏覽器(被擋下需核准),所以沒有網頁版截圖。網頁版與桌面版共用同一份 web/src(`npm run build -w web` 成功),請 QA 以 `npm run dev -w web` 或預覽抽查首頁。
- 側欄縮圖示 + Tooltip 的專屬截圖以 smoke-size-900-*-overview.png 代替。

## Release 版需同步重建(不打包發布)
1. `npm run build -w web`(web/dist,網頁版重新部署此目錄)
2. `npm run build:main -w desktop`(desktop/dist/main.cjs、preload.cjs;smoke 流程會自動做)
3. 重新 pack 桌面安裝檔並同步 release 目錄(不在本單)。
