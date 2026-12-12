# Poe2Auto → PoE2 1.0.0 遷移計畫(Phase 1 盤點)

盤點日期:2026-12-12。分支 `feature/task-291`(未 push)。
資料依據只有兩個,都可重跑:

- **PoB-PoE2 原始碼**:`v0.25.0`(9a094f8,最新 tag)與 `dev`(65d40e4,開服後含 #2725「1.0 Export」,尚未發 tag)。
  比對指令:`node scripts/pob-1.0-audit.mjs --offline --refs 97b8e1d340ec2a498ac15818885033a1c6370236,v0.25.0,github/dev`,輸出見 `task-291-audit-dev.md`。
- **官方 1.0.0 patch notes**:poe2db.tw/us/Version_1.0.0 與 /tw/Version_1.0.0(快取在 `.cache/pob-1.0-audit/web/`,各只抓一次)。

> 原則(沿用專案既有決定):傷害/防禦計算一律交給 PoB,不自己重寫公式。1.0 的計算改動(流血、中毒、暴擊、圖騰)靠升級 PoB 取得;本專案只改「自己寫死的東西」和 worker.lua 裡自建的模型。

---

## 0. 規格數字核對(先確認哪些是真的)

| 規格寫的 | 官方 patch notes 原文(摘) | PoB dev 實際資料 | 結論 |
|---|---|---|---|
| 護符欄 3→6 | 「up to a maximum of 6 Charm Slots (previously 3)」 | `ItemsTab.lua:32` 仍只有 Charm 1–3;腰帶基底仍是「Has (1-3) Charm Slot」 | 官方屬實,**PoB 尚未支援**,本專案先做 UI/驗證,計算要等 PoB |
| 珠寶插槽 63 個 | 「There are now 63 Jewel Sockets」 | 1_0 樹 `isJewelSocket` 節點 66 個(含升華/特殊插槽,未細分) | 官方屬實;66 vs 63 的差異待細查 |
| 流血基礎幅度 30% | 「30% of the Pre-mitigation Physical damage … (previously 15%)」 | `Misc.lua` BleedingHitDamagePercentPerMinute 900→1800 | 屬實,PoB dev 已改 |
| 中毒基礎 4 秒 | 「Poison now has a base duration of 4 seconds (previously 2)」 | `Misc.lua` BasePoisonDuration 2→4 | 屬實,PoB dev 已改 |
| 移除幕間章、新增第 5/6 章 | 「The Interludes have been removed」 | `WorldAreas.lua` 已有 act 5(25 區)、act 6(9 區) | 屬實 |
| 巔峰頭目輿圖點 6→3 | 「award 3 Atlas Passive Points … (previously 6)」 | PoB 沒有輿圖樹 | 屬實,但本專案**沒有輿圖天賦功能** |
| 輿圖樹約 70 點 | patch notes 未找到「70」這個數字 | — | **無法核實**,不列入 |
| 技能更名 | 頁面「Has been renamed to」共 32 筆(含 Galvanic Shards → Shockburst Shards) | dev 已有新名稱 | 屬實,做映射表 |
| 40+ 新傳奇、70+ 重製 | 頁面「New Unique item:」74 筆、「Reworked Unique item:」49 筆 | **dev 的 Uniques/*.lua 仍是 435 筆舊資料** | 官方數字和規格不同;PoB 傳奇資料**尚未更新** |
| 120+ 新基底 | 「Added over 120 new base item types」 | dev 基底 1832→1910(+78,含 24/24 種 Dagger) | 部分到位 |

---

## 1. 寫死舊版值的檔案清單

### P0 — 會壞掉或直接錯的(資料結構、新職業、天賦樹、技能庫、護符欄)

| # | 位置 | 問題 | 做法 |
|---|---|---|---|
| P0-1 | `engine/PathOfBuilding-PoE2`(子模組) | v0.25.0 只有 1.0 天賦樹,基底/寶石/詞綴仍舊 | 指向 dev 65d40e4(或下一個 tag),重跑 audit 腳本確認 |
| P0-2 | `core/src/brain/knowledge/tree.ts:3-4,110-132` | 只讀 `TreeData/<ver>/tree.json`;**1_0 只有 tree.lua**,所以「最新版本」會停在 0_5 | 支援讀 tree.lua(用 luajit 轉 JSON 一次並快取),或在 update 腳本產生 1_0 tree.json |
| P0-3 | `engine/worker.lua:92-93,6058,6110` | 護符寫死 3 格(槽位表、建議上限 `#charms > 3`、遍歷清單) | 改讀 PoB `baseSlots`,上限改用常數 6 並標示「PoB 尚未計算第 4–6 格」 |
| P0-4 | `web/src/components/GearPanels.tsx:245-248`、`web/src/names.ts:145`、`core/src/brain/econ/categories.ts:174` | 紙娃娃與名稱表只有 Charm 1–3 | 加 Charm 4–6 版位與中文名;也要加 dev 新出現的「Prospero's Coin 1/2」槽 |
| P0-5 | `core/src/libraryRunner.ts:235-255` | 武器→職業/升華對照沒有 Duelist、Shadow(劍、匕首、陷阱無處可放) | 依 1_0 樹的 classes/ascendancies 產生,不手寫 |
| P0-6 | `engine/worker.lua:4458` `JW_SPLIT_CLASSES` | 含 Templar、Shadow 等 PoE1 職業名,用於 Split Personality | 改從樹資料讀職業起點 |
| P0-7 | `core/src/brain/knowledge/data.ts`、`core/src/brain/econ/zhData.ts`、`web/src/components/Portrait.tsx:8` | 職業/升華靜態表(移植自 poe2brain),缺 Knight、Master at Arms、Assassin、Infiltrator | 補表;中文名取自 1.0 遊戲資料(見 P0-9) |
| P0-8 | `shared/archetypes.json`、`shared/library/library.json`、`shared/day0/*` | 模板與流派庫都在 0_5 樹 + 舊寶石上算出來;含更名技能(Galvanic Shards 等) | 先套更名映射表,再全量重算流派庫(COMPOSER_VERSION +1) |
| P0-9 | `shared/zh-passives.json`、`shared/skill-icons.json`、`shared/gem-text.json`、`shared/zh-names.json`、`shared/art-map.json`(scripts/update-*.mjs) | 由 0.5.5.10 遊戲資料 / EE2 / RePoE2 產生 | 用 1.0 patch 版號重跑 `npm run update:passives`、`update:skill-icons` 等;來源還沒出 1.0 版就標示待補 |
| P0-10 | 新增 | 更名/移除映射表(Phase 2-2) | 由 patch notes「Has been renamed to」32 筆 + PoB 新舊資料差集自動產生 `shared/migration-1.0.json`,不手寫 |

### P1 — 計算與機制

| # | 位置 | 問題 | 做法 |
|---|---|---|---|
| P1-1 | `engine/worker.lua` 自建模型(Cast on Critical 能量、Inexorable Critical、Abyssal Apparition、Boss 設定等) | 1.0 暴擊重做(PoB #2659 Critical Weakness、#2692 Inevitable Crits),自建模型可能和 PoB 重複或衝突 | 逐一比對 PoB dev 是否已原生支援,已支援的移除自建版本 |
| P1-2 | 流血/中毒/圖騰/十字弓 | 數值在 PoB `Misc.lua` 與計算模組 | **不自寫公式**;升級子模組後用 `core/fixtures/accuracy` 補 1.0 案例驗證 |
| P1-3 | `engine/worker.lua:5623-5624,7377` | 異常與護符建議文字(止血/解毒護符)需確認 1.0 是否仍存在同名護符 | 以 dev 基底名單驗證 |
| P1-4 | 傳奇物品(「傳奇裝備」頁、unique_ideas) | PoB dev 傳奇仍是舊資料;Legacy 符文已是 1.0 數值 | 等 PoB 更新傳奇;期間 UI 標示「傳奇資料尚未更新至 1.0」 |
| P1-5 | `core/src/brain/db.ts:31`(`poe2_0.5.5.sqlite`)、`brain/craft/omens.ts:13`(`POE2_PATCH='0.5.5'`)、`brain/filter/grammar.ts`(`item_classes_0.5.5.json`)、`craft/prices.ts` | 製作/過濾器/經濟模組整套綁 0.5.5 資料庫(來自 poe2brain) | 需要 1.0 版資料庫來源;破裂詞綴(Fracturing Orb 規則改為「至少 4 個可破裂詞綴」)併入製作模型 |

### P2 — 內容與 UI

| # | 項目 | 現況 | 做法 |
|---|---|---|---|
| P2-1 | 第 5–6 章戰役清單、抗性懲罰 | 專案**沒有章節清單功能**(Leveling 頁是天賦加點順序) | 新功能;區域名稱取自 PoB `WorldAreas.lua`,抗性懲罰數值需官方來源 |
| P2-2 | 征服者聯盟陣營/據點追蹤 | 無此功能,也沒有公開資料源 | 新功能,資料來源待定 |
| P2-3 | 輿圖天賦樹 | 專案沒有輿圖樹;PoB 也沒有 | 不在範圍,除非另找資料源 |
| P2-4 | 舊 build 相容提示 | PoB 讀 0_x 樹的 build 仍可運作 | 讀到 0_x 樹時顯示「天賦樹版本過期」,列出 1_0 已不存在的節點與已更名寶石(用 P0-10 映射表),不丟例外 |
| P2-5 | 繁中術語 | 新職業/升華/技能的中文名 | 全部取自 1.0 遊戲資料或 poe2db /tw 頁,不自行翻譯 |

---

## 2. 外部依賴與風險

1. **PoB 還沒發含完整 1.0 資料的 tag**。dev 有大部分,但傳奇仍舊、護符只有 3 格。
2. **桌面版自動更新**(`desktop/src/updater.ts`)會自動安裝版本號較新的 PoB release。使用者端可能已拿到 v0.25.0,也就是只有 1.0 天賦樹、資料仍舊的半套。
3. 中文名來源(EE2、RePoE2、遊戲 patch CDN)需要等它們出 1.0 版。
4. poe2brain 的 SQLite 資料庫需要上游出 1.0 版,或改由遊戲資料自建。

## 3. 建議執行順序

1. P0-1 子模組指向 dev → 重跑 `scripts/pob-1.0-audit.mjs`。
2. P0-2 樹讀取支援 tree.lua(其他功能都依賴它)。
3. P0-10 映射表 + P2-4 舊 build 提示(先防崩潰)。
4. P0-3~P0-7 護符欄與職業表。
5. P0-9 中文資料重生、P0-8 流派庫重算(耗時數小時)。
6. P1 → P2。每步跑 `npm test` 並附輸出。

## 4. 進度(2026-12-12,Phase 2 第一批)

| 項目 | 狀態 | commit |
|---|---|---|
| P0-1 子模組指向 PoB dev 65d40e4 | 完成 | f889ff4 |
| P0-2 天賦樹讀 1_0 `tree.lua`(Lua 表解析器,0_5 tree.lua 與 tree.json 逐節點一致) | 完成 | db01b97 |
| P0-2b 1.0 升華「多選一」天賦是行內選項(`isMultipleChoiceVariant` + `options`),PoB 以 `<VariantOverride>` 存;知識庫與升華探測已支援,實際丟給 PoB 驗證三個選項都正確套用 | 完成 | 32af082 |
| P0-5 自動流派:單手/雙手劍 → 決鬥者、匕首 → 暗影刺客 | 完成 | 16e77be |
| P0-7 升華清單 27 個(含 Master at Arms、Knight、Assassin、Infiltrator);立繪等 `update:tree-art` | 部分 | 16e77be、32af082 |
| P0-8a 流派模板套用 1.0 改名 11 處(`node scripts/migrate-archetypes.ts`) | 完成 | 81dde6b |
| P0-8b 流派庫全量重算 | 未做(要跑數小時) | |
| P0-10 映射表:寶石改名 59(含 Lightning/Cold/Fire Penetration 併入 Elemental Penetration,依 PoB Gems.lua 的 gameId)、天賦 1.0 樹不存在 111、基底消失 51 | 完成 | 81dde6b |
| P1-1 Cast on Critical:PoB 1.0 已內建能量觸發計算(單次暴擊能量上限 = Monster Power),自建模型在偵測到 PoB 原生版本時自動關閉 | 完成 | 497a101 |
| P2-4 舊 build:0_x 天賦樹提示、1.0 已改名/移除寶石標 `renamedTo`/`removedIn` 並給中英提示,不丟例外 | 完成 | db01b97、81dde6b |
| 其他修正:1.0 起 `data.itemBases` 以 id 為鍵(底材查詢改 `data.getItemBase`);Full DPS 遇到 PoB 算不出的技能(NaN,例:Living Bolt)改由有限值重算並提示;天賦樹指紋固定用最新版樹 | 完成 | 559800a、6f76f34 |
| P0-3/P0-4 護符 6 格 | **擋住**:PoB dev 仍只有 Charm 1–3 槽,4–6 格放了也不會被計算 | |
| P0-9 中文名/圖示資料 | 未做(來源需 1.0 版) | |

測試:core 174/174、web 3/3、desktop 9/9 通過,`npm run typecheck` 通過。改了期望值的測試都附註原因(1.0 遊戲內容不同,例如 Infernalist 不再有 Infernal Flame、Acolyte of Chayula 不再失去精魂、範例 build 的 DPS)。`core/fixtures/accuracy/expected.json` 依測試檔註明的流程(`UPDATE_ACCURACY=1`)以 1.0 PoB 重錄。
