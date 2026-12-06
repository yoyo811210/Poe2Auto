// Features ported from poe2brain (GPL-3.0-only).
// Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// One IPC channel, `brain:call`, with a whitelist of functions: engine (PoB) commands run in the
// worker pool; the offline ones (knowledge base, regexes, crafting, filters) run here in the main
// process on the bundled data in resources/brain.
import { ipcMain } from 'electron';
import type { PobPool } from '../../core/src/index.ts';
import { cleanBuildCode } from '../../core/src/index.ts';
import { setBrainDataDir } from '../../core/src/brain/db.ts';
import type { IpcResult } from '../../shared/types.ts';

export interface BrainContext {
  pool: () => PobPool | undefined;
  handle: <T>(fn: () => Promise<T>) => Promise<IpcResult<T>>;
  lang: () => 'zh' | 'en';
  dataDir: string;
  /** Extra functions (offline modules, prices, filters) added by other files. */
  extra?: Record<string, (args: Record<string, unknown>) => Promise<unknown> | unknown>;
}

const skillIndex = (v: unknown): number | undefined => (Number.isInteger(v) && (v as number) > 0 && (v as number) < 500 ? v as number : undefined);

function needCode(code: unknown): string {
  if (typeof code !== 'string' || code.length < 10) throw new Error('bad json: empty build code');
  return cleanBuildCode(code);
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? v as T : fallback);

export function registerBrainIpc(ctx: BrainContext): void {
  setBrainDataDir(ctx.dataDir);
  const pool = () => {
    const p = ctx.pool();
    if (!p) throw new Error('engine not ready');
    return p;
  };
  const engine: Record<string, (a: Record<string, unknown>) => Promise<unknown>> = {
    // De-inflation audit + hardcore risks + bottlenecks.
    audit: a => pool().call('audit', { code: needCode(a.code), mainSkill: skillIndex(a.mainSkill) }, { timeoutMs: 300_000 }),
    // Rune / soul core optimiser and gap filler.
    runes: a => pool().call('optimize_runes', {
      code: needCode(a.code), mainSkill: skillIndex(a.mainSkill),
      objective: pick(a.objective, ['gaps', 'balanced', 'dps', 'ehp'] as const, 'balanced'), assumeSockets: a.assumeSockets !== false,
    }, { timeoutMs: 600_000 }),
    // Skill / support contributions, spirit knapsack, prune candidates, weapon-set points.
    insights: a => pool().call('build_insights', {
      code: needCode(a.code), mainSkill: skillIndex(a.mainSkill), objective: pick(a.objective, ['balanced', 'dps', 'ehp'] as const, 'balanced'),
    }, { timeoutMs: 600_000 }),
  };
  ipcMain.handle('brain:call', (_e, fn: unknown, args: unknown) => ctx.handle(async () => {
    const name = typeof fn === 'string' ? fn : '';
    const a = (args && typeof args === 'object' ? args : {}) as Record<string, unknown>;
    const f = engine[name] ?? ctx.extra?.[name];
    if (!f || !Object.prototype.hasOwnProperty.call(engine[name] ? engine : ctx.extra ?? {}, name)) throw new Error(`unknown function: ${name}`);
    return await f(a);
  }));
}
