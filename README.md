# Poe2Auto

Path of Exile 2 配裝分析桌面程式（Windows）。計算由 [Path of Building (PoE2)](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2) 引擎完成，數字與 PoB 一致。

## 下載

到 [Releases](https://github.com/yoyo811210/Poe2Auto/releases/latest) 下載 `Poe2Auto-Setup-x.y.z.exe` 安裝。安裝後程式會自動檢查新版本，有更新時在程式上方提示，按一下就會下載、驗證並安裝。

每個版本都附有 `.sha256` 檔，可用來確認安裝檔沒有被改過：

```powershell
Get-FileHash .\Poe2Auto-Setup-1.0.0.exe -Algorithm SHA256
```

## 功能

- 貼上 PoB 分享碼或分享連結（pobb.in、Maxroll、poe2db…），或直接開啟 PoB 的存檔，看完整的傷害與防禦拆解
- 提升建議：下一個天賦點、最該換的裝備、輔助寶石（含功能型輔助）
- 官方市集搜尋與比較（每件裝備換上後的實際數值變化）
- 天賦樹檢視、模擬加點與路線規劃
- 觸發流（暴擊施放等）自動以完整 DPS 計算
- 流派庫：引擎自動組出的流派與技能排行
- 匯出／匯入遊戲的 Build Planner（`.build`）規劃檔、置頂攻略視窗
- 中文（台服名稱）／English

## 聲明

This product isn't affiliated with or endorsed by Grinding Gear Games in any way.
本程式不會修改或注入遊戲程式，也不會上傳你的資料。
