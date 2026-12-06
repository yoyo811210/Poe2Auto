// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Install planning (poe2brain filters/preview.py detect/resolve/install), as pure functions: the caller
// does the writing. Existing files are never overwritten: clashing names get a new, free name.

import path from 'node:path';
import type { SoundPack, FileToWrite } from './soundpacks.ts';
import { L, filterDirView, normRel } from './types.ts';
import type { FilterValidationReport, Localized } from './types.ts';
import { FilterValidator } from './validator.ts';

export type PlatformInfo = {
  /** process.platform-like: 'win32' | 'darwin' | 'linux' ... */
  platform: string;
  /** Home folder; on Windows pass %USERPROFILE%. */
  home: string;
};

/** Default PoE2 filter folder: Windows `%USERPROFILE%\Documents\My Games\Path of Exile 2`. */
export function defaultFilterDir(info: PlatformInfo): string {
  const plat = info.platform.toLowerCase();
  if (plat.startsWith('darwin') || plat === 'macos') return path.posix.join(info.home, 'Library', 'Application Support', 'Path of Exile 2');
  if (plat.startsWith('win')) return path.win32.join(info.home, 'Documents', 'My Games', 'Path of Exile 2');
  return path.posix.join(info.home, '.local', 'share', 'Steam', 'steamapps', 'compatdata', '2694490', 'pfx', 'drive_c', 'users', 'steamuser',
    'My Documents', 'My Games', 'Path of Exile 2');
}

/** Reject folders PoE2 / WeGame manage themselves; returns null when the folder is fine. */
export function checkInstallDir(dir: string): Localized | null {
  const parts = dir.split(/[\\/]+/).filter(Boolean);
  if (parts.some(p => p.toLowerCase() === 'wegamefilters')) {
    return L('WeGame restores files in WeGameFilters; choose the in-game filter folder of the CN client instead.',
      'WeGame 會還原 WeGameFilters 中的檔案，請選擇國服遊戲內的過濾器資料夾。');
  }
  if ((parts[parts.length - 1] ?? '').toLowerCase() === 'onlinefilters') {
    return L(`Refusing to install a local filter into '${dir}': PoE2 reserves \`onlinefilters/\` for web-synced filters.`,
      `不會把本機過濾器安裝到「${dir}」：PoE2 保留 \`onlinefilters/\` 給網站同步的過濾器。`);
  }
  return null;
}

/**
 * First free name: "name.ext", then "name (2).ext", "name (3).ext"... `exists` answers for a name
 * relative to the target folder (case-insensitive on Windows is the caller's job).
 */
export function suggestNonClashingName(name: string, exists: (name: string) => boolean): string {
  if (!exists(name)) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; i < 10_000; i++) {
    const cand = `${stem} (${i})${ext}`;
    if (!exists(cand)) return cand;
  }
  throw new Error(`No free file name for ${name}`);
}

/** Filter files may not contain these characters on Windows. */
export function sanitizeFilterName(name: string): string {
  const base = name.replace(/\.filter$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'Poe2Auto';
  return `${base}.filter`;
}

export type InstallPlan = {
  /** Folder the caller should write into (absolute). */
  targetDir: string;
  /** Final .filter file name (never an existing file). */
  filterFileName: string;
  /** Sound folder actually used (renamed when the original folder already has clashing files). */
  soundPackId: string | null;
  /** Files to create, relative to targetDir (forward slashes). None of them exists yet. */
  files: FileToWrite[];
  renamedFilter: boolean;
  renamedSoundPack: boolean;
  /** Validation of the final filter against the folder after the write. */
  validation: FilterValidationReport;
};

export type PlanInstallOptions = {
  targetDir: string;
  filterName: string;
  filterText: string;
  soundPack?: SoundPack | null;
  /** Does `relPath` (relative to targetDir, forward slashes) already exist? */
  exists: (relPath: string) => boolean;
  validator?: FilterValidator;
};

/** Plan writing a filter (+ its sound folder) without overwriting anything. Throws on a reserved folder. */
export function planFilterInstall(opts: PlanInstallOptions): InstallPlan {
  const bad = checkInstallDir(opts.targetDir);
  if (bad) throw new Error(bad.en);
  const exists = (rel: string) => opts.exists(normRel(rel));
  let filterText = opts.filterText;
  const files: FileToWrite[] = [];
  let packId: string | null = null;
  let renamedPack = false;

  if (opts.soundPack) {
    const orig = opts.soundPack.manifest.packId;
    const clash = (id: string) => opts.soundPack!.files.some(f => exists(id + f.name.slice(orig.length)));
    packId = orig;
    for (let i = 2; clash(packId); i++) packId = `${orig}_${i}`;
    if (packId !== orig) {
      renamedPack = true;
      filterText = filterText.split(`"${orig}/`).join(`"${packId}/`);
    }
    for (const f of opts.soundPack.files) {
      let contents = f.contents;
      if (renamedPack && f.name.endsWith('manifest.json') && typeof contents === 'string') {
        const m = JSON.parse(contents) as { packId: string; clips: Record<string, { relativeFilterPath: string }> };
        m.packId = packId;
        for (const c of Object.values(m.clips)) c.relativeFilterPath = c.relativeFilterPath.replace(`${orig}/`, `${packId}/`);
        contents = JSON.stringify(m, null, 2) + '\n';
      }
      files.push({ name: packId + f.name.slice(orig.length), contents });
    }
  }

  const wanted = sanitizeFilterName(opts.filterName);
  const filterFileName = suggestNonClashingName(wanted, n => exists(n));
  files.push({ name: filterFileName, contents: filterText });

  const planned = new Set(files.map(f => f.name.toLowerCase()));
  const view = filterDirView(rel => planned.has(rel.toLowerCase()) || exists(rel), opts.targetDir);
  const validation = (opts.validator ?? new FilterValidator()).validateText(filterText, { filterDir: view });
  return {
    targetDir: opts.targetDir,
    filterFileName,
    soundPackId: packId,
    files,
    renamedFilter: filterFileName !== wanted,
    renamedSoundPack: renamedPack,
    validation,
  };
}
