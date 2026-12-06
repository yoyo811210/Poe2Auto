// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Port of poe2brain tests/test_filters.py + tests/test_journeys_filters.py (PoB-less fallback paths).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  STRICTNESS_TIERS, auditThemeCvd, buildFilterContextFromPob, builtinThemePresets, colorHex, composeTheme,
  computeWcagContrast, decodeWav, defaultFilterDir, detectRhythmicPulses, emptyBuildFilterContext, filterDirView,
  filterPresets, generateFilter, generateSoundPack, getFilterGamedataIndex, getVisualTheme, groupDiagnostics,
  healFilterText, listVisualThemes, measureHighFrequencyEnergyRatio, mergeBuildFilterContexts, neverSinkUrl,
  normalizeCvdFlag, parseFilterText, parseLookIntent, planFilterInstall, queryTopBasesForContext,
  renderFilterPreviewHtml, resolveStrictness, restyleFilter, rgba, simulateCvdColor, suggestNonClashingName,
  toFilterClass, FilterValidator, workshopGenerate, workshopRestyle,
} from '../src/brain/filter/index.ts';
import type { BuildFilterContext, SoundPack } from '../src/brain/filter/index.ts';

const idx = getFilterGamedataIndex();
const ctx = (o: Partial<BuildFilterContext>): BuildFilterContext => ({ ...emptyBuildFilterContext(), ...o });

test('sqlite item class translation and 0.5.5 index', () => {
  assert.equal(toFilterClass('Body Armour', idx), 'Body Armours');
  assert.equal(toFilterClass('SoulCore', idx), 'Augment');
  assert.equal(toFilterClass('TowerAugmentation', idx), 'Tablet');
  assert.equal(toFilterClass('UtilityFlask', idx), 'Charms');
  assert.equal(toFilterClass('Map', idx), 'Waystones');
  assert.equal(toFilterClass('Warstaff', idx), 'Quarterstaves');
  assert.equal(toFilterClass('UncutReservationGemStackable', idx), 'Uncut Spirit Gems');
  assert.equal(toFilterClass('UncutSkillGemStackable', idx), 'Uncut Skill Gems');
  assert.equal(toFilterClass('Meta Skill Gem', idx), null);
  assert.equal(toFilterClass('PinnacleKey_OLD', idx), null);
  assert.ok(idx.basetypeToClasses.has('Gold'));
  assert.ok(idx.livePoe2Basetypes.has("Zarokh's Reliquary Key: Temporalis"));
  assert.ok(idx.livePoe2Basetypes.has('Origin Core'));
  assert.ok(!idx.basetypeToClasses.has('Fist of Kalguur'));
  assert.ok(!idx.basetypeToClasses.has('Fragments of the Past'));
  for (const d of ['Orb of Alteration', 'Omen of Homogenising Exaltation', 'Omen of Recombination']) assert.ok(idx.dormantOrRemovedBasetypes.has(d), d);
});

const BAD_FILTER = `
Show
\tClass == "Body Armour"
\tBaseType == "Fist of Kalguur" "Orb of Alteration" "Omen of Homogenising Exaltation"
\tSocketGroup "RGB"
\tMapTier >= 15
\tHasExplicitMod >= 2 "Merciless"
\tItemLevel >= 82
\tItemLevel <= 70
\tSetFontSize 12
\tCustomAlertSound "/Users/abs/divine.wav" 300
\tContinue
\tSetTextColor 255 255 255 255

Show
\tBaseType == "Divine Orb"
\tSetFontSize 45

Show
\tBaseType == "Divine Orb"
\tSetFontSize 40
`;

const GOOD_FILTER = `
Show
\tClass == "Quarterstaves"
\tRarity Rare
\tSockets >= 2
\tUnidentifiedItemTier >= 4
\tHasExplicitMod >=2 "Merciless" "Flaring"
\tSetFontSize 42
\tSetTextColor 255 215 90 255
\tSetBorderColor 255 215 90 255
\tSetBackgroundColor 20 16 28 245
\tPlayAlertSound 2 300
\tPlayEffect Yellow Temp
\tMinimapIcon 1 Yellow Diamond
`;

test('validator catches all seven PoE2 crash-trap groups (bilingual diagnostics)', () => {
  const v = new FilterValidator();
  const rep = v.validateText(BAD_FILTER, { filterDir: filterDirView([]) });
  assert.equal(rep.valid, false);
  const codes = new Set(rep.diagnostics.map(d => d.code));
  for (const c of ['internal_item_class_id', 'unknown_basetype', 'dormant_or_removed_item', 'poe1_legacy_condition',
    'has_explicit_mod_space', 'contradictory_condition', 'font_size_out_of_range', 'absolute_sound_path',
    'statement_after_continue', 'shadowed_rule']) assert.ok(codes.has(c), c);
  for (const d of rep.diagnostics) {
    assert.ok(d.message.en.length > 0 && d.message.zh.length > 0, d.code);
    assert.ok(d.group);
  }
  const groups = groupDiagnostics(rep);
  assert.ok(Array.isArray(groups) || typeof groups === 'object');

  const good = v.validateText(GOOD_FILTER);
  assert.equal(good.valid, true);
  assert.equal(good.errorCount, 0);
  assert.equal(good.warningCount, 0);
});

test('builtin themes and agentic composer: WCAG + hierarchy', () => {
  const themes = listVisualThemes();
  assert.ok(themes.length >= 8);
  const presets = builtinThemePresets();
  for (const id of ['forbidden_abyss', 'solaris_gold', 'vaal_blood', 'cyberpunk_neon', 'darkmode_obsidian', 'cobalt_arcane', 'zen_minimal', 'colorblind_safe']) {
    assert.ok(id in presets, id);
  }
  for (const t of themes) {
    assert.ok(t.name.zh && t.name.en);
    for (const [k, st] of Object.entries(t.tiers)) {
      assert.ok(st.fontSize >= 18 && st.fontSize <= 45);
      const ratio = computeWcagContrast(st.textColor, st.backgroundColor);
      assert.ok(ratio >= 4.5, `${t.id}.${k} contrast ${ratio}`);
    }
  }
  const composed = composeTheme('synthwave neon pink and cyan on pitch black, huge text on divines, subtle muted yellows on b-tier', {
    overrides: { c: { textColor: '#202026', backgroundColor: '#181820' } },
  });
  assert.equal(composed.basePreset, 'cyberpunk_neon');
  assert.equal(composed.tiers.s_plus!.fontSize, 45);
  assert.equal(composed.tiers.b!.beam, null);
  assert.ok(composed.tiers.c!.contrastRatio >= 4.5);
  const fonts = ['s_plus', 's', 'a', 'b', 'c', 'd'].map(k => composed.tiers[k]!.fontSize);
  assert.deepEqual(fonts, [...fonts].sort((a, b) => b - a));

  const cyberObs = composeTheme('cyberpunk neon magenta and cyan on deep obsidian, huge divine labels');
  assert.equal(cyberObs.basePreset, 'cyberpunk_neon');
  assert.equal(cyberObs.tiers.s_plus!.fontSize, 45);
  assert.equal(colorHex(cyberObs.tiers.s_plus!.borderColor), '#ff0099');
  assert.equal(colorHex(cyberObs.tiers.s!.borderColor), '#00f5ff');
  assert.equal(cyberObs.tiers.s!.beam?.color, 'Pink');
  assert.equal(cyberObs.tiers.a!.beam?.color, 'Cyan');
  const bg = cyberObs.tiers.s!.backgroundColor;
  assert.deepEqual([bg.r, bg.g, bg.b], [14, 16, 23]);
});

test('Chinese look prompt and intent (Simplified + Traditional)', () => {
  const intent = parseLookIntent('赛博霓虹 护耳 凌晨2点 电子音效');
  assert.equal(intent.warmNightMode, true);
  assert.equal(intent.soundStyle, 'cyber_synth');
  assert.equal(intent.cvdSafe, null);
  const cvd = parseLookIntent('暗黑金色 红绿色盲 轻柔钢琴');
  assert.equal(cvd.cvdSafe, 'deuteranopia');
  assert.equal(cvd.soundStyle, 'zen_minimal');
  const zh = parseLookIntent('暗黑金色 中文语音播报');
  assert.equal(zh.soundStyle, 'voice_callout');
  assert.equal(zh.voiceLanguage, 'zh');
  const tw = parseLookIntent('賽博霓虹 護耳 凌晨2點 電子音效');
  assert.equal(tw.warmNightMode, true);
  assert.equal(tw.soundStyle, 'cyber_synth');

  for (const prompt of ['赛博霓虹，品红和青色，纯黑背景，神圣超大', '賽博霓虹，品紅和青色，純黑背景，神聖超大']) {
    const t = composeTheme(prompt);
    assert.equal(t.basePreset, 'cyberpunk_neon', prompt);
    assert.equal(t.id, 'custom_cyberpunk_neon');
    assert.equal(t.tiers.s_plus!.fontSize, 45);
    assert.equal(colorHex(t.tiers.s_plus!.borderColor), '#ff0099');
    assert.equal(colorHex(t.tiers.s!.borderColor), '#00f5ff');
    const bg = t.tiers.s!.backgroundColor;
    assert.deepEqual([bg.r, bg.g, bg.b], [6, 7, 11]);
  }
});

function pcmPeak(bytes: Uint8Array): number {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let peak = 0;
  for (let off = 44; off + 1 < bytes.length; off += 2) peak = Math.max(peak, Math.abs(dv.getInt16(off, true)));
  return peak;
}

test('sound pack: synth tones and voice callout (tones without TTS)', async () => {
  const synth = await generateSoundPack({
    style: 'cyber_synth', packId: 'cyber_phrygian',
    params: { musicalKey: 'F#', scale: 'phrygian', brightness: 1.35, punch: 1.25, reverbTail: 0.9 },
    tiers: ['s_plus', 'a', 'b'],
  });
  assert.equal(synth.manifest.packId, 'poe2auto_cyber_phrygian');
  assert.deepEqual(new Set(Object.keys(synth.manifest.clips)), new Set(['s_plus', 'a', 'b']));
  const wav = synth.wavs.s_plus!;
  const dec = decodeWav(wav);
  assert.equal(dec.channels, 2);
  assert.equal(dec.sampleRate, 44100);
  const peak = pcmPeak(wav);
  assert.ok(peak >= 20000 && peak <= 32767, `peak ${peak}`);
  assert.ok(synth.files.some(f => f.name === 'poe2auto_cyber_phrygian/s_plus.wav'));
  assert.ok(synth.files.some(f => f.name === 'poe2auto_cyber_phrygian/manifest.json'));

  const voice = await generateSoundPack({ style: 'voice_callout', packId: 'callout_test', params: { customCallouts: { s_plus: 'Mirror Tier!' } }, tiers: ['s_plus'] });
  const clip = voice.manifest.clips.s_plus!;
  assert.equal(clip.sampleRate, 44100);
  assert.equal(clip.channels, 2);
  assert.equal(clip.bits, 16);
  assert.ok(voice.wavs.s_plus!.length > 44);

  // Injected TTS is used when present.
  const seen: string[] = [];
  const withTts = await generateSoundPack({
    style: 'voice_callout', packId: 'tts_test', tiers: ['s_plus', 'build_upgrade'], params: { voiceLanguage: 'zh' },
    tts: async req => { seen.push(`${req.language}:${req.text}`); const n = 22050; const s = new Float64Array(n); for (let i = 0; i < n; i++) s[i] = 0.5 * Math.sin(i / 10); return { left: s, sampleRate: 44100, backend: 'mock' }; },
  });
  assert.equal(withTts.manifest.clips.s_plus!.calloutText, '神聖石，出大貨！');
  assert.equal(withTts.manifest.clips.build_upgrade!.calloutText, '核心裝備基底！');
  assert.ok(seen.includes('zh:神聖石，出大貨！'), seen.join(','));
  assert.ok(withTts.manifest.clips.s_plus!.backendUsed.includes('mock'));
});

test('native generator: all strictnesses valid with unique safety', () => {
  for (const s of STRICTNESS_TIERS) {
    const r = generateFilter({ filterName: `test_${s}`, strictness: s, theme: 'solaris_gold' });
    assert.ok(r.validation.valid, s);
    assert.equal(r.validation.errorCount, 0);
    assert.ok(r.filterText.includes("Zarokh's Reliquary Key: Temporalis"));
    assert.ok(r.filterText.includes('"Silk Robe"'), s);
    assert.ok(r.filterText.includes('"Stellar Amulet"'), s);
  }
});

test('PoB build-aware generation (plain PoB inputs)', () => {
  const fromPob = buildFilterContextFromPob({ className: 'Monk', ascendancyName: 'Invoker', level: 85, mainSkill: 'Tempest Flurry', equippedBases: ['Slicing Quarterstaff'], fireResist: 40, coldResist: 75, lightningResist: 75, chaosResist: -10 }, idx);
  assert.ok(fromPob.weaponFilterClasses.includes('Quarterstaves'));
  assert.ok(fromPob.uncappedResists.includes('fire'));
  assert.ok(fromPob.uncappedResists.includes('chaos'));
  const c = ctx({
    className: 'Monk', ascendancyName: 'Invoker', level: 85, mainSkill: 'Tempest Flurry', weaponFilterClasses: ['Quarterstaves'],
    preferredArmourTags: ['dex_int_armour', 'dex_armour'], uncappedResists: ['fire', 'chaos'], equippedBases: ['Slicing Quarterstaff'],
  });
  for (const bc of [c, fromPob]) {
    const r = generateFilter({ strictness: 'strict', theme: 'cobalt_arcane', buildContext: bc });
    assert.ok(r.validation.valid);
    assert.ok(r.filterText.includes('pob_top_weapons_ilvl81'));
    assert.ok(r.filterText.includes('"Quarterstaves"'));
    assert.ok(r.filterText.includes('"Ruby Charm"'));
  }
});

const STALE_NEVERSINK = `# NeverSink's Indepth Loot Filter - for Path of Exile 2
# VERSION: 0.10.4

# [[0100]] OVERRIDE AREA 1
Show # %D6 $type->gold $tier->stack3
\tStackSize >= 1000
\tBaseType == "Gold"
\tSetFontSize 40
\tSetTextColor 255 255 255 255
\tSetBorderColor 255 255 255 255
\tSetBackgroundColor 20 20 0 255

Show # %D9 $type->currency $tier->s
\tClass == "Stackable Currency"
\tBaseType == "Divine Orb" "Mirror of Kalandra" "Fist of Kalguur"
\tSetFontSize 45
\tSetTextColor 255 0 0 255
\tSetBorderColor 255 0 0 255
\tSetBackgroundColor 255 255 255 255
\tPlayAlertSound 6 300

Show # %D4 $type->fragments- $tier->b
\tBaseType == "Fragments of the Past"
\tSetFontSize 38

Show # $type->exoticmods $tier->cmranged
\tHasExplicitMod >= 1 "Merciless" "Flaring"
\tSetFontSize 40
`;

test('NeverSink healer + restyler: zero errors, fetchText injected', async () => {
  assert.equal(new FilterValidator().validateText(STALE_NEVERSINK).valid, false);
  const pack = await generateSoundPack({ style: 'zen_minimal', packId: 'zen_ns', tiers: ['s_plus', 's', 'a', 'b', 'c'] });
  const healed = await restyleFilter({ sourceText: STALE_NEVERSINK, theme: 'darkmode_obsidian', soundPack: pack.manifest, requireCustomSounds: true, baseOnly: false });
  assert.ok(healed.validation.valid, JSON.stringify(healed.validation.diagnostics.slice(0, 3)));
  assert.equal(healed.validation.errorCount, 0);
  assert.ok(healed.healedBasetypes.includes('Fist of Kalguur'));
  assert.ok(healed.healedBasetypes.includes('Fragments of the Past'));
  assert.ok(!healed.filterText.includes('Fist of Kalguur'));
  assert.ok(healed.filterText.includes("Zarokh's Reliquary Key: Temporalis"));
  assert.ok(healed.filterText.includes('HasExplicitMod >=1'));

  const urls: string[] = [];
  const remote = await restyleFilter({
    strictness: 'strict', stylePrompt: 'cyberpunk neon magenta and cyan on deep obsidian', baseOnly: false,
    fetchText: async url => { urls.push(url); assert.ok(url.includes('3-STRICT.filter')); return STALE_NEVERSINK; },
  });
  assert.equal(urls.length, 1);
  assert.ok(urls[0]!.startsWith('https://raw.githubusercontent.com/'));
  assert.equal(urls[0], neverSinkUrl('strict'));
  assert.ok(remote.validation.valid);
  assert.ok(remote.healedBasetypes.includes('Fist of Kalguur'));
});

test('restyle base_only default keeps a valid player filter untouched', async () => {
  const src = 'Show\n\tBaseType == "Divine Orb"\n\tSetFontSize 42\n\tSetTextColor 11 22 33 255\n\tPlayAlertSound 4 200\n';
  const r = await restyleFilter({ sourceText: src });
  assert.ok(r.validation.valid);
  assert.equal(r.injectedOverrideBlocks, 0);
  assert.equal(r.filterText, src);
  const themed = await restyleFilter({ sourceText: src, theme: 'cyberpunk_neon' });
  assert.ok(themed.validation.valid);
  assert.ok(!themed.filterText.includes('SetTextColor 11 22 33'));
});

test('preview HTML and install planner (never overwrites)', async () => {
  assert.equal(defaultFilterDir({ platform: 'darwin', home: '/Users/alice' }), '/Users/alice/Library/Application Support/Path of Exile 2');
  assert.equal(defaultFilterDir({ platform: 'win32', home: 'C:\\Users\\alice' }), 'C:\\Users\\alice\\Documents\\My Games\\Path of Exile 2');

  const pack = await generateSoundPack({ style: 'arcade_retro', packId: 'arcade_pack', tiers: ['s_plus', 's', 'a'] });
  const theme = composeTheme('vaal crimson and gold');
  const res = generateFilter({ filterName: 'poe2auto_arcade', theme, soundPack: pack.manifest, requireCustomSounds: true });
  assert.ok(res.validation.valid);

  assert.throws(() => planFilterInstall({ targetDir: 'C:\\x\\onlinefilters', filterName: res.filterName, filterText: res.filterText, soundPack: pack, exists: () => false }), /onlinefilters/);

  const plan = planFilterInstall({ targetDir: 'C:\\Users\\alice\\Documents\\My Games\\Path of Exile 2', filterName: res.filterName, filterText: res.filterText, soundPack: pack, exists: () => false });
  assert.equal(plan.filterFileName, 'poe2auto_arcade.filter');
  assert.ok(plan.files.some(f => f.name === 'poe2auto_arcade_pack/s_plus.wav'));
  assert.ok(plan.validation.valid);
  assert.equal(plan.renamedFilter, false);

  const existing = new Set(['poe2auto_arcade.filter', 'poe2auto_arcade_pack/s_plus.wav']);
  const plan2 = planFilterInstall({ targetDir: 'D:\\PoE2', filterName: 'poe2auto_arcade', filterText: res.filterText, soundPack: pack, exists: p => existing.has(p) });
  assert.equal(plan2.filterFileName, 'poe2auto_arcade (2).filter');
  assert.equal(plan2.soundPackId, 'poe2auto_arcade_pack_2');
  assert.ok(plan2.renamedSoundPack && plan2.renamedFilter);
  for (const f of plan2.files) assert.ok(!existing.has(f.name), f.name);
  const filterFile = plan2.files.find(f => f.name.endsWith('.filter'))!;
  assert.ok(String(filterFile.contents).includes('poe2auto_arcade_pack_2/s_plus.wav'));
  assert.ok(!String(filterFile.contents).includes('"poe2auto_arcade_pack/'));
  assert.ok(plan2.validation.valid, JSON.stringify(plan2.validation.diagnostics.slice(0, 3)));

  assert.equal(suggestNonClashingName('a.filter', n => n === 'a.filter' || n === 'a (2).filter'), 'a (3).filter');

  const html = renderFilterPreviewHtml(theme, { result: res, soundPack: pack });
  assert.ok(html.includes('data:audio/wav;base64,'));
  assert.ok(html.includes('Divine Orb'));
  assert.ok(html.includes('Contrast'));
  const htmlZh = renderFilterPreviewHtml(theme, { result: res, soundPack: pack, lang: 'zh', embedAudio: false });
  assert.ok(!htmlZh.includes('data:audio/wav;base64,'));
});

test('endgame sections, strictness pruning and zh (Taiwan) default callouts', async () => {
  const strict = generateFilter({ filterName: 'strict_055', strictness: 'strict', theme: 'darkmode_obsidian' });
  assert.ok(strict.validation.valid);
  for (const s of ['Quality >= 21', 'Sockets >= 3', 'ItemLevel == 19', 'jewellery_ilvl81', 'meta_weapons_ilvl82',
    '$type->salvage $tier->multi_sockets', 'flasks_charms_endgame', 'jewellery_normal_magic_endgame', '$type->gems $tier->uncut_low']) {
    assert.ok(strict.filterText.includes(s), s);
  }
  const uber = generateFilter({ filterName: 'uber_055', strictness: 'uber_strict', theme: 'solaris_gold' });
  assert.ok(uber.validation.valid);
  assert.ok(uber.filterText.includes('Quality >= 21'));
  assert.ok(uber.filterText.includes('Sockets >= 3'));
  assert.ok(!uber.filterText.includes('$type->salvage $tier->multi_sockets'));
  assert.ok(uber.filterText.includes('uncut_support_low'));

  const zh = await generateSoundPack({ style: 'voice_callout', packId: 'zh_callout_test', params: { voiceLanguage: 'zh' }, tiers: ['s_plus', 'build_upgrade'], prosodicFallback: true });
  assert.equal(zh.manifest.clips.s_plus!.calloutText, '神聖石，出大貨！');
  assert.equal(zh.manifest.clips.build_upgrade!.calloutText, '核心裝備基底！');
  assert.ok(zh.files.some(f => f.name === 'poe2auto_zh_callout_test/s_plus.wav'));
});

const ALL_CLASSES: Array<[string, string, string[], string[]]> = [
  ['Ranger', 'Deadeye', ['Bows'], ['Quivers']], ['Ranger', 'Pathfinder', ['Bows'], ['Quivers']],
  ['Huntress', 'Amazon', ['Spears'], ['Bucklers']], ['Huntress', 'Spirit Walker', ['Spears'], ['Bucklers']], ['Huntress', 'Ritualist', ['Spears'], ['Bucklers']],
  ['Warrior', 'Titan', ['Two Hand Maces', 'One Hand Maces'], ['Shields']], ['Warrior', 'Warbringer', ['Two Hand Maces', 'One Hand Maces'], ['Shields']],
  ['Warrior', 'Smith of Kitava', ['Two Hand Maces', 'One Hand Maces'], ['Shields']],
  ['Mercenary', 'Tactician', ['Crossbows'], []], ['Mercenary', 'Witchhunter', ['Crossbows'], []], ['Mercenary', 'Gemling Legionnaire', ['Crossbows'], []],
  ['Druid', 'Oracle', ['Talismans', 'Staves'], []], ['Druid', 'Shaman', ['Talismans', 'Staves'], []],
  ['Witch', 'Infernalist', ['Wands', 'Sceptres', 'Staves'], ['Foci']], ['Witch', 'Blood Mage', ['Wands', 'Sceptres', 'Staves'], ['Foci']],
  ['Witch', 'Lich', ['Wands', 'Sceptres', 'Staves'], ['Foci']], ['Witch', 'Abyssal Lich', ['Wands', 'Sceptres', 'Staves'], ['Foci']],
  ['Sorceress', 'Stormweaver', ['Wands', 'Sceptres', 'Staves'], ['Foci']], ['Sorceress', 'Chronomancer', ['Wands', 'Sceptres', 'Staves'], ['Foci']],
  ['Sorceress', 'Disciple of Varashta', ['Wands', 'Sceptres', 'Staves'], ['Foci']],
  ['Monk', 'Martial Artist', ['Quarterstaves'], []], ['Monk', 'Invoker', ['Quarterstaves'], []], ['Monk', 'Acolyte of Chayula', ['Quarterstaves'], []],
];

test('journey 8: all 8 classes / 23 ascendancies weapon + offhand mapping', () => {
  assert.equal(new Set(ALL_CLASSES.map(c => c[0])).size, 8);
  assert.equal(ALL_CLASSES.length, 23);
  for (const [cls, asc, weapons, offhands] of ALL_CLASSES) {
    const c = buildFilterContextFromPob({ className: cls, ascendancyName: asc, level: 86 }, idx);
    for (const w of weapons) assert.ok(c.weaponFilterClasses.includes(w), `${cls}/${asc} missing ${w}: ${c.weaponFilterClasses}`);
    for (const o of offhands) assert.ok(c.offhandFilterClasses.includes(o), `${cls}/${asc} missing ${o}: ${c.offhandFilterClasses}`);
    for (const fc of [...c.weaponFilterClasses, ...c.offhandFilterClasses]) {
      assert.ok(idx.validFilterClasses.has(fc), fc);
      assert.ok(!idx.internalOnlyClassIds.has(fc), fc);
    }
    const [topW, topA] = queryTopBasesForContext(c, idx);
    assert.ok(topW.length, `${cls}/${asc} no weapons`);
    assert.ok(topA.length, `${cls}/${asc} no armours`);
    const covered = new Set<string>();
    for (const wb of topW) {
      assert.ok(idx.livePoe2Basetypes.has(wb), wb);
      assert.ok(!wb.startsWith('Runeforged ') && !wb.startsWith('Runemastered '), wb);
      for (const fc of idx.basetypeToClasses.get(wb) ?? []) covered.add(fc);
    }
    for (const fc of [...c.weaponFilterClasses, ...c.offhandFilterClasses]) assert.ok(covered.has(fc), `${cls}/${asc} ${fc} crowded out of ${topW}`);
  }
});

function warmAndBright(): Promise<[SoundPack, SoundPack]> {
  return Promise.all([
    generateSoundPack({ style: 'celestial_chime', packId: 'bright_ref', params: { brightness: 1.6, punch: 1.5 } }),
    generateSoundPack({ style: 'celestial_chime', packId: 'night_tinnitus_safe', params: { musicalKey: 'D', scale: 'pentatonic', brightness: 0.75, punch: 0.7, reverbTail: 0.8, warmNightMode: true, lowpassHz: 2000 } }),
  ]);
}

test('journey 8: deuteranopia CVD + 2am tinnitus-safe Spirit Walker end to end', async () => {
  const sw = ctx({
    className: 'Huntress', ascendancyName: 'Spirit Walker', level: 90, mainSkill: 'Twister', weaponFilterClasses: ['Spears'],
    offhandFilterClasses: ['Bucklers'], preferredArmourTags: ['dex_armour', 'dex_int_armour'], uncappedResists: ['chaos'],
    equippedBases: ['Grand Spear', 'Desert Buckler'],
  });

  const preset = auditThemeCvd(getVisualTheme('colorblind_safe'), { minCvdDeltaE: 14, requireUniqueShapes: true });
  assert.ok(preset.cvdSafe, JSON.stringify(preset));
  assert.ok(preset.minDeuteranopiaDeltaE >= 14);
  assert.ok(preset.minProtanopiaDeltaE >= 14);
  assert.deepEqual(preset.duplicateMinimapShapes, []);
  assert.deepEqual(preset.redGreenConflicts, []);
  assert.equal(preset.distinctMinimapShapeCount, 10);

  const nightCb = composeTheme('deuteranopia red-green colorblind safe obsidian dark look, huge text on divines');
  const nightAudit = auditThemeCvd(nightCb, { minCvdDeltaE: 12, requireUniqueShapes: true });
  assert.ok(nightAudit.cvdSafe, JSON.stringify(nightAudit));
  assert.deepEqual(nightAudit.duplicateMinimapShapes, []);
  assert.deepEqual(nightAudit.redGreenConflicts, []);

  const bad = getVisualTheme('forbidden_abyss');
  const s = bad.tiers.s!, a = bad.tiers.a!;
  s.textColor = rgba(220, 55, 45); s.borderColor = rgba(220, 55, 45); s.backgroundColor = rgba(20, 20, 20, 255); s.beam!.color = 'Red';
  a.textColor = rgba(55, 175, 50); a.borderColor = rgba(55, 175, 50); a.backgroundColor = rgba(20, 20, 20, 255); a.beam!.color = 'Green';
  const badAudit = auditThemeCvd(bad, { minCvdDeltaE: 12 });
  assert.equal(badAudit.cvdSafe, false);
  assert.ok(badAudit.redGreenConflicts.length);
  assert.ok(getVisualTheme('forbidden_abyss').tiers.s!.beam!.color !== 'Red', 'getVisualTheme must return a copy');
  const simRed = simulateCvdColor(rgba(220, 55, 45), 'deuteranopia');
  assert.ok(Math.abs(simRed.r - simRed.g) < 35);

  const [bright, warm] = await warmAndBright();
  const pulses: Record<string, number> = {};
  for (const tk of ['s_plus', 's', 'a', 'b', 'c', 'build_upgrade', 'waystone_high', 'chancing']) {
    assert.equal(warm.manifest.clips[tk]!.lowpassHzApplied, 2000);
    const wl = decodeWav(warm.wavs[tk]!).left;
    const bl = decodeWav(bright.wavs[tk]!).left;
    const whf = measureHighFrequencyEnergyRatio(wl, 2500);
    const bhf = measureHighFrequencyEnergyRatio(bl, 2500);
    assert.ok(whf < 0.015, `${tk} warm hf ${whf}`);
    assert.ok(whf < bhf * 0.15, `${tk} warm ${whf} bright ${bhf}`);
    pulses[tk] = detectRhythmicPulses(wl).length;
  }
  assert.equal(pulses.c, 1);
  assert.equal(pulses.b, 2);
  assert.equal(pulses.a, 3);
  assert.equal(pulses.s, 4);
  assert.ok(pulses.s_plus! >= 5);
  const bu = detectRhythmicPulses(decodeWav(warm.wavs.build_upgrade!).left);
  const ws = detectRhythmicPulses(decodeWav(warm.wavs.waystone_high!).left);
  assert.ok(bu.length >= 3 && ws.length >= 3);
  assert.ok(Math.abs((bu[1]! - bu[0]!) - (ws[1]! - ws[0]!)) > 0.03);

  const res = generateFilter({
    filterName: 'hc_ssf_spirit_walker_2am', strictness: 'very_strict', theme: nightCb, soundPack: warm.manifest,
    requireCustomSounds: true, league: 'HC SSF Forbidden Rites', buildContext: sw,
  });
  assert.ok(res.validation.valid);
  for (const tok of ['"Spears"', '"Bucklers"', '"Grand Spear"', '"Desert Buckler"', 'pob_azmeri_idols', '"Bear Idol"']) assert.ok(res.filterText.includes(tok), tok);
  const hidden = new Set<string>();
  for (const b of parseFilterText(res.filterText).blocks) if (b.visibility === 'Hide') for (const st of b.statements) if (st.keyword === 'BaseType') st.values.forEach(v => hidden.add(v));
  assert.ok(!hidden.has('Exalted Orb'));
});

test('journey 9: duo co-op shared filter and custom voice callouts', async () => {
  const carry = ctx({
    className: 'Monk', ascendancyName: 'Martial Artist', level: 93, mainSkill: 'Tempest Flurry', weaponFilterClasses: ['Quarterstaves'],
    preferredArmourTags: ['dex_int_armour', 'int_armour', 'dex_armour'], uncappedResists: ['fire'], equippedBases: ['Slicing Quarterstaff'],
  });
  const support = ctx({
    className: 'Witch', ascendancyName: 'Lich', level: 92, mainSkill: 'Hexblast', weaponFilterClasses: ['Sceptres'], offhandFilterClasses: ['Foci'],
    preferredArmourTags: ['int_armour'], uncappedResists: ['chaos'], equippedBases: ['Omen Sceptre', 'Tasalian Focus', 'Ancestral Tiara'],
  });
  const party = mergeBuildFilterContexts([carry, support]);
  assert.ok(party.weaponFilterClasses.includes('Quarterstaves'));
  assert.ok(party.weaponFilterClasses.includes('Sceptres'));
  assert.ok(party.offhandFilterClasses.includes('Foci'));
  assert.ok(party.preferredArmourTags.includes('int_armour'));
  assert.ok(['dex_int_armour', 'dex_armour'].some(t => party.preferredArmourTags.includes(t)));
  assert.equal(party.partyMembers.length, 2);

  const lines = { s_plus: 'Split this Divine!', build_upgrade: 'Party gear upgrade!', waystone_high: 'Tier sixteen waystone!' };
  const pack = await generateSoundPack({ style: 'voice_callout', packId: 'duo_party_callouts', customCallouts: lines, prosodicFallback: true });
  for (const [tk, line] of Object.entries(lines)) {
    const clip = pack.manifest.clips[tk]!;
    assert.equal(clip.calloutText, line);
    assert.ok(clip.durationSeconds >= 0.35);
  }

  const native = generateFilter({ filterName: 'duo_coop_native', strictness: 'very_strict', theme: 'cyberpunk_neon', soundPack: pack.manifest, requireCustomSounds: true, buildContexts: [carry, support] });
  assert.ok(native.validation.valid);
  for (const tok of ['"Quarterstaves"', '"Sceptres"', '"Foci"', '"Wrath Sceptre"', '"Omen Sceptre"', '"Tasalian Focus"', '"Ancestral Tiara"',
    'poe2auto_duo_party_callouts/s_plus.wav', 'poe2auto_duo_party_callouts/build_upgrade.wav', 'poe2auto_duo_party_callouts/waystone_high.wav']) {
    assert.ok(native.filterText.includes(tok), tok);
  }

  const nsFixture = `# NeverSink's Indepth Loot Filter - for Path of Exile 2
# VERSION: 0.10.4 - 4-VERY-STRICT
Show # $type->currency $tier->s
\tClass == "Stackable Currency"
\tBaseType == "Divine Orb" "Mirror of Kalandra" "Fist of Kalguur"
\tSetFontSize 45
\tPlayAlertSound 6 300

Show # $type->waystones $tier->t16
\tClass == "Waystones"
\tWaystoneTier >= 15
\tSetFontSize 42
`;
  const ns = await restyleFilter({ sourceText: nsFixture, strictness: 'very_strict', theme: 'cyberpunk_neon', soundPack: pack.manifest, requireCustomSounds: true, baseOnly: false, buildContexts: [carry, support], filterName: 'duo_coop_neversink_4_very_strict' });
  assert.ok(ns.validation.valid, JSON.stringify(ns.validation.diagnostics.slice(0, 3)));
  for (const tok of ['"Quarterstaves"', '"Sceptres"', '"Foci"', '"Omen Sceptre"', '"Tasalian Focus"']) assert.ok(ns.filterText.includes(tok), tok);

  const html = renderFilterPreviewHtml(getVisualTheme('cyberpunk_neon'), { result: native, soundPack: pack });
  for (const s of [...Object.values(lines), 'Martial Artist', 'Lich']) assert.ok(html.includes(s), s);
});

const BROKEN_LEGACY = [
  '# ===============================================================',
  '# Migrated Custom Filter from PoE1 3.25 + PoE2 0.1 Early Access',
  '# ===============================================================',
  '',
  '# Block 1: Maps migrated badly from PoE1 with Continue before actions & FontSize 52',
  'Show', '\tClass "Map"', '\tMapTier >= 15', '\tContinue', '\tSetFontSize 52', '\tSetTextColor 255 240 150 255',
  '\tSetBorderColor 245 158 11 255', '\tSetBackgroundColor 35 20 10 245', '\tPlayAlertSound 4 300', '\tPlayEffect Orange', '\tMinimapIcon 0 Orange Square',
  '',
  '# Block 2: Pure PoE1 5-Link / Chromatic RGB Vendor Recipe (must be pruned!)',
  'Show', '\tSocketGroup "RGB"', '\tLinkedSockets >= 5', '\tSetFontSize 42', '\tSetTextColor 255 255 255 255', '\tPlayAlertSound 2 300',
  '',
  '# Block 3: Patch 0.1 Caster ES Body Armour with singular Class, Expert prefix & links',
  'Show', '\tClass "Body Armour"', '\tBaseType == "Expert Hexer\'s Robe"', '\tSocketGroup "RGB"', '\tLinkedSockets >= 5', '\tRarity Rare',
  '\tItemLevel >= 82', '\tHasExplicitMod >= 2 "Merciless"', '\tSetFontSize 52', '\tSetTextColor 120 255 190 255', '\tSetBorderColor 0 245 212 255',
  '\tSetBackgroundColor 12 34 30 248', '\tPlayAlertSound 5 300',
  '',
  '# Block 4: Patch 0.1 Caster Wand with singular Class, glued AdvancedAttuned Wand',
  'Show', '\tClass "Wand"', '\tBaseType == "AdvancedAttuned Wand"', '\tRarity Magic Rare', '\tHasExplicitMod >= 2 "Merciless"', '\tContinue',
  '\tSetFontSize 48', '\tSetTextColor 125 211 252 255', '\tPlayEffect Cyan Temp', '\tMinimapIcon 1 Cyan Diamond',
  '',
  '# Block 5: Renamed Patch 0.1 Expert Dualstring Bow -> Gemini Bow',
  'Show', '\tClass == "Bow"', '\tBaseType == "Expert Dualstring Bow"', '\tItemLevel >= 78', '\tSetFontSize 12', '\tSetTextColor 255 215 90 255',
  '',
  '# Block 6: Pure dead PoE1 / 0.4 currency & scarabs (entire block must be pruned!)',
  'Show', '\tBaseType == "Orb of Alteration" "Omen of Homogenising Exaltation" "Chaos Scarab"', '\tSetFontSize 45', '\tSetTextColor 255 0 0 255', '\tPlayAlertSound 6 300',
  '',
  '# Block 7: Mixed currency block with live Divine/Exalted + dead PoE1/0.4 currencies',
  'Show', '\tClass == "StackableCurrency"',
  '\tBaseType == "Divine Orb" "Exalted Orb" "Orb of Alteration" "Omen of Homogenising Exaltation" "Chaos Scarab"',
  '\tSetFontSize 52', '\tSetTextColor 255 215 0 255', '\tSetBorderColor 255 70 120 255', '\tSetBackgroundColor 25 8 31 255',
  '\tPlayAlertSound 6 300', '\tPlayEffect Red', '\tMinimapIcon 0 Red Star',
  '',
  '# Block 8: Gold pile fallback',
  'Show', '\tBaseType == "Gold"', '\tStackSize >= 500', '\tSetFontSize 34',
  '',
].join('\n');

test('journey 10: broken legacy 80-line filter doctor and auto-healer', () => {
  assert.ok(BROKEN_LEGACY.split('\n').length >= 80);
  const raw = new FilterValidator().validateText(BROKEN_LEGACY);
  assert.equal(raw.valid, false);
  assert.ok(raw.errorCount >= 10);
  const codes = new Set(raw.diagnostics.map(d => d.code));
  for (const c of ['internal_item_class_id', 'poe1_legacy_condition', 'statement_after_continue', 'unknown_basetype',
    'dormant_or_removed_item', 'has_explicit_mod_space', 'font_size_out_of_range']) assert.ok(codes.has(c), c);

  const rep = healFilterText(BROKEN_LEGACY);
  assert.ok(rep.valid);
  assert.ok(rep.validation.valid, JSON.stringify(rep.validation.diagnostics));
  assert.equal(rep.validation.errorCount, 0);
  assert.equal(rep.prunedBlocks, 2);
  assert.ok(rep.fixesApplied.length >= 12, String(rep.fixesApplied.length));

  const code = rep.healedText.split('\n').filter(l => !l.trimStart().startsWith('#')).join('\n');
  for (const s of ['WaystoneTier >= 15', '"Body Armours"', '"Wands"', '"Waystones"', '"Bows"', '"Stackable Currency"', '"Hexer\'s Robe"',
    '"Attuned Wand"', '"Gemini Bow"', '"Divine Orb"', '"Exalted Orb"', 'HasExplicitMod >=2 "Merciless"', 'SetFontSize 45', 'SetFontSize 18']) {
    assert.ok(code.includes(s), s);
  }
  for (const s of ['MapTier', 'SocketGroup', 'LinkedSockets', "Expert Hexer's Robe", 'AdvancedAttuned Wand', 'Expert Dualstring Bow',
    'Orb of Alteration', 'Omen of Homogenising Exaltation', 'Chaos Scarab', 'HasExplicitMod >= 2', 'SetFontSize 52', 'SetFontSize 48', 'SetFontSize 12']) {
    assert.ok(!code.includes(s), s);
  }
  const cont = parseFilterText(rep.healedText).blocks.filter(b => b.statements.some(s => s.keyword === 'Continue'));
  assert.equal(cont.length, 2);
  for (const b of cont) {
    assert.equal(b.statements[b.statements.length - 1]!.keyword, 'Continue');
    const kws = new Set(b.statements.slice(0, -1).map(s => s.keyword));
    for (const k of ['SetFontSize', 'SetTextColor', 'PlayEffect', 'MinimapIcon']) assert.ok(kws.has(k), k);
  }
});

test('workshop helpers: strictness aliases, cvd flag, presets, one-call generate/restyle', async () => {
  assert.equal(resolveStrictness('NeverSink:3_strict'), 'strict');
  assert.equal(resolveStrictness('4-VERY-STRICT'), 'very_strict');
  assert.equal(resolveStrictness('semi-strict'), 'semi_strict');
  assert.throws(() => resolveStrictness('nope'));
  assert.equal(normalizeCvdFlag('off'), null);
  assert.equal(normalizeCvdFlag('Protanopia'), 'protanopia');
  assert.equal(normalizeCvdFlag(true), true);

  const p = filterPresets();
  assert.ok(p.visualThemes.length >= 8);
  assert.equal(p.strictnessTiers.length, 6);
  assert.ok(p.strictnessTiers.every(t => t.label.zh && t.label.en));
  assert.ok(p.soundStyles.every(s => s.name.zh && s.name.en));

  const w = await workshopGenerate({ strictness: 'strict', look: '暗黑金色 紅綠色盲', withSoundPack: true });
  assert.ok(w.result.validation.valid);
  assert.ok(w.cvdAudit);
  assert.ok(w.soundPack);
  assert.ok(w.files.some(f => f.name.endsWith('.filter')));
  assert.ok(w.files.some(f => f.name.endsWith('/s_plus.wav')));

  const r = await workshopRestyle({ sourceName: "NeverSink's filter 2 - 3-STRICT.filter", fetchText: async () => STALE_NEVERSINK, sourceText: null, strictness: undefined });
  assert.equal(r.result.strictness, 'semi_strict');
  assert.ok(r.result.validation.valid);
  assert.equal(r.soundPack, null);
});
