# #173 總覽「最該處理的 3 件事」排序與合併

分支:`feature/task-173`(含 feature/task-135 的成果,未 push)

## 使用者看得到的改變

- 屬性需求、精魂不足一律排最前(屬性在精魂之前)。
- 火/冰/電抗性有兩種以上不足時合併成一件「元素抗性」,列出各缺多少;只缺一種時維持原本的單項文字。混沌抗性仍獨立。
- 其餘依嚴重度(嚴重先於警告);每件仍有前往按鈕。
- 範例角色(遊俠 90):①屬性需求 敏捷差 11 ②元素抗性 火 54%、冰 52%、電 50% ③最大可承受一擊。

## 改了哪些檔案

- `web/src/todo.ts`(新):排序與合併邏輯
- `web/src/components/Overview.tsx`:使用它,加合併項文字
- `web/test/todo.test.ts`(新,3 個測試)、`web/package.json` 與根 `package.json`:讓 `npm test` 跑到 web 測試

## 驗證(2026-12-09)

- `npm test`:core 168/168、web 3/3、desktop 9/9 通過
- `npm run typecheck`:通過
- `npm run build -w web`、`npm run smoke -w desktop`:SMOKE OK
- 截圖 `shots/s173-overview.png`(1400x900 視窗):三塊都在首屏。畫面上方多了 smoke 流程的「規劃」橫幅,仍放得下。

## 沒動/要注意

- 第一張大數字卡的 DPS 算法與版面沒改。
- 「體檢與加強」頁有自己的排序(抗性排在屬性前),不在本任務範圍。
- `shots/t173/` 是 smoke 產生的暫存截圖,未 commit;清除指令被公司防護擋下,所以還留在工作目錄。
