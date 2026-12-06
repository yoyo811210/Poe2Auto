// 過濾器工坊: generate / restyle / validate / heal loot filters and install them into the game's
// filter folder (Documents\My Games\Path of Exile 2) without ever overwriting a file.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import fs from 'node:fs';
import path from 'node:path';
import { shell } from 'electron';
import * as flt from '../../core/src/brain/filter/index.ts';

export interface FilterContext {
  lang: () => 'zh' | 'en';
  /** The game's filter folder; undefined while smoke testing (nothing may be written then). */
  filterDir: () => string | undefined;
  /** Plain-UA text fetch (NeverSink's filters on GitHub). */
  fetchText: (url: string) => Promise<string>;
}

type Fn = (args: Record<string, unknown>) => Promise<unknown> | unknown;

const MAX_TEXT = 4_000_000;
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function pobInput(v: unknown): flt.PobFilterInput | null {
  if (!v || typeof v !== 'object') return null;
  const b = v as Record<string, unknown>;
  return {
    className: str(b.className) || null, ascendancyName: str(b.ascendancyName) || null, level: num(b.level),
    mainSkill: str(b.mainSkill) || null,
    equippedBases: Array.isArray(b.equippedBases) ? b.equippedBases.filter((x): x is string => typeof x === 'string').slice(0, 20) : [],
    armour: num(b.armour), evasion: num(b.evasion), energyShield: num(b.energyShield),
    fireResist: num(b.fireResist), coldResist: num(b.coldResist), lightningResist: num(b.lightningResist), chaosResist: num(b.chaosResist),
  };
}

/** Name for the filter / sound folder: letters, digits, CJK, dash, underscore, space. */
function cleanName(v: unknown, fallback: string): string {
  const s = str(v, 60).replace(/\.filter$/i, '').replace(/[^\p{L}\p{N}_\- ]/gu, '_').trim();
  return s || fallback;
}

function relExists(dir: string) {
  return (rel: string) => fs.existsSync(path.join(dir, ...rel.split('/')));
}

export function filterExtras(ctx: FilterContext): Record<string, Fn> {
  // Generated filters stay here until installed or replaced (sound packs are binary).
  const made = new Map<string, flt.WorkshopResult>();
  let seq = 0;

  function summary(id: string, w: flt.WorkshopResult) {
    const { filterText, ...rest } = w.result;
    return {
      id, result: rest, lines: filterText.split('\n').length, bytes: Buffer.byteLength(filterText),
      themeId: w.theme?.id ?? null, cvdAudit: w.cvdAudit,
      soundPackId: w.soundPack?.manifest.packId ?? null,
      files: w.files.map(f => ({ name: f.name, bytes: typeof f.contents === 'string' ? Buffer.byteLength(f.contents) : f.contents.byteLength })),
      previewHtml: w.theme ? flt.renderFilterPreviewHtml(w.theme, { result: w.result, soundPack: w.soundPack, lang: ctx.lang() }) : null,
    };
  }

  async function make(a: Record<string, unknown>) {
    const restyle = a.mode === 'restyle';
    const strictness = str(a.strictness) || 'semi_strict';
    const name = cleanName(a.filterName, restyle ? `Poe2Auto_NeverSink_${strictness}` : `Poe2Auto_${strictness}`);
    const build = pobInput(a.build);
    const common: flt.WorkshopGenerateOptions = {
      strictness, theme: str(a.theme) || null, look: str(a.look, 400) || null,
      cvdSafe: typeof a.cvdSafe === 'string' || typeof a.cvdSafe === 'boolean' ? a.cvdSafe : null,
      soundStyle: str(a.soundStyle) || null, warmNightMode: a.warmNightMode === true,
      soundPackId: str(a.soundStyle) && str(a.soundStyle) !== 'none' ? `poe2auto_${name.replace(/[^\w-]/g, '_').toLowerCase()}` : null,
      buildContext: build ? flt.buildFilterContextFromPob(build) : null,
      filterName: name,
    };
    const sourceText = typeof a.sourceText === 'string' && a.sourceText.trim() ? a.sourceText.slice(0, MAX_TEXT) : null;
    const w = restyle
      ? await flt.workshopRestyle({ ...common, sourceText, sourceName: str(a.sourceName) || null, fetchText: ctx.fetchText, baseOnly: a.baseOnly !== false })
      : await flt.workshopGenerate(common);
    const id = `f${++seq}`;
    made.clear(); // keep only the latest (sound packs can be several MB)
    made.set(id, w);
    return summary(id, w);
  }

  function get(id: unknown): flt.WorkshopResult {
    const w = made.get(str(id));
    if (!w) throw new Error(ctx.lang() === 'en' ? 'That filter is gone; generate it again.' : '這個過濾器已經不在了，請重新產生。');
    return w;
  }

  return {
    'filter.presets': () => flt.filterPresets(),
    'filter.make': make,
    'filter.text': a => get(a.id).result.filterText,
    'filter.validate': a => {
      const text = typeof a.text === 'string' ? a.text.slice(0, MAX_TEXT) : '';
      const dir = ctx.filterDir();
      const report = flt.workshopValidate(text, dir && fs.existsSync(dir) ? flt.filterDirView(relExists(dir), dir) : null);
      return { report, groups: flt.groupDiagnostics(report) };
    },
    'filter.heal': a => {
      const text = typeof a.text === 'string' ? a.text.slice(0, MAX_TEXT) : '';
      const dir = ctx.filterDir();
      return flt.workshopHeal(text, dir && fs.existsSync(dir) ? flt.filterDirView(relExists(dir), dir) : null);
    },
    'filter.folder': () => ({ dir: ctx.filterDir() ?? null, exists: !!ctx.filterDir() && fs.existsSync(ctx.filterDir()!) }),
    'filter.openFolder': async () => {
      const dir = ctx.filterDir();
      if (!dir || !fs.existsSync(dir)) throw new Error(ctx.lang() === 'en' ? 'The game filter folder was not found.' : '找不到遊戲的過濾器資料夾。');
      await shell.openPath(dir);
      return true;
    },
    // Writes the .filter (and its sound folder) into the game folder. Never overwrites: clashing
    // names get " (2)" / "_2". Only new files are created.
    'filter.install': a => {
      const w = get(a.id);
      const dir = ctx.filterDir();
      if (!dir) throw new Error('filter install is disabled here');
      if (!fs.existsSync(dir)) throw new Error(ctx.lang() === 'en' ? `The game filter folder was not found: ${dir}` : `找不到遊戲的過濾器資料夾：${dir}`);
      const plan = flt.planFilterInstall({
        targetDir: dir, filterName: cleanName(a.name, w.result.filterName), filterText: w.result.filterText,
        soundPack: w.soundPack, exists: relExists(dir),
      });
      const written: string[] = [];
      for (const f of plan.files) {
        const target = path.resolve(dir, ...f.name.split('/'));
        if (!target.startsWith(path.resolve(dir) + path.sep)) throw new Error(`bad file name: ${f.name}`);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, f.contents, { flag: 'wx' }); // wx: fail rather than overwrite
        written.push(f.name);
      }
      return {
        targetDir: dir, filterFileName: plan.filterFileName, soundPackId: plan.soundPackId, written,
        renamedFilter: plan.renamedFilter, renamedSoundPack: plan.renamedSoundPack,
        errors: plan.validation.diagnostics.filter(d => d.severity === 'error').length,
      };
    },
  };
}
