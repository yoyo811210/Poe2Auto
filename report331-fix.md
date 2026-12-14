# #331 退件修正
- web/src/App.tsx:非過期 PoB 資訊提示 priority 3→4(stale 維持 2);plan/preview 維持 3,有動作橫幅不再被折疊。
- web/test/notices.test.ts:新增 pob+plan、pob+preview 兩則測試。
- 驗證:npm test(web 測試 9 pass / 0 fail)、npm run typecheck(tsc --noEmit 無錯誤)、npm run build -w web(built in 2.17s)皆成功。
- 未做:smoke 截圖(未重跑);[info] 多顆次要按鈕不處理;排版空格未發現新增需補處。
