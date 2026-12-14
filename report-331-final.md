# #331 最終補件報告(HEAD b6093b1 之上)

## 1. 優先序修正(已在 b6093b1 落地,本次重新核對)
- `web/src/App.tsx:360`:PoB 提示 `priority: pobStale ? 2 : 4`;plan / preview 為 3;warnings 為 4(同序維持傳入順序,pob 在前)。
- `web/test/notices.test.ts`:pob(4)+plan(3) → top=plan;pob(4)+preview(3) → top=preview、rest=['pob']。

## 2. `styles.css :root` 與規格書逐項對照
| 項目 | 規格書 | styles.css | 結果 |
|---|---|---|---|
| 頁面底色 §2.2 | #0a0a0a | --bg #0a0a0a | ✔ |
| 卡片 §2.2 | #131210 | --panel/--bg-2 #131210 | ✔ |
| 浮起層 §2.2 | #1b1915 | --panel-2 #1b1915 | ✔ |
| 框線 §3.3 | #2e2a22 | --line #2e2a22 | ✔ |
| 內文 §3.3 | #ece6d8 | --text | ✔ |
| 輔助 §3.3 | #a79f8d | --muted(--faint 同值) | ✔ |
| 金 / 亮金 | #d6a84e / #f0c873 | --gold / --gold-2 | ✔ |
| 成功 | #7fd27f | --pos | ✔ |
| 警告 | #e0b04a | --warn | ✔ |
| 錯誤 | #ff5a5a | --neg | ✔ |
| 資訊 | #8fb7d6 | --info / --es | ✔ |
| 字級 §3.2 | 12/14/16/20(+24) 5 級 | --fs-1..5 = 12/14/16/20/24 | ✔ |
| 間距 §3.1 | 4/8/12/16/24 | --sp-1..5 | ✔ |
| 圓角 §3.1 | 卡片 8、按鈕/輸入框 6 | --radius 8、--radius-btn 6 | ✔ |
註:§3.2 數值重點 16~18 以 16(--fs-3)實作;§3.1 的視窗/側欄/頂列高屬導覽單(下一單),本單不動。

## 3. 驗證指令與結束碼
- `npm test`(core+web+desktop):exit 0(desktop 9/9 pass)
- `npm run typecheck`:exit 0
- `npm run build -w web`:exit 0
- `grep -rnE "font-size: *([0-9]|1[01])(\.[0-9]+)?px" web/src`:無結果(無 <12px)
- 截圖:shots/331/(含 smoke-home、smoke-overview、smoke-badcode、smoke-notice、smoke-about、smoke-900 等);規劃橫幅+PoB 同現以 notices 單元測試佐證,未另重跑該組合截圖。
