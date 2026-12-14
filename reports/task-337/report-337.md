# #337 追獵者指南流派過時名稱與警告亂碼 — 報告(部分完成)

## 已完成(分支 bugfix/task-337,4 個 commit)
| 警告 | 根因 | 修正 |
|---|---|---|
| `unknown support: Unleash` | `engine/worker.lua` 的 `gemByName` 依 gameId 取最小者,同名「主動技能 Unleash」搶先,不是輔助 | `gemByName(name, wantSupport)`,固定輔助查找只取輔助寶石 |
| `unique skipped (slot Sceptre): Guiding Palm of the Eye` | 遊戲資料有此傳奇(Shrine Sceptre),但流派的 `slot: "Sceptre"` 在 `UNIQUE_SLOT` 無對應 | `shared/archetypes.json` 該項 slot 改 `Offhand`(= Weapon 2) |
| `passive not found: Path Seeker` | Path Seeker 為多選節點(Sorceress/Warrior 起點 +4 點),spec 內以原名或選項名(`Path of the Sorceress`,已實測)皆查不到,本來就從未被配置 | 從 `poisonburst-arrow-pathfinder` 的 notables 移除(設計決策:不改變計算結果,待另案處理多選節點) |

- `COMPOSER_VERSION` 14 → 15(`core/src/libraryRunner.ts`)。
- 新測試 `core/test/library.test.ts`「Pathfinder guide archetypes assemble…」:兩個指南流派實機組裝,斷言無 `not found/unknown/skipped` 警告且無 U+FFFD。修正前會失敗(實測抓到 `passive not found`),修正後通過(78 秒)。
- `npm run typecheck -w core` 通過。

## 警告亂碼的結論
實際檢查 `shared/library/library.json`:941 筆全部警告 U+FFFD 數為 0;`auto:Ice Shot@Pathfinder` 的警告為 `血統輔助：Garukhan's Resolve 取代 Chaos Attunement（DPS +6%）`(UTF-8 正確)。#335 看到的 `��λ��U�G` 是 Windows cp950 終端機顯示 UTF-8 造成,資料與 `worker.ts`(readline 預設 UTF-8)管線沒有編碼問題,故未改程式碼,只以測試防呆。

## 接續進度(第二輪)
1. 已重算兩流派並寫回 library.json(commit「重算追獵者兩指南流派」)。poisonburst:警告 `passive not found: Path Seeker` → 無;CombinedDPS 15931 → 17463。coc-cold-spark:警告 `unique skipped (slot Sceptre)`、`unknown support: Unleash` → 無;FullDPS 117134 → 141253(CombinedDPS 5570 → 6950)。詳見 warn-337.md。
2. `npm test`:core 181 / web 40 / desktop 9,全部通過、0 失敗;`npm run typecheck` 三個工作區通過。
3. `npm run build -w web`、`npm run build:main -w desktop` 成功(web/dist、desktop/dist)。此 worktree 無 `release` 目錄(desktop/release-2 為空且未追蹤),未執行 electron-builder 打包;產物為 web/dist 與 desktop/dist。
4. 截圖:`shot-337-library-detail.png`(Electron smoke 實機,流派庫 → 追獵者自動流派 Vivid Stampede@Pathfinder 詳情,畫面文字正常)。誠實說明:該條目沒有會顯示在畫面上的警告列(畫面只顯示「血統輔助:…」等少數前綴),所以畫面截圖無法直接呈現警告中文;警告為可讀中文的證據是 `warn-337.md`(python 以 UTF-8 讀 library.json,例:`auto:Electrocuting Arrow@Pathfinder` → `血統輔助:Garukhan's Resolve 取代 Chaos Attunement(DPS +6%)`,全庫 U+FFFD 為 0)。smoke 時為選追獵者列暫改 smoke.ts,已還原未 commit。
5. 重算前後對照與警告 JSON 片段:見 `warn-337.md`。

## (以下為第一輪遺留清單,已處理如上)
1. 尚未重算並寫回 `shared/library/library.json`(COMPOSER_VERSION 已 +1,執行 `npm run library -w core` 或 `node scripts/library.ts --only poisonburst-arrow-pathfinder,coc-cold-spark-pathfinder --force`,單筆約 1 分鐘以上),因此「重算前後 DPS 對照」未提供。重算前:poisonburst CombinedDPS≈1.59 萬、coc-cold-spark FullDPS≈11.7 萬(出自 #335)。
2. 完整 `npm test` 未跑,只跑了新測試與 core 型別檢查。
3. 未執行 `npm run build -w web`、desktop `build:main` 與 release 目錄同步。
4. 未做流派庫畫面截圖。
