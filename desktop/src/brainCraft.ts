// 做裝求解: crafting odds, the optimal (MDP) crafting policy with cost percentiles, "what next" for an
// item in hand, sweet-spot item levels, omens and the craft-for-profit scan.
// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
import * as cr from '../../core/src/brain/craft/index.ts';
import { parseClipboardItem } from '../../core/src/brain/regex/index.ts';

export interface CraftContext {
  lang: () => 'zh' | 'en';
  /** Game item text (either client) -> English game text. */
  english: (v: unknown) => string | null;
  /** Live currency prices in exalted from poe2scout (only when the user asks for live prices). */
  prices?: () => Promise<cr.PriceInput | null>;
}

type Fn = (args: Record<string, unknown>) => Promise<unknown> | unknown;

const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v: unknown, lo: number, hi: number): number | undefined =>
  (typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? v : undefined);

/** Targets: plain mod text / names, or {query|mod, max_display_tier}. */
function targets(v: unknown): cr.TargetInput[] {
  const list = Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[\n,，;；]/) : [];
  const out: cr.TargetInput[] = [];
  for (const x of list.slice(0, 6)) {
    if (typeof x === 'string' && x.trim()) out.push(x.trim().slice(0, 120));
    else if (x && typeof x === 'object') {
      const o = x as Record<string, unknown>;
      const q = str(o.query, 120) || str(o.mod, 120);
      if (q) out.push({ query: q, max_display_tier: num(o.maxTier, 1, 20) ?? null });
    }
  }
  return out;
}

export function craftExtras(ctx: CraftContext): Record<string, Fn> {
  function item(v: unknown): cr.ParsedCraftItem | null {
    const text = ctx.english(v);
    if (!text) return null;
    const p = parseClipboardItem(text);
    if (!p.baseType) throw new Error(ctx.lang() === 'en' ? 'Could not read the item text.' : '讀不出這件物品的文字。');
    return {
      baseType: p.baseType, itemLevel: p.itemLevel, rarity: p.rarity, corrupted: p.corrupted,
      mods: p.mods.map(m => ({ rawText: m.rawText, domain: m.domain, affixSide: m.affixSide === 'prefix' || m.affixSide === 'suffix' ? m.affixSide : null, affixName: m.affixName, displayTier: m.displayTier, values: m.values })),
    };
  }
  // CraftError carries {zh, en}; show it in the UI language.
  const wrap = (f: Fn): Fn => async a => {
    try { return await f(a); } catch (e) {
      const text = (e as { text?: { zh: string; en: string } }).text;
      throw new Error(text ? (ctx.lang() === 'en' ? text.en : text.zh) : (e as Error).message);
    }
  };
  // Reference prices unless the page asks for live ones (a network request to poe2scout).
  const prices = async (a: Record<string, unknown>) => (a.livePrices === true && ctx.prices ? await ctx.prices().catch(() => null) : null);

  return {
    'craft.odds': wrap(async a => cr.craftOdds({
      base: str(a.base) || item(a.itemText)?.baseType || '', ilvl: num(a.ilvl, 1, 100), lever: str(a.lever) || null,
      target: targets(a.target), omen: str(a.omen) || null, item: item(a.itemText), prices: await prices(a),
    })),
    'craft.plan': wrap(async a => {
      const run = async (target: cr.TargetInput[]) => cr.craftPlan({
        base: str(a.base) || null, ilvl: num(a.ilvl, 1, 100), target, buyExalted: num(a.buyExalted, 0, 1e7) ?? null,
        baseCostExalted: num(a.baseCostExalted, 0, 1e6), item: item(a.itemText), sims: 3000, prices: await prices(a),
      });
      let list = targets(a.target);
      if (a.lenient !== true) return run(list);
      // Targets copied from a build's item: a value this base cannot roll is retried without the number
      // (the mod at any tier), and a mod the base cannot roll at all is left out and reported.
      const dropped: string[] = [];
      const original = new Map<string, string>();
      for (let i = 0; i < 12; i++) {
        try {
          const r = await run(list);
          return dropped.length ? { ...r, droppedTargets: dropped } : r;
        } catch (e) {
          const en = (e as { text?: { en: string } }).text?.en ?? '';
          const m = /target '(.+?)'/.exec(en) ?? /^Target '(.+?)'/.exec(en);
          const bad = m?.[1];
          const text = (x: cr.TargetInput): string => (typeof x === 'string' ? x : 'query' in x ? String(x.query) : '');
          const at = bad ? list.findIndex(x => text(x) === bad) : -1;
          if (at < 0) throw e;
          const q = text(list[at]);
          const plain = q.replace(/[+-]?\d+(?:\.\d+)?%?/g, '').replace(/\s+/g, ' ').trim();
          if (plain && plain !== q) { original.set(plain, original.get(q) ?? q); list = list.map((x, j) => (j === at ? plain : x)); }
          else { dropped.push(original.get(q) ?? q); list = list.filter((_, j) => j !== at); }
          if (!list.length) throw e;
        }
      }
      return run(list);
    }),
    'craft.next': wrap(async a => {
      const it = item(a.itemText);
      if (!it) throw new Error(ctx.lang() === 'en' ? 'Paste the item (Ctrl+C in game) first.' : '請先貼上物品（遊戲內 Ctrl+C）。');
      return cr.craftNext(it, targets(a.target), { buyPriceEx: num(a.buyExalted, 0, 1e7), prices: await prices(a) });
    }),
    'craft.sweetspot': wrap(a => cr.craftSweetspot(str(a.base), targets(a.target))),
    'craft.omens': wrap(async a => cr.craftOmens({ prices: await prices(a) })),
    'craft.profit': wrap(async a => cr.scanCraftProfit({ maxBudgetDivine: num(a.maxBudgetDivine, 0, 1e5), prices: await prices(a) })),
    // Exchange rates for the toolbox's display currency (reference table, or live poe2scout prices on request).
    'craft.rates': wrap(async a => {
      const ref = cr.getReferenceCraftingPrices();
      const live = await prices(a);
      const pick = (name: string, slug: string): number | undefined => {
        const v = typeof live === 'function' ? live(name) ?? live(slug) : live ? live[name] ?? live[slug] : undefined;
        return v && v > 0 ? v : undefined;
      };
      const divine = pick('Divine Orb', 'divine'), chaos = pick('Chaos Orb', 'chaos');
      return { divineExalted: divine ?? ref['Divine Orb'] ?? 450, chaosExalted: chaos ?? ref['Chaos Orb'] ?? 12, live: !!(divine && chaos) };
    }),
  };
}
