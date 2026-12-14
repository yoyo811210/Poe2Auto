// End-to-end smoke test, enabled with POE2AUTO_SMOKE=<output.png>:
// loads the sample build through the real UI + IPC + PoB engine, opens the DPS breakdown,
// then saves a screenshot and a JSON summary of what the page shows.
import { BrowserWindow, net } from 'electron';
import type { ItemsService } from './items.ts';
import { smokeLayout, smokeSettings, smokeTour } from './smokeUi.ts';
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

const PAGE_SCRIPT = `
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const waitFor = async (fn, ms = 30000) => {
    const t = Date.now();
    while (Date.now() - t < ms) { const v = fn(); if (v) return v; await sleep(100); }
    // Page state at the time, to tell a re-render / navigation / reload apart.
    const state = {
      activeTab: document.querySelector('.side-nav button.active')?.innerText,
      loading: !!document.querySelector('main.loading'),
      hero: !!document.querySelector('.hero'),
      error: document.querySelector('.error')?.innerText,
      sinceLoad: Math.round(performance.now()),
      tabs: document.querySelector('.tabs')?.innerText.slice(0, 300),
      skillGroups: document.querySelectorAll('.skill-group').length,
      gemIcons: document.querySelectorAll('.gem-icon').length,
      modal: document.querySelector('.modal')?.innerText.slice(0, 300),
      modalClose: !!document.querySelector('.modal button[aria-label="關閉"]'),
    };
    throw new Error('timeout waiting for UI at ' + fn.toString().slice(0, 120) + ' state=' + JSON.stringify(state));
  };
  const goMore = async (cls) => {
    if (!document.querySelector('.' + cls)) document.querySelector('.side-nav-more')?.click();
    (await waitFor(() => document.querySelector('.' + cls), 5000)).click();
  };
  const btn = await waitFor(() => [...document.querySelectorAll('button')].find(b => b.textContent.includes('試用範例')));
  // Start screen lists Path of Building saves (one is put in the temp documents folder).
  await waitFor(() => document.querySelectorAll('.home-card').length === 3, 10000).catch(() => {});
  const home = {
    cards: document.querySelectorAll('.home-card').length,
    // All three entry buttons fully inside the window (no scrolling needed).
    inView: [...document.querySelectorAll('.home-card button')].every(b => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= window.innerHeight; }),
    scrolls: document.documentElement.scrollHeight > window.innerHeight + 1,
    window: window.innerWidth + 'x' + window.innerHeight,
    learnMoreClosed: document.querySelector('.home-more')?.open === false,
    chars: document.querySelector('.hero-home')?.innerText.length,
  };
  console.log('__STEP__:home');
  console.log('__SHOT__:home');
  await sleep(600);
  console.log('__STEP__:pob-modal');
  document.querySelectorAll('.home-card button')[1]?.click();
  await waitFor(() => document.querySelector('.modal .pob-list button, .modal .muted'), 10000).catch(() => {});
  const pobSaves = [...document.querySelectorAll('.modal .pob-list button')].map(b => b.innerText.replace(/\\n/g, ' | ')).join(' ; ');
  document.querySelector('.modal button[aria-label="關閉"]')?.click();
  await sleep(300);
  console.log('__STEP__:sample');
  btn.click();
  await waitFor(() => document.querySelector('.cards') || document.querySelector('.error'));
  const error = document.querySelector('.error')?.innerText;
  if (!error) {
    document.querySelector('.card').click();
    await sleep(300);
  }
  const result = {
    error,
    pobSaves,
    home,
    hasApi: typeof window.poe2auto === 'object',
    version: window.poe2auto?.appVersion,
    cards: document.querySelector('.cards')?.innerText.replace(/\\n/g, ' | '),
    detail: document.querySelector('.detail h3')?.innerText,
    detailLines: document.querySelectorAll('.detail .calc-lines li').length,
    sidebarRows: document.querySelectorAll('.statlist .stat-row').length,
    overviewCards: document.querySelectorAll('.overview .cards > .card').length,
    fixFirst: document.querySelector('.todo-one')?.innerText.replace(/\\n/g, ' | '),
    engineBadge: document.querySelector('.engine-badge')?.innerText,
  };
  // Engine panel opens and shows the version (smoke mode never downloads updates).
  document.querySelector('.engine-badge')?.click();
  await sleep(100);
  result.enginePanel = document.querySelector('.engine-panel')?.innerText.split('\\n').slice(0, 6).join(' | ');
  document.querySelector('.engine-badge')?.click();
  if (error) return result;

  // Icons: gems on the skills tab, items on the gear tab; hovering shows the name.
  const loaded = sel => [...document.querySelectorAll(sel)].filter(i => i.complete && i.naturalWidth > 0).length;
  result.navPages = [...document.querySelectorAll('.side-nav-label')].map(b => b.textContent).join(',');
  // #332: 還沒有任何目標(沒設目標、沒匯入規劃)時,「換流派」灰色+🔒;點了只顯示說明、不換頁。
  result.switchLocked = !!document.querySelector('.switch-tab.locked') && !!document.querySelector('.switch-tab .side-nav-lock');
  window.__navShotReady = true;
  await waitFor(() => window.__navShotDone, 20000).catch(() => null);
  document.querySelector('.switch-tab').click();
  await waitFor(() => document.querySelector('.side-nav-hint'), 5000).catch(() => null);
  result.switchHint = !!document.querySelector('.side-nav-hint');
  result.switchStayed = !document.querySelector('.switch-subtabs');
  document.querySelector('.switch-tab').click();
  [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '技能').click();
  await waitFor(() => document.querySelector('.skill-head b') && document.querySelector('.gem-icon'));
  result.skillTitle = document.querySelector('.skill-head b')?.innerText;
  await waitFor(() => loaded('.gem-icon img') >= 6, 20000).catch(() => {});
  result.gemIcons = loaded('.gem-icon img') + '/' + document.querySelectorAll('.gem-icon img').length;
  result.gemFallbacks = document.querySelectorAll('.gem-icon .icon-fallback').length;
  // The panel may re-render while icons load: query again right before use.
  const gem = await waitFor(() => document.querySelector('.gem-icon'));
  const r = gem.getBoundingClientRect();
  gem.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: r.x + 5, clientY: r.y + 5 }));
  await sleep(100);
  result.gemHint = document.querySelector('.hint')?.innerText.replace(/\\n/g, ' | ');
  gem.dispatchEvent(new MouseEvent('mouseout', { bubbles: true }));
  [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '裝備').click();
  await waitFor(() => loaded('.doll-slot img') >= 8, 20000).catch(() => {});
  result.itemIcons = loaded('.doll-slot img') + '/' + document.querySelectorAll('.doll-slot:not(.empty)').length;
  [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '技能').click();

  // Export flow: open the dialog, wait for the preview, send to the (temp) game folder.
  (await waitFor(() => { const b = document.querySelector('.more-menu .pop-menu-btn'); return b && !b.disabled && b; })).click();
  (await waitFor(() => document.querySelector('.export-item'), 5000)).click();
  await waitFor(() => document.querySelector('.export-summary'));
  result.exportCounts = document.querySelector('.export-summary').innerText.replace(/\\n/g, ' ');
  result.exportName = document.querySelector('.modal input').value;
  const send = [...document.querySelectorAll('.modal footer button')].find(b => b.textContent.includes('送進遊戲'));
  result.sendEnabled = !!send && !send.disabled;
  if (send && !send.disabled) {
    send.click();
    await waitFor(() => document.querySelector('.modal .success, .modal .error, .modal .confirm'));
    result.exportError = document.querySelector('.modal .error')?.innerText;
    result.savedPath = document.querySelector('.modal .success code')?.innerText;
  }
  document.querySelector('.modal button[aria-label="關閉"]')?.click();
  await waitFor(() => !document.querySelector('.modal'));

  // Import flow: drop a *.build file on the window, then apply it onto the sample's gear.
  const ownDps = document.querySelector('.card')?.innerText;
  const exp = await window.poe2auto.exportPlan({ code: document.querySelector('.import textarea').value, meta: { name: 'Smoke Import' } });
  if (!exp.ok) { result.importError = exp.error; return result; }
  const dt = new DataTransfer();
  dt.items.add(new File([JSON.stringify(exp.value.plan)], 'Smoke Import.build', { type: 'application/json' }));
  window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
  await waitFor(() => document.querySelector('.plan-banner') || document.querySelector('.error'));
  await waitFor(() => !document.querySelector('main.loading'));
  result.importError = document.querySelector('.error')?.innerText;
  if (result.importError) return result;
  result.importBanner = document.querySelector('.plan-banner .plan-head')?.innerText.replace(/\\n/g, ' ');
  result.importTargets = document.querySelectorAll('.targets .target').length;
  result.importDps = document.querySelector('.card')?.innerText;
  document.querySelector('.apply-btn').click();
  await waitFor(() => !document.querySelector('.apply-btn') || document.querySelector('.error'));
  await waitFor(() => !document.querySelector('main.loading'));
  result.importError = document.querySelector('.error')?.innerText;
  result.appliedBanner = document.querySelector('.plan-banner .plan-head')?.innerText.replace(/\\n/g, ' ');
  result.appliedDps = document.querySelector('.card')?.innerText;
  result.ownDps = ownDps;

  // Guide window: opened from the main window; inspected from the main process below.
  result.guideBtnDisabled = document.querySelector('.more-menu .pop-menu-btn')?.disabled;
  result.guideBtnLoading = !!document.querySelector('main.loading');
  (await waitFor(() => { const b = document.querySelector('.more-menu .pop-menu-btn'); return b && !b.disabled && b; })).click();
  (await waitFor(() => document.querySelector('.guide-item'))).click();
  await sleep(500);

  // "What am I missing": the applied plan has the same tree as the sample, so nothing is missing.
  (await waitFor(() => document.querySelector('.switch-tab'))).click();
  (await waitFor(() => { const b = document.querySelector('.missing-sub'); return b && !b.disabled && b; }, 5000)).click();
  await waitFor(() => document.querySelector('.missing') || document.querySelector('.tabs .error'));
  result.missingError = document.querySelector('.tabs .error')?.innerText;
  result.missingSummary = document.querySelector('.missing > p')?.innerText;

  // Check-up page: the ordered to-do list, then the detail sub-tabs produce rows.
  document.querySelector('.checkup-tab').click();
  await waitFor(() => document.querySelector('.ck-list li') || document.querySelector('.tabs .error'), 60000);
  result.upgradesError = document.querySelector('.tabs .error')?.innerText;
  // The list fills in as the audit, upgrade and gear-advice runs finish.
  await waitFor(() => !document.querySelector('.ck-todo .muted'), 180000);
  document.querySelector('.ck-todo > button.ghost')?.click();
  await sleep(100);
  result.adviceCards = [...document.querySelectorAll('.ck-list .ck-title')].map(h => h.innerText).join(' | ');
  result.upgradeRows = {};
  result.archetypeNote = document.querySelector('.ck-detail')?.innerText;
  const ckSub = name => [...document.querySelectorAll('.ck-subs button')].find(b => b.innerText === name).click();
  ckSub('天賦');
  await waitFor(() => document.querySelector('.ck-detail .up-list .up-row'), 60000);
  result.upgradeRows['天賦'] = document.querySelectorAll('.ck-detail .up-list .up-row').length;
  result.topPassive = document.querySelector('.ck-detail .up-list .up-name')?.innerText;
  ckSub('裝備與符文');
  // The slot list shows only improvements by default: show every unique for the check.
  await waitFor(() => document.querySelector('.unique-ideas .unique-slots input[type=checkbox]'), 30000);
  { const box = document.querySelector('.unique-ideas .unique-slots input[type=checkbox]'); if (box.checked) box.click(); }
  // Uniques are tried one by one in the engine (a second or two).
  await waitFor(() => document.querySelector('.unique-table tbody tr') || document.querySelector('.unique-ideas .error'), 60000);
  result.uniqueError = document.querySelector('.unique-ideas .error')?.innerText;
  result.uniqueSpecial = document.querySelectorAll('.unique-special li').length;
  result.upgradeRows['裝備與符文'] = document.querySelectorAll('.ck-detail .up-table tbody tr, .ck-detail .gear-cards .gear-card').length;
  // Trade search from the gear view (the main process skips opening the browser in smoke mode).
  await sleep(100);
  result.tradeButtons = document.querySelectorAll('.gear-cards .trade-btn').length;
  document.querySelector('.gear-cards .trade-btn')?.click();
  // The button jumps to the market tab; target attributes come from PoB (no trade-site request).
  await waitFor(() => document.querySelector('.market-card .trade-mods li') || document.querySelector('.market .trade-result.error'), 60000);
  result.tradeError = document.querySelector('.market .trade-result.error')?.innerText;
  result.tradeMods = document.querySelectorAll('.market-card .trade-mods li').length;
  result.tradeResult = document.querySelectorAll('.market-card')[1]?.innerText;
  result.tradeCurrent = document.querySelectorAll('.market-card')[0]?.innerText;
  result.advFolded = !document.querySelector('.trade-adv-bar');
  result.visibleFilters = document.querySelectorAll('.trade-main-bar select, .trade-main-bar input').length;
  console.log('__SHOT__:market-folded');
  await sleep(600);
  document.querySelector('.trade-adv-toggle')?.click();
  await sleep(200);
  result.tradeLeagues = document.querySelectorAll('.market .trade-adv-bar select')[1]?.options.length;
  console.log('__SHOT__:market-open');
  await sleep(600);
  console.log('__STEP__:market');
  result.tradePrice = !!document.querySelector('.trade-price input');
  if (${process.env.POE2AUTO_SMOKE_TW ? 'true' : 'false'}) {
    const sel = document.querySelector('.market .trade-adv-bar select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(sel, 'tw');
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    await waitFor(() => document.querySelector('.market-card .trade-mods li'), 60000);
  }
  document.querySelector('.market-search-btn')?.click();
  await waitFor(() => /共 \\d+ 件/.test(document.querySelector('.market-actions')?.innerText ?? '') || document.querySelector('.market .trade-result.error'), 30000);
  result.tradeSearch = document.querySelector('.market-actions')?.innerText;
  result.tradeError2 = document.querySelector('.market .trade-result.error')?.innerText;
  result.listings = document.querySelectorAll('.listing').length;
  result.prices = [...document.querySelectorAll('.listing-price')].map(e => e.innerText).join(', ');
  result.currentMods = document.querySelector('.market-card .mod-lines')?.innerText;
  result.listingImgs = [...document.querySelectorAll('.listing img')].filter(i => i.complete && i.naturalWidth > 0).length;
  result.firstListing = document.querySelector('.listing')?.innerText;
  // #333: five rapid presses of "search" send one request (the main process counts fake searches; nothing goes to GGG).
  {
    await waitFor(() => !document.querySelector('.market-search-btn')?.disabled, 8000).catch(() => {});
    await sleep(1200);
    console.log('__COUNT__:before');
    await sleep(500);
    console.log('__STEP__:five-clicks');
    const b = document.querySelector('.market-search-btn') ?? { click() {}, innerText: 'NO-BUTTON' };
    for (let i = 0; i < 5; i++) b.click();
    result.fiveClicksBtnText = b.innerText;
    await sleep(800);
    console.log('__COUNT__:after');
    await sleep(500);
    result.cooldownText = document.querySelector('.market-search-btn')?.innerText;
    // Enter in the price box during the cooldown must not search either.
    const priceInput = document.querySelector('.trade-price input');
    if (priceInput) { priceInput.focus(); priceInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); }
    await sleep(300);
    console.log('__COUNT__:afterEnter');
    await waitFor(() => !document.querySelector('.market-search-btn')?.disabled, 8000).catch(() => {});
  }
  // #331: 429 live trigger (main process answers the trade request with a fake 429 while the title flag is set).
  {
    const oldTitle = document.title;
    console.log('__STEP__:429');
    document.title = 'SMOKE429';
    // The 2 s cooldown after the first search keeps the button off: wait it out.
    await waitFor(() => !document.querySelector('.market-search-btn')?.disabled, 8000).catch(() => {});
    result.searchBtnAfterCooldown = document.querySelector('.market-search-btn')?.innerText;
    document.querySelector('.market-search-btn')?.click();
    await waitFor(() => document.querySelector('.market .trade-limit') || document.querySelector('.market .trade-result.error'), 15000).catch(() => {});
    result.rateLimitText = (document.querySelector('.market .trade-limit') ?? document.querySelector('.market .trade-result.error'))?.innerText;
    result.rateLimitDisabled = document.querySelector('.market-search-btn')?.disabled;
    result.rateLimitRole = document.querySelector('.market .trade-limit')?.getAttribute('role');
    console.log('__SHOT__:ratelimit');
    await sleep(1200);
    document.title = oldTitle;
  }
  // Passive tree tab draws on a canvas.
  document.querySelector('.tree-tab').click();
  await waitFor(() => document.querySelector('.tree-view canvas, canvas'), 30000);
  await sleep(1500);
  result.treeCanvas = !!document.querySelector('canvas');
  result.treeText = document.querySelector('.tabs')?.innerText.slice(0, 200);
  // Click-to-allocate preview: the mode button shows the summary bar.
  [...document.querySelectorAll('.tree-toolbar button')].find(b => b.innerText === '模擬加點')?.click();
  await sleep(200);
  result.treeEditBar = !!document.querySelector('.edit-bar');
  [...document.querySelectorAll('.tree-toolbar button')].find(b => b.innerText === '模擬加點中')?.click();
  // Passive planner: a few points, the route is listed under the tree.
  [...document.querySelectorAll('.plan-bar button')].find(b => b.innerText === '規劃路線').click();
  await waitFor(() => document.querySelector('.plan-steps') || document.querySelector('.plan-bar .error'), 45000).catch(() => {});
  result.planSteps = document.querySelectorAll('.plan-steps tbody tr').length;
  result.planSummary = document.querySelector('.plan-steps p')?.innerText;
  result.planError = document.querySelector('.plan-bar .error')?.innerText;
  // Combat settings page.
  document.querySelector('.settings-tab').click();
  await waitFor(() => document.querySelector('.settings-group'));
  result.settingsGroups = document.querySelectorAll('.settings-group').length;
  result.settingsRows = document.querySelectorAll('.settings-row').length;
  // Support gem suggestions for the main skill.
  [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '技能').click();
  await waitFor(() => document.querySelector('.support-btn'));
  document.querySelector('.skill-group.main .support-btn, .support-btn').click();
  await waitFor(() => document.querySelector('.support-report .support-list li') || document.querySelector('.support-report .error'), 45000).catch(() => {});
  result.supportCurrent = document.querySelectorAll('.support-report .support-list li').length;
  result.supportCandidates = document.querySelectorAll('.support-report tbody tr').length;
  result.supportUtility = document.querySelectorAll('.support-report .support-table').length;
  result.supportChanges = document.querySelectorAll('.support-report .support-changes span').length;
  result.supportError = document.querySelector('.support-report .error')?.innerText;
  // Compare page: the current build against a Path of Building save.
  await goMore('compare-tab');
  await waitFor(() => [...document.querySelectorAll('.compare .pob-list button')].find(b => b.innerText.includes('Smoke PoB Save')), 15000);
  [...document.querySelectorAll('.compare .pob-list button')].find(b => b.innerText.includes('Smoke PoB Save')).click();
  await waitFor(() => document.querySelector('.compare .snap-table') || document.querySelector('.compare .error'), 30000);
  result.compareRows = document.querySelectorAll('.compare .snap-table tbody tr').length;
  result.compareHead = document.querySelector('.compare .snap-table thead')?.innerText.replace(/\\s+/g, ' ');
  result.compareError = document.querySelector('.compare .error')?.innerText;
  // Item check: a pasted ring (English) and a waystone; React needs the native value setter.
  const setVal = (el, v) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  await goMore('check-tab');
  await waitFor(() => document.querySelector('.item-check textarea'));
  setVal(document.querySelector('.item-check textarea'), 'Item Class: Rings\\nRarity: Rare\\nDoom Loop\\nRuby Ring\\n--------\\nItem Level: 75\\n--------\\n+25% to Fire Resistance (implicit)\\n--------\\n+80 to maximum Life\\n+40% to Cold Resistance');
  await sleep(50);
  document.querySelector('.item-check .row .primary').click();
  await waitFor(() => document.querySelector('.item-eval-table tbody tr') || document.querySelector('.item-check .error'), 30000);
  result.itemCheckSlots = document.querySelectorAll('.item-eval-table tbody tr').length;
  result.itemCheckVerdict = document.querySelector('.item-verdict')?.innerText;
  result.itemCheckError = document.querySelector('.item-check .error')?.innerText;
  setVal(document.querySelector('.item-check textarea'), 'Item Class: Waystones\\nRarity: Rare\\nX\\nWaystone (Tier 15)\\n--------\\nWaystone Tier: 15\\n--------\\nMonsters deal 30% of Damage as Extra Chaos\\n40% increased Monster Damage');
  await sleep(50);
  document.querySelector('.item-check .row .primary').click();
  await waitFor(() => document.querySelector('.map-mods li') || document.querySelector('.item-check .error'), 30000);
  result.mapCheckMods = document.querySelectorAll('.map-mods li').length;
  result.mapCheckVerdict = document.querySelector('.map-check .item-verdict')?.innerText;
  // Goal page: current build, a library build with the same skill as goal, the route.
  // #332: 沒有目標時「換流派」是灰色 🔒(仍在導覽裡);頁面要先有目標才進得去。
  // (沒目標時的鎖定斷言在載入配裝後、匯入規劃前,見 switchLocked。)
  // 走正式路徑建立目標:來源▾ → 流派庫 → 某個配裝 → 設為目標。
  document.querySelector('.source-menu .pop-menu-btn').click();
  (await waitFor(() => document.querySelector('.library-item'), 5000)).click();
  await waitFor(() => document.querySelector('.library-modal .library-row'), 30000);
  document.querySelector('.library-modal .library-row .library-detail-btn').click();
  await waitFor(() => document.querySelector('.library-detail-view .library-goal:not([disabled])'), 30000);
  document.querySelector('.library-detail-view .library-goal').click();
  await waitFor(() => document.querySelector('.goal'), 15000);
  result.switchUnlockedAfterGoal = !document.querySelector('.switch-tab.locked');
  result.switchTabActive = !!document.querySelector('.switch-tab.active');
  // 從流派庫設的目標是「換到別的配裝」模式;切到「進階現在的配裝」才有同技能候選表。
  document.querySelector('.goal-pick .seg button')?.click();
  await waitFor(() => document.querySelector('.goal-cands tbody tr button') || document.querySelector('.goal-pick p'), 30000);
  result.goalNow = document.querySelector('.goal-now-line')?.innerText;
  result.goalCands = document.querySelectorAll('.goal-cands tbody tr').length;
  await waitFor(() => document.querySelector('.goal-boss table') || document.querySelector('.goal-boss .error'), 60000);
  result.bossRows = document.querySelectorAll('.goal-boss tbody tr').length;
  result.bossError = document.querySelector('.goal-boss .error')?.innerText;
  document.querySelector('.goal-cands tbody tr button')?.click();
  await waitFor(() => document.querySelector('.goal-steps li') || document.querySelector('.goal-route .error') || (result.goalCands === 0), 120000);
  result.goalSteps = document.querySelectorAll('.goal-steps li').length;
  result.goalError = document.querySelector('.goal-route .error')?.innerText;
  document.querySelector('.goal-route .link')?.click();
  await sleep(50);
  // Workshop: mod pool, add the best mod, try the custom item.
  await goMore('workshop-tab');
  await waitFor(() => document.querySelector('.mod-pool tbody tr') || document.querySelector('.workshop .error'), 60000);
  result.workshopMods = document.querySelectorAll('.mod-pool tbody tr').length;
  result.workshopError = document.querySelector('.workshop .error')?.innerText;
  document.querySelector('.mod-pool tbody tr .ghost')?.click();
  await sleep(50);
  document.querySelector('.workshop-item .primary')?.click();
  await waitFor(() => document.querySelector('.workshop-item .item-eval') || document.querySelector('.workshop .error'), 30000);
  result.workshopEval = !!document.querySelector('.workshop-item .item-eval');
  // Crafting guide: the body armour plan.
  document.querySelector('.craft-tab')?.click();
  await waitFor(() => document.querySelector('.craft-card') || document.querySelector('.craft .error'), 60000);
  result.craftCards = document.querySelectorAll('.craft-card').length;
  result.craftSteps = document.querySelectorAll('.craft-card ol li').length;
  // The crafting solver below the guide, filled in from the item: plan it, in the chosen currency.
  result.craftSolverTargets = document.querySelectorAll('.cr-embedded .cr-chip').length;
  document.querySelector('.cr-embedded .cr-run')?.click();
  await waitFor(() => document.querySelector('.cr-embedded .cr-pbar, .cr-embedded .cr-error'), 120000);
  result.craftSolver = document.querySelector('.cr-embedded .cr-pbar')?.innerText ?? document.querySelector('.cr-embedded .cr-error')?.innerText;
  result.craftError = document.querySelector('.craft .error')?.innerText;
  // Check-up: the to-do list, then charms / flasks and jewels sub-tabs.
  document.querySelector('.checkup-tab').click();
  await waitFor(() => document.querySelector('.ck-list li') || document.querySelector('.tabs .error'), 120000);
  await waitFor(() => !document.querySelector('.ck-todo .muted'), 180000);
  result.checkupTodos = document.querySelectorAll('.ck-list li').length;
  result.checkupErrors = [...document.querySelectorAll('.checkup .error')].map(e => e.innerText);
  [...document.querySelectorAll('.ck-subs button')].find(b => b.textContent === '護符與藥劑').click();
  await waitFor(() => document.querySelector('.ck-detail .advice-list li'), 30000);
  result.adviceItems = document.querySelectorAll('.ck-detail .advice-list li').length;
  [...document.querySelectorAll('.ck-subs button')].find(b => b.textContent === '珠寶').click();
  await waitFor(() => document.querySelector('.ck-detail .jewel-list li, .jewel-ideas-run'), 30000);
  result.adviceJewels = document.querySelectorAll('.ck-detail .jewel-list li').length;
  // Special unique jewels (on request; the small sample tree usually has none worth it).
  document.querySelector('.jewel-ideas-run')?.click();
  await waitFor(() => document.querySelector('.jewel-ideas-panel .jewel-idea, .jewel-ideas-panel p.muted, .jewel-ideas-panel .error'), 300000);
  result.jewelIdeas = document.querySelectorAll('.jewel-ideas-panel .jewel-idea').length;
  result.jewelIdeasDone = !!document.querySelector('.jewel-ideas-panel .jewel-idea, .jewel-ideas-panel p.muted');
  result.jewelIdeasError = document.querySelector('.jewel-ideas-panel .error')?.innerText;
  // Levelling route.
  await goMore('leveling-tab');
  await waitFor(() => document.querySelector('.leveling .primary'));
  document.querySelector('.leveling .primary').click();
  await waitFor(() => document.querySelector('.level-steps li') || document.querySelector('.leveling .error'), 90000);
  result.levelingSteps = document.querySelectorAll('.level-steps li').length;
  result.levelingError = document.querySelector('.leveling .error')?.innerText;
  // Copy the PoB code (the smoke run never writes the real clipboard).
  document.querySelector('.copy-code-btn').click();
  await waitFor(() => document.querySelector('.copy-code-btn')?.innerText.includes('已複製'), 5000);
  result.copyCode = document.querySelector('.copy-code-btn')?.innerText;
  document.querySelector('.checkup-tab').click();
  await waitFor(() => document.querySelector('.ck-subs button'));
  [...document.querySelectorAll('.ck-subs button')].find(b => b.textContent === '天賦').click();
  await sleep(100);
  document.querySelector('.tabs').scrollIntoView();
  await sleep(200);
  return result;
})()
`;

const GUIDE_SCRIPT = `
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const t = Date.now();
  while (!document.querySelector('.guide-step') && Date.now() - t < 15000) await sleep(100);
  const sub = () => document.querySelector('.guide-sub')?.innerText;
  const before = sub();
  document.querySelector('.guide-step input').click();
  await sleep(200);
  return {
    guideTitle: document.querySelector('.guide-title')?.innerText,
    guideSteps: document.querySelectorAll('.guide-step').length + 1,
    guideProgressBefore: before,
    guideProgressAfter: sub(),
    guideFirstTarget: document.querySelector('.guide-node-name')?.innerText,
  };
})()
`;


// #331 介面驗收:空碼/壞碼錯誤訊息與輸入框保留、900px 頂列不換行、狀態圖示、多提示只出現 1 條。
const UI_BEFORE_SCRIPT = `
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ta = () => document.querySelector('.import textarea');
  const setVal = v => { const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(ta(), v); ta().dispatchEvent(new Event('input', { bubbles: true })); };
  const analyze = () => [...document.querySelectorAll('.import button[type=submit]')][0].click();
  const waitErr = async () => { const t = Date.now(); while (!document.querySelector('.error') && Date.now() - t < 8000) await sleep(100); return document.querySelector('.error')?.innerText ?? ''; };
  const out = {};
  // 空碼
  setVal(''); analyze();
  out.emptyError = await waitErr();
  // 壞碼(格式錯):輸入框內容必須保留
  const bad = 'this is not a build code !!!';
  setVal(bad); await sleep(100); analyze();
  await sleep(1500);
  out.badError = await waitErr();
  out.badKept = ta().value === bad;
  out.badNoticeCount = document.querySelectorAll('.notice-top').length;
  // 連結讀不到
  const link = 'https://pobb.in/zzzzzzzzzz-not-exist';
  setVal(link); await sleep(100); analyze();
  await sleep(500);
  const t0 = Date.now(); let linkErr = '';
  while (Date.now() - t0 < 20000) { const e = document.querySelector('.error')?.innerText ?? ''; if (e && e !== out.badError) { linkErr = e; break; } await sleep(200); }
  out.linkError = linkErr; out.linkKept = ta().value === link;
  return out;
})()
`;
const UI_WIDTH_SCRIPT = `
(() => {
  const tb = document.querySelector('.topbar');
  const kids = [...tb.children].filter(c => c.getBoundingClientRect().height > 0);
  const tops = kids.map(c => Math.round(c.getBoundingClientRect().top));
  const imp = [...document.querySelector('.import').children].filter(c => c.getBoundingClientRect().height > 0).map(c => Math.round(c.getBoundingClientRect().top));
  return { width: window.innerWidth, topbarHeight: Math.round(tb.getBoundingClientRect().height), topbarChildTops: tops, importChildTops: imp,
    singleRow: Math.max(...tops) - Math.min(...tops) < 8, importSingleRow: Math.max(...imp) - Math.min(...imp) < 8,
    scrollOverflow: document.documentElement.scrollWidth > window.innerWidth };
})()
`;
const UI_AFTER_SCRIPT = `
(async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const ta = () => document.querySelector('.import textarea');
  const out = {};
  out.noticeAreas = document.querySelectorAll('.notice-area').length;
  out.noticeTop = document.querySelectorAll('.notice-top').length;
  out.moreBtn = document.querySelector('.notice-more')?.innerText ?? '';
  // 再製造一個錯誤:最高優先的錯誤取代原橫幅,仍只有 1 條
  const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
  const bad = 'bad code after load';
  set.call(ta(), bad); ta().dispatchEvent(new Event('input', { bubbles: true }));
  await sleep(100);
  [...document.querySelectorAll('.import button[type=submit]')][0].click();
  const t = Date.now(); while (!document.querySelector('.error') && Date.now() - t < 8000) await sleep(100);
  out.afterErrorTop = document.querySelectorAll('.notice-top').length;
  out.afterErrorTopText = document.querySelector('.notice-top')?.innerText ?? '';
  out.afterErrorMore = document.querySelector('.notice-more')?.innerText ?? '';
  out.afterErrorKept = ta().value === bad;
  const more = document.querySelector('.notice-more');
  if (more) { more.click(); await sleep(200); out.expandedExtras = document.querySelectorAll('.notice-extra').length; out.expandedBtn = document.querySelector('.notice-more')?.innerText; more.click(); await sleep(200); out.collapsedExtras = document.querySelectorAll('.notice-extra').length; }
  // 狀態圖示盤點:每個帶狀態語意的元素文字必須以 ✔ ⚠ ✖ ⓘ 其中之一開頭
  const sel = '.error, .trade-result.error, .warn-text, .check-badge, .tb-pill.good, .tb-pill.bad, .tb-pill.gold, .ck-big, .map-mod .map-level, .support-tag, .engine-dot, .engine-error, .warnings li, .pob-source, .plan-title .tag, .advice-card.ok .advice-badge';
  const IC = /[✔⚠✖ⓘ]/;
  out.statusEls = [...document.querySelectorAll(sel)].map(e => ({ cls: e.className, text: e.innerText.trim().slice(0, 24), hasIcon: IC.test(e.innerText.trim().slice(0, 2)) || IC.test(getComputedStyle(e, '::before').content) || IC.test(e.closest('.map-mod,.advice-card') ? getComputedStyle(e, '::before').content : '') }));
  out.statusMissing = out.statusEls.filter(x => !x.hasIcon).map(x => x.cls + ':' + x.text);
  return out;
})()
`;

const countLog: Record<string, number> = {};

export async function runSmokeTest(win: BrowserWindow, outPng: string, SAMPLE_FILE: string, items?: ItemsService, closeEngine?: () => Promise<void>): Promise<number> {
  // Renderer errors show up in the smoke log.
  win.webContents.on('console-message', (e: any, level?: number, message?: string) => {
    const lvl = e?.level ?? level, msg = e?.message ?? message;
    if (lvl === 3 || lvl === 'error') console.log('[renderer error]', msg);
    const c = /^__COUNT__:(.+)$/.exec(String(msg ?? ''));
    if (c) countLog[c[1]] = (globalThis as any).__smokeSearchCount ?? 0;
    const m = /^__SHOT__:(.+)$/.exec(String(msg ?? ''));
    if (m) void win.webContents.capturePage().then(img => fs.writeFileSync(outPng.replace(/\.png$/i, `-${m[1]}.png`), img.toPNG()));
  });
  const realFetch = net.fetch;
  (globalThis as any).__smoke429 = () => win.webContents.getTitle() === 'SMOKE429';
  try { (net as any).fetch = (...args: Parameters<typeof net.fetch>) => (win.webContents.getTitle() === 'SMOKE429' ? Promise.resolve(new Response('{}', { status: 429, headers: { 'retry-after': '30' } })) : realFetch.apply(net, args)); } catch { /* read-only: stays real */ }
  try {
    if (win.webContents.isLoading()) {
      await new Promise<void>(resolve => win.webContents.once('did-finish-load', () => resolve()));
    }
    // The page script finds buttons by their Chinese labels: start in zh (the temp profile has no choice saved).
    const zh = await win.webContents.executeJavaScript(`(() => {
      if (localStorage.getItem('poe2auto:lang') === 'zh') return true;
      localStorage.setItem('poe2auto:lang', 'zh');
      return false;
    })()`);
    if (!zh) {
      const loaded = new Promise<void>(resolve => win.webContents.once('did-finish-load', () => resolve()));
      win.webContents.reload();
      await loaded;
    }
    // #334: the first-run tour shows on a fresh profile; walk through it and skip.
    const p2: Record<string, unknown> = await smokeTour(win, outPng);
    // #333: the spec's reference window (1280x800) for the "home needs no scrolling" check.
    win.setSize(1280, 800); // outer window 1280x800 (content slightly smaller: stricter than the spec)
    // Home screen (nothing loaded yet) for the visual check of the dark theme.
    await new Promise(r => setTimeout(r, 800));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-home.png'), (await win.webContents.capturePage()).toPNG());
    const ui331: Record<string, unknown> = {};
    Object.assign(ui331, await win.webContents.executeJavaScript(UI_BEFORE_SCRIPT));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-badcode.png'), (await win.webContents.capturePage()).toPNG());
    const [w0, h0] = win.getContentSize();
    win.setContentSize(900, h0);
    await new Promise(r => setTimeout(r, 800));
    ui331.width900 = await win.webContents.executeJavaScript(UI_WIDTH_SCRIPT);
    fs.writeFileSync(outPng.replace(/\.png$/i, '-900.png'), (await win.webContents.capturePage()).toPNG());
    win.setContentSize(w0, h0);
    await new Promise(r => setTimeout(r, 500));
    // 回到乾淨的首頁(清掉測試用的壞碼與錯誤),再跑原本的流程。
    await win.webContents.executeJavaScript(`localStorage.removeItem('poe2auto:lastCode')`);
    const reloaded = new Promise<void>(resolve => win.webContents.once('did-finish-load', () => resolve()));
    win.webContents.reload();
    await reloaded;
    await new Promise(r => setTimeout(r, 800));
    // 頁面腳本在「載入配裝、沒有目標」時暫停,讓這裡截一張導覽圖(灰色 換流派 🔒)。
    const navShot = (async () => {
      for (let i = 0; i < 1200; i++) {
        if (await win.webContents.executeJavaScript('!!window.__navShotReady').catch(() => false)) break;
        await new Promise(r => setTimeout(r, 100));
      }
      fs.writeFileSync(outPng.replace(/\.png$/i, '-nav-no-goal.png'), (await win.webContents.capturePage()).toPNG());
      await win.webContents.executeJavaScript('window.__navShotDone = true').catch(() => {});
    })();
    win.setSize(1280, 800); // outer window 1280x800 (content slightly smaller: stricter than the spec)
    await new Promise(r => setTimeout(r, 500));
    console.log('[smoke] content size before page script:', win.getContentSize().join('x'));
    const summary = await win.webContents.executeJavaScript(PAGE_SCRIPT);
    summary.sentByFiveClicks = (countLog.after ?? NaN) - (countLog.before ?? NaN);
    await navShot;
    summary.ui331 = ui331;
    const image = await win.webContents.capturePage();
    fs.writeFileSync(outPng, image.toPNG());

    // Extra screenshots of the icon views (skills and gear tabs, with a hover hint showing).
    for (const [tabName, suffix, target] of [['技能', 'skills', '.gem-icon'], ['裝備', 'items', '.doll-slot:not(.empty)'], ['天賦樹', 'tree', '.tree-canvas canvas'], ['裝備工坊', 'workshop', '.mod-pool tbody tr'], ['體檢與加強', 'checkup', '.ck-list li']] as const) {
      await win.webContents.executeJavaScript(`(async () => {
        [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '${tabName}').click();
        let el;
        for (let i = 0; i < 100 && !(el = document.querySelector('.tabs ${target}')); i++) await new Promise(r => setTimeout(r, 100));
        document.querySelector('.tabs').scrollIntoView();
        const r = el.getBoundingClientRect();
        el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height / 2 }));
        await new Promise(r => setTimeout(r, 200));
      })()`);
      await new Promise(r => setTimeout(r, suffix === 'tree' ? 2500 : 800)); // let it paint (tree icons load)
      fs.writeFileSync(outPng.replace(/\.png$/i, `-${suffix}.png`), (await win.webContents.capturePage()).toPNG());
    }
    // Support gem suggestions (main skill).
    await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '技能').click();
      for (let i = 0; i < 100 && !document.querySelector('.support-btn'); i++) await sleep(100);
      document.querySelector('.skill-group.main .support-btn, .support-btn').click();
      for (let i = 0; i < 450 && !document.querySelector('.support-report .support-list li, .support-report .error'); i++) await sleep(100);
      document.querySelector('.support-report')?.scrollIntoView();
    })()`);
    await new Promise(r => setTimeout(r, 500));
    fs.writeFileSync(outPng.replace(/.png$/i, '-supports.png'), (await win.webContents.capturePage()).toPNG());

    // Upgrade views (nearby passives, affix value, gear contribution) and the overview page.
    for (const [view, suffix] of [['數字與風險', 'ck-numbers'], ['天賦', 'ck-passives'], ['裝備與符文', 'ck-gear'], ['珠寶', 'ck-jewels'], ['護符與藥劑', 'ck-charms'], ['技能與精魂', 'ck-skills']] as const) {
      await win.webContents.executeJavaScript(`(async () => {
        const sleep = ms => new Promise(r => setTimeout(r, ms));
        [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '體檢與加強').click();
        for (let i = 0; i < 300 && !document.querySelector('.ck-subs'); i++) await sleep(100);
        [...document.querySelectorAll('.ck-subs button')].find(b => b.textContent === '${view}').click();
        await sleep(300);
        document.querySelector('.ck-detail').scrollIntoView();
      })()`);
      await new Promise(r => setTimeout(r, 600));
      fs.writeFileSync(outPng.replace(/\.png$/i, `-${suffix}.png`), (await win.webContents.capturePage()).toPNG());
    }
    await win.webContents.executeJavaScript(`(async () => {
      [...document.querySelectorAll('.side-nav button')].find(b => b.querySelector('.side-nav-label')?.textContent === '總覽').click();
      window.scrollTo(0, 0);
    })()`);
    await new Promise(r => setTimeout(r, 600));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-overview.png'), (await win.webContents.capturePage()).toPNG());

    // #334: tool settings, theme, recent pages, then the size/zoom matrix (still on the sample build, dark theme).
    summary.tourAgainAfterReload = await win.webContents.executeJavaScript(`!!document.querySelector('.tour')`);
    Object.assign(p2, await smokeSettings(win, outPng));
    summary.p2 = p2;
    summary.layout = await smokeLayout(win, outPng);
    await win.webContents.executeJavaScript(`[...document.querySelectorAll('.side-nav > button')].find(b => b.querySelector('.side-nav-label')?.textContent === '總覽').click()`);

    // The whole tree (class art, ascendancy picture, zoomed-out nodes).
    await win.webContents.executeJavaScript(`[...document.querySelectorAll('.tree-toolbar button')].find(b => b.textContent === '整棵樹')?.click()`);
    await new Promise(r => setTimeout(r, 1500));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-tree-all.png'), (await win.webContents.capturePage()).toPNG());

    // The guide window should now be open, always on top, and showing the applied plan.
    const deadline = Date.now() + 15000;
    let guide: BrowserWindow | undefined;
    while (!guide && Date.now() < deadline) {
      guide = BrowserWindow.getAllWindows().find(w => w !== win);
      if (!guide) await new Promise(r => setTimeout(r, 100));
    }
    if (guide) {
      if (guide.webContents.isLoading()) await new Promise<void>(r => guide!.webContents.once('did-finish-load', () => r()));
      summary.guideOnTop = guide.isAlwaysOnTop();
      Object.assign(summary, await guide.webContents.executeJavaScript(GUIDE_SCRIPT));
      fs.writeFileSync(outPng.replace(/\.png$/i, '-guide.png'), (await guide.webContents.capturePage()).toPNG());
    }

    // The Ctrl+C popup, fed directly (never the real clipboard; the window stays off-screen).
    if (items) {
      const code: string = await win.webContents.executeJavaScript(`document.querySelector('.import textarea')?.value ?? ''`);
      const ring = ['Item Class: Rings', 'Rarity: Rare', 'Doom Loop', 'Ruby Ring', '--------', 'Item Level: 75', '--------',
        '+25% to Fire Resistance (implicit)', '--------', '+80 to maximum Life', '+40% to Cold Resistance'].join('\n');
      const popup = await items.smokePopup(ring, code);
      if (popup) {
        summary.popupOnTop = popup.isAlwaysOnTop();
        summary.popupText = (await popup.webContents.executeJavaScript(`document.body.innerText`)).slice(0, 80);
        // The first frame of a just-shown window can fail to capture: retry briefly.
        for (let i = 0; i < 6; i++) {
          try {
            fs.writeFileSync(outPng.replace(/\.png$/i, '-popup.png'), (await popup.webContents.capturePage()).toPNG());
            summary.popupCaptured = true;
            break;
          } catch (err) {
            summary.popupCaptureError = String(err);
            await new Promise(r => setTimeout(r, 500));
          }
        }
      }
    }

    // Switch to English: the main window re-renders, the guide follows, engine messages come back in English.
    const CJK = /[一-鿿]/;
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      [...document.querySelectorAll('.lang-switch button')].find(b => b.textContent === 'EN').click();
      await sleep(300);
      const r = await window.poe2auto.importPlan({ json: '{not json' });
      return {
        enTabs: [...document.querySelectorAll('.side-nav-label')].map(b => b.textContent).join(','),
        enHtmlLang: document.documentElement.lang,
        enEngineError: r.ok ? '' : r.error,
      };
    })()`));
    if (guide) {
      await new Promise(r => setTimeout(r, 300));
      summary.enGuideTitle = guide.webContents.getTitle();
    }
    fs.writeFileSync(outPng.replace(/\.png$/i, '-en.png'), (await win.webContents.capturePage()).toPNG());

    // Open a PoB save from the top bar, then "re-import in PoB and save": the app re-analyses by itself.
    const pobFile = path.join(process.env.POE2AUTO_DOCUMENTS ?? '', 'Path of Building (PoE2)', 'Builds', 'Smoke PoB Save.xml');
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      // The language switch re-analyses the build: the button is disabled until that is done.
      for (let i = 0; i < 600 && document.querySelector('.source-menu .pop-menu-btn')?.disabled; i++) await sleep(100);
      document.querySelector('.source-menu .pop-menu-btn').click();
      for (let i = 0; i < 50 && !document.querySelector('.pob-item'); i++) await sleep(100);
      const poe2dbItem = !!document.querySelector('.poe2db-item');
      document.querySelector('.pob-item').click();
      for (let i = 0; i < 100 && ![...document.querySelectorAll('.modal .pob-list button')].some(b => b.innerText.includes('Smoke PoB Save')); i++) await sleep(100);
      const help = !!document.querySelector('.modal .pob-help');
      const pick = [...document.querySelectorAll('.modal .pob-list button')].find(b => b.innerText.includes('Smoke PoB Save'));
      if (!pick) return { pobHelp: help, pobSourceBar: 'no save in dialog: ' + JSON.stringify(await window.poe2auto.pobBuilds()).slice(0, 300) +(document.querySelector('.modal')?.innerText ?? 'no modal; pob-btn=' + !!document.querySelector('.pob-btn')).slice(0, 300) };
      pick.click();
      for (let i = 0; i < 300 && !document.querySelector('.pob-source'); i++) await sleep(100);
      const clip = await window.poe2auto.clipboardBuildCode();
      const goldCount = () => [...document.querySelectorAll('button')].filter(b => { if (!b.offsetParent) return false; const m = getComputedStyle(b).backgroundColor.match(/[\\d.]+/g); if (!m) return false; const [r, g, bl, a = 1] = m.map(Number); return a >= 0.9 && r > 150 && g > 100 && bl < 130 && r > bl + 60; }).length;
      return { pobHelp: help, pobGold: goldCount(), poe2dbBtn: poe2dbItem, clipOk: clip.ok, pobSourceBar: document.querySelector('.pob-source')?.innerText.replace(/\\s+/g, ' ') };
    })()`));
    const saved = fs.readFileSync(pobFile, 'utf8');
    fs.writeFileSync(pobFile, saved.replace(/(<Build\b[^>]*\blevel=")\d+"/, (_m, a) => a + '77"'));
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      for (let i = 0; i < 300 && !/re-analysed at|自動重新分析/.test(document.querySelector('.pob-source')?.innerText ?? ''); i++) await sleep(100);
      return { pobAutoReload: document.querySelector('.pob-source')?.innerText.replace(/\\s+/g, ' '), pobReloadLevel: document.querySelector('.character')?.innerText.replace(/\\s+/g, ' ').slice(0, 120) };
    })()`));
    fs.writeFileSync(pobFile, saved);

    // Build library: opens, ranks what is there (or explains how to compute it), keyword filter,
    // a build's details, and a pick is analysed without replacing the user's own build.
    // Never starts an update (that runs the engine for a long time).
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      document.querySelector('.source-menu .pop-menu-btn').click();
      for (let i = 0; i < 50 && !document.querySelector('.library-item'); i++) await sleep(100);
      document.querySelector('.library-item').click();
      for (let i = 0; i < 100 && !document.querySelector('.library-modal .library-row, .library-modal .library-empty'); i++) await sleep(100);
      for (let i = 0; i < 100 && !/PoB|待計算|to compute|affected|受影響/.test(document.querySelector('.library-footer')?.innerText ?? ''); i++) await sleep(100);
      const rows = document.querySelectorAll('.library-modal .library-row').length;
      const footer = document.querySelector('.library-footer')?.innerText.replace(/\\s+/g, ' ');
      // Keyword: "投射物" narrows the list.
      const chip = [...document.querySelectorAll('.kw-chip')].find(b => b.textContent.startsWith('投射物'));
      chip?.click();
      await sleep(200);
      const kwRows = document.querySelectorAll('.library-modal .library-row').length;
      const picks = document.querySelectorAll('.lib-pick').length;
      // Minion builds: those PoB cannot compute are listed apart, unranked.
      chip?.click();
      [...document.querySelectorAll('.kw-chip')].find(b => /^(召喚|Minion)/.test(b.textContent))?.click();
      await sleep(200);
      const unranked = [...document.querySelectorAll('.library-unranked .library-row')];
      const unrankedNa = unranked.length > 0 && unranked.every(r => /無法計算|n.a/.test(r.innerText));
      [...document.querySelectorAll('.kw-chip.on')].forEach(b => b.click());
      await sleep(100);
      return { libraryRows: rows, libraryFooter: footer, libraryKeywordRows: kwRows, libraryPicks: picks, libraryUnranked: unranked.length, libraryUnrankedNa: unrankedNa };
    })()`));
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-library.png'), (await win.webContents.capturePage()).toPNG());
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const row = document.querySelector('.library-modal .library-row');
      if (!row) return {};
      row.querySelector('.library-detail-btn').click();
      for (let i = 0; i < 300 && !document.querySelector('.library-detail-view .lib-gear-row'); i++) await sleep(100);
      for (let i = 0; i < 300 && !document.querySelector('.library-detail-view .lib-skills li'); i++) await sleep(100);
      // Passives: numbered in order, with the tree next to them (click one to find it).
      for (let i = 0; i < 300 && !document.querySelector('.library-detail-view .lib-tree-mini canvas'); i++) await sleep(100);
      document.querySelector('.lib-notables li.pickable')?.click();
      await sleep(300);
      return { libraryHow: !!document.querySelector('.library-detail-view .lib-how p'), libraryDetailGear: document.querySelectorAll('.lib-gear-row').length, libraryDetailSkills: document.querySelectorAll('.lib-skills li').length, libraryDetailNotables: document.querySelectorAll('.lib-notables li').length,
        libraryTreeMini: !!document.querySelector('.lib-tree-mini canvas'), libraryOrderNos: document.querySelectorAll('.library-detail-view .lib-no').length };
    })()`));
    await new Promise(r => setTimeout(r, 300));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-library-detail.png'), (await win.webContents.capturePage()).toPNG());
    await win.webContents.executeJavaScript(`document.querySelector('.lib-tree-mini')?.scrollIntoView({ block: 'start' })`);
    await new Promise(r => setTimeout(r, 500));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-library-tree.png'), (await win.webContents.capturePage()).toPNG());
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const before = document.querySelector('.character')?.innerText ?? '';
      const btn = document.querySelector('.library-detail-view .library-load') ?? document.querySelector('.library-modal .library-load');
      if (!btn) {
        document.querySelector('.library-modal header .icon').click();
        for (let i = 0; i < 20 && document.querySelector('.library-modal'); i++) await sleep(50);
        return { libraryLoaded: true, libraryClosed: !document.querySelector('.library-modal') };
      }
      const picked = document.querySelector('.lib-detail-title h2')?.innerText;
      btn.click();
      for (let i = 0; i < 300 && (document.querySelector('.character')?.innerText ?? '') === before; i++) await sleep(100);
      const loaded = (document.querySelector('.character')?.innerText ?? '') !== before;
      const banner = document.querySelector('.preview-banner')?.innerText.replace(/\\s+/g, ' ');
      const goldCount = () => [...document.querySelectorAll('button')].filter(b => { if (!b.offsetParent) return false; const m = getComputedStyle(b).backgroundColor.match(/[\\d.]+/g); if (!m) return false; const [r, g, bl, a = 1] = m.map(Number); return a >= 0.9 && r > 150 && g > 100 && bl < 130 && r > bl + 60; }).length;
      return { libraryPicked: picked, libraryLoaded: loaded, libraryClosed: !document.querySelector('.library-modal'), libraryBanner: banner, previewGold: goldCount(), previewBannerPrimaryBtns: document.querySelectorAll('.preview-banner button.primary').length };
    })()`));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-library-loaded.png'), (await win.webContents.capturePage()).toPNG());
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const back = document.querySelector('.back-own-btn');
      if (!back) return { libraryBack: 'no button' };
      const before = document.querySelector('.character')?.innerText ?? '';
      back.click();
      for (let i = 0; i < 300 && ((document.querySelector('.character')?.innerText ?? '') === before || document.querySelector('.preview-banner')); i++) await sleep(100);
      return { libraryBack: document.querySelector('.preview-banner') ? 'still preview' : (document.querySelector('.character')?.innerText ?? '').replace(/\\s+/g, ' ').slice(0, 60) };
    })()`));

    // Ascendancy in the middle of the tree: the sample turned Deadeye (Ranger ascendancy 1).
    const sampleXml = inflateSync(Buffer.from(fs.readFileSync(SAMPLE_FILE, 'utf8').trim().replace(/-/g, '+').replace(/_/g, '/'), 'base64')).toString();
    const deadeye = deflateSync(Buffer.from(sampleXml.replace(/ascendClassId="0"/, 'ascendClassId="1"')
      .replace(/ascendancyInternalId="[^"]*"/, 'ascendancyInternalId="Ranger1"'))).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const sleep = ms => new Promise(r => setTimeout(r, ms));
      const ta = document.querySelector('.import textarea');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, ${JSON.stringify(deadeye)});
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(50);
      ta.form.requestSubmit();
      for (let i = 0; i < 300 && !/Deadeye/.test(document.querySelector('.char-head, .character')?.innerText ?? ''); i++) await sleep(100);
      document.querySelector('.tree-tab').click();
      for (let i = 0; i < 100 && !document.querySelector('.tree-canvas canvas'); i++) await sleep(100);
      await sleep(500);
      [...document.querySelectorAll('.tree-toolbar button')].find(b => /整棵樹|Whole tree/.test(b.textContent))?.click();
      return { ascCharacter: document.querySelector('.character')?.innerText.split('\\n')[0] };
    })()`));
    await new Promise(r => setTimeout(r, 2500));
    fs.writeFileSync(outPng.replace(/\.png$/i, '-tree-asc.png'), (await win.webContents.capturePage()).toPNG());
    // Toolbox (ported from poe2brain): the offline tools answer, a generated filter installs into the
    // temp Documents folder without overwriting, and every tab renders.
    Object.assign(summary, await win.webContents.executeJavaScript(`(async () => {
      const call = async (fn, args) => { const r = await window.poe2auto.brain(fn, args ?? {}); if (!r.ok) throw new Error(fn + ': ' + r.error); return r.value; };
      const out = {};
      try {
        out.tbSearch = (await call('kb.search', { query: '暴擊' })).count;
        out.tbMechanic = (await call('kb.mechanic', { topic: '能量護盾' })).facts.length;
        out.tbWaystone = (await call('rx.waystone', {})).brickRegex.charLength;
        out.tbRelic = (await call('rx.relic', { mode: 'plan', goal: 'honour_cap' })).report.packedAltar.cellsUsed;
        out.tbOmens = (await call('craft.omens')).omens?.length ?? -1;
        const made = await call('filter.make', { mode: 'generate', strictness: 'semi_strict', filterName: 'Smoke Filter' });
        out.tbFilterLines = made.lines;
        const a = await call('filter.install', { id: made.id, name: 'Smoke Filter' });
        const b = await call('filter.install', { id: made.id, name: 'Smoke Filter' });
        out.tbInstall = [a.filterFileName, b.filterFileName].join(' | ');
      } catch (e) { out.toolboxError = String(e.message ?? e); }
      return out;
    })()`));
    {
      const filterDir = path.join(process.env.POE2AUTO_DOCUMENTS ?? '', 'My Games', 'Path of Exile 2');
      summary.tbFilterFiles = fs.existsSync(filterDir) ? fs.readdirSync(filterDir).filter(f => f.endsWith('.filter')).sort().join(' | ') : '';
      await win.webContents.executeJavaScript(`document.querySelector('.toolbox-btn')?.click()`);
      const tabs: string[] = [];
      const tabCount: number = await win.webContents.executeJavaScript(`(async () => { for (let k = 0; k < 50 && !document.querySelector('.tb-tab'); k++) await new Promise(r => setTimeout(r, 100)); return document.querySelectorAll('.tb-tab').length; })()`);
      for (let i = 0; i < tabCount; i++) {
        const label = await win.webContents.executeJavaScript(`(async () => {
          const sleep = ms => new Promise(r => setTimeout(r, ms));
          for (let k = 0; k < 50 && !document.querySelector('.modal.toolbox'); k++) await sleep(100);
          const b = document.querySelectorAll('.tb-tab')[${i}];
          b?.click();
          await sleep(2500);
          const body = document.querySelector('.tb-body > div:not([hidden])');
          return (b?.textContent ?? '?').trim() + ':' + (body?.innerText.length ?? 0);
        })()`);
        tabs.push(label);
        fs.writeFileSync(outPng.replace(/\.png$/i, `-toolbox-${i}.png`), (await win.webContents.capturePage()).toPNG());
      }
      summary.tbTabs = tabs.join(', ');
      await win.webContents.executeJavaScript(`document.querySelector('.modal.toolbox header .icon')?.click()`);
    }
    const englishOk = !CJK.test(summary.enTabs) && /Skills/.test(summary.enTabs) && summary.enHtmlLang === 'en'
      && /^Not a valid \.build file/.test(summary.enEngineError) && (!guide || !CJK.test(summary.enGuideTitle ?? 'x'));
    try {
      const ui = summary.ui331 as Record<string, unknown>;
      Object.assign(ui, await win.webContents.executeJavaScript(UI_AFTER_SCRIPT));
      fs.writeFileSync(outPng.replace(/\.png$/i, '-notice.png'), (await win.webContents.capturePage()).toPNG());
      const [w1, h1] = win.getContentSize();
      win.setContentSize(900, h1);
      await new Promise(r => setTimeout(r, 800));
      ui.width900Loaded = await win.webContents.executeJavaScript(UI_WIDTH_SCRIPT);
      fs.writeFileSync(outPng.replace(/\.png$/i, '-900-loaded.png'), (await win.webContents.capturePage()).toPNG());
      win.setContentSize(w1, h1);
    } catch (e) { (summary as Record<string, unknown>).ui331Error = String(e); }
    // #331 退件補證據:關於視窗(引擎面板)截圖、市集限流(429)與引擎未就緒的實機觸發。
    // 429 用假回應(不連 GGG 正式 API);引擎未就緒改成真的關閉引擎池後按「分析」。
    try {
      const ev: Record<string, unknown> = {};
      await win.webContents.executeJavaScript(`document.querySelector('.engine-badge')?.click()`);
      await new Promise(r => setTimeout(r, 400));
      ev.aboutPanel = await win.webContents.executeJavaScript(`document.querySelector('.engine-panel')?.innerText.split(String.fromCharCode(10)).filter(Boolean).join(' | ')`);
      fs.writeFileSync(outPng.replace(/\.png$/i, '-about.png'), (await win.webContents.capturePage()).toPNG());
      await win.webContents.executeJavaScript(`document.querySelector('.engine-badge')?.click()`);
      // 引擎未就緒:真的關掉引擎池,再按「分析」(輸入框內容應保留)
      if (closeEngine) {
        await closeEngine();
        const sampleCode = fs.readFileSync(SAMPLE_FILE, 'utf8').trim();
        ev.engine = await win.webContents.executeJavaScript(`(async () => {
          const sleep = ms => new Promise(r => setTimeout(r, ms));
          const ta = document.querySelector('.import textarea');
          if (!ta) return { noInput: true };
          const code = ${JSON.stringify(sampleCode)};
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(ta, code);
          ta.dispatchEvent(new Event('input', { bubbles: true }));
          await sleep(100);
          document.querySelector('.import button[type=submit]').click();
          const t = Date.now();
          while (!/engine|引擎/.test(document.querySelector('.error')?.innerText ?? '') && Date.now() - t < 15000) await sleep(100);
          return { text: document.querySelector('.error')?.innerText ?? '', kept: ta.value === code };
        })()`);
        fs.writeFileSync(outPng.replace(/\.png$/i, '-engine-down.png'), (await win.webContents.capturePage()).toPNG());
      }
      (summary as Record<string, unknown>).ev331 = ev;
    } catch (e) { (summary as Record<string, unknown>).ev331Error = String(e); }
    fs.writeFileSync(outPng.replace(/\.png$/i, '.json'), JSON.stringify(summary, null, 2));
    console.log('[smoke]', JSON.stringify(summary));
    // Every check by name, so a failure says which one.
    const p2r = (summary.p2 ?? {}) as Record<string, any>;
    const checks: Array<[string, () => unknown]> = [
      ['#334 tour: 3 steps, skip ends it, never again', () => p2r.tourSteps?.length === 3 && p2r.tourSteps.every((s: any) => s.open) && p2r.tourClosedAfterSkip && p2r.tourSeenStored === '1' && !summary.tourAgainAfterReload],
      ['#334 settings drawer: 360px, below topbar, no h-scroll, Esc/outside/X close', () => p2r.gearVisible && p2r.drawerWidth === 360 && p2r.drawerBelowTopbar && p2r.drawerNoHScroll && p2r.closedByEsc && p2r.closedByOutside && p2r.closedByX],
      ['#334 contrast theme within 1s, toast, restored to dark', () => p2r.contrastMs < 1000 && /已儲存 ✔/.test(p2r.contrastToast) && p2r.contrastBodyBg === 'rgb(0, 0, 0)' && p2r.darkRestored?.theme === 'dark' && p2r.darkRestored?.bg === 'rgb(10, 10, 10)'],
      ['#334 recent: last 3 newest first, none at start, toggle off/on', () => p2r.recentAreaBefore === false && p2r.recent4?.join() === '體檢與加強,天賦樹,裝備' && p2r.areaAfterOff === false && p2r.areaAfterOn === 3],
      ["!summary.error", () => !summary.error],
      ["#331/#333 market 429: wait text + button off", () => /官方要求等待約|asks us to wait/.test(summary.rateLimitText ?? '') && summary.rateLimitDisabled === true],
      ["#333 five rapid clicks send exactly 1 search", () => summary.sentByFiveClicks === 1],
      ["#333 Enter during cooldown sends nothing", () => (countLog.afterEnter ?? NaN) === (countLog.after ?? NaN)],
      ["#333 button shows cooldown after search", () => /再搜尋（\d）|搜尋中/.test(summary.fiveClicksBtnText ?? '') || /再搜尋（\d）/.test(summary.cooldownText ?? '')],
      ["#333 market: advanced folded, 3 filters + search", () => summary.advFolded === true && summary.visibleFilters === 4],
      ["#333 home: 3 cards, all buttons in view without scrolling", () => summary.home?.cards === 3 && summary.home?.inView === true && summary.home?.scrolls === false && summary.home?.learnMoreClosed === true],
      ["#333 overview: 4 headline cards then detail cards, fix-first line", () => summary.overviewCards >= 4 && !!summary.fixFirst],
      ["#333 stat list <= 12 rows by default", () => summary.sidebarRows <= 12],
      ["#331 engine-not-ready message", () => !(summary as any).ev331?.engine || (/計算引擎還沒準備好|calculation engine is not ready/.test((summary as any).ev331.engine.text) && (summary as any).ev331.engine.kept)],
      ["summary.hasApi", () => summary.hasApi],
      ["summary.detailLines > 0", () => summary.detailLines > 0],
      ["summary.savedPath", () => summary.savedPath],
      ["!summary.exportError", () => !summary.exportError],
      ["!summary.importError", () => !summary.importError],
      ["summary.importTargets > 0", () => summary.importTargets > 0],
      ["summary.appliedDps === summary.ownDps", () => summary.appliedDps === summary.ownDps],
      ["summary.guideOnTop", () => summary.guideOnTop],
      ["summary.guideSteps > 1", () => summary.guideSteps > 1],
      ["summary.guideProgressBefore !== summary.guideProgressAfter", () => summary.guideProgressBefore !== summary.guideProgressAfter],
      ["!summary.missingError", () => !summary.missingError],
      ["/全部點齊/.test(summary.missingSummary ?? '')", () => /全部點齊/.test(summary.missingSummary ?? '')],
      ["!summary.upgradesError", () => !summary.upgradesError],
      ["Object.values(summary.upgradeRows ?? {}).length === 2", () => Object.values(summary.upgradeRows ?? {}).length === 2],
      ["!summary.uniqueError && summary.uniqueSpecial > 0", () => !summary.uniqueError && summary.uniqueSpecial > 0],
      ["/天賦/.test(summary.adviceCards)", () => /最該先換/.test(summary.adviceCards ?? '') && /天賦/.test(summary.adviceCards ?? '')],
      ["Object.values(summary.upgradeRows as Record<string, number>)", () => Object.values(summary.upgradeRows as Record<string, number>).every(n => n > 0)],
      ["/^([1-9]\\d*)\\/\\1$/.test(summary.gemIcons)", () => /^([1-9]\d*)\/\1$/.test(summary.gemIcons)],
      ["summary.itemIcons === '8/8'", () => summary.itemIcons === '8/8'],
      ["/閃電箭矢/.test(summary.gemHint ?? '')", () => /閃電箭矢/.test(summary.gemHint ?? '')],
      ["/閃電箭矢/.test(summary.skillTitle ?? '')", () => /閃電箭矢/.test(summary.skillTitle ?? '')],
      ["/總覽,技能,裝備/.test(summary.navPages ?? '')", () => /總覽,技能,裝備/.test(summary.navPages ?? '')],
      ["summary.tradeButtons > 0", () => summary.tradeButtons > 0],
      ["summary.tradeMods > 0", () => summary.tradeMods > 0],
      ["/權重/.test(summary.tradeResult ?? '')", () => /權重/.test(summary.tradeResult ?? '')],
      ["summary.tradePrice", () => summary.tradePrice],
      ["(process.env.POE2AUTO_SMOKE_TRADE ? summary.listings > 0 : /", () => (process.env.POE2AUTO_SMOKE_TRADE ? summary.listings > 0 : /共 0 件/.test(summary.tradeSearch ?? ''))],
      ["summary.treeCanvas", () => summary.treeCanvas],
      ["/Smoke PoB Save/.test(summary.pobSaves ?? '')", () => /Smoke PoB Save/.test(summary.pobSaves ?? '')],
      ["summary.planSteps > 0", () => summary.planSteps > 0],
      ["!summary.planError", () => !summary.planError],
      ["summary.settingsGroups === 3", () => summary.settingsGroups === 3],
      ["summary.settingsRows > 20", () => summary.settingsRows > 20],
      ["summary.supportCurrent > 0", () => summary.supportCurrent > 0],
      ["summary.supportUtility >= 1", () => summary.supportUtility >= 1],
      ["summary.supportChanges > 0", () => summary.supportChanges > 0],
      ["/你的配裝/.test(summary.archetypeNote)", () => /你的配裝：攻擊/.test(summary.archetypeNote ?? '')],
      ["summary.checkupTodos > 2", () => summary.checkupTodos > 2 && !(summary.checkupErrors ?? []).length],
      ["!summary.supportError", () => !summary.supportError],
      ["summary.compareRows > 5", () => summary.compareRows > 5],
      ["/Smoke PoB Save/.test(summary.compareHead)", () => /Smoke PoB Save/.test(summary.compareHead ?? '')],
      ["!summary.compareError", () => !summary.compareError],
      ["summary.treeEditBar", () => summary.treeEditBar],
      ["summary.pobHelp", () => summary.pobHelp],
      ["summary.libraryFooter", () => summary.libraryFooter && summary.libraryClosed],
      ["summary.libraryLoaded", () => summary.libraryLoaded],
      ["summary.libraryBack", () => !summary.libraryBanner || (summary.libraryBack && summary.libraryBack !== "still preview" && summary.libraryBack !== "no button")],
      ["summary.libraryBack not 'no button'", () => !summary.libraryLoaded || summary.libraryBack !== "no button"],
      ["summary.previewGold === 1 (top-bar Analyze detected, max 1)", () => summary.previewGold === 1],
      ["summary.previewBannerPrimaryBtns == 0", () => !summary.libraryBanner || summary.previewBannerPrimaryBtns === 0],
      ["summary.pobGold === 1 (top-bar Analyze detected, max 1)", () => summary.pobGold === 1],
      ["summary.libraryDetailGear", () => !summary.libraryRows || summary.libraryDetailGear > 0],
      ["summary.libraryHow", () => !summary.libraryRows || summary.libraryHow === true],
      ["summary.libraryTreeMini", () => !summary.libraryRows || (summary.libraryTreeMini === true && summary.libraryOrderNos > 0)],
      ["summary.libraryUnrankedNa", () => !summary.libraryRows || summary.libraryUnrankedNa === true],
      ["summary.switchLocked (沒目標時換流派鎖定)", () => summary.switchLocked === true],
      ["summary.switchHint (點鎖定的換流派顯示說明、不換頁)", () => summary.switchHint === true && summary.switchStayed === true],
      ["summary.switchUnlockedAfterGoal (設目標後解鎖且進得了 .goal)", () => summary.switchUnlockedAfterGoal === true && summary.switchTabActive === true],
      ["summary.goalSteps",() => !summary.goalError && (summary.goalCands === 0 || summary.goalSteps > 0)],
      ["summary.bossRows", () => !summary.bossError && summary.bossRows === 3],
      ["summary.craftCards", () => !summary.craftError && summary.craftCards >= 1],
      ["summary.craftSolver", () => summary.craftSolverTargets > 0 && /神聖石|混沌石|崇高石/.test(summary.craftSolver ?? '')],
      ["summary.jewelIdeasDone", () => summary.jewelIdeasDone && !summary.jewelIdeasError],
      ["summary.poe2dbBtn && summary.clipOk", () => summary.poe2dbBtn && summary.clipOk],
      ["summary.pobSourceBar", () => /Smoke PoB Save/.test(summary.pobSourceBar ?? '')],
      ["summary.pobAutoReload", () => /re-analysed at|自動重新分析/.test(summary.pobAutoReload ?? '')],
      ["summary.pobReloadLevel", () => /Level 77|等級 77/.test(summary.pobReloadLevel ?? '')],
      ["/^PoB \\d+\\.\\d+/.test(summary.engineBadge ?? '')", () => /^(?:[✔ⓘ⚠✖]\s*)?PoB \d+\.\d+/.test(summary.engineBadge ?? '')],
      ["/遊戲資料版本/.test(summary.enginePanel ?? '')", () => /遊戲資料版本/.test(summary.enginePanel ?? '')],
      ["app version row", () => /Poe2Auto \d+\.\d+\.\d+/.test(summary.enginePanel ?? '') && /檢查程式更新/.test(summary.enginePanel ?? '')],
      ["toolbox calls", () => !summary.toolboxError && summary.tbSearch > 0 && summary.tbMechanic > 0 && summary.tbWaystone > 0 && summary.tbWaystone <= 50 && summary.tbRelic > 0 && summary.tbOmens > 0 && summary.tbFilterLines > 100],
      ["filter install never overwrites", () => summary.tbInstall === 'Smoke Filter.filter | Smoke Filter (2).filter' && summary.tbFilterFiles === 'Smoke Filter (2).filter | Smoke Filter.filter'],
      ["toolbox tabs render", () => /^(.+:\d+, ){3,}.+:\d+$/.test(summary.tbTabs ?? '') && (summary.tbTabs as string).split(', ').every((x: string) => Number(x.split(':').pop()) > 50)],
      ["englishOk", () => englishOk],
    ];
    const failed = checks.filter(([, f]) => !f()).map(([name]) => name);
    if (failed.length) console.log('[smoke] failed checks:', failed.join(' | '));
    const ok = failed.length === 0;
    return ok ? 0 : 1;
  } catch (err) {
    console.error('[smoke] failed:', (err as Error)?.message, (err as Error)?.stack);
    return 1;
  }
}
