# #331 補件:goldCount() 偵測修正
改了什麼:desktop/src/smoke.ts 的 goldCount() 原本只找 button.primary 且要求 backgroundImage 含 gradient,但最終樣式已改為純色 var(--gold)(backgroundImage=none),故永遠 0。改為掃描所有可見 button,依實際渲染 backgroundColor(不透明度≥0.9、偏金色 r>150,g>100,b<130)判斷;斷言改為 previewGold === 1、pobGold === 1(即頂列「分析」被偵測到,且總數不超過 1)。
驗證(HEAD,本機實跑):
- npm run typecheck:exit 0(core/web/desktop 皆通過)
- npm test:core 180/180、web 21/21、desktop 9/9 通過,fail 0
- npm run build -w web:成功(smoke 亦含 web 建置)
- npm run smoke:SMOKE OK;實測輸出 pobGold:1、previewGold:1、previewBannerPrimaryBtns:0、libraryBack 為「Ranger Level 90…」(非 no button);ev331.engine / 429 / 空碼 / 壞碼 / 連結 404 的「原因+下一步」文字與輸入框保留皆為 true
- shots/331/smoke.json 的 pobGold/previewGold 已更新為本次實測值 1。
風險:偵測以色彩門檻判斷,若日後金色變數大幅改色需同步調整。
