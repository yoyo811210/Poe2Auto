// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// SQLite-backed PoE2 0.5.5 Waystone / Tablet / Relic / Vendor / general Stash Search regex compiler,
// PoB-aware Waystone hazard detection, juicing (>= N numeric) regex and Waystone item check.
import { brainDataDir, rows } from '../db.ts';
import { bi, parseClipboardItem, pyRepr, searchI } from './common.ts';
import type { Bilingual, ParsedClipboardItem } from './common.ts';
import {
  DEFAULT_MAPPER_HAZARDS,
  DEFAULT_TABLET_KEYWORDS,
  KNOWN_HAZARDS,
  RELIC_REGEX_PRESETS,
  STANDARD_TOOLTIP_BOILERPLATE,
  TABLET_REGEX_PRESETS,
  VENDOR_REGEX_PRESETS,
  WAYSTONE_REVIVE_LABELS,
  waystoneRevivesForModCount,
} from './presets.ts';
import type { HazardSeverity } from './presets.ts';
import {
  compileMinimalStashRegex,
  POE2_STASH_REGEX_MAX_CHARS,
  renderRollEndpoints,
  sanitizeStatText,
  stripQuotes,
  stripWaystoneBonusLines,
} from './stash.ts';
import type { CompiledStashRegex, TargetGroup } from './stash.ts';

/** PoB output stats (`Life`, `EnergyShield`, `Mana`, `Evasion`, `CritChance`, `BlockChance`, `FireResist`, ...). */
export type BuildStatTable = Record<string, number>;

/** Non-numeric build facts poe2brain read from its BuildStats (all optional). */
export interface BuildContext {
  className?: string;
  ascendancyName?: string;
  mainSkill?: string;
  activeSkills?: readonly string[];
  skills?: readonly string[];
  keystones?: readonly string[];
  archetypes?: readonly string[];
  notes?: string;
  isCi?: boolean;
  isArchmage?: boolean;
  isMom?: boolean;
  isLeech?: boolean;
  isCrit?: boolean;
}

export interface WaystoneReviveRule {
  modCount: number;
  revivesAvailable: number;
  rarityHint: Bilingual;
  warning: Bilingual | null;
}

export interface DetectedWaystoneHazard {
  hazardId: string;
  label: Bilingual;
  severity: HazardSeverity;
  reason: Bilingual;
  modTypes: string[];
  sampleStatTexts: string[];
  regexToken: string;
}

export interface WaystoneItemCheckResult {
  waystoneName: string;
  waystoneTier: number | null;
  modCount: number;
  revivesAvailable: number;
  waystoneDropChancePct: number | null;
  isBrick: boolean;
  brickModsHit: Bilingual[];
  dangerousModsHit: Bilingual[];
  matchesBrickRegex: boolean;
  matchesJuicingRegex: boolean;
  reviveWarning: Bilingual | null;
}

export interface WaystoneRegexPlan {
  detectedArchetypes: string[];
  hazards: DetectedWaystoneHazard[];
  brickRegex: CompiledStashRegex;
  safeRunnableRegex: CompiledStashRegex;
  juicingRegex: CompiledStashRegex;
  tabletRegex: CompiledStashRegex;
  vendorRegex: CompiledStashRegex | null;
  relicRegex: CompiledStashRegex | null;
  customStashRegex: CompiledStashRegex | null;
  reviveSchedule: WaystoneReviveRule[];
  atlasWarnings: Bilingual[];
  itemCheck: WaystoneItemCheckResult | null;
}

interface ModFamilyRecord {
  domainKind: 'waystone' | 'tablet' | 'relic';
  modType: string;
  sourcePool: string;
  affixSide: string;
  affixNames: string[];
  cleanTemplates: string[];
  renderedSamples: string[];
}

interface Families {
  waystone: Map<string, ModFamilyRecord>;
  tablet: Map<string, ModFamilyRecord>;
  relic: Map<string, ModFamilyRecord>;
}

const familyCache = new Map<string, Families>();

function loadFamilies(): Families {
  const key = brainDataDir();
  const hit = familyCache.get(key);
  if (hit) return hit;
  const data = rows<{ base_group_slug: string; source_pool: string; affix_side: string; affix_name: string | null; mod_type: string; stat_text: string }>(`
    SELECT DISTINCT base_group_slug, source_pool, affix_side, affix_name, mod_type, stat_text
    FROM mod_tiers
    WHERE (base_group_slug LIKE 'Waystones%' OR base_group_slug LIKE '%Tablet%' OR base_group_slug LIKE '%_Relic')
      AND stat_text != ''
    ORDER BY base_group_slug, source_pool, mod_type`);
  const grouped = new Map<string, ModFamilyRecord>();
  for (const r of data) {
    const slug = String(r.base_group_slug);
    const dkind: ModFamilyRecord['domainKind'] = slug.startsWith('Waystones') ? 'waystone' : slug.endsWith('_Relic') ? 'relic' : 'tablet';
    const mtype = String(r.mod_type);
    const clean = sanitizeStatText(String(r.stat_text));
    if (!clean) continue;
    const gk = `${dkind}\u0000${mtype}`;
    let bucket = grouped.get(gk);
    if (!bucket) {
      bucket = { domainKind: dkind, modType: mtype, sourcePool: String(r.source_pool), affixSide: String(r.affix_side), affixNames: [], cleanTemplates: [], renderedSamples: [] };
      grouped.set(gk, bucket);
    }
    const aname = String(r.affix_name ?? '').trim();
    if (aname && !bucket.affixNames.includes(aname)) bucket.affixNames.push(aname);
    if (!bucket.cleanTemplates.includes(clean)) {
      bucket.cleanTemplates.push(clean);
      for (const s of renderRollEndpoints(clean)) if (!bucket.renderedSamples.includes(s)) bucket.renderedSamples.push(s);
    }
  }
  const out: Families = { waystone: new Map(), tablet: new Map(), relic: new Map() };
  for (const rec of grouped.values()) out[rec.domainKind].set(rec.modType, rec);
  familyCache.set(key, out);
  return out;
}

/** Waystone mod families keyed by mod_type (rendered low/high roll samples included). */
export function waystoneModFamilies(): ReadonlyMap<string, Readonly<ModFamilyRecord>> {
  return loadFamilies().waystone;
}

/** Full 0..6 modifier -> revive schedule with portal warnings. */
export function buildReviveSchedule(): WaystoneReviveRule[] {
  const out: WaystoneReviveRule[] = [];
  for (let mc = 0; mc < 7; mc++) {
    const [lbl, warn] = WAYSTONE_REVIVE_LABELS[mc]!;
    out.push({ modCount: mc, revivesAvailable: waystoneRevivesForModCount(mc), rarityHint: lbl, warning: warn });
  }
  return out;
}

function slugKw(s: string): string {
  return s.replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}

function statNum(stats: BuildStatTable, ...keys: string[]): number {
  for (const k of keys) {
    const v = stats[k];
    if (typeof v === 'number' && v) return v;
  }
  return 0;
}

function statOpt(stats: BuildStatTable, ...keys: string[]): number | undefined {
  for (const k of keys) {
    const v = stats[k];
    if (typeof v === 'number') return v;
  }
  return undefined;
}

export interface DetectHazardOptions {
  /** PoB output stat table. */
  stats?: BuildStatTable;
  context?: BuildContext;
  archetypes?: readonly string[];
  avoidKeywords?: readonly string[];
  includeDangerous?: boolean;
}

/** Detect deadly Waystone hazards from a PoB stat table, explicit archetypes and avoid keywords. */
export function detectBuildHazards(opts: DetectHazardOptions = {}): { detectedArchetypes: string[]; hazards: DetectedWaystoneHazard[] } {
  const fam = loadFamilies().waystone;
  const stats = opts.stats ?? {};
  const ctx = opts.context ?? {};
  const includeDangerous = opts.includeDangerous ?? true;
  const archetypes = opts.archetypes ?? [];
  const hasBuild = opts.stats !== undefined || opts.context !== undefined;

  const blobParts: string[] = archetypes.map(a => String(a).toLowerCase());
  for (const v of [ctx.className, ctx.ascendancyName, ctx.mainSkill, ctx.activeSkills, ctx.skills, ctx.keystones, ctx.archetypes, ctx.notes]) {
    if (typeof v === 'string') blobParts.push(v.toLowerCase());
    else if (Array.isArray(v)) blobParts.push(...v.map(x => String(x).toLowerCase()));
  }
  const blob = blobParts.join(' | ').replace(/_/g, ' ').replace(/-/g, ' ');

  const life = statNum(stats, 'life', 'Life');
  const es = statNum(stats, 'energy_shield', 'EnergyShield', 'ES');
  const mana = statNum(stats, 'mana', 'Mana');
  const evasion = statNum(stats, 'evasion', 'Evasion');
  const block = statNum(stats, 'block_chance', 'BlockChance', 'Block');
  const critCh = statNum(stats, 'crit_chance', 'CritChance');
  const fireRes = statOpt(stats, 'fire_resist', 'FireResist');
  const coldRes = statOpt(stats, 'cold_resist', 'ColdResist');
  const lightRes = statOpt(stats, 'lightning_resist', 'LightningResist');

  const detected: string[] = [];
  const selected: string[] = [];
  const addArch = (t: string): void => { if (!detected.includes(t)) detected.push(t); };
  const addHazard = (hid: string): void => {
    const defn = KNOWN_HAZARDS[hid];
    if (defn && !selected.includes(hid) && (defn.defaultSeverity === 'brick' || includeDangerous)) selected.push(hid);
  };

  const isCi = Boolean(ctx.isCi || (life > 0 && life <= 1.5 && es >= 100) || /\b(ci|chaos inoculation)\b/.test(blob));
  const isArchmage = Boolean(ctx.isArchmage || ctx.isMom || mana >= 2000 || /\b(archmage|mind over matter|mom|mana stack|stormweaver)\b/.test(blob));
  const isLeech = Boolean(ctx.isLeech || /\b(leech|vaal pact|blood mage|chayula)\b/.test(blob));
  const isCrit = Boolean(ctx.isCrit || critCh >= 25 || /\b(crit|critical|cast on critical|invoker|deadeye|blood mage)\b/.test(blob));
  const isEvasionBlock = evasion >= 3000 || block >= 30 || /\b(evasion|block|acrobatics|deflect|pathfinder|stalker)\b/.test(blob);
  const isHybridEs = !isCi && es >= 400 && life > 1.5;
  const isCooldown = /\b(cooldown|comet|hammer of the gods|chronomancer)\b/.test(blob);

  if (hasBuild || archetypes.length) {
    addHazard('minus_max_resists');
    addHazard('elemental_penetration');
    addHazard('abyss_no_damage_cycle');
  }
  if (isCi) {
    addArch('ci');
    addHazard('monster_stun_buildup');
    addHazard('less_recovery_rate');
    addHazard('elemental_penetration');
    addHazard('minus_max_resists');
  }
  if (isArchmage) {
    addArch('archmage_mom');
    addHazard('mana_siphon_ground');
    addHazard('less_recovery_rate');
  }
  if (isLeech) {
    addArch('leech');
    addHazard('cannot_leech');
    addHazard('less_recovery_rate');
  }
  if (isCrit) {
    addArch('crit');
    addHazard('monster_crit');
    if (includeDangerous) {
      addHazard('crit_damage_reduction');
      addHazard('enfeeble_curse');
    }
  }
  if (isHybridEs) {
    addArch('hybrid_es_life');
    addHazard('poison_on_hit');
    addHazard('bleed_on_hit');
    addHazard('extra_chaos_damage');
  }
  if (isEvasionBlock) {
    addArch('evasion_block');
    addHazard('monster_accuracy');
  }
  if (isCooldown) {
    addArch('cooldown');
    addHazard('less_cooldown_recovery');
  }
  // Elemental Weakness is deadly unless all 3 elemental resistances are overcapped >= 105%.
  const resKnown = [fireRes, coldRes, lightRes].every(r => typeof r === 'number' && r > 0);
  if ((hasBuild || archetypes.length) && (!resKnown || Math.min(fireRes!, coldRes!, lightRes!) < 105)) addHazard('elemental_weakness');

  const hazards: DetectedWaystoneHazard[] = [];
  const covered = new Set<string>();
  for (const hid of selected) {
    const defn = KNOWN_HAZARDS[hid]!;
    const samples = [...defn.syntheticSamples];
    const present: string[] = [];
    for (const mt of defn.modTypes) {
      const rec = fam.get(mt);
      if (rec) {
        present.push(mt);
        covered.add(mt);
        for (const s of rec.renderedSamples) if (!samples.includes(s)) samples.push(s);
      }
    }
    if (samples.length) {
      hazards.push({ hazardId: hid, label: defn.label, severity: defn.defaultSeverity, reason: defn.reason, modTypes: present, sampleStatTexts: samples.slice(0, 2), regexToken: '' });
    }
  }

  for (const rawKw of opts.avoidKeywords ?? []) {
    const kw = rawKw.trim();
    if (!kw) continue;
    const kwLow = kw.toLowerCase();
    if (kwLow.includes('leech') && !selected.includes('cannot_leech')) {
      selected.push('cannot_leech');
      const d = KNOWN_HAZARDS.cannot_leech!;
      hazards.push({ hazardId: 'cannot_leech', label: d.label, severity: 'brick', reason: d.reason, modTypes: [], sampleStatTexts: [...d.syntheticSamples], regexToken: '' });
      continue;
    }
    let matchedAny = false;
    for (const [mt, rec] of fam) {
      const hay = [mt, ...rec.affixNames, ...rec.cleanTemplates, ...rec.renderedSamples].join(' ').toLowerCase();
      if (hay.includes(kwLow)) {
        matchedAny = true;
        if (covered.has(mt)) continue;
        covered.add(mt);
        hazards.push({
          hazardId: `avoid:${slugKw(kwLow)}:${mt}`,
          label: bi(`避開：${kw}`, `Avoid: ${kw}`),
          severity: 'brick',
          reason: bi(`符合指定的避開關鍵字「${kw}」。`, `Matched explicit avoid keyword ${pyRepr(kw)}.`),
          modTypes: [mt],
          sampleStatTexts: rec.renderedSamples.slice(0, 2),
          regexToken: '',
        });
      }
    }
    if (!matchedAny && !hazards.some(h => h.sampleStatTexts.join(' ').toLowerCase().includes(kwLow))) {
      hazards.push({
        hazardId: `custom:${slugKw(kwLow)}`,
        label: bi(`自訂：${kw}`, `Custom: ${kw}`),
        severity: 'brick',
        reason: bi(`自訂的避開關鍵字「${kw}」。`, `Custom explicit avoid keyword ${pyRepr(kw)}.`),
        modTypes: [],
        sampleStatTexts: [kw],
        regexToken: '',
      });
    }
  }

  if (!hazards.length) {
    for (const hid of DEFAULT_MAPPER_HAZARDS) {
      const defn = KNOWN_HAZARDS[hid]!;
      const samps = [...defn.syntheticSamples];
      const mtypes: string[] = [];
      for (const mt of defn.modTypes) {
        const rec = fam.get(mt);
        if (rec) {
          mtypes.push(mt);
          samps.push(...rec.renderedSamples);
        }
      }
      if (samps.length) hazards.push({ hazardId: hid, label: defn.label, severity: defn.defaultSeverity, reason: defn.reason, modTypes: mtypes, sampleStatTexts: samps.slice(0, 2), regexToken: '' });
    }
  }
  return { detectedArchetypes: detected, hazards };
}

/** Compact regex matching integers >= threshold (no rounding down). */
export function gteIntRegex(threshold: number, packSizeCap = false): string {
  const n = Math.max(1, Math.trunc(threshold));
  const s = String(n);
  if (s.length === 1) return `([${n}-9]|[1-9]\\d+)`;
  if (s.length === 2) {
    const d0 = Number(s[0]);
    const d1 = Number(s[1]);
    if (d1 === 0 && packSizeCap) return `([${d0}-9]|1\\d)\\d`;
    const parts = d1 === 0 ? [`[${d0}-9]\\d`] : [`${d0}[${d1}-9]`];
    if (d1 !== 0 && d0 < 9) parts.push(`[${d0 + 1}-9]\\d`);
    parts.push('[1-9]\\d\\d+');
    return `(${parts.join('|')})`;
  }
  if (s.length === 3) {
    const d0 = Number(s[0]);
    const d1 = Number(s[1]);
    const d2 = Number(s[2]);
    if (d1 === 0 && d2 === 0) return d0 === 1 ? '[1-9]\\d\\d+' : `([${d0}-9]\\d|\\d{3})\\d`;
    if (d2 === 0) {
      const parts = [`${d0}[${d1}-9]`];
      if (d0 < 9) parts.push(`[${d0 + 1}-9]\\d`);
      parts.push('\\d{3}');
      return `(${parts.join('|')})\\d`;
    }
    const parts = [`${d0}${d1}[${d2}-9]`];
    if (d1 < 9) parts.push(`${d0}[${d1 + 1}-9]\\d`);
    if (d0 < 9) parts.push(`[${d0 + 1}-9]\\d\\d`);
    parts.push('\\d{4,}');
    return `(${parts.join('|')})`;
  }
  return `([1-9]\\d{${s.length - 1},})`;
}

export interface JuicingOptions {
  minWaystoneDropPct?: number;
  minPackSizePct?: number | null;
  wantKeywords?: readonly string[];
  maxChars?: number;
}

/** <=50-char regex highlighting high Waystone Drop Chance / Pack Size / wanted-mod Waystones. */
export function compileWaystoneJuicingRegex(opts: JuicingOptions = {}): CompiledStashRegex {
  const fam = loadFamilies().waystone;
  const minDrop = opts.minWaystoneDropPct ?? 100;
  const minPack = opts.minPackSizePct ?? null;
  const maxChars = opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS;
  const clauses = [`ce:..${gteIntRegex(minDrop)}`];
  if (minPack !== null && minPack >= 10) {
    const p = `ze:..${gteIntRegex(minPack, true)}`;
    if ([...clauses, p].join('|').length + 2 <= maxChars) clauses.push(p);
  }
  if (opts.wantKeywords?.length) {
    const groups: TargetGroup[] = [];
    const hit = new Set<string>();
    for (const kw of opts.wantKeywords) {
      const kl = kw.trim().toLowerCase();
      if (!kl || kl.includes('waystone drop') || kl.includes('pack size')) continue;
      let matched = false;
      for (const [mt, rec] of fam) {
        if ([mt, ...rec.cleanTemplates].join(' ').toLowerCase().includes(kl)) {
          matched = true;
          if (!hit.has(mt)) {
            hit.add(mt);
            groups.push([mt, [...rec.renderedSamples]]);
          }
        }
      }
      if (!matched) groups.push([kl, [kw]]);
    }
    if (groups.length) {
      const neg: string[] = [];
      for (const [mt, rec] of fam) if (!hit.has(mt)) neg.push(...rec.renderedSamples);
      const sub = compileMinimalStashRegex('waystone_juicing_extra', groups, neg, { maxChars: Math.max(12, maxChars - clauses.join('|').length - 1) });
      for (const tok of sub.tokens) if ([...clauses, tok].join('|').length + 2 <= maxChars) clauses.push(tok);
    }
  }
  const inner = clauses.join('|');
  const regex = `"${inner}"`;
  const cre = new RegExp(inner, 'i');
  const pos = `Waystone Drop Chance: +${Math.max(minDrop, 100)}% (augmented)`;
  const low = `Waystone Drop Chance: +${Math.max(0, minDrop - 25)}% (augmented)`;
  const fn = cre.test(pos) ? 0 : 1;
  const fp = minDrop >= 20 && cre.test(low) ? 1 : 0;
  return {
    purpose: 'waystone_juicing',
    regex,
    charLength: regex.length,
    maxChars,
    withinClientLimit: regex.length <= maxChars,
    tokens: clauses,
    matchedTargetCount: clauses.length - fn,
    totalTargets: clauses.length,
    falseNegatives: fn,
    falsePositives: fp,
    usageNote: bi(
      `貼到倉庫搜尋，標記換界石掉落機率 +${minDrop}% 以上` + (minPack ? `或怪物群大小 +${minPack}% 以上的換界石。` : '的換界石。'),
      `Paste into Stash Search to highlight Waystones with +${minDrop}%+ Waystone Drop Chance` + (minPack ? ` or +${minPack}%+ Pack Size.` : '.'),
    ),
  };
}

function presetError(kind: string, given: string, presets: Readonly<Record<string, unknown>>): Error {
  return new Error(`Unknown ${kind} ${pyRepr(given)}. Valid presets: ${Object.keys(presets).sort().join(', ')}.`);
}

/** <=50-char regex for rolling Precursor Tablets (keywords or a TABLET_REGEX_PRESETS name). */
export function compileTabletRollingRegex(opts: { wantKeywords?: readonly string[]; tabletPreset?: string | null; maxChars?: number } = {}): CompiledStashRegex {
  const fam = loadFamilies().tablet;
  let presetKws: readonly string[] = [];
  if (opts.tabletPreset && opts.tabletPreset.trim()) {
    const pkey = opts.tabletPreset.trim().toLowerCase();
    if (!(pkey in TABLET_REGEX_PRESETS)) throw presetError('tablet_preset', opts.tabletPreset, TABLET_REGEX_PRESETS);
    presetKws = TABLET_REGEX_PRESETS[pkey]!;
  }
  const effective = opts.wantKeywords?.length ? opts.wantKeywords : presetKws.length ? presetKws : DEFAULT_TABLET_KEYWORDS;
  const hit = new Set<string>();
  const groups: TargetGroup[] = [];
  for (const kw of effective) {
    const kl = kw.trim().toLowerCase();
    if (!kl) continue;
    const samples: string[] = [];
    for (const [mt, rec] of fam) {
      if (rec.sourcePool === 'corruption_upgrade') continue;
      if ([mt, ...rec.affixNames, ...rec.cleanTemplates].join(' ').toLowerCase().includes(kl)) {
        hit.add(mt);
        for (const s of rec.renderedSamples) if (!samples.includes(s)) samples.push(s);
      }
    }
    groups.push(samples.length ? [kw, samples] : [kw, [kw]]);
  }
  const neg = [...STANDARD_TOOLTIP_BOILERPLATE];
  for (const [mt, rec] of fam) if (!hit.has(mt)) neg.push(...rec.renderedSamples);
  return compileMinimalStashRegex('tablet_rolling', groups, neg, {
    maxChars: opts.maxChars,
    usageNote: bi(
      '洗碑牌時貼到倉庫搜尋（PoE2 0.5.5 中完成的碑牌直接放入地圖裝置，而不是輿圖高塔！）。',
      'Paste into Stash Search while rolling Precursor Tablets (slot finished Tablets directly into the Map Device in PoE2 0.5.5, NOT into Atlas Towers!).',
    ),
  });
}

/** <=50-char Stash/Vendor regex for Trial of the Sekhemas Relics (keywords or a preset). */
export function compileSekhemaRelicRegex(opts: { wantKeywords?: readonly string[]; relicPreset?: string | null; maxChars?: number } = {}): CompiledStashRegex {
  const fam = loadFamilies().relic;
  let presetKey = 'sekhema_quant_farm';
  if (opts.relicPreset && opts.relicPreset.trim()) {
    presetKey = opts.relicPreset.trim().toLowerCase();
    if (!(presetKey in RELIC_REGEX_PRESETS)) throw presetError('relic_preset', opts.relicPreset, RELIC_REGEX_PRESETS);
  }
  const effective = opts.wantKeywords?.length ? opts.wantKeywords : RELIC_REGEX_PRESETS[presetKey]!;
  const hit = new Set<string>();
  const groups: TargetGroup[] = [];
  for (const kw of effective) {
    const kl = kw.trim().toLowerCase();
    if (!kl) continue;
    const samples: string[] = [];
    for (const [mt, rec] of fam) {
      if ([mt, ...rec.affixNames, ...rec.cleanTemplates].join(' ').toLowerCase().includes(kl)) {
        hit.add(mt);
        for (const s of rec.renderedSamples) if (!samples.includes(s)) samples.push(s);
      }
    }
    groups.push(samples.length ? [kw, samples] : [kw, [kw]]);
  }
  const neg = ['Item Class: Relics', 'Rarity: Magic', 'Tapestry Relic', 'Urn Relic', 'Seal Relic'];
  for (const [mt, rec] of fam) if (!hit.has(mt)) neg.push(...rec.renderedSamples);
  return compileMinimalStashRegex('sekhema_relic', groups, neg, {
    maxChars: opts.maxChars,
    usageNote: bi(
      `貼到倉庫／商人搜尋，尋找瑟克瑪試煉的聖物（${presetKey}）。安全通關請湊到 75% 以上榮譽抗性；想讓札洛克掉落雙傳奇聖物請湊到 120% 以上怪物聖物數量。`,
      `Paste into Stash/Vendor Search for Trial of the Sekhemas Relics (${presetKey}). Target 75%+ Honour Resistance for safe clears or 120%+ Monster Relic Quantity for double Unique Relic drops from Zarokh.`,
    ),
  });
}

export interface VendorOptions {
  vendorPreset?: string | null;
  wantKeywords?: readonly string[];
  stats?: BuildStatTable;
  context?: BuildContext;
  maxChars?: number;
}

/** <=50-char NPC vendor shopping regex (MS boots, +skills, Spirit, salvage). */
export function compileVendorShoppingRegex(opts: VendorOptions = {}): CompiledStashRegex {
  const maxChars = opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS;
  const hasBuild = opts.stats !== undefined || opts.context !== undefined;
  let clauses: string[] = [];
  let chosen = '';
  if (opts.vendorPreset && opts.vendorPreset.trim()) {
    chosen = opts.vendorPreset.trim().toLowerCase();
    if (!(chosen in VENDOR_REGEX_PRESETS)) throw presetError('vendor_preset', opts.vendorPreset, VENDOR_REGEX_PRESETS);
  }
  if (opts.wantKeywords?.length) {
    for (const kw of opts.wantKeywords) {
      const tok = kw.trim().replace(/["\n\r]/g, '').toLowerCase();
      if (tok && !clauses.includes(tok)) clauses.push(tok);
    }
  } else {
    if (!chosen && hasBuild) {
      const skills = (opts.context?.activeSkills ?? []).join(' ').toLowerCase();
      if (['skeleton', 'minion', 'spectre', 'zombie'].some(k => skills.includes(k))) chosen = 'campaign_minion';
      else if (['arrow', 'shot', 'strike', 'slam', 'mace', 'bow', 'spear', 'lance'].some(k => skills.includes(k))) chosen = 'campaign_attack';
      else chosen = 'campaign_caster';
    }
    clauses = VENDOR_REGEX_PRESETS[chosen || 'campaign_caster']!.map(([, pat]) => pat);
    // Append the first uncapped elemental resistance when a build is given.
    if (hasBuild) {
      const st = opts.stats ?? {};
      for (const [keys, tok] of [[['fire_resist', 'FireResist'], 'fire res'], [['cold_resist', 'ColdResist'], 'cold res'], [['lightning_resist', 'LightningResist'], 'light.*res']] as const) {
        const v = statOpt(st, ...keys);
        if (v !== undefined && v < 75 && !clauses.includes(tok)) {
          clauses.push(tok);
          break;
        }
      }
    }
  }
  const hardInner = Math.max(6, maxChars - 2);
  let fitted: string[] = [];
  for (const c of clauses) if ([...fitted, c].join('|').length <= hardInner) fitted.push(c);
  if (!fitted.length && clauses.length) fitted = [clauses[0]!.slice(0, hardInner)];
  const regex = `"${fitted.join('|')}"`;
  const label = chosen || 'custom';
  return {
    purpose: 'vendor_shopping',
    regex,
    charLength: regex.length,
    maxChars,
    withinClientLimit: regex.length <= maxChars,
    tokens: fitted,
    matchedTargetCount: fitted.length,
    totalTargets: clauses.length,
    falseNegatives: Math.max(0, clauses.length - fitted.length),
    falsePositives: 0,
    usageNote: bi(
      `每次升級時貼到城鎮 NPC 商人搜尋（${label}），立即找出移速鞋、+技能等級武器、精魂裝備或可拆解的插槽物品。`,
      `Paste into town NPC Vendor Search every level-up (${label}) to spot MS boots, +skill weapons, Spirit gear, or salvage sockets instantly.`,
    ),
  };
}

export interface GeneralStashOptions {
  wantKeywords?: readonly string[];
  avoidKeywords?: readonly string[];
  baseGroup?: string | null;
  maxChars?: number;
}

/** General <=50-char Stash / Vendor / Crafting regex from mod_tiers + base_items (want / avoid). */
export function compileGeneralStashRegex(opts: GeneralStashOptions = {}): CompiledStashRegex {
  const maxChars = opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS;
  const wants = (opts.wantKeywords ?? []).filter(k => k && k.trim()).map(k => k.trim());
  const avoids = (opts.avoidKeywords ?? []).filter(k => k && k.trim()).map(k => k.trim());
  const bg = (opts.baseGroup ?? '').trim();
  type ModRow = { mod_type: string; affix_name: string | null; stat_text: string };
  type BaseRow = { name: string; item_class: string };
  let modRows: ModRow[];
  let baseRows: BaseRow[];
  if (bg) {
    const like = `%${bg}%`;
    modRows = rows<ModRow>(`SELECT DISTINCT mod_type, affix_name, stat_text FROM mod_tiers WHERE base_group_slug LIKE ? AND stat_text != '' LIMIT 1200`, like);
    baseRows = rows<BaseRow>(`SELECT DISTINCT name, item_class FROM base_items WHERE is_live_poe2 = 1 AND (poe2db_slug LIKE ? OR item_class LIKE ? OR name LIKE ?) LIMIT 400`, like, like, like);
  } else {
    modRows = rows<ModRow>(`SELECT DISTINCT mod_type, affix_name, stat_text FROM mod_tiers WHERE stat_text != '' LIMIT 2000`);
    baseRows = rows<BaseRow>(`SELECT DISTINCT name, item_class FROM base_items WHERE is_live_poe2 = 1 LIMIT 600`);
  }
  const modEntries: Array<[string, string]> = [];
  const seen = new Set<string>();
  for (const r of modRows) {
    const clean = sanitizeStatText(String(r.stat_text));
    if (!clean) continue;
    const [lo] = renderRollEndpoints(clean);
    if (!seen.has(lo)) {
      seen.add(lo);
      modEntries.push([`${r.mod_type} ${r.affix_name ?? 'None'} ${clean} ${lo}`.toLowerCase(), lo]);
    }
  }
  const baseEntries: Array<[string, string]> = baseRows.map(r => [`${r.name} ${r.item_class}`.toLowerCase(), String(r.name)]);

  const buildGroups = (kws: string[]): [TargetGroup[], Set<string>] => {
    const groups: TargetGroup[] = [];
    const matched = new Set<string>();
    for (const kw of kws) {
      const kl = kw.toLowerCase();
      const hits: string[] = [];
      for (const [hay, sample] of modEntries) {
        if (hay.includes(kl)) {
          if (!hits.includes(sample)) hits.push(sample);
          if (hits.length >= 4) break;
        }
      }
      if (!hits.length) {
        for (const [hay, name] of baseEntries) {
          if (hay.includes(kl)) {
            if (!hits.includes(name)) hits.push(name);
            if (hits.length >= 4) break;
          }
        }
      }
      if (hits.length) {
        for (const h of hits) matched.add(h);
        groups.push([kw, hits]);
      } else groups.push([kw, [kw]]);
    }
    return [groups, matched];
  };
  const negPool = [...STANDARD_TOOLTIP_BOILERPLATE, ...modEntries.slice(0, 350).map(([, s]) => s)];

  if (wants.length && !avoids.length) {
    const [g, hit] = buildGroups(wants);
    return compileMinimalStashRegex('custom_stash_search', g, negPool.filter(t => !hit.has(t)), {
      maxChars,
      usageNote: bi(`通用倉庫／商人／工藝搜尋，符合：${wants.join('、')}（嚴格 ≤ ${maxChars} 字元）。`, `General PoE2 Stash/Vendor/Crafting regex matching: ${wants.join(', ')} (strictly <= ${maxChars} chars).`),
    });
  }
  if (avoids.length && !wants.length) {
    const [g, hit] = buildGroups(avoids);
    return compileMinimalStashRegex('custom_stash_search', g, negPool.filter(t => !hit.has(t)), {
      negate: true,
      maxChars,
      usageNote: bi(`通用反向倉庫搜尋，隱藏含有：${avoids.join('、')} 的物品（嚴格 ≤ ${maxChars} 字元）。`, `General negated PoE2 Stash regex hiding items with: ${avoids.join(', ')} (strictly <= ${maxChars} chars).`),
    });
  }
  if (wants.length && avoids.length) {
    const posBudget = Math.max(14, Math.floor((maxChars - 1) / 2) + 4);
    const negBudget = Math.max(12, maxChars - 1 - posBudget);
    const [pg, phit] = buildGroups(wants);
    const [ng, nhit] = buildGroups(avoids);
    const pos = compileMinimalStashRegex('custom_stash_pos', pg, negPool.filter(t => !phit.has(t)), { maxChars: posBudget });
    const rem = Math.max(10, maxChars - 1 - pos.charLength);
    const neg = compileMinimalStashRegex('custom_stash_neg', ng, negPool.filter(t => !nhit.has(t)), { negate: true, maxChars: Math.min(rem, Math.max(negBudget, rem)) });
    let combined = `${pos.regex} ${neg.regex}`;
    if (combined.length > maxChars) combined = pos.regex;
    return {
      purpose: 'custom_stash_search',
      regex: combined,
      charLength: combined.length,
      maxChars,
      withinClientLimit: combined.length <= maxChars,
      tokens: [...pos.tokens, ...neg.tokens.map(t => `!${t}`)],
      matchedTargetCount: pos.matchedTargetCount + neg.matchedTargetCount,
      totalTargets: pos.totalTargets + neg.totalTargets,
      falseNegatives: pos.falseNegatives + neg.falseNegatives,
      falsePositives: pos.falsePositives + neg.falsePositives,
      usageNote: bi(`通用倉庫搜尋，符合（${wants.join('、')}）並排除（${avoids.join('、')}）。`, `General PoE2 Stash regex matching (${wants.join(', ')}) while excluding (${avoids.join(', ')}).`),
    };
  }
  return compileMinimalStashRegex('custom_stash_search', [], [], { maxChars });
}

/** Check one Waystone (Ctrl+C text or parsed) against the plan's hazards and regexes. */
export function inspectWaystoneItem(
  waystone: string | ParsedClipboardItem,
  hazards: readonly DetectedWaystoneHazard[],
  brickRegex: CompiledStashRegex,
  juicingRegex: CompiledStashRegex,
): WaystoneItemCheckResult {
  const parsed = typeof waystone === 'string' ? parseClipboardItem(waystone) : waystone;
  const explicit = parsed.mods.filter(m => m.domain === 'explicit' || m.domain === 'desecrated' || m.domain === 'fractured').map(m => m.rawText);
  const modCnt = Math.min(6, explicit.length);
  const revives = parsed.waystoneRevives ?? waystoneRevivesForModCount(modCnt);
  const brickHits: Bilingual[] = [];
  const dangerHits: Bilingual[] = [];
  const fullText = parsed.rawText || explicit.join('\n');
  for (const h of hazards) {
    const tok = h.regexToken;
    if (tok && searchI(tok, fullText)) {
      const desc = bi(`${h.label.zh}（${h.reason.zh}）`, `${h.hazardId} (${h.reason.en})`);
      if (h.severity === 'brick') brickHits.push(desc);
      else dangerHits.push(desc);
    }
  }
  const brickInner = stripQuotes(brickRegex.regex);
  const juiceInner = stripQuotes(juicingRegex.regex);
  const mBrick = Boolean(brickInner && searchI(brickInner, fullText));
  const mJuice = Boolean(juiceInner && searchI(juiceInner, fullText));
  const warn = revives === 0
    ? bi('可用復活次數為 0——死一次就毀掉這顆換界石！', '0 revives available — single death bricks this Waystone!')
    : revives <= 1 ? bi(`只剩 ${revives} 次復活。`, `Only ${revives} revive(s) available.`) : null;
  return {
    waystoneName: parsed.name || parsed.baseType,
    waystoneTier: parsed.waystoneTier,
    modCount: modCnt,
    revivesAvailable: revives,
    waystoneDropChancePct: parsed.waystoneDropChancePct,
    isBrick: brickHits.length > 0 || mBrick,
    brickModsHit: brickHits,
    dangerousModsHit: dangerHits,
    matchesBrickRegex: mBrick,
    matchesJuicingRegex: mJuice,
    reviveWarning: warn,
  };
}

export interface WaystoneRegexPlanOptions {
  /** PoB output stat table (`Life`, `EnergyShield`, `Mana`, `CritChance`, resists, ...). */
  stats?: BuildStatTable;
  context?: BuildContext;
  archetypes?: readonly string[];
  avoidKeywords?: readonly string[];
  wantKeywords?: readonly string[];
  tabletWantKeywords?: readonly string[];
  tabletPreset?: string | null;
  vendorPreset?: string | null;
  vendorWantKeywords?: readonly string[];
  relicPreset?: string | null;
  relicWantKeywords?: readonly string[];
  stashWantKeywords?: readonly string[];
  stashAvoidKeywords?: readonly string[];
  stashBaseGroup?: string | null;
  /** Default 120. */
  minWaystoneDropPct?: number;
  /** Default 20; null disables the pack-size clause. */
  minPackSizePct?: number | null;
  waystoneItem?: string | ParsedClipboardItem | null;
  /** Default false. */
  includeDangerous?: boolean;
  maxChars?: number;
}

/** Complete PoB-aware Waystone brick / safe / juicing, tablet, vendor, relic and custom regex plan. */
export function buildWaystoneRegexPlan(opts: WaystoneRegexPlanOptions = {}): WaystoneRegexPlan {
  const fam = loadFamilies().waystone;
  const maxChars = opts.maxChars ?? POE2_STASH_REGEX_MAX_CHARS;
  const hasBuild = opts.stats !== undefined || opts.context !== undefined;
  const { detectedArchetypes, hazards } = detectBuildHazards({
    stats: opts.stats,
    context: opts.context,
    archetypes: opts.archetypes,
    avoidKeywords: opts.avoidKeywords,
    includeDangerous: opts.includeDangerous ?? false,
  });

  const deadly = new Set(hazards.flatMap(h => h.modTypes));
  const groups: TargetGroup[] = [];
  for (const h of hazards) {
    const samps: string[] = [];
    for (const mt of h.modTypes) {
      const rec = fam.get(mt);
      if (rec) for (const s of rec.renderedSamples) if (!samps.includes(s)) samps.push(s);
    }
    for (const s of h.sampleStatTexts) if (!samps.includes(s)) samps.push(s);
    if (samps.length) groups.push([h.hazardId, samps]);
  }
  const neg = [...STANDARD_TOOLTIP_BOILERPLATE];
  for (const [mt, rec] of fam) if (!deadly.has(mt)) neg.push(...rec.renderedSamples.map(stripWaystoneBonusLines));

  const brick = compileMinimalStashRegex('brick_highlight', groups, neg, {
    maxChars,
    usageNote: bi(
      '標記倉庫中致命／會毀圖的換界石，方便取出用混沌石重洗或在重鑄台 3 換 1。',
      'Highlights DEADLY / BRICKED Waystones in your stash tab so you can pull them out to Chaos-reroll or 3-to-1 at the Reforging Bench.',
    ),
  });
  const safe = compileMinimalStashRegex('safe_runnable', groups, neg, {
    negate: true,
    maxChars,
    usageNote: bi(
      '反向倉庫搜尋（`!"..."`），標記不含任何毀圖詞綴、可以安全跑的換界石。',
      'Negated PoE2 Stash Search (`!"..."`) highlighting SAFE Waystones with zero build-bricking modifiers.',
    ),
  });
  for (const h of hazards) {
    const probe = h.sampleStatTexts.join(' ');
    h.regexToken = brick.tokens.find(t => searchI(t, probe)) ?? brick.tokens[0] ?? '';
  }

  const juicing = compileWaystoneJuicingRegex({
    minWaystoneDropPct: opts.minWaystoneDropPct ?? 120,
    minPackSizePct: opts.minPackSizePct === undefined ? 20 : opts.minPackSizePct,
    wantKeywords: opts.wantKeywords,
    maxChars,
  });
  const tablet = compileTabletRollingRegex({ wantKeywords: opts.tabletWantKeywords, tabletPreset: opts.tabletPreset, maxChars });
  const vendor = opts.vendorPreset || opts.vendorWantKeywords?.length || hasBuild
    ? compileVendorShoppingRegex({ vendorPreset: opts.vendorPreset, wantKeywords: opts.vendorWantKeywords, stats: opts.stats, context: opts.context, maxChars })
    : null;
  const relic = opts.relicPreset || opts.relicWantKeywords?.length
    ? compileSekhemaRelicRegex({ wantKeywords: opts.relicWantKeywords, relicPreset: opts.relicPreset, maxChars })
    : null;
  const custom = opts.stashWantKeywords?.length || opts.stashAvoidKeywords?.length
    ? compileGeneralStashRegex({ wantKeywords: opts.stashWantKeywords, avoidKeywords: opts.stashAvoidKeywords, baseGroup: opts.stashBaseGroup, maxChars })
    : null;

  const atlasWarnings: Bilingual[] = [
    bi(
      '6 詞綴稀有換界石的可用復活次數為 0（死一次就毀掉地圖並耗掉所有輿圖機制）：衝經驗或跑高成本的首領／譫妄配置時，請使用 4–5 詞綴的換界石（2–1 次復活）。',
      '6-mod Rare Waystones have 0 Revives Available (1 death bricks the map and consumes all Atlas mechanics): stick to 4–5 mod Waystones (2–1 revives) when pushing XP or running expensive Boss / Delirium setups.',
    ),
    bi(
      'PoE2 0.5.5 中，碑牌要和換界石一起直接放入地圖裝置（不要再找 0.1–0.3 版已移除的失落高塔碑牌欄位）。',
      'In PoE2 0.5.5, slot Precursor Tablets DIRECTLY into the Map Device alongside your Waystone (never look for obsolete 0.1–0.3 Lost Tower tablet slots).',
    ),
  ];
  if (detectedArchetypes.includes('ci')) {
    atlasWarnings.push(bi(
      'CI 警告：除非透過天賦／傳奇轉換，基礎暈眩門檻會以生命 = 1 計算；0 次復活的換界石請避開「+% 怪物暈眩累積」。',
      "CI Alert: Base Stun Threshold scales with Life=1 unless converted via passives/uniques; avoid '+% Monster Stun Buildup' on 0-revive Waystones.",
    ));
  }
  if (detectedArchetypes.includes('archmage_mom')) {
    atlasWarnings.push(bi(
      '大法師／MoM 警告：「虹吸魔力地面」（褻瀆詞綴 of Siphoning）每分鐘抽走 1,200 魔力，攻擊與有效生命會同時崩潰。',
      "Archmage / MoM Alert: 'Patches of Mana Siphoning Ground' (Desecrated 'of Siphoning') drains 1,200 Mana/min and collapses both offense and EHP.",
    ));
  }
  const itemCheck = opts.waystoneItem ? inspectWaystoneItem(opts.waystoneItem, hazards, brick, juicing) : null;
  return {
    detectedArchetypes,
    hazards,
    brickRegex: brick,
    safeRunnableRegex: safe,
    juicingRegex: juicing,
    tabletRegex: tablet,
    vendorRegex: vendor,
    relicRegex: relic,
    customStashRegex: custom,
    reviveSchedule: buildReviveSchedule(),
    atlasWarnings,
    itemCheck,
  };
}
