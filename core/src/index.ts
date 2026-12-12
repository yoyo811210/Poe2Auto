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
  if (/bad json: empty build code/i.test(msg)) return L('請先貼上或載入一個配裝。', 'Paste or load a build first.');
  if (/zlib uncompress|base64|bad json/i.test(msg)) {
    return L('無法解析這個分享碼，請確認是完整的 PoB (PoE2) 分享碼。', 'Could not read this build code. Make sure it is a complete PoB (PoE2) code.');
  }
  if (/timed out|timeout|aborted/i.test(msg)) return L('等太久沒有回應，請再試一次。', 'It took too long to respond. Please try again.');
  if (/did not start in time|worker exited|no PoB workers|not running|pool closed|engine not ready/i.test(msg)) {
    return L('計算引擎沒有正常運作，請稍候再試；一直發生的話請重新開啟程式，或在「遊戲資料版本」改用內建版本。',
      'The calculation engine is not running. Try again shortly; if it keeps happening, restart the app or switch back to the bundled engine under "Game data version".');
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
