// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Self-contained HTML/CSS nameplate preview of a theme (poe2brain filters/preview.py). No images: beams
// are CSS gradients and minimap icons are text glyphs; sound clips are embedded as WAV data URIs.

import type { SoundPack } from './soundpacks.ts';
import { colorCss, pyRound } from './types.ts';
import type { FilterCompileResult, TierVisualStyle, VisualThemeSpec } from './types.ts';

export const POE_COLOR_HEX: Readonly<Record<string, string>> = {
  Red: '#ef4444', Green: '#22c55e', Blue: '#3b82f6', Brown: '#a16207', White: '#f8fafc', Yellow: '#facc15',
  Cyan: '#06b6d4', Grey: '#94a3b8', Orange: '#f97316', Pink: '#ec4899', Purple: '#a855f7',
};

export const SHAPE_GLYPHS: Readonly<Record<string, string>> = {
  Star: '★', Diamond: '◆', Hexagon: '⬢', Square: '■', Circle: '●', Triangle: '▲', Cross: '✚', Moon: '☾',
  Raindrop: '💧', Kite: '❖', Pentagon: '⬟', UpsideDownHouse: '⛨',
};

type Sample = { tier: string; item: { en: string; zh: string }; subtitle: { en: string; zh: string } };

const SAMPLE_ITEMS_FOR_TIER: readonly Sample[] = [
  { tier: 's_plus', item: { en: 'Divine Orb', zh: '神聖石' }, subtitle: { en: 'S+ Jackpot Currency', zh: 'S+ 頂級通貨' } },
  { tier: 's', item: { en: 'Azmeri Reliquary Key', zh: '阿茲莫里的寶庫鑰匙' }, subtitle: { en: 'S Tier Vault Key / Chase', zh: 'S 級寶庫鑰匙／追逐物' } },
  { tier: 'a', item: { en: "Greater Jeweller's Orb", zh: '高階工匠石' }, subtitle: { en: 'A Tier High Currency', zh: 'A 級高價通貨' } },
  { tier: 'build_upgrade', item: { en: 'Slicing Quarterstaff (Tier 4 Unid)', zh: '斬割細杖（未鑑定 階級 4）' }, subtitle: { en: 'PoB2 Build Priority Base (ilvl 82)', zh: 'PoB2 流派優先基底（物品等級 82）' } },
  { tier: 'waystone_high', item: { en: 'Waystone (Tier 15)', zh: '換界石（階級 15）' }, subtitle: { en: 'Endgame Atlas Sustain', zh: '終局輿圖續航' } },
  { tier: 'b', item: { en: 'Chaos Orb', zh: '混沌石' }, subtitle: { en: 'B Tier Solid Drop', zh: 'B 級實用掉落' } },
  { tier: 'chancing', item: { en: 'Stellar Amulet', zh: '恆星項鍊' }, subtitle: { en: 'Normal Orb of Chance Base', zh: '普通機會石基底' } },
  { tier: 'waystone_prog', item: { en: 'Waystone (Tier 10)', zh: '換界石（階級 10）' }, subtitle: { en: 'Mid Waystone Progression', zh: '中階換界石推進' } },
  { tier: 'c', item: { en: 'Exalted Orb', zh: '崇高石' }, subtitle: { en: 'C Tier Standard Currency', zh: 'C 級一般通貨' } },
  { tier: 'gold_high', item: { en: '1,850x Gold', zh: '1,850 金幣' }, subtitle: { en: 'Large Gold Pile', zh: '大堆金幣' } },
  { tier: 'd', item: { en: 'Regal Orb', zh: '富豪石' }, subtitle: { en: 'D Tier Low Crafting Currency', zh: 'D 級低階通貨' } },
  { tier: 'gold_low', item: { en: '240x Gold', zh: '240 金幣' }, subtitle: { en: 'Small Gold Pile', zh: '小堆金幣' } },
];

const FALLBACK_TONE: Readonly<Record<string, number>> = { s_plus: 880, s: 740, a: 659, build_upgrade: 698, waystone_high: 587, b: 523, chancing: 554, c: 440, d: 349 };

export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
}

function base64(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
}

function renderCard(tier: string, item: string, subtitle: string, style: TierVisualStyle, dataUri: string | null, clipLabel: string, lang: 'en' | 'zh'): string {
  const px = Math.max(11, pyRound(style.fontSize * 0.5));
  let beam = '';
  if (style.beam) {
    const h = POE_COLOR_HEX[style.beam.color] ?? '#ffffff';
    beam = `<div class="loot-beam${style.beam.temp ? ' beam-temp' : ''}" style="background: linear-gradient(to top, ${h}dd 0%, ${h}44 55%, transparent 100%);"></div>`;
  }
  let icon = '';
  if (style.minimapIcon && style.minimapIcon.size >= 0) {
    const h = POE_COLOR_HEX[style.minimapIcon.color] ?? '#ffffff';
    const glyph = SHAPE_GLYPHS[style.minimapIcon.shape] ?? '●';
    const scale = ({ 0: 16, 1: 13, 2: 10 } as Record<number, number>)[style.minimapIcon.size] ?? 13;
    icon = `<span class="mm-icon" style="color:${h};font-size:${scale}px">${glyph}</span>`;
  }
  const onclick = dataUri ? 'playEmbedded(this)' : `playFallbackTone(${FALLBACK_TONE[tier] ?? 440})`;
  const dataAttr = dataUri ? ` data-audio="${dataUri}"` : '';
  const plate = `font-size:${px}px;color:${colorCss(style.textColor)};border-color:${colorCss(style.borderColor)};background:${colorCss(style.backgroundColor)};`;
  const metrics = lang === 'zh'
    ? `字級 ${style.fontSize} · 對比 ${style.contrastRatio}:1 · ${escapeHtml(clipLabel)}`
    : `Font ${style.fontSize} · Contrast ${style.contrastRatio}:1 · ${escapeHtml(clipLabel)}`;
  return `
    <div class="drop-card" onclick="${onclick}"${dataAttr}>
      ${beam}
      <div class="plate-wrap">
        <span class="nameplate" style="${plate}">
          ${icon}${escapeHtml(item)}
        </span>
      </div>
      <div class="card-footer">
        <span class="tier-pill">${escapeHtml(subtitle)}</span>
        <span class="metrics">${metrics}</span>
      </div>
    </div>`;
}

const CSS = [
  ':root { color-scheme: dark; }',
  'body { margin:0; padding:32px; background:#090b10; color:#e5e7eb; font-family:Inter,"Microsoft JhengHei",system-ui,sans-serif; }',
  'header { max-width:1220px; margin:0 auto 24px; }',
  'h1 { margin:0 0 6px; font-size:24px; font-weight:700; letter-spacing:-0.01em; }',
  '.sub { color:#94a3b8; font-size:14px; margin-bottom:12px; }',
  '.build-banner { background:#111827; border:1px solid #1f2937; padding:10px 14px; border-radius:8px; font-size:13px; color:#a7f3d0; }',
  '.grid { max-width:1220px; margin:0 auto; display:grid; grid-template-columns:repeat(auto-fill,minmax(340px,1fr)); gap:20px; }',
  '.drop-card { position:relative; height:158px; border-radius:12px; border:1px solid #1e2433; background:radial-gradient(circle at 50% 68%, #1a1f2c 0%, #0d1017 78%); display:flex; flex-direction:column; justify-content:flex-end; align-items:center; padding:16px; cursor:pointer; overflow:hidden; transition:transform 0.12s ease, border-color 0.12s ease; }',
  '.drop-card:hover { transform:translateY(-2px); border-color:#475569; }',
  '.loot-beam { position:absolute; bottom:58px; left:50%; width:6px; height:96px; transform:translateX(-50%); filter:blur(1.5px); pointer-events:none; }',
  '.beam-temp { animation:pulseBeam 1.8s ease-in-out infinite; }',
  '@keyframes pulseBeam { 0%,100% { opacity:0.9; height:92px; } 50% { opacity:0.25; height:56px; } }',
  '.plate-wrap { position:relative; z-index:2; margin-bottom:18px; max-width:100%; display:flex; justify-content:center; }',
  '.nameplate { display:inline-flex; align-items:center; gap:6px; max-width:100%; box-sizing:border-box; padding:5px 14px; border:2px solid; font-weight:700; letter-spacing:0.025em; box-shadow:0 6px 20px rgba(0,0,0,0.72); user-select:none; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }',
  '.card-footer { width:100%; display:flex; flex-direction:column; gap:3px; text-align:center; z-index:2; }',
  '.tier-pill { font-size:12px; font-weight:600; color:#e2e8f0; }',
  '.metrics { font-size:11px; color:#94a3b8; }',
].join('\n  ');

export type PreviewOptions = {
  result?: FilterCompileResult | null;
  soundPack?: SoundPack | null;
  lang?: 'en' | 'zh';
  /** Embed the pack's WAVs as data URIs (default true). */
  embedAudio?: boolean;
};

/** Render a standalone HTML page previewing every tier's nameplate, beam, icon and sound. */
export function renderFilterPreviewHtml(theme: VisualThemeSpec, opts: PreviewOptions = {}): string {
  const lang = opts.lang ?? 'en';
  const result = opts.result ?? null;
  const pack = opts.soundPack ?? null;
  const zh = lang === 'zh';
  const bc = result?.buildContext ?? null;
  let buildLabel: string | null = null;
  if (bc) {
    if (bc.equippedBases.length) buildLabel = zh ? `${bc.equippedBases[0]}（未鑑定 階級 4）` : `${bc.equippedBases[0]} (Tier 4 Unid)`;
    else if (bc.weaponFilterClasses.length) buildLabel = zh ? `${bc.weaponFilterClasses[0]} 基底（未鑑定 階級 4）` : `${bc.weaponFilterClasses[0]} Base (Tier 4 Unid)`;
  }
  const cards: string[] = [];
  for (const s of SAMPLE_ITEMS_FOR_TIER) {
    const style = theme.tiers[s.tier];
    if (!style) continue;
    const item = s.tier === 'build_upgrade' && buildLabel ? buildLabel : s.item[lang];
    const clip = pack?.manifest.clips[s.tier];
    const wav = pack?.wavs[s.tier];
    const uri = clip && wav && opts.embedAudio !== false ? `data:audio/wav;base64,${base64(wav)}` : null;
    let clipDesc: string;
    if (clip) clipDesc = `🔊 ${clip.filenameWav}` + (clip.calloutText ? (zh ? `（「${clip.calloutText}」）` : ` ("${clip.calloutText}")`) : '');
    else if (style.builtinSoundId !== null) clipDesc = zh ? `🔔 內建音效 #${style.builtinSoundId}` : `🔔 Builtin #${style.builtinSoundId}`;
    else clipDesc = zh ? '無聲' : 'Silent';
    cards.push(renderCard(s.tier, item, s.subtitle[lang], style, uri, clipDesc, lang));
  }

  const strict = result ? result.strictness : 'semi_strict';
  const league = result ? (result.league ?? (zh ? '國服' : 'CN realm')) : 'Forbidden Rites';
  let banner = '';
  if (bc) {
    const off = bc.offhandFilterClasses.length ? ` · ${zh ? '副手' : 'Offhands'}: ${escapeHtml(bc.offhandFilterClasses.join(', '))}` : '';
    const party = bc.partyMembers.length > 1 ? ` · ${zh ? '隊伍' : 'Party'}: ${escapeHtml(bc.partyMembers.join(' & '))}` : '';
    banner = `<div class="build-banner">${zh ? 'PoB2 流派' : 'PoB2 Build Context'}: <strong>${escapeHtml(bc.ascendancyName || bc.className || 'Custom')}</strong> `
      + `(Lv ${bc.level}, ${escapeHtml(bc.mainSkill || 'Active Skill')}) · ${zh ? '武器' : 'Weapons'}: ${escapeHtml(bc.weaponFilterClasses.join(', '))}${off} · `
      + `${zh ? '護甲' : 'Armour'}: ${escapeHtml(bc.preferredArmourTags.join(', '))}${party}</div>`;
  }
  const meta = `<span style="color:#64748b;font-weight:400">· Patch 0.5.5 (${escapeHtml(league)}) · ${escapeHtml(strict)}</span>`;
  let sub = zh
    ? `${escapeHtml(theme.description.zh)} — 點擊任一地上物品名牌即可試聽提示音。`
    : `${escapeHtml(theme.description.en)} — Click any ground item nameplate to audition its alert sound.`;
  if (result && (result.themeId === 'neversink_original' || result.themeId === 'source_original')) {
    sub = zh ? '主題範例。請在遊戲中載入你的 .filter 以預覽原始樣式。' : 'Theme sample. Load your .filter in the game to preview the original styles.';
  }
  const title = theme.name[lang];
  return `<!doctype html>
<html lang="${zh ? 'zh-Hant-TW' : 'en'}">
<head>
<meta charset="utf-8">
<title>Poe2Auto Filter Studio — ${escapeHtml(title)}</title>
<style>
  ${CSS}
</style>
</head>
<body>
<header>
  <h1>${escapeHtml(title)} ${meta}</h1>
  <div class="sub">${sub}</div>
  ${banner}
</header>
<main class="grid">
  ${cards.join('')}
</main>
<script>
let audioCtx = null;
function playEmbedded(el) {
  const src = el.getAttribute('data-audio');
  if (!src) return;
  const a = new Audio(src);
  a.play();
}
function playFallbackTone(freq) {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(freq * 1.5, now + 0.09);
  gain.gain.setValueAtTime(0.22, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + 0.4);
}
</script>
</body>
</html>
`;
}
