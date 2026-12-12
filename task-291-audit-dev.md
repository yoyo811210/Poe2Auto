# #291 PoB-PoE2 1.0 實測報告

產生指令:`node scripts/pob-1.0-audit.mjs --offline --refs 97b8e1d340ec2a498ac15818885033a1c6370236,v0.25.0,github/dev --out task-291-audit-dev.md`(產生時間 2026-12-12T03:06:34.482Z)

## 比對版本

| 欄 | ref | commit | 日期 | tag | manifest 版本 | TreeData 資料夾 |
|---|---|---|---|---|---|---|
| 0 | 97b8e1d340ec2a498ac15818885033a1c6370236 | 97b8e1d340 | 2026-12-02 | - | 0.23.1 | 0_1 0_2 0_3 0_4 0_5 legion |
| 1 | v0.25.0 | 9a094f8085 | 2026-12-11 | v0.25.0 | 0.25.0 | 0_1 0_2 0_3 0_4 0_5 1_0 legion |
| 2 | github/dev | 65d40e46e5 | 2026-12-11 | - | 0.25.0 | 0_1 0_2 0_3 0_4 0_5 1_0 legion |

## 筆數

| 類別 | 97b8e1d | v0.25.0 | 65d40e4 |
|---|---|---|---|
| 天賦樹 0_1 節點(升華節點) | 3149(228) | 3149(228) | 3149(228) |
| 天賦樹 0_1 職業/升華 | 6/12 | 6/12 | 6/12 |
| 天賦樹 0_2 節點(升華節點) | 3404(338) | 3404(338) | 3404(338) |
| 天賦樹 0_2 職業/升華 | 7/17 | 7/17 | 7/17 |
| 天賦樹 0_3 節點(升華節點) | 4118(338) | 4118(338) | 4118(338) |
| 天賦樹 0_3 職業/升華 | 7/18 | 7/18 | 7/18 |
| 天賦樹 0_4 節點(升華節點) | 4701(392) | 4701(392) | 4701(392) |
| 天賦樹 0_4 職業/升華 | 8/21 | 8/21 | 8/21 |
| 天賦樹 0_5 節點(升華節點) | 4914(431) | 4914(431) | 5441(507) |
| 天賦樹 0_5 職業/升華 | 8/23 | 8/23 | 10/27 |
| 天賦樹 1_0 節點(升華節點) | — | 5422(506) | 5422(506) |
| 天賦樹 1_0 職業/升華 | — | 10/27 | 10/27 |
| 基底 itemBases | 1769 | 1832 | 1910 |
| 　其中 Dagger 基底 | 14 | 14 | 24 |
| 　其中 One Hand Sword / Two Hand Sword | 15 / 15 | 16 / 15 | 27 / 37 |
| 獨特(Uniques/*.lua) | 435 | 435 | 435 |
| 詞綴 ModItem(前綴/後綴) | 2550(1395/1155) | 2550(1395/1155) | 2672(1480/1192) |
| 技能寶石(主動) | 399 | 402 | 586 |
| 輔助寶石 | 567 | 568 | 658 |
| 其他寶石條目 | 0 | 0 | 0 |
| 符文/鑲嵌物 ModRunes | 305 | 305 | 318 |
| 　其中 AbyssalEye | 4 | 4 | 4 |
| 　其中 CongealedMist | 1 | 1 | 1 |
| 　其中 Idol | 35 | 35 | 35 |
| 　其中 Rune | 213 | 213 | 226 |
| 　其中 SoulCore | 52 | 52 | 52 |

## 外部頁面(快取,每頁只抓一次)

- https://poe2db.tw/us/Version_1.0.0 → 標題「Content Update 1.0.0 - PoE2DB, Path of Exile Wiki us」,讀快取 `.cache/pob-1.0-audit/web/poe2db.tw_us_Version_1.0.0.html`
- https://poe2db.tw/tw/Version_1.0.0 → 標題「1.0.0 版本更新 -《流亡黯道 2》：正式發布 - 流亡2編年史, Path of Exile Wiki tw」,讀快取 `.cache/pob-1.0-audit/web/poe2db.tw_tw_Version_1.0.0.html`
- https://poe2db.tw/us/Daggers → 標題「Daggers - PoE2DB, Path of Exile Wiki us」,讀快取 `.cache/pob-1.0-audit/web/poe2db.tw_us_Daggers.html`

## 抽樣比對(名稱取自 poe2db.tw/us/Version_1.0.0 原順序前 5 筆,中文名以同一連結對照 /tw 頁)

poe2db Daggers 頁 24 種基底在 PoB 的覆蓋:97b8e1d 12/24、v0.25.0 12/24、65d40e4 24/24;升級前缺的 12 種:Phantom Kris, Charged Dirk, Hexed Blade, Honed Dagger, Crescent Dagger, Ornate Knife, Midnight Dirk, Ritual Dagger, Plate Piercer, Spectral Kris, Storm Dagger, Winged Dagger

### 基底(取 poe2db.tw/us/Daggers 中升級前 PoB 沒有的前 5 種;1.0 頁寫「Added over 20 Dagger base item types」)

| 名稱 | 繁中名(poe2db/tw) | 97b8e1d | v0.25.0 | 65d40e4 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Phantom Kris | — | 無 | 無 | 有 | 1 |
| Charged Dirk | — | 無 | 無 | 有 | 1 |
| Hexed Blade | — | 無 | 無 | 有 | 1 |
| Honed Dagger | — | 無 | 無 | 有 | 1 |
| Crescent Dagger | — | 無 | 無 | 有 | 1 |

### 技能寶石(「New Skill: …」)

| 名稱 | 繁中名(poe2db/tw) | 97b8e1d | v0.25.0 | 65d40e4 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Arcane Parry | — | 無 | 無 | 有 | 5 |
| Blade Conduit | — | 無 | 無 | 有 | 4 |
| Blade Plunge | — | 無 | 無 | 有 | 4 |
| Bloodied Blade | — | 無 | 無 | 有 | 4 |
| Charged Slash | — | 無 | 無 | 有 | 4 |

### 輔助寶石(「New Support: …」)

| 名稱 | 繁中名(poe2db/tw) | 97b8e1d | v0.25.0 | 65d40e4 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Abundant Remnants I | — | 無 | 無 | 有 | 3 |
| Abundant Remnants II | — | 無 | 無 | 有 | 3 |
| Amplification | — | 無 | 無 | 有 | 21 |
| Ancestral Advantage | — | 無 | 無 | 有 | 3 |
| Ancestral Inferno | — | 無 | 無 | 有 | 3 |

### 獨特(「New Unique item: …」)

| 名稱 | 繁中名(poe2db/tw) | 97b8e1d | v0.25.0 | 65d40e4 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Abyssus | — | 無 | 無 | 無 | 1 |
| Aegis Aurora | — | 無 | 無 | 無 | 2 |
| Agnar | — | 無 | 無 | 無 | 12 |
| Ancestral Commander | — | 無 | 無 | 無 | 0 |
| Ashcaller | 灰燼行者 | 無 | 無 | 無 | 3 |

### 詞綴(1.0 頁:法杖/魔杖「+N to Level of all Spell Skills」上限下修且改為前綴)

| 版本 | 魔杖最高 / 類型 | 法杖最高 / 類型 |
|---|---|---|
| 97b8e1d | +4 Suffix | +4 Suffix |
| v0.25.0 | +4 Suffix | +4 Suffix |
| 65d40e4 | +3 Prefix | +4 Prefix |

### 符文/鑲嵌物


### 新鑲嵌物(「Added new Socketable: …」)

| 名稱 | 繁中名(poe2db/tw) | 97b8e1d | v0.25.0 | 65d40e4 | 升級後 src/ 全文 git grep 命中檔數 |
|---|---|---|---|---|---|
| Soul Core of Vizoma | — | 有 | 有 | 有 | 1 |

| 1.0 頁寫的數值 | 97b8e1d | v0.25.0 | 65d40e4 |
|---|---|---|---|
| Legacy of The Unleashed:20% of Damage Taken from hits bypasses Energy Shield if Energy Shield is below half | 不同:25% of Damage taken from Hits bypasses Energy Shield if Energy Shield is below half | 不同:25% of Damage taken from Hits bypasses Energy Shield if Energy Shield is below half | 不同:20% of Damage taken from Hits bypasses Energy Shield if Energy Shield is below half |
| Legacy of Wanderlust:66% reduced Slowing Potency of Debuffs on You | 不同:Your speed is unaffected by Slows | 不同:Your speed is unaffected by Slows | 有「66% reduced Slowing Potency of Debuffs on You」 |
| Legacy of Runeseeker's Call:65% Increased Effect of Socketed Runes for Wands | 不同:75% increased effect of Socketed Runes | 不同:75% increased effect of Socketed Runes | 不同:65% increased effect of Socketed Runes |
| Legacy of the Smiling Knight:50% chance to Aggravate Bleed on Critical Hit | 無此符文 | 無此符文 | 無此符文 |

## 升級帶來的新增名稱(v0.25.0 → 65d40e4)

- 基底 +117:Adorned Coat, Aeonic Quarterstaff, Amphora Trap, Ancestral Sword, Anemic Flask, Arced Blade, Arming Longsword, Arsonist's Trap, Balanced Longsword, Basket Trap, Bastard Sword, Belted Coat, Bladed Spear, Brazier Trap, Charged Dirk, Chieftain Bow, Chieftain Sword, Chronal Sceptre, Claymore, Clockwork Trap, Conduit Trap, Conscripted Instrument, Covetous Blade, Crescent Dagger, Cursed Blade, Destroyer Mitts, Dread Longsword, Druidic Staff, Extravagant Crossbow, Featherweight Boots, Flamberge, Flourished Longsword, Golden Bracers, Golden Greaves, Golden Plate, Golden Shield, Gothic Sword, Greatsword, Heavy Trap, Hexed Blade …
- 主動技能 +180:Anchor Drop, Arcane Parry, Arctic Cyclone, Arctic Tomb, Arohongui's Bloodmoon, Assassin's Mark, Bastion of Light, Batwing Brume, Beetle Swarm, Blade Conduit, Blade Plunge, Blade Vortex, Blade of Night, Blades of the Blackguard, Blazing Glare, Blazing Vortex, Blessing of Lunaris, Blood Nova, Blood Pool, Blood Rage, Blood Reservoir, Blood Sacrifice, Blood of the Arena, Bloodied Blade, Bloodmoon Crystals, Bloodstalker, Bolstered Bulwark, Bonespear Field, Bunkerbuster, Buried Blade, Burning Effigy, Cadigan's Masterwork, Candlemaker's Incinerate, Charged Slash, Chargedflame, Chayula's Grasp, Cloak of Darkness, Cluster Trap, Cobra Lash, Concussive Trap …
- 輔助 +146:Abundant Remnants I, Abundant Remnants II, Acute Affliction, Ahuana's Aid, Ambrosia I, Amplification, Ancestral Advantage, Ancestral Crescendo, Ancestral Inferno, Armour Break, Armour Implosion, Atmospheric Mana, Avowed Inexorable Critical, Ballistics, Beguiling Shades, Blade Eruption, Blinding Potency, Blood Reave, Bloodthirst, Bounty, Breaking Pin, Burst Nova, Calculated Traps, Chain Reaction, Charge Inhibitor, Charged Sparks, Cleaving Stance, Cloud Of Vipers, Cold Inhibitor, Combustion, Compound Fracture, Conceal, Dark Torture, Darktongue's Reproach, Deatheater, Decay, Defensive Stance, Dismember I, Dismember II, Durability I …
- 獨特 +0:(無)
- 符文/鑲嵌物 +16:Ancient Rune of Blades, Ancient Rune of Extraction, Ancient Rune of Mechanism, Legacy of Aegis Aurora, Legacy of Bluetongue, Legacy of Ervig's Cane, Legacy of Eyes of the Runefather, Legacy of Gatecrasher, Legacy of Greentusk, Legacy of Horns of Brynden, Legacy of Redbeak, Legacy of Seske's Spoon, Legacy of Shiversting, Legacy of The Fallen Formation, Legacy of Winter's Bite, Rune of Liberation

## 結論(只用三種:已含 1.0/仍是舊版/無法判定)

| 類別 | 結論 | 依據 |
|---|---|---|
| 天賦樹 | **已含 1.0** | 升級後有 TreeData/1_0(5422 節點、10 職業:Druid, Duelist, Huntress, Mercenary, Monk, Ranger, Shadow, Sorceress, Warrior, Witch),升級前沒有 1_0 |
| 基底 | **已含 1.0** | 5/5 個 1.0 新增名稱升級後出現、升級前不存在;poe2db Dagger 覆蓋 97b8e1d 12/24、v0.25.0 12/24、65d40e4 24/24;Dagger 基底數 升級前 14 → 升級後 24 |
| 技能寶石 | **已含 1.0** | 5/5 個 1.0 新增名稱升級後出現、升級前不存在 |
| 輔助寶石 | **已含 1.0** | 5/5 個 1.0 新增名稱升級後出現、升級前不存在 |
| 獨特 | **仍是舊版** | 5 個 1.0 新增名稱在升級後資料中 0 筆出現 |
| 詞綴 | **已含 1.0** | 升級後 魔杖 +3 Prefix、法杖 +4 Prefix;1.0 應為 魔杖 +3 Prefix、法杖 +4 Prefix |
| 符文 | **無法判定** | 1.0 數值改動符合 1/3(PoB 找得到的 Legacy 符文);新鑲嵌物 0/1 相對 v0.23.1 新增,但升級前鎖定版已有 1/1;ModRunes 內容與升級前鎖定版不同 |
