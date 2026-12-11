# Poe2Auto 資料盤點與 1.0 來源(任務 #291,只讀盤點)

盤點時間:2026-12-12。範圍:本分支 `feature/task-291`。未改程式/資料、未打 GGG API。

## 總覽結論

- 遊戲資料幾乎全部來自 **PoB-PoE2 引擎子模組**(`engine/PathOfBuilding-PoE2`,上游 v0.23.1,2026/07/28)。PoB 自己把資料標成 **0.x**:`src/GameVersions.lua` 的 `liveTargetVersion = "0_1"`,`treeVersionList = 0_1…0_5`(最新 `0_5`)。**目前子模組內沒有任何 1.0 標記**。
- 因此「更新成 1.0」的主路徑是:**升級 PoB 子模組到含 1.0 資料的上游版本**,再重跑專案自己的指紋/流派庫/中文名腳本。專案不自己維護天賦樹/裝備/寶石原始資料。
- **計算資料的 1.0 來源(已確認存在)**:PoB-PoE2 官方 Releases <https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases> 最新 **v0.25.0(2026-12-11,Latest)**,release notes 有「1.0 Updates」段落(Add 1.0 passive tree #2699、第三武器組支援、新增多項 1.0 詞綴與條件)。v0.24.0(12/08)是 BuildPlanner 匯出與交易改進。本機子模組為 v0.23.1(07/28)。**動作 = 把子模組升級到 v0.25.0 以上**(本任務只讀,不升級)。
- **證據出處**:以上外部查證由 windows_lead 於 2026-12-12 用 WebFetch 唯讀代查;本工程師環境無法連網,未自行重現(見 C 節)。
- **名稱/文字/圖示的 1.0 來源**:poe2db.tw/tw(首頁標示「Release (台服) 1.0」,有「版本 1.0.0」頁面;CEO 在 #290 指定以此站為最新資料依據)+ 原本 `pathofexile-dat` 腳本把 patch 版號改成 1.0 的版號。
- 各類狀態一覽:天賦樹、詞綴 = **已確認 v0.25.0 有 1.0 更新**;基底、獨特、技能寶石、輔助寶石、符文 = **來源已確認為 PoB v0.25.0,但 release notes 沒寫明是否已完整改成 1.0,須升級後比對,不可視為已完成**;流派庫 = 專案自己的腳本,升級後重跑。
- `data/` 資料夾在本分支沒有任何檔案(Glob `data/*` 無結果,見下方證據)。

## 資料對照表

| 資料類別 | 檔案 | 筆數(實測) | 目前版本標記 | 讀取它的程式 | 1.0 來源 | 建議做法 | 風險 |
|---|---|---|---|---|---|---|---|
| 天賦樹(含升華、天賦點) | `engine/PathOfBuilding-PoE2/src/TreeData/0_1…0_5/tree.json`、`tree.lua`(+圖檔 `.dds.zst`);最新 `0_5`:節點 4914、職業 8、升華節點 431(0_1:3149/6/228;0_4:4701/8/392) | 見左 | `0_5`(PoB `latestTreeVersion`) | `engine/worker.lua`(`latestTreeVersion`、`ImportFromNodeList`)、`core/src/brain/knowledge/tree.ts`、`day0/probe.ts` | ①PoB-PoE2 上游新版(GitHub `PathOfBuildingCommunity/PathOfBuilding-PoE2`,MIT 授權)——出 1.0 後會新增 `TreeData/1_0`。②GGG 官方公開的 passive tree 匯出(`grindinggear/skilltree-export`,PoE2 版是否提供待確認)。③poe2db.tw(僅供對照,條款需自行確認) | 等上游釋出含 1.0 樹的版本後 `git submodule update`;新增樹版本後檢查 worker 是否固定用 `latestTreeVersion` | **高**:節點 ID 若改版,舊分享碼/流派庫節點清單失效;`web/public/tree-art/manifest.json`(樹圖)與 `zh-passives.json` 也要重產 |
| 基底裝備 | `engine/…/src/Data/Bases/*.lua`(28 檔) | **1834** | 無獨立版本,隨 PoB(0.x) | worker.lua `data.itemBases`;`core/src/brain/craft/*`、`econ/*` | 同上(PoB 上游)。補充:poe2db.tw、GGG 公開資料站 | 隨子模組升級;`shared/zh-names.json`(bases)重產 | 中:新基底缺中文名;`craft/catalog.ts` 的寫死表需比對 |
| 傳奇/獨特裝備 | `engine/…/src/Data/Uniques/*.lua`(含 soulcore、tincture 等) | **435**(依區塊計) | 隨 PoB 0.x | worker.lua `data.uniques`(約第 1713、1955 行)、`econ/zh.ts` | PoB 上游;poe2db.tw 對照 | 隨子模組升級;`shared/zh-game-names.json`(uniques)重產 | 中:1.0 常有獨特改名/刪除/重做,使用者裝備比對可能對不上 |
| 裝備詞綴 | `engine/…/src/Data/ModItem.lua`(**2550**)、`ModItemExclusive.lua`、`ModFlask.lua`、`ModCharm.lua`、`ModJewel.lua`、`ModCorrupted.lua`、`ModVeiled.lua`;解析快取 `ModCache.lua`(**10022** 筆文字對應);市集字串 `TradeSiteStats.lua`、`QueryMods.lua` | 見左 | 隨 PoB 0.x | worker.lua、`core/src/brain/econ/statMatcher.ts`、`craft/pool.ts` | PoB 上游(由遊戲 dat 檔匯出)。poe2db.tw 的 Modifiers 頁可抽查 | 隨子模組升級;`ModCache.lua` 需用 PoB 流程重生 | **高**:詞綴數值/階級改動直接影響傷害與做裝機率;`zh-stat-desc.json` 需重產 |
| 技能寶石 | `engine/…/src/Data/Skills/act_dex/act_int/act_str.lua`(64+154+143=**361**)、`other.lua`(171)、`minion.lua`(52)、`spectre.lua`(260);總表 `Gems.lua`(**967** 筆 Metadata);圖鑑文字 `shared/gem-text.json`;圖示 `shared/skill-icons.json` | 見左 | 隨 PoB 0.x;`gem-text.json`/`skill-icons.json` 內有 `patch` 欄位(值待核對) | worker.lua `data.gems`(第 933、2405 行等)、`core/src/brain/craft/*` | PoB 上游;poe2db.tw(技能頁);GGG 官方 patch notes(判斷增刪) | 子模組升級後跑 `scripts/update-gem-text.mjs`、`update-skill-icons.mjs`、`update-zh-names.mjs` | **高**:被移除/改名寶石會讓既有流派、`archetypes.json` 模板、PoB 分享碼解析失敗 |
| 輔助寶石 | `engine/…/src/Data/Skills/sup_dex/sup_int/sup_str.lua`(162+206+220=**588**);同樣收在 `Gems.lua` | 見左 | 隨 PoB 0.x | 同上 + 輔助建議邏輯(worker.lua 內提升建議) | 同技能寶石 | 同上 | **高**:輔助改版常見(傳奇化、合併、移除) |
| 符文/靈魂核心 | 符文詞綴 `engine/…/src/Data/ModRunes.lua`(**305** 筆);靈魂核心獨特 `Data/Uniques/soulcore.lua`;其餘增幅在 `Data/Bases` 的 rune 類與 `Data/Misc.lua`;專案側 `core/scripts/_runes.ts`(探查腳本) | 見左 | 隨 PoB 0.x(v0.23.0 才新增 Darkness Enthroned / Atziri's Splendour 增幅支援) | worker.lua、`core/src/brain/craft/*` | PoB 上游;poe2db.tw | 隨子模組升級;1.0 若新增符文/核心類型需確認 PoB 是否已支援 | 中高:新類型 PoB 可能還沒做計算 |
| 流派庫(build 清單) | `shared/archetypes.json`(流派模板,`templates`;含 `version`/`patch`/`researchedAt`)、`shared/archetypes-research.json`(研究稿)、`shared/library/library.json`(計算結果:`version`、`pobVersion`、`fingerprints`、`entries`)、`shared/day0/day0.json`(`treeVersion`、`pobVersion`、`probes`、`failed`)、`shared/day0/compare.json` | 筆數/版本值待用腳本核對(結構已確認,逐項筆數本輪未取得) | `library.json` 記錄 `pobVersion` 與資料指紋;`day0.json` 記錄 `treeVersion` | `core/src/library.ts`(指紋、受影響判斷)、`libraryRunner.ts`、`core/scripts/library.ts`、`core/scripts/day0.ts`、`core/src/brain/day0/*` | 專案自產(非外部來源):模板來自 `archetypes-research.json` 人工研究,再由 PoB 引擎計算 | 升級子模組後:`library.ts` 指紋比對會標出受影響流派,重跑 `core/scripts/library.ts` 與 `day0.ts`;模板內寶石/獨特名稱需人工比對 1.0 | **高**:模板寫死技能/獨特名,被移除或改名會算不出;傷害排行全部要重算 |
| (輔助)中文名與對照 | `shared/zh-names.json`、`zh-passives.json`、`zh-game-names.json`、`zh-stat-desc.json`、`zh-config-labels.json` | 未逐項計 | 各檔有 `source`/`patch` 欄位 | `core/src/brain/econ/zh.ts`、`zhData.ts` | 腳本:`scripts/update-zh-names.mjs`、`update-zh-game-names.mjs`、`update-passive-names.mjs`、`stat-descriptions.mjs`(沿用專案原本取得方式,來源 URL 本輪未讀,待下一步確認) | 子模組升級後依序重跑 | 中:台服名稱可能晚於國際服 1.0;缺名顯示英文 |

## 1.0 資料來源與限制

| 來源 | 取得方式 | 授權/限制 | 備註 |
|---|---|---|---|
| PathOfBuilding-PoE2 上游 | 更新子模組 `engine/PathOfBuilding-PoE2` 到含 1.0 的 tag | 專案本來就沿用;MIT(PoB-PoE2 授權,請以其 LICENSE.md 為準) | **首選**。本分支子模組停在 v0.23.1(2026/07/28);上游 v0.25.0(2026-12-11)已含 1.0 更新(windows_lead 2026-12-12 代查),需升級子模組 |
| 專案既有匯入腳本 | `scripts/update-*.mjs`、`core/scripts/library.ts`、`day0.ts` | 專案內部 | 沿用,不另寫新管道 |
| GGG 官方公開資料 | 官方 patch notes、passive tree 匯出(GitHub `grindinggear`) | 依 GGG 開發者條款;不得對官方市集 API 做壓力或自動化測試 | 僅作增刪對照;PoE2 完整物品資料無官方公開 dump(未確認) |
| poe2db.tw | 手動查頁面對照 | 站方條款未確認;不建議大量爬取 | 只做抽查/QA 對照 |

## 預期變動(推測,未驗證)

> 以下是依慣例的「大概率」判斷,**不是已查證的事實**,需在拿到 1.0 資料後用差異比對確認。

- 天賦樹:大概率改版(節點 ID/升華節點增刪)。`0_1→0_5` 已看到節點由 3149 增到 4914、升華由 228 增到 431,1.0 預期延續此趨勢。
- 技能/輔助寶石:大概率有新增、改名、被移除(特別是輔助與傳奇化)。
- 獨特裝備、詞綴:大概率有重做與數值調整。
- 符文/靈魂核心:可能新增類型,需確認 PoB 支援度。
- 流派庫:模板中的寶石/獨特名稱可能失效,需整批重算。

## 補充實測(流派庫與中文/圖鑑檔)

- 專案**原本的取得方式**:`scripts/update-gem-text.mjs`、`update-skill-icons.mjs`、`update-passive-names.mjs`、`update-zh-game-names.mjs` 從 **GGG 遊戲資料(patch CDN)經 `pathofexile-dat`** 匯出,現有資料版本 **0.5.5.10**(2026-12-03 產出)。1.0 資料可沿用同一腳本,把 patch 指到 1.0 的 CDN 版本即可(需讀腳本確認參數)。`zh-names.json` 的來源是 GitHub `Kvan7/Exiled-Exchange-2`(`cmn-Hant/items.ndjson`)。
- `shared/archetypes.json`:版本 1、patch 標記「0.5.5(The Forbidden Rites…),**PoE2 1.0 scheduled for 2026-12-11**」、研究日 2026-12-04、**60** 個流派模板(`archetypes-research.json` 為 50 個研究稿)。
- `shared/library/library.json`:**721** 筆流派計算結果,`pobVersion` = 0.23.1,更新 2026-12-06。
- `shared/day0/day0.json`:`treeVersion` 0_5、`pobVersion` 0.23.1、**23** 個 probe、失敗 0。
- `shared/gem-text.json` 1055 筆寶石文字;`skill-icons.json` 1113 筆;`zh-names.json`:基底 2267、獨特 460、寶石 860、詞綴 3174、天賦 874;`zh-passives.json`:ids 8760、names 3238;`zh-game-names.json`:基底 4468、獨特 1780、怪物 993、地區 395。
- 重點:專案文件已標明 1.0 預定 **2026-12-11**(盤點日為 12-12,理論上已上線),但**目前所有資料仍是 0.5.5.10 / PoB 0.23.1**。

## 退件修正(第 2 輪):本機匯入腳本實讀結果與證據

### A. 腳本實讀(`scripts/*.mjs`)——它們**只產出名稱/文字/圖示,不產出計算資料**

| 腳本 | 來源 URL / 方式 | patch 切換 | 產出檔 | 涵蓋 7 類中的哪些 | 授權/限制 |
|---|---|---|---|---|---|
| `update-passive-names.mjs` | 預設抓 `https://repoe-fork.github.io/poe2/` 取「PoE2 version x.y.z」;再用 `pathofexile-dat` 讀 GGG patch CDN(~120MB 索引) | 第 1 參數(例 `0.5.5.10`,1.0 版號需傳入) | `shared/zh-passives.json`(表 PassiveSkills)、`shared/zh-stat-desc.json` | 天賦:僅**中英文名稱/效果文字**,不含節點結構 | pathofexile-dat MIT;資料為 GGG 遊戲資料 |
| `update-gem-text.mjs` | pathofexile-dat 讀 patch CDN(表 BaseItemTypes/SkillGems/GemEffects/GrantedEffects/ActiveSkills/Characters/Ascendancy) | 第 1 參數,或沿用 `.cache/pob-dat/config.json` | `shared/gem-text.json` | 技能/輔助寶石:僅**描述與譯名**,無等級數值 | 同上 |
| `update-skill-icons.mjs` | 同上,另可抓 repoe-fork 版號 | 第 1 參數 | `shared/skill-icons.json` | 寶石圖示路徑 | 同上 |
| `update-zh-game-names.mjs` | pathofexile-dat 讀 patch CDN | 第 1 參數 | `shared/zh-game-names.json` | 基底/獨特/怪物/地區**譯名** | 同上 |
| `stat-descriptions.mjs` | 解析遊戲 `statdescriptions/*.csd`(UTF-16LE),被上列腳本呼叫 | 無(隨 patch) | 供 zh-stat-desc | 詞綴文字模板 | 同上 |
| `update-zh-names.mjs` | `core/src/zhNames.ts` 的 `buildZhNames(fetch)`;**第 5 輪實讀**:`zhNames.ts:5-8` 寫死 `EE2_DATA = https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/master/renderer/public/data/`,取 `cmn-Hant/items.ndjson`、`cmn-Hant/stats.ndjson`、`en/stats.ndjson`;`update-zh-names.mjs:6,11` 匯入並呼叫 `buildZhNames`;`shared/zh-names.json` 的 `source` 欄位同為該 items.ndjson URL | 無參數(抓最新) | `shared/zh-names.json` | 台服譯名 | 開源庫,依其授權 |
| `update-art-map.mjs` | `core/src/artMap.ts` 的 `buildArtMap(fetch)`,來源 RePoE2 | 無參數 | `shared/art-map.json` | 圖片對照 | RePoE2 開源 |

**關鍵結論(修正前次錯誤)**:專案**沒有任何**腳本能產生天賦樹節點結構、基底屬性、獨特裝備詞條、詞綴數值池、寶石等級數值、符文數值。這些「計算用資料」全部來自 `engine/PathOfBuilding-PoE2` 子模組的 `.lua`/`tree.json`(由 PoB 團隊從遊戲 dat 匯出,`src/Export/ggpk/README.md` 有其流程)。pathofexile-dat 腳本只能補**名稱與文字**。

→ 因此前次「7 類都不缺來源」的說法**不成立**:7 類中的計算資料(天賦樹、基底、獨特、詞綴、技能寶石、輔助寶石、符文)其 1.0 來源只有「PoB 上游釋出 1.0 版」一條,而它是否已存在**本輪無法查證**(見 C)。

### B. 本機實測筆數(可重現)

| 項目 | 指令/口徑(Grep 工具,正規表達式) | 結果 |
|---|---|---|
| 基底 | 於 `src/Data/Bases/` 計 `^itemBases\["` | **1834**(28 檔,逐檔數字見工具輸出:body 368、helmet 261、gloves 201、shield 201、boots 191…) |
| 詞綴 ModItem | `src/Data/ModItem.lua` 計 `^\s*\["` | **2550** |
| 符文/靈魂核心詞綴 | `src/Data/ModRunes.lua` 計 `^\t\["`(頂層鍵,如 `Hayoxi's Soul Core of Heatproofing`) | **305**(用 `^\s*\["` 會得 932,因含巢狀欄位,不採用) |
| 寶石總表 | `src/Data/Gems.lua` 計 `^\s*\["Metadata/Items/Gems/` | **967** |
| 樹版本 | Glob `src/TreeData/*/tree.json` | 0_1、0_2、0_3、0_4、0_5 共 5 個,**無 1_0** |
| 樹節點 4914(0_5)/3149(0_1)、獨特 435 | 見 E 節 `_count.py`(tree.json 以 JSON 載入計 `nodes`/`classes`/含 `ascendancyName` 者) | **第 5 輪已重驗**:0_5 節點 4914、0_1 節點 3149、獨特 435(`^\]\],` 計),不再「待複核」 |
| `data/` 資料夾 | Glob `data/*` | **No files found**(本分支 data/ 無任何檔案,與前次說法一致) |
| PoB 版本 | `CHANGELOG.md` 首條 `v0.23.1 (2026/07/28)`;`GameVersions.lua` `liveTargetVersion="0_1"`、`treeVersionList` 到 `0_5` | 無 1.0 標記 |

### C. 外部 1.0 來源可用性查證(第 4 輪已由 windows_lead 代查,以此為準)

**查證結果(windows_lead,2026-12-12,WebFetch 唯讀;非本工程師自行重現):**

| 來源 | 結果 | 對應資料類別 |
|---|---|---|
| <https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases> | 最新 **v0.25.0(12/11,Latest)**;notes 有「1.0 Updates」:Add 1.0 passive tree(#2699)、第三武器組、新增多項 1.0 詞綴與條件。v0.24.0(12/08)BuildPlanner 匯出與交易改進。本機子模組 v0.23.1(07/28) | 天賦樹、詞綴:**已確認有 1.0 更新**。基底/獨特/技能寶石/輔助寶石/符文:來源確認為 PoB v0.25.0,**notes 未寫明是否完整改成 1.0,升級後比對** |
| <https://poe2db.tw/tw/> | 首頁標示「Release (台服) 1.0」,有「版本 1.0.0」頁面;CEO #290 指定為最新資料依據 | 名稱/文字/圖示、升級後抽查對照 |

→ 因此計算資料**不是「缺來源」**,來源 = PoB-PoE2 v0.25.0 以上。下方為前幾輪本工程師環境被擋的紀錄(保留作歷史):

(歷史)本輪嘗試用 PowerShell 查詢 `api.github.com`(PoB-PoE2 Releases / TreeData 目錄)、`repoe-fork.github.io/poe2/`(現行版號)與 `poe2db.tw`,工具護欄回報:
`[studio guard] 已阻擋:不允許連線到 api.github.com;只能呼叫公司系統 API`。
也就是**此執行環境禁止對外連線**,以下來源「是否已有 1.0 資料」皆為**未驗證**:PoB-PoE2 GitHub Releases、GGG patch CDN(1.0 版號)、repoe-fork、poe2db.tw、GGG 官方 passive tree 匯出。這不是「來源不存在」,是「缺查證」;已用 `studio-api POST /api/tasks/291/blocked` 回報,需有網路的人/環境確認。

### D. 測試

本任務為只讀盤點,沒有改任何程式或資料,**未執行專案測試**(無變更可驗);依 definition-of-done 註明未執行與理由。

## 第 3 輪:CEO 開放連網後的查證嘗試(2026-12-12)

CEO 回覆「讓 windows 開發工程師可以連網」,本輪實際重試,結果**仍全部被擋**:

| 嘗試 | 結果 |
|---|---|
| Bash curl PoB-PoE2 GitHub releases.atom | `[studio guard] 已阻擋:不允許連線到 github.com;只能呼叫公司系統 API` |
| Bash curl repoe-fork.github.io/poe2/ | 同上,阻擋 repoe-fork.github.io |
| WebFetch(web-fetch 子代理)讀 PoB-PoE2 releases 與 src/TreeData | `you haven't granted it yet`(未授權) |
| WebSearch 查 PoB-PoE2 1.0 | `you haven't granted it yet`(未授權) |

結論:guard 與工具權限都沒放行,**1.0 外部來源可用性仍無法查證**。計算用資料(天賦樹、基底、獨特、詞綴、技能寶石、輔助寶石、符文/核心)的 1.0 來源標為「**缺來源(未驗證)**」;名稱/文字/圖示類(pathofexile-dat 腳本)補上 1.0 patch 版號後可沿用,但不能代表計算資料。
需要:放行 github.com、raw.githubusercontent.com、repoe-fork.github.io、poe2db.tw(唯讀)的 guard 白名單,或授權 WebFetch/WebSearch。

## 第 4 輪:7 類逐類 1.0 來源與狀態(以此節為最新結論,取代上方「缺來源(未驗證)」說法)

| # | 資料類別 | 本機檔案(見上表) | 1.0 來源 | 狀態 | 做法 |
|---|---|---|---|---|---|
| 1 | 天賦樹(含升華/天賦點) | `src/TreeData/0_1…0_5/tree.json`(最新 0_5,4914 節點) | PoB-PoE2 v0.25.0(Add 1.0 passive tree #2699) | **已確認 v0.25.0 有 1.0 更新** | 升級子模組後確認出現 1_0 樹且 worker 的 `latestTreeVersion` 取到;重產樹圖與 zh-passives |
| 2 | 基底裝備 | `src/Data/Bases/*.lua`(1834) | PoB-PoE2 v0.25.0 | 來源已確認,**notes 未寫明是否完整 1.0,升級後比對** | 升級後比對筆數與名稱;名稱以 poe2db.tw/tw 1.0.0 抽查 |
| 3 | 傳奇/獨特裝備 | `src/Data/Uniques/*.lua`(435) | 同上 | 同上 | 同上 |
| 4 | 裝備詞綴 | `src/Data/ModItem.lua`(2550)等 | PoB-PoE2 v0.25.0(notes:新增多項 1.0 詞綴與條件) | **已確認 v0.25.0 有 1.0 更新** | 升級後重生 `ModCache.lua`、重產 zh-stat-desc |
| 5 | 技能寶石 | `src/Data/Skills/*.lua`、`Gems.lua`(967) | 同上 | 來源已確認,**升級後比對** | 升級後重跑 gem-text/skill-icons/zh-names |
| 6 | 輔助寶石 | `sup_*.lua`(588) | 同上 | 同上 | 同上 |
| 7 | 符文/靈魂核心 | `ModRunes.lua`(305) | 同上 | 來源已確認,**升級後比對**(新類型 PoB 是否支援需確認) | 同上 |
| 8 | 流派庫 | `shared/archetypes.json`(60)、`library/library.json`(721) | 專案自己的腳本(`core/scripts/library.ts`、`day0.ts`) | **升級後重跑**,非外部來源 | 指紋比對標出受影響流派 → 重算;模板內寶石/獨特名人工比對 |
| — | 名稱/文字/圖示 | `shared/zh-*.json`、`gem-text.json`、`skill-icons.json` | poe2db.tw/tw 1.0.0 + `pathofexile-dat` 腳本改成 1.0 patch 版號(現為 0.5.5.10) | 需知道 1.0 的 patch 版號 | 腳本第 1 參數傳入 1.0 版號 |

> 以上「已確認」僅指 release notes 的文字描述;**沒有任何類別被我宣稱為已完成**。

## 缺口與下一步

1. 外部來源已由 windows_lead 代查(見 C),**不再因網路回報 blocked**。待辦是升級後比對(基底/獨特/寶石/符文是否完整 1.0)。
2. 流派庫筆數與 patch 值已於「補充實測」補齊;表中「待核對」皆以該節為準。
3. 建議拆成後續任務:①確認上游 1.0 版本並升級子模組 ②重跑中文名/寶石文字/圖示腳本 ③流派庫模板人工比對與重算 ④傷害計算回歸比對(`core/fixtures/accuracy/expected.json`)。

## 第 5 輪:補證據(可重現統計、QA 可抽查)

### E. 本機筆數統計指令與實際輸出(2026-12-12 本輪實跑)

在工作目錄根執行(唯讀):`python -I _count.py`、`python -I _count2.py`(兩支為未納入版控的暫存統計腳本,不屬交付程式)。

`_count.py` 口徑:基底 = `Data/Bases/*.lua` 中 `^itemBases\["`;獨特 = `Data/Uniques/*.lua` 中 `^\]\],`;技能/輔助 = 各 `Data/Skills/<檔>.lua` 中 `^skills\["`;寶石 = `Gems.lua` 中 `^\t\["Metadata`;詞綴 = `ModItem.lua`/`ModRunes.lua` 中 `^\t\["`;ModCache = `ModCache.lua` 中 `^c\["`;樹 = 載入 `TreeData/*/tree.json` 取 `nodes`、`classes`、含 `ascendancyName` 的節點數。

```
bases 1834
uniques 435
skills act_dex 64 / act_int 154 / act_str 143   (=361)
skills sup_dex 162 / sup_int 206 / sup_str 220  (=588)
skills minion 52 / other 171 / spectre 260
gems 967
moditem 2550  modrunes 305
modcache 10022
tree 0_1 nodes 3149 classes 6 ascend 228
tree 0_2 nodes 3404 classes 7 ascend 338
tree 0_3 nodes 4118 classes 7 ascend 338
tree 0_4 nodes 4701 classes 8 ascend 392
tree 0_5 nodes 4914 classes 8 ascend 431     (無 1_0)
```

`_count2.py`(讀 `shared/*.json` 取 `len`)輸出重點:`archetypes` version 1、patch「0.5.5 … PoE2 1.0 scheduled for 2026-12-11」、60 模板;`library` pobVersion 0.23.1、updatedAt 2026-12-06、721 entries;`day0` treeVersion 0_5、pobVersion 0.23.1、23 probes、0 failed;`research` 50 模板;`gem-text` patch 0.5.5.10、1055 gems;`zh-names` bases 2267 / uniques 460 / gems 860 / stats 3174 / passiveIds 875 / passives 874;`zh-passives` patch 0.5.5.10、ids 8760、names 3238;`zh-game-names` bases 4468 / uniques 1780 / monsters 993 / areas 395 / labels 28;`skill-icons` patch 0.5.5.10、1113 gems。

> 先前標「待複核」的項目(樹節點 4914/3149、獨特 435、ModCache 10022、技能/輔助細項、shared/zh-*.json 筆數)皆已由上述指令本輪重算,數字相同。尚缺的只有 QA 獨立抽查。

### F. 外部 1.0 來源證據的性質(誠實聲明)

- 依 windows_lead 指示本輪不連網,**未自行重現外部頁面**;以下是 windows_lead 2026-12-12 以 WebFetch 唯讀查證的摘要,不是我取得的原始頁面摘錄:
  - <https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/releases>:Latest = v0.25.0(2026-12-11);「1.0 Updates」含 Add 1.0 passive tree(**#2699**)、第三武器組支援、新增多項 1.0 詞綴與條件;v0.24.0(12-08)。本機子模組 v0.23.1(07-28,可由 `CHANGELOG.md` 首條重現)。
  - <https://poe2db.tw/tw/>:首頁「Release (台服) 1.0」,「版本 1.0.0」頁面。
- QA 重現方式:開上述網址核對版號與 PR #2699;升級子模組後以 E 節指令重算,預期 `TreeData/` 出現 `1_0`、`GameVersions.lua` 出現 1.0 標記,作為最終驗證。
