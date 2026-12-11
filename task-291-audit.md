# #291 PoB-PoE2 1.0 實測報告

產生指令:`node scripts/pob-1.0-audit.mjs --offline --out task-291-audit.md`(產生時間 2026-12-11T18:34:25.256Z)

## 比對版本

| 欄 | ref | commit | 日期 | tag | manifest 版本 | TreeData 資料夾 |
|---|---|---|---|---|---|---|
| 0 | v0.23.1 | 7d6f530cbd | 2026-07-28 | v0.23.1 | 0.23.1 | 0_1 0_2 0_3 0_4 0_5 legion |
| 1 | 97b8e1d340ec2a498ac15818885033a1c6370236 | 97b8e1d340 | 2026-12-02 | - | 0.23.1 | 0_1 0_2 0_3 0_4 0_5 legion |
| 2 | 9a094f80853e72e5ca4a71530363dd5ea478dcb0 | 9a094f8085 | 2026-12-11 | v0.25.0 | 0.25.0 | 0_1 0_2 0_3 0_4 0_5 1_0 legion |

## 筆數

| 類別 | v0.23.1 | 97b8e1d | v0.25.0 |
|---|---|---|---|
| 天賦樹 0_1 節點(升華節點) | 3149(228) | 3149(228) | 3149(228) |
| 天賦樹 0_1 職業/升華 | 6/12 | 6/12 | 6/12 |
| 天賦樹 0_2 節點(升華節點) | 3404(338) | 3404(338) | 3404(338) |
| 天賦樹 0_2 職業/升華 | 7/17 | 7/17 | 7/17 |
| 天賦樹 0_3 節點(升華節點) | 4118(338) | 4118(338) | 4118(338) |
| 天賦樹 0_3 職業/升華 | 7/18 | 7/18 | 7/18 |
| 天賦樹 0_4 節點(升華節點) | 4701(392) | 4701(392) | 4701(392) |
| 天賦樹 0_4 職業/升華 | 8/21 | 8/21 | 8/21 |
| 天賦樹 0_5 節點(升華節點) | 4912(429) | 4914(431) | 4914(431) |
| 天賦樹 0_5 職業/升華 | 8/23 | 8/23 | 8/23 |
| 天賦樹 1_0 節點(升華節點) | — | — | 5422(506) |
| 天賦樹 1_0 職業/升華 | — | — | 10/27 |
| 基底 itemBases | 1768 | 1769 | 1832 |
| 　其中 Dagger 基底 | 14 | 14 | 14 |
| 　其中 One Hand Sword / Two Hand Sword | 15 / 15 | 15 / 15 | 16 / 15 |
| 獨特(Uniques/*.lua) | 435 | 435 | 435 |
| 詞綴 ModItem(前綴/後綴) | 2550(1395/1155) | 2550(1395/1155) | 2550(1395/1155) |
| 技能寶石(主動) | 399 | 399 | 402 |
| 輔助寶石 | 567 | 567 | 568 |
| 其他寶石條目 | 0 | 0 | 0 |
| 符文/鑲嵌物 ModRunes | 287 | 305 | 305 |
| 　其中 AbyssalEye | 4 | 4 | 4 |
| 　其中 CongealedMist | 1 | 1 | 1 |
| 　其中 Idol | 35 | 35 | 35 |
| 　其中 Rune | 213 | 213 | 213 |
| 　其中 SoulCore | 34 | 52 | 52 |

## 外部頁面(快取,每頁只抓一次)

- https://poe2db.tw/us/Version_1.0.0 → 標題「Content Update 1.0.0 - PoE2DB, Path of Exile Wiki us」,讀快取 `.cache/pob-1.0-audit/web/poe2db.tw_us_Version_1.0.0.html`
- https://poe2db.tw/tw/Version_1.0.0 → 標題「1.0.0 版本更新 -《流亡黯道 2》：正式發布 - 流亡2編年史, Path of Exile Wiki tw」,讀快取 `.cache/pob-1.0-audit/web/poe2db.tw_tw_Version_1.0.0.html`
- https://poe2db.tw/us/Daggers → 標題「Daggers - PoE2DB, Path of Exile Wiki us」,讀快取 `.cache/pob-1.0-audit/web/poe2db.tw_us_Daggers.html`

## 抽樣比對(名稱取自 poe2db.tw/us/Version_1.0.0 原順序前 5 筆,中文名以同一連結對照 /tw 頁)

poe2db Daggers 頁 24 種基底在 PoB 的覆蓋:v0.23.1 12/24、97b8e1d 12/24、v0.25.0 12/24;升級前缺的 12 種:Phantom Kris, Charged Dirk, Hexed Blade, Honed Dagger, Crescent Dagger, Ornate Knife, Midnight Dirk, Ritual Dagger, Plate Piercer, Spectral Kris, Storm Dagger, Winged Dagger

### 基底(取 poe2db.tw/us/Daggers 中升級前 PoB 沒有的前 5 種;1.0 頁寫「Added over 20 Dagger base item types」)

| 名稱 | 繁中名(poe2db/tw) | v0.23.1 | 97b8e1d | v0.25.0 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Phantom Kris | — | 無 | 無 | 無 | 0 |
| Charged Dirk | — | 無 | 無 | 無 | 0 |
| Hexed Blade | — | 無 | 無 | 無 | 0 |
| Honed Dagger | — | 無 | 無 | 無 | 0 |
| Crescent Dagger | — | 無 | 無 | 無 | 0 |

### 技能寶石(「New Skill: …」)

| 名稱 | 繁中名(poe2db/tw) | v0.23.1 | 97b8e1d | v0.25.0 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Arcane Parry | — | 無 | 無 | 無 | 0 |
| Blade Conduit | — | 無 | 無 | 無 | 0 |
| Blade Plunge | — | 無 | 無 | 無 | 0 |
| Bloodied Blade | — | 無 | 無 | 無 | 0 |
| Charged Slash | — | 無 | 無 | 無 | 0 |

### 輔助寶石(「New Support: …」)

| 名稱 | 繁中名(poe2db/tw) | v0.23.1 | 97b8e1d | v0.25.0 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Abundant Remnants I | — | 無 | 無 | 無 | 0 |
| Abundant Remnants II | — | 無 | 無 | 無 | 0 |
| Amplification | — | 無 | 無 | 無 | 19 |
| Ancestral Advantage | — | 無 | 無 | 無 | 0 |
| Ancestral Inferno | — | 無 | 無 | 無 | 0 |

### 獨特(「New Unique item: …」)

| 名稱 | 繁中名(poe2db/tw) | v0.23.1 | 97b8e1d | v0.25.0 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Abyssus | — | 無 | 無 | 無 | 0 |
| Aegis Aurora | — | 無 | 無 | 無 | 0 |
| Agnar | — | 無 | 無 | 無 | 0 |
| Ancestral Commander | — | 無 | 無 | 無 | 0 |
| Ashcaller | 灰燼行者 | 無 | 無 | 無 | 0 |

### 詞綴(1.0 頁:法杖/魔杖「+N to Level of all Spell Skills」上限下修且改為前綴)

| 版本 | 魔杖最高 / 類型 | 法杖最高 / 類型 |
|---|---|---|
| v0.23.1 | +4 Suffix | +4 Suffix |
| 97b8e1d | +4 Suffix | +4 Suffix |
| v0.25.0 | +4 Suffix | +4 Suffix |

### 符文/鑲嵌物


### 新鑲嵌物(「Added new Socketable: …」)

| 名稱 | 繁中名(poe2db/tw) | v0.23.1 | 97b8e1d | v0.25.0 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Soul Core of Vizoma | — | 無 | 有 | 有 | 1 |

| 1.0 頁寫的數值 | v0.23.1 | 97b8e1d | v0.25.0 |
|---|---|---|---|
| Legacy of The Unleashed:20% of Damage Taken from hits bypasses Energy Shield if Energy Shield is below half | 不同:25% of Damage taken from Hits bypasses Energy Shield if Energy Shield is below half / Bonded: 20% increased Armour while Shapeshifted | 不同:25% of Damage taken from Hits bypasses Energy Shield if Energy Shield is below half | 不同:25% of Damage taken from Hits bypasses Energy Shield if Energy Shield is below half |
| Legacy of Wanderlust:66% reduced Slowing Potency of Debuffs on You | 不同:Bonded: 5% increased Movement Speed / Your speed is unaffected by Slows | 不同:Your speed is unaffected by Slows | 不同:Your speed is unaffected by Slows |
| Legacy of Runeseeker's Call:65% Increased Effect of Socketed Runes for Wands | 不同:75% increased effect of Socketed Runes / Bonded: +100 to maximum Mana | 不同:75% increased effect of Socketed Runes | 不同:75% increased effect of Socketed Runes |
| Legacy of the Smiling Knight:50% chance to Aggravate Bleed on Critical Hit | 無此符文 | 無此符文 | 無此符文 |

## 升級帶來的新增名稱(97b8e1d → v0.25.0)

- 基底 +7:Runeforged Crescent Quarterstaff, Runeforged Gothic Quarterstaff, Runeforged Long Quarterstaff, Runeforged Steelpoint Quarterstaff, Runeforged Wrapped Quarterstaff, Runemastered Gothic Quarterstaff, Runemastered Long Quarterstaff
- 主動技能 +0:(無)
- 輔助 +1:Empowered Sparks II
- 獨特 +0:(無)
- 符文/鑲嵌物 +0:(無)

## 結論(只用三種:已含 1.0/仍是舊版/無法判定)

| 類別 | 結論 | 依據 |
|---|---|---|
| 天賦樹 | **已含 1.0** | 升級後有 TreeData/1_0(5422 節點、10 職業:Druid, Duelist, Huntress, Mercenary, Monk, Ranger, Shadow, Sorceress, Warrior, Witch),升級前沒有 1_0 |
| 基底 | **仍是舊版** | 5 個 1.0 新增名稱在升級後資料中 0 筆出現;poe2db Dagger 覆蓋 v0.23.1 12/24、97b8e1d 12/24、v0.25.0 12/24;Dagger 基底數 升級前 14 → 升級後 14 |
| 技能寶石 | **仍是舊版** | 5 個 1.0 新增名稱在升級後資料中 0 筆出現 |
| 輔助寶石 | **仍是舊版** | 5 個 1.0 新增名稱在升級後資料中 0 筆出現 |
| 獨特 | **仍是舊版** | 5 個 1.0 新增名稱在升級後資料中 0 筆出現 |
| 詞綴 | **仍是舊版** | 升級後 魔杖 +4 Suffix、法杖 +4 Suffix;1.0 應為 魔杖 +3 Prefix、法杖 +4 Prefix |
| 符文 | **仍是舊版** | 1.0 數值改動符合 0/3(PoB 找得到的 Legacy 符文);新鑲嵌物 1/1 相對 v0.23.1 新增,但升級前鎖定版已有 1/1;ModRunes 內容與升級前鎖定版完全相同 |
