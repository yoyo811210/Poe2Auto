export { PobWorker, type PobWorkerOptions } from './worker.ts';
export { PobPool, type PobPoolOptions } from './pool.ts';
export { tradeUrl, TRADE_HOSTS } from './trade.ts';
export { PobUpdater, parseManifest, compareVersions, engineFiles, selfTestEngine, type PobManifest, type UpdateCheck, type InstalledPob, type StageProgress, type SelfTestResult } from './pobUpdate.ts';
export { buildArtMap, artMapLooksValid, type ArtMap } from './artMap.ts';
export { buildZhNames, parseZhNames, parseZhStats, zhNamesLookValid, type ZhNames } from './zhNames.ts';
export { validatePlan, planFileName, serializePlan } from './buildPlan.ts';
export { parseBuildLink, unsupportedBuildLink, looksLikeUrl, BUILD_LINK_HOSTS, type BuildLink } from './buildLinks.ts';
export { runLibrary, readLibrary, skillTemplate, autoTemplate, entryKeywords, templateHash, type ArchetypeTemplate, type ArchetypeSkill, type LibraryEntry, type LibraryFile, type RunOptions, type RunProgress, type RunSummary, type ScenarioResult } from './libraryRunner.ts';
export { loadMigration, gemRenameMap, migrateTemplate, type Migration } from './migration.ts';
export { diffFingerprints, affectedReason, planRerun, referenceDrift, depHash, type Fingerprints, type FingerprintDiff, type ResultDeps, type AffectOptions } from './library.ts';

/** An error whose message is already written for the user (shown as-is). */
export class UserError extends Error {}

/**
 * User-facing message for an engine error (shown in the UI). The engine marks messages written
 * for the user with a leading "!" (see engine/worker.lua userError).
 */
export function friendlyError(err: Error, lang: 'zh' | 'en' = 'zh'): string {
  const L = (zh: string, en: string) => (lang === 'en' ? en : zh);
  // Lua errors carry "file.lua:123: " locations; strip them.
  const msg = err.message.replace(/^[^\n]*?\.lua:\d+: /, '');
  if (err instanceof UserError) return msg;
  if (msg.startsWith('!')) return msg.slice(1).split('\n')[0];
  // Messages the engine already wrote for people (they start with a non-ASCII letter, or are tagged).
  if (/bad json: empty build code/i.test(msg)) return L('輸入框是空的，沒有東西可以分析。請貼上 Path of Building (PoE2) 的分享碼或 pobb.in 連結，或按「試用範例配裝」。', 'The box is empty, so there is nothing to analyse. Paste a Path of Building (PoE2) code or a pobb.in link, or press "Try a sample build".');
  if (/zlib uncompress|base64|bad json/i.test(msg)) {
    return L('分享碼讀不出來（格式不對或被截斷）。請確認是 Path of Building (PoE2) 產生的完整碼，或換成 pobb.in 連結再試；你貼的內容還留在輸入框。', 'The build code could not be read (wrong format or cut off). Make sure it is a complete code from Path of Building (PoE2), or use a pobb.in link instead; what you pasted is still in the box.');
  }
  if (/timed out|timeout|aborted/i.test(msg)) return L('等太久沒有回應，請再試一次。', 'It took too long to respond. Please try again.');
  if (/did not start in time|worker exited|no PoB workers|not running|pool closed|engine not ready/i.test(msg)) {
    return L('計算引擎還沒準備好（可能正在啟動或剛更新）。請等幾秒再按一次「分析」；一直發生的話請重新開啟程式，或在「遊戲資料版本」改用內建版本。',
      'The calculation engine is not ready yet (it may still be starting or just updated). Wait a few seconds and press "Analyze" again; if it keeps happening, restart the app or switch back to the bundled engine under "Game data version".');
  }
  if (/net::|ENOTFOUND|ECONNRESET|ECONNREFUSED|EAI_AGAIN|fetch failed|getaddrinfo|socket hang up/i.test(msg)) {
    return L('連不上網路或對方的伺服器，請檢查網路後再試。', 'Could not reach the server. Check your internet connection and try again.');
  }
  if (/GitHub 403|rate limit/i.test(msg)) return L('GitHub 暫時拒絕查詢（次數限制），請過一陣子再試。', 'GitHub is refusing requests for now (rate limit). Try again later.');
  if (/checksum|sha-?256/i.test(msg)) return L('下載的檔案驗證失敗，已丟棄，請再試一次。', 'The download failed verification and was discarded. Please try again.');
  if (/no installer|nothing to install/i.test(msg)) return L('這個版本沒有可安裝的檔案。', 'This release has nothing to install.');
  if (/bad url|bad server/i.test(msg)) return L('不支援的網址或伺服器。', 'Unsupported address or server.');
  return L('發生錯誤：', 'Something went wrong: ') + msg.split('\n')[0];
}

/** Build codes are often pasted with line breaks or spaces; strip them. */
export function cleanBuildCode(input: string): string {
  return input.trim().replace(/\s+/g, '');
}
