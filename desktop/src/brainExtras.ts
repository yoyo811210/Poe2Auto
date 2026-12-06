// Offline / network features ported from poe2brain (GPL-3.0-only), callable through brain:call.
// Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import path from 'node:path';
import * as kb from '../../core/src/brain/knowledge/index.ts';
import * as rx from '../../core/src/brain/regex/index.ts';
import { looksLikeItemText, toEnglishItemText } from '../../core/src/itemText.ts';
import { gggUserAgent } from './userAgent.ts';
import { zhTables } from './items.ts';
import { filterExtras, type FilterContext } from './brainFilter.ts';
import { craftExtras } from './brainCraft.ts';
import { econExtras } from './brainEcon.ts';

export interface ExtrasContext extends Omit<FilterContext, 'lang'> {
  lang: () => 'zh' | 'en';
  /** Engine folder; the passive tree data for ascendancy views is read from its PoB copy. */
  engineDir: string;
  /** Refreshed Chinese name tables (null: use the bundled copy) for Taiwan-client item text. */
  zh: () => unknown;
}

type Fn = (args: Record<string, unknown>) => Promise<unknown> | unknown;

const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const int = (v: unknown, lo: number, hi: number, fallback: number): number =>
  (Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi ? v as number : fallback);
const optStr = (v: unknown): string | null => str(v) || null;
const strList = (v: unknown): string[] => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,，\n]/) : [])
  .filter((x): x is string => typeof x === 'string').map(x => x.trim().slice(0, 80)).filter(Boolean).slice(0, 30);
const numTable = (v: unknown): Record<string, number> | undefined => {
  if (!v || typeof v !== 'object') return undefined;
  const out: Record<string, number> = {};
  for (const [k, x] of Object.entries(v as Record<string, unknown>)) if (typeof x === 'number' && Number.isFinite(x)) out[k] = x;
  return out;
};

function need(v: unknown, what: string): string {
  const s = str(v);
  if (!s) throw new Error(`missing ${what}`);
  return s;
}

// Official GGG ladder (public, read-only). One request at a time with a gap, GGG user agent.
let ladderChain: Promise<unknown> = Promise.resolve();
const ladderHttp: kb.Http = req => {
  const run = ladderChain.then(async () => {
    const res = await fetch(req.url, { headers: { 'User-Agent': gggUserAgent(), Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    await new Promise(r => setTimeout(r, 1500));
    return body;
  });
  ladderChain = run.catch(() => undefined);
  return run;
};

export function brainExtras(ctx: ExtrasContext): Record<string, Fn> {
  kb.setTreeDataDir(path.join(ctx.engineDir, 'PathOfBuilding-PoE2', 'src', 'TreeData'));
  // Game item text (either client language) -> the English text the regex tools parse.
  const english = (v: unknown): string | null => {
    const t = str(v, 20000).replace(/\r/g, '');
    if (!t) return null;
    if (!looksLikeItemText(t)) return t;
    // A clipboard with several items (relics) is split on blank-line runs of the separator.
    return t.split(/\n{2,}(?=(?:Item Class|物品種類):)/).map(part => toEnglishItemText(part, zhTables(ctx.zh())).text).join('\n\n');
  };
  const { craftPrices, ...econFns } = econExtras({ lang: ctx.lang, english, zhNames: () => zhTables(ctx.zh()) });
  return {
    ...filterExtras(ctx),
    ...econFns,
    ...craftExtras({ lang: ctx.lang, english, prices: craftPrices }),
    // ---- Waystone / tablet / relic / vendor regexes ----
    'rx.waystone': a => {
      const ctxIn = (a.context && typeof a.context === 'object' ? a.context : {}) as Record<string, unknown>;
      return rx.buildWaystoneRegexPlan({
        stats: numTable(a.stats),
        context: a.context ? {
          className: optStr(ctxIn.className) ?? undefined, ascendancyName: optStr(ctxIn.ascendancyName) ?? undefined,
          mainSkill: optStr(ctxIn.mainSkill) ?? undefined, skills: strList(ctxIn.skills), keystones: strList(ctxIn.keystones),
        } : undefined,
        avoidKeywords: strList(a.avoid), wantKeywords: strList(a.want),
        tabletPreset: optStr(a.tabletPreset), vendorPreset: optStr(a.vendorPreset), relicPreset: optStr(a.relicPreset),
        stashWantKeywords: strList(a.stashWant), stashAvoidKeywords: strList(a.stashAvoid),
        minWaystoneDropPct: int(a.minDrop, 0, 400, 120), minPackSizePct: int(a.minPack, 0, 200, 20),
        waystoneItem: english(a.itemText), includeDangerous: a.includeDangerous === true,
      });
    },
    'rx.presets': () => ({
      tablet: Object.keys(rx.TABLET_REGEX_PRESETS), relic: Object.keys(rx.RELIC_REGEX_PRESETS), vendor: Object.keys(rx.VENDOR_REGEX_PRESETS),
      labels: rx.PRESET_LABELS, hazards: rx.KNOWN_HAZARDS,
    }),
    'rx.tablet': a => {
      const mode = (['plan', 'inspect', 'regex'] as const).find(m => m === a.mode) ?? 'plan';
      const budget = (['starter', 'mid', 'juice'] as const).find(m => m === a.budget) ?? 'mid';
      return rx.runTabletTool(mode, {
        goal: optStr(a.goal) ?? undefined, slots: int(a.slots, 1, 3, 3), budget, avoidMechanics: strList(a.avoidMechanics),
        tablet: optStr(a.tablet), itemText: english(a.itemText), tablets: strList(a.tablets), want: strList(a.want), avoid: strList(a.avoid), preset: optStr(a.preset),
      });
    },
    'rx.relic': a => {
      const mode = (['plan', 'pack', 'inspect'] as const).find(m => m === a.mode) ?? 'plan';
      return rx.runRelicTool(mode, {
        goal: optStr(a.goal) ?? undefined, altar: optStr(a.altar) ?? undefined, itemText: english(a.itemText), relic: optStr(a.relic),
        honourResCap: int(a.honourResCap, 0, 90, 75),
      });
    },
    // ---- Knowledge base ----
    'kb.search': a => kb.searchKnowledgeTool(need(a.query, 'query'), optStr(a.category), int(a.limit, 1, 50, 20)),
    'kb.mechanic': a => kb.explainMechanic(need(a.topic, 'topic'), int(a.limit, 1, 12, 6)),
    'kb.gem': a => kb.inspectGem(need(a.name, 'name')),
    'kb.base': a => kb.inspectBaseItem(need(a.name, 'name'), int(a.ilvl, 1, 100, 82)),
    'kb.unique': a => kb.inspectUnique(need(a.name, 'name')),
    'kb.augment': a => kb.inspectAugmentTool(need(a.query, 'query'), int(a.limit, 1, 30, 12)),
    'kb.keywords': a => kb.lookupKeywords(need(a.term, 'term'), int(a.limit, 1, 30, 10)),
    'kb.spectres': a => kb.findSpectres(str(a.query), int(a.limit, 1, 50, 20)),
    'kb.quests': a => kb.listQuestRewards(Number.isInteger(a.act) ? a.act as number : null),
    'kb.ascendancy': a => kb.inspectAscendancyTool({
      nameOrClass: optStr(a.name), classFilter: optStr(a.classFilter), blind: a.blind === true, diffFrom: optStr(a.diffFrom),
    }),
    'kb.treeVersions': () => kb.listTreeVersions(),
    'kb.ladder': a => kb.getLadderMeta({ http: ladderHttp, league: optStr(a.league) ?? undefined, topN: int(a.topN, 10, 200, 100), forceRefresh: a.forceRefresh === true }),
    'kb.toTraditional': a => kb.toTraditional(str(a.text, 5000)),
  };
}
