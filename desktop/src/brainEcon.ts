// 物價與搬磚: currency prices, market scan, boss EV, farming strategy, arbitrage / compounding ladder,
// item price check and stash-dump triage.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Sources: poe2scout's public API (plain Poe2Auto User-Agent, no contact info) and the official trade
// site (through the app's trade rate limiter and GGG User-Agent). No poe.ninja, no session cookies.
import { app, net } from 'electron';
import * as ec from '../../core/src/brain/econ/index.ts';
import type { ZhNames } from '../../core/src/zhNames.ts';
import { gggJson } from './tradeApi.ts';
import type { TradeServer } from '../../shared/types.ts';

export interface EconContext {
  lang: () => 'zh' | 'en';
  /** Game item text (either client) -> English game text. */
  english: (v: unknown) => string | null;
  /** The app's Chinese tables (Taiwan mod patterns), for Taiwan-client item text and the tw realm. */
  zhNames: () => ZhNames;
}

type Fn = (args: Record<string, unknown>) => Promise<unknown> | unknown;

const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, lo: number, hi: number): number | undefined =>
  (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);
const realmOf = (v: unknown): TradeServer => (v === 'tw' ? 'tw' : 'intl');

// poe2scout: one request at a time, at least 400 ms apart.
let scoutChain: Promise<unknown> = Promise.resolve();
let scoutLast = 0;
function scoutGet(url: string): Promise<unknown> {
  if (!url.startsWith(ec.POE2SCOUT_API_BASE_URL + '/')) return Promise.reject(new Error('not a poe2scout URL'));
  const run = scoutChain.then(async () => {
    const wait = scoutLast + 400 - Date.now();
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    scoutLast = Date.now();
    const res = await net.fetch(url, { headers: { 'User-Agent': `Poe2Auto/${app.getVersion()}`, Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`poe2scout HTTP ${res.status}`);
    return await res.json();
  });
  scoutChain = run.catch(() => undefined);
  return run;
}

export function econExtras(ctx: EconContext): Record<string, Fn> & { craftPrices: () => Promise<Record<string, number> | null> } {
  const tools = new Map<TradeServer, ec.EconTools>();
  const get = (realm: TradeServer): ec.EconTools => {
    let t = tools.get(realm);
    if (!t) {
      const http: ec.Http = req => {
        if (req.bucket === 'scout') return scoutGet(req.url);
        const policy = req.bucket === 'trade-search' ? 'search' : req.bucket === 'trade-fetch' ? 'fetch' : req.bucket === 'trade-exchange' ? 'exchange' : 'data';
        return gggJson(realm, policy, { url: req.url, method: req.method, body: req.body }, ctx.lang());
      };
      tools.set(realm, t = new ec.EconTools({ http, realm, zhNames: ctx.zhNames() }));
    }
    return t;
  };
  const league = (a: Record<string, unknown>) => str(a.league) || undefined;
  const needItem = (v: unknown): string => {
    const t = ctx.english(v);
    if (!t) throw new Error(ctx.lang() === 'en' ? 'Paste an item (Ctrl+C in game) first.' : '請先貼上物品（遊戲內 Ctrl+C）。');
    return t;
  };

  return {
    'econ.leagues': () => get('intl').economy.listLeagues(),
    'econ.price': a => get(realmOf(a.realm)).currencyPrice(str(a.query), { league: league(a), category: str(a.category) || null }),
    'econ.search': a => get(realmOf(a.realm)).economy.searchPrices(str(a.query), league(a), { category: str(a.category) || null, limit: num(a.limit, 1, 50) ?? 20 }),
    'econ.history': a => get('intl').economy.getItemHistory(str(a.id) || str(a.query), league(a), { logCount: num(a.logCount, 1, 500) ?? 168 }),
    'econ.scan': a => get(realmOf(a.realm)).marketScan({ category: str(a.category) || null, minVolumeDivine: num(a.minVolumeDivine, 0, 1e6), league: league(a), limit: num(a.limit, 1, 100) }),
    'econ.boss': a => get(realmOf(a.realm)).bossEv({ league: league(a), encounter: str(a.encounter) || null }),
    'econ.farming': a => {
      const s = (a.buildStats && typeof a.buildStats === 'object' ? a.buildStats : null) as Record<string, unknown> | null;
      return get(realmOf(a.realm)).farmingStrategy({
        stage: str(a.stage) || undefined, budget: typeof a.budget === 'number' ? a.budget : str(a.budget) || null, focus: str(a.focus) || undefined, league: league(a),
        buildStats: s ? {
          effectiveDps: num(s.effectiveDps, 0, 1e12) ?? 0, totalEhp: num(s.totalEhp, 0, 1e9) ?? 0, physMaxHit: num(s.physMaxHit, 0, 1e9) ?? 0,
          movementSpeedMod: num(s.movementSpeedMod, 0, 10) ?? 1, lifeUnreserved: num(s.lifeUnreserved, 0, 1e7) ?? 0, energyShield: num(s.energyShield, 0, 1e7) ?? 0,
          life: num(s.life, 0, 1e7) ?? 0, chaosImmune: s.chaosImmune === true, itemRarityPct: num(s.itemRarityPct, -100, 1000) ?? null,
          ascendancyName: str(s.ascendancyName) || null, className: str(s.className) || null,
        } : null,
      });
    },
    'econ.arbitrage': a => get(realmOf(a.realm)).scanArbitrage({
      budget: typeof a.budget === 'number' ? a.budget : str(a.budget) || null, gold: num(a.gold, 0, 1e9) ?? null,
      minRoiPct: num(a.minRoiPct, 0, 1000), startingExalted: num(a.startingExalted, 0, 1e7) ?? null, goldBudget: num(a.goldBudget, 0, 1e9) ?? null,
      targetDivine: num(a.targetDivine, 0, 1e6) ?? null, liveBooks: a.liveBooks === true, league: league(a), limit: num(a.limit, 1, 50),
    }),
    'econ.parse': a => get(realmOf(a.realm)).parseItem(needItem(a.itemText)),
    'econ.priceCheck': a => get(realmOf(a.realm)).priceCheck(needItem(a.itemText), { securableOnly: a.securableOnly === true, league: league(a) }),
    'econ.triage': a => {
      const raw = typeof a.text === 'string' ? a.text.slice(0, 200_000) : '';
      const items = raw.replace(/\r/g, '').split(/\n{2,}(?=(?:Item Class|物品種類):)/).map(x => ctx.english(x)).filter((x): x is string => !!x).slice(0, 60);
      if (!items.length) throw new Error(ctx.lang() === 'en' ? 'Paste one or more items first.' : '請先貼上一件或多件物品。');
      return get(realmOf(a.realm)).triageDump(items, { minExalted: num(a.minExalted, 0, 1e6), liveTrade: a.liveTrade === true, league: league(a) });
    },
    // Live currency prices (exalted) for the craft solver; null when poe2scout can't be reached.
    craftPrices: async () => {
      try {
        const quotes = await get('intl').economy.getCurrenciesByCategory('currency', undefined, { perPage: 200 });
        const out: Record<string, number> = {};
        for (const q of quotes) if (q.exalted > 0) out[q.name] = q.exalted;
        return Object.keys(out).length ? out : null;
      } catch { return null; }
    },
  };
}
