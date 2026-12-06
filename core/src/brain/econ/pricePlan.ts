// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Smart affix prioritization and progressive query relaxation for PoE2 price checks (trade/price_plan.py).
import type { Ee2Bundle } from './ee2.ts';
import { ee2 } from './ee2.ts';
import {
  DISCRETE_EXACT_MIN_RE, buildItemQuerySkeleton, buildItemTradeQuery, capUnauthStatGroups, matchItemTradeMods, toTradeStatGroup,
} from './statMatcher.ts';
import type { MatchedStat, TradeSearchBody, TradeStatGroup } from './statMatcher.ts';
import type { ParsedItem, ParsedMod } from './types.ts';
import { type Text, sortedJson, t } from './util.ts';

export const USES_REMAINING_TRADE_ID = 'pseudo.pseudo_number_of_uses_remaining';

const TABLET_FALLBACK_TOP_RE = /(?:quantity of items found|rarity of items found|monster rarity|pack size|rare monsters|waystones? found|wombgifts?|hiveblood|simulacrum splinters?|logbooks?|runic monsters?|verisium|omens?|additional reroll|tribute|additional breach|dropped by map boss)/i;
const TABLET_FALLBACK_HIGH_RE = /(?:effectiveness|experience|chance to contain .+ boss|additional random modifiers?|defer|cost to reroll|abyssal depths|desecrated)/i;
const TABLET_FALLBACK_LOW_RE = /(?:gold found|chance to contain|rare chests?|rogue exile|summoning circle|shrines?)/i;
const GEAR_FILLER_RE = /(?:light radius|thorns|reflects?\s+#|reduced attribute requirements?|stun threshold|stun (?:and block )?recovery|block recovery|gain # (?:life|mana) per (?:enemy killed|kill)|regenerate #(?:\.\d+)? life per second|flask charges?|charm charges?|knockback|chance to flee|gold found|freeze threshold|electrocute threshold|ailment threshold|daze)/i;
const GEAR_TOP_DRIVER_RE = /(?:increased movement speed|to spirit|critical hit chance|critical damage bonus|increased attack speed|increased cast speed|gain #% of damage as extra|to maximum life|to maximum energy shield|increased energy shield|to chaos resistance|increased physical damage|adds # to # .+ damage|rarity of items found|maximum honour|honour resistance|merchants? have # additional|bosses drop # additional|quantity of relics)/i;
const GEAR_SECONDARY_RE = /(?:to (?:fire|cold|lightning|all elemental) resistance|to (?:strength|dexterity|intelligence|all attributes)|to maximum mana|increased spell damage|increased elemental damage|increased (?:attack|projectile|lightning|cold|fire|chaos|minion) damage|evasion rating|armour|block chance|area of effect|skill effect duration|minion (?:maximum life|attack and cast speed))/i;

export interface ScoredItemMod {
  mod: ParsedMod;
  matched: MatchedStat;
  /** 4=uses anchor, 3=top driver, 2=high/secondary, 1=mid/tertiary, 0=filler */
  tier: number;
  score: number;
  reason: string;
  isUsesAnchor: boolean;
  affixSide: string | null;
}

export const displayLabel = (sm: ScoredItemMod): string => sm.mod.rawText.trim() || sm.matched.ref;

export interface PriceQueryStep {
  strategy: string;
  payload: TradeSearchBody;
  matchedFilters: string[];
  droppedFilters: string[];
  rollTolerance: number;
}

export interface PriceCheckPlan { steps: PriceQueryStep[]; extraWarnings: Text[]; scoredMods: ScoredItemMod[] }

/**
 * Optional hook into the tablet knowledge catalog (owned by another module). Given a tablet item and
 * one of its explicit mods, return the catalog value tags (top_tier / high_value / mid_value /
 * low_value / utility), the roll quality 0-100 and the affix side, or null when no catalog hit.
 * Without a hook the regex fallback is used (same as poe2brain when the catalog is unavailable).
 */
export type TabletModClassifier = (item: ParsedItem, mod: ParsedMod) => { valueTags: string[]; rollQuality: number | null; affixSide: string | null } | null;

const mk = (mod: ParsedMod, matched: MatchedStat, tier: number, score: number, reason: string, affixSide: string | null, isUsesAnchor = false): ScoredItemMod =>
  ({ mod, matched, tier, score, reason, affixSide, isUsesAnchor });

const prefixSuffix = (mod: ParsedMod): string | null => mod.affixSide === 'prefix' || mod.affixSide === 'suffix' ? mod.affixSide : null;

function scoreTabletMod(item: ParsedItem, mod: ParsedMod, matched: MatchedStat, classifier: TabletModClassifier | undefined): ScoredItemMod {
  if (matched.tradeIds.includes(USES_REMAINING_TRADE_ID) || matched.ref.toLowerCase().includes('uses remaining')) {
    return mk(mod, matched, 4, 100, 'uses_remaining', 'implicit', true);
  }
  const hit = classifier ? classifier(item, mod) : null;
  if (hit) {
    const tags = new Set(hit.valueTags);
    const rq = hit.rollQuality !== null ? hit.rollQuality / 100 : 0.5;
    if (tags.has('top_tier')) return mk(mod, matched, 3, 90 + 10 * rq, 'tablet:top_tier', hit.affixSide);
    if (tags.has('high_value')) return mk(mod, matched, 2, 70 + 10 * rq, 'tablet:high_value', hit.affixSide);
    if (tags.has('mid_value')) return mk(mod, matched, 1, 45 + 10 * rq, 'tablet:mid_value', hit.affixSide);
    return mk(mod, matched, 0, 15 + 5 * rq, tags.has('low_value') ? 'tablet:low_value' : 'tablet:utility', hit.affixSide);
  }
  const text = `${mod.rawText} ${matched.ref}`;
  const side = prefixSuffix(mod);
  if (TABLET_FALLBACK_TOP_RE.test(text)) return mk(mod, matched, 3, 88, 'tablet:top_tier', side);
  if (TABLET_FALLBACK_HIGH_RE.test(text)) return mk(mod, matched, 2, 68, 'tablet:high_value', side);
  if (TABLET_FALLBACK_LOW_RE.test(text)) return mk(mod, matched, 0, 14, 'tablet:low_value', side);
  return mk(mod, matched, 1, 42, 'tablet:mid_value', side);
}

function scoreGearMod(mod: ParsedMod, matched: MatchedStat, tradeCategory: string | null): ScoredItemMod {
  const side = prefixSuffix(mod);
  let tierBonus = mod.displayTier !== null && mod.displayTier <= 2 ? 3 : 0;
  if (mod.domain === 'desecrated') tierBonus += 2;
  if (mod.domain === 'fractured') return mk(mod, matched, 3, 98 + tierBonus, 'fractured', side);
  const rawAndRef = `${mod.rawText} ${matched.ref}`;
  if (matched.discreteExact || DISCRETE_EXACT_MIN_RE.test(rawAndRef)) return mk(mod, matched, 3, 95 + tierBonus, 'discrete_breakpoint', side);
  if (GEAR_FILLER_RE.test(matched.ref) || GEAR_FILLER_RE.test(mod.rawText)) return mk(mod, matched, 0, 10, 'filler', side);
  if (GEAR_TOP_DRIVER_RE.test(matched.ref) || GEAR_TOP_DRIVER_RE.test(mod.rawText)) {
    const low = matched.ref.toLowerCase();
    let base = 86;
    if (low.includes('movement speed')) base = tradeCategory === 'armour.boots' ? 94 : 86;
    else if (low.includes('to spirit')) base = 93;
    else if (low.includes('critical') || low.includes('attack speed') || low.includes('cast speed')) base = 88;
    else if (low.includes('honour') || low.includes('relic') || low.includes('merchants')) base = tradeCategory === 'sanctum.relic' ? 90 : 84;
    return mk(mod, matched, 3, base + tierBonus, 'core_driver', side);
  }
  if (GEAR_SECONDARY_RE.test(matched.ref) || GEAR_SECONDARY_RE.test(mod.rawText)) {
    const base = matched.ref.toLowerCase().includes('resistance') ? 72 : 67;
    return mk(mod, matched, 2, base + tierBonus, 'secondary_driver', side);
  }
  return mk(mod, matched, 1, 42 + tierBonus, 'tertiary', side);
}

/** Score all matched mods on `item` into value tiers (0=filler .. 3=top driver, 4=anchor). */
export function scoreItemMods(
  item: ParsedItem,
  matchedPairs: ReadonlyArray<readonly [ParsedMod, MatchedStat]>,
  o: { tradeCategory: string | null; tabletClassifier?: TabletModClassifier },
): ScoredItemMod[] {
  return matchedPairs.map(([mod, matched]) => o.tradeCategory === 'map.tablet'
    ? scoreTabletMod(item, mod, matched, o.tabletClassifier)
    : scoreGearMod(mod, matched, o.tradeCategory));
}

interface SelectionArgs {
  selectedMods: readonly ScoredItemMod[];
  allMods: readonly ScoredItemMod[];
  strategy: string;
  status: string;
  rollTolerance: number;
  collapseToExplicit: boolean;
  maxPriceExalted: number | null;
  usesMin: number | null;
  usesMax: number | null;
  dropRuneSockets: boolean;
  bundle: Ee2Bundle;
}

function buildPayloadForSelection(item: ParsedItem, a: SelectionArgs): PriceQueryStep {
  const fuzzyPct = Math.max(0, (1 - a.rollTolerance) * 100);
  const sk = buildItemQuerySkeleton(item, {
    status: a.status, rollTolerance: a.rollTolerance, collapseToExplicit: a.collapseToExplicit,
    maxPriceExalted: a.maxPriceExalted, dropRuneSockets: a.dropRuneSockets, bundle: a.bundle,
  });
  const extra: TradeStatGroup[] = [];
  const selected = new Set(a.selectedMods);
  const matchedLabels: string[] = [];
  const droppedLabels: string[] = [];
  for (const sm of a.allMods) {
    if (!selected.has(sm)) { droppedLabels.push(`${displayLabel(sm)} (${sm.reason})`); continue; }
    let built;
    if (sm.isUsesAnchor) {
      if (a.usesMin === null && a.usesMax === null) { droppedLabels.push(`${displayLabel(sm)} (relaxed)`); continue; }
      built = toTradeStatGroup(sm.matched, { minOverride: a.usesMin, maxOverride: a.usesMax });
      if (a.usesMin !== null && a.usesMax !== null) matchedLabels.push(`${a.usesMin}-${a.usesMax} uses remaining`);
      else if (a.usesMin !== null) matchedLabels.push(`>=${a.usesMin} uses remaining`);
      else matchedLabels.push(`<=${a.usesMax} uses remaining`);
    } else {
      built = toTradeStatGroup(sm.matched, { fuzzyPct });
      matchedLabels.push(displayLabel(sm));
    }
    if (built.kind === 'single') sk.andFilters.push(built.filter);
    else extra.push(built.group);
  }
  capUnauthStatGroups(sk.andFilters, extra);
  sk.query.stats.push(...extra);
  if (Object.keys(sk.filtersBlock).length) sk.query.filters = sk.filtersBlock;
  return { strategy: a.strategy, payload: { query: sk.query, sort: { price: 'asc' } }, matchedFilters: matchedLabels, droppedFilters: droppedLabels, rollTolerance: a.rollTolerance };
}

function selectTopSynergy(ranked: readonly ScoredItemMod[], isTablet: boolean): ScoredItemMod[] {
  if (ranked.length <= 2) return [...ranked];
  if (isTablet) {
    const p = ranked.find(m => m.affixSide === 'prefix' && m.tier >= 1);
    const s = ranked.find(m => m.affixSide === 'suffix' && m.tier >= 1);
    if (p && s) return [p, s];
  }
  return ranked.slice(0, 2);
}

export interface PlanOptions {
  status?: string;
  rollTolerance?: number;
  collapseToExplicit?: boolean;
  maxPriceExalted?: number | null;
  bundle?: Ee2Bundle;
  tabletClassifier?: TabletModClassifier;
}

/**
 * Build an ordered, deduplicated ladder of Trade2 price-check queries. Liquid items succeed on step 1;
 * sparse Rare gear and Precursor Tablets prune filler first and progressively relax.
 */
export function buildPriceCheckPlan(item: ParsedItem, o: PlanOptions = {}): PriceCheckPlan {
  const bundle = o.bundle ?? ee2();
  const status = o.status ?? 'securable';
  const rollTolerance = o.rollTolerance ?? 0.9;
  const collapse = o.collapseToExplicit ?? true;
  const maxPrice = o.maxPriceExalted ?? null;
  const sk = buildItemQuerySkeleton(item, { status, rollTolerance, collapseToExplicit: collapse, maxPriceExalted: maxPrice, bundle });
  const tradeCategory = sk.tradeCategory;
  const matchedPairs = matchItemTradeMods(item, { tradeCategory, explicitLikeCount: sk.explicitLikeCount, collapseToExplicit: collapse, bundle });

  const nonRelaxable = !item.identified || (item.rarity !== 'magic' && item.rarity !== 'rare') || tradeCategory === 'map.waystone';
  if (nonRelaxable) {
    const payload = buildItemTradeQuery(item, { status, rollTolerance, collapseToExplicit: collapse, maxPriceExalted: maxPrice, bundle });
    if (item.rarity === 'currency' && !payload.query.type) {
      payload.query.type = item.baseType;
      delete payload.query.filters;
    }
    return {
      steps: [{ strategy: 'exact', payload, matchedFilters: matchedPairs.map(([m]) => m.rawText.trim()), droppedFilters: [], rollTolerance }],
      extraWarnings: [], scoredMods: [],
    };
  }

  const scored = scoreItemMods(item, matchedPairs, { tradeCategory, tabletClassifier: o.tabletClassifier });
  const usesAnchor = scored.find(sm => sm.isUsesAnchor) ?? null;
  const nonAnchor = scored.filter(sm => !sm.isUsesAnchor);
  // Python sorted(key=(tier, score), reverse=True) is stable: equal keys keep original order.
  const ranked = nonAnchor.map((sm, i) => [sm, i] as const)
    .sort((a, b) => b[0].tier - a[0].tier || b[0].score - a[0].score || a[1] - b[1]).map(([sm]) => sm);
  const matchedMods = new Set(matchedPairs.map(([m]) => m));
  const unmatchedExplicit = item.mods
    .filter(m => !matchedMods.has(m) && ['explicit', 'fractured', 'desecrated', 'crafted'].includes(m.domain) && m.rawText.trim())
    .map(m => m.rawText.trim());
  const isTablet = tradeCategory === 'map.tablet';
  const usesVal = usesAnchor && usesAnchor.matched.value !== null ? Math.trunc(usesAnchor.matched.value) : null;
  const isDepleted = isTablet && usesVal !== null && usesVal <= 3;
  const extraWarnings: Text[] = [];
  if (isDepleted) {
    extraWarnings.push(t(
      `耗損的石板（剩餘 ${usesVal} 次使用）——已限制為 ≤3 次使用，避免與全新 10 次的石板比較。`,
      `Depleted tablet (${usesVal} uses remaining) — capped to <=3 uses to avoid comparing against fresh 10-use tablets.`,
    ));
  }
  if (unmatchedExplicit.length) {
    const preview = unmatchedExplicit.slice(0, 3).join(', ');
    const more = unmatchedExplicit.length - 3;
    extraWarnings.push(t(
      `${unmatchedExplicit.length} 行詞綴無法對應到交易市集屬性，已排除：${preview}${more > 0 ? `（另有 ${more} 行）` : ''}。`,
      `${unmatchedExplicit.length} mod line(s) could not be matched to trade2 stats and were excluded: ${preview}${more > 0 ? ` (+${more} more)` : ''}.`,
    ));
  }

  const usesBounds = (pass: number): [number | null, number | null] => {
    if (usesVal === null) return [null, null];
    if (isDepleted) {
      if (pass === 1) return [null, usesVal];
      if (pass === 2 || pass === 3) return [null, 3];
      return [null, null];
    }
    if (pass === 1) {
      if (usesVal >= 6) return [Math.max(1, usesVal - 1), null];
      return usesVal >= 4 ? [usesVal, null] : [null, null];
    }
    if (pass === 2) return usesVal >= 5 ? [Math.max(1, usesVal - 2), null] : [null, null];
    if (pass === 3) return usesVal >= 8 ? [6, null] : [null, null];
    return [null, null];
  };
  const common = { allMods: scored, status, collapseToExplicit: collapse, maxPriceExalted: maxPrice, bundle };

  if (ranked.length <= 1) {
    const [s1Min, s1Max] = usesBounds(1);
    const sel1 = [...(usesAnchor && (s1Min !== null || s1Max !== null) ? [usesAnchor] : []), ...ranked];
    const steps: PriceQueryStep[] = [buildPayloadForSelection(item, {
      ...common, selectedMods: sel1, strategy: 'exact', rollTolerance, usesMin: s1Min, usesMax: s1Max, dropRuneSockets: false,
    })];
    if (ranked.length) {
      const floorMin = usesVal !== null && usesVal >= 8 ? 8 : null;
      const floorMax = isDepleted ? 3 : null;
      const selFloor = usesAnchor && (floorMin !== null || floorMax !== null) ? [usesAnchor] : [];
      steps.push(buildPayloadForSelection(item, {
        ...common, selectedMods: selFloor, strategy: 'base_floor', rollTolerance: Math.min(rollTolerance, 0.75),
        usesMin: floorMin, usesMax: floorMax, dropRuneSockets: true,
      }));
    }
    return { steps, extraWarnings, scoredMods: scored };
  }

  const candidates: PriceQueryStep[] = [];
  const addStep = (strategy: string, mods: readonly ScoredItemMod[], tol: number, usesMin: number | null, usesMax: number | null, dropSockets = false): void => {
    const full = [...mods];
    if (usesAnchor && (usesMin !== null || usesMax !== null)) full.unshift(usesAnchor);
    candidates.push(buildPayloadForSelection(item, { ...common, selectedMods: full, strategy, rollTolerance: tol, usesMin, usesMax, dropRuneSockets: dropSockets }));
  };
  const nonFiller = ranked.filter(sm => sm.tier >= 1);
  const hasFiller = nonFiller.length < ranked.length;
  const [s1Min, s1Max] = usesBounds(1);
  if (ranked.length >= 3 && hasFiller && nonFiller.length >= 2) addStep('smart_core', nonFiller, rollTolerance, s1Min, s1Max);
  else if (nonFiller.length === 0) addStep('smart_core', ranked.slice(0, 2), Math.min(rollTolerance, 0.85), s1Min, s1Max);
  else addStep('exact', ranked, rollTolerance, s1Min, s1Max);

  const high = ranked.filter(sm => sm.tier >= 2);
  const s2Mods = high.length >= 2 ? high.slice(0, 3) : (nonFiller.length ? nonFiller.slice(0, 2) : ranked.slice(0, 2));
  const [s2Min, s2Max] = usesBounds(2);
  addStep('relaxed_core', s2Mods, Math.min(rollTolerance, 0.8), s2Min, s2Max);

  const s3Mods = selectTopSynergy(nonFiller.length ? nonFiller : ranked, isTablet);
  const [s3Min, s3Max] = usesBounds(3);
  addStep('top_synergy', s3Mods, Math.min(rollTolerance, 0.75), s3Min, s3Max, true);

  const s4Mods = nonFiller.length ? nonFiller.slice(0, 1) : [];
  const s4Min = !s4Mods.length && usesVal !== null && usesVal >= 8 ? 8 : null;
  const s4Max = !s4Mods.length && isDepleted ? 3 : null;
  addStep('base_floor', s4Mods, Math.min(rollTolerance, 0.7), s4Min, s4Max, true);

  const deduped: PriceQueryStep[] = [];
  const seen = new Set<string>();
  for (const step of candidates) {
    const sig = sortedJson(step.payload);
    if (!seen.has(sig)) { seen.add(sig); deduped.push(step); }
  }
  return { steps: deduped, extraWarnings, scoredMods: scored };
}
