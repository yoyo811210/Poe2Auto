// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Static theme presets, PoE2 colour/swatch palettes, tier aliases and look keyword tables
// (poe2brain filters/theme_presets.py). Chinese keywords keep poe2brain's Simplified forms and add
// Traditional (Taiwan) equivalents so prompts typed in either script are understood.

import { L } from './types.ts';
import type { Localized, SemanticDropTier } from './types.ts';

export const CVD_AUDIT_TIERS: readonly string[] = [
  's_plus', 's', 'a', 'b', 'c', 'd', 'build_upgrade', 'waystone_high', 'waystone_prog', 'chancing', 'gold_high',
];

export const CVD_SAFE_COLOR_REMAP: Readonly<Record<string, string>> = { Red: 'Orange', Green: 'Cyan' };

export const TIER_HIERARCHY: readonly SemanticDropTier[] = ['s_plus', 's', 'a', 'b', 'c', 'd'];

export const POE_COLOR_PALETTE: Readonly<Record<string, readonly [number, number, number]>> = {
  Red: [235, 45, 55],
  Green: [60, 220, 95],
  Blue: [65, 130, 250],
  Brown: [165, 105, 55],
  White: [245, 245, 248],
  Yellow: [245, 220, 65],
  Cyan: [65, 235, 235],
  Grey: [150, 155, 165],
  Orange: [245, 145, 40],
  Pink: [245, 95, 185],
  Purple: [175, 80, 245],
};

export type ColorSpec = string | readonly number[];

export type TierPresetSpec = {
  tier: SemanticDropTier;
  fontSize: number;
  fg: ColorSpec;
  border: ColorSpec;
  bg: ColorSpec;
  beam: readonly [string, boolean] | null;
  icon: readonly [number, string, string] | null;
  soundId: number | string | null;
  vol: number;
  minContrast: number;
};

export type ThemePresetSpec = { id: string; name: Localized; description: Localized; tiers: Record<string, TierPresetSpec> };

type TierOpts = { beam?: readonly [string, boolean]; icon?: readonly [number, string, string]; soundId?: number | string; vol?: number; minContrast?: number };

function tp(tier: SemanticDropTier, fontSize: number, fg: ColorSpec, border: ColorSpec, bg: ColorSpec, o: TierOpts = {}): TierPresetSpec {
  return { tier, fontSize, fg, border, bg, beam: o.beam ?? null, icon: o.icon ?? null, soundId: o.soundId ?? null, vol: o.vol ?? 300, minContrast: o.minContrast ?? 4.5 };
}

export const THEME_PRESETS: Readonly<Record<string, ThemePresetSpec>> = {
  forbidden_abyss: {
    id: 'forbidden_abyss',
    name: L('Forbidden Abyss', '禁忌深淵'),
    description: L('Patch 0.5.5 Forbidden Rites signature look: abyssal emerald & royal gold over obsidian-violet.', '0.5.5「禁忌儀式」招牌外觀：深淵翡翠綠與皇家金，襯在黑曜紫底上。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#19081f', '#ff2e63', [255,245,225,255], { beam: ['Red',false], icon: [0,'Red','Star'], soundId: 6, vol: 300, minContrast: 7 }),
      s: tp('s', 44, '#ffd86b', '#ff477e', [36,12,52,252], { beam: ['Purple',false], icon: [0,'Purple','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#52ffb8', '#34e89e', [12,34,30,246], { beam: ['Green',false], icon: [1,'Green','Circle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#7ce8ff', '#38bdf8', [14,24,38,238], { beam: ['Cyan',true], icon: [1,'Cyan','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#e2d9f3', '#7c6f9f', [20,18,30,225], { icon: [2,'Grey','Circle'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#b8b5c8', '#423d58', [16,15,24,200], { vol: 100 }),
      build_upgrade: tp('build_upgrade', 41, '#7effa7', '#00f5d4', [10,38,32,248], { beam: ['Cyan',false], icon: [0,'Cyan','Hexagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#fff099', '#f59e0b', [38,22,10,248], { beam: ['Orange',false], icon: [0,'Orange','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#fde68a', '#b45309', [28,20,12,232], { beam: ['Yellow',true], icon: [1,'Yellow','Square'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#6ee7b7', '#10b981', [12,30,24,235], { beam: ['Green',true], icon: [1,'Green','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#ffe57f', '#fbbf24', [32,26,8,230], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'], vol: 0 }),
      gold_low: tp('gold_low', 24, '#cfc7a8', '#3a3420', [18,18,12,175], { vol: 0 }),
    },
  },
  solaris_gold: {
    id: 'solaris_gold',
    name: L('Solaris Gold', '日耀金輝'),
    description: L('Radiant Temple of Solaris ivory, sun-forged gold, and imperial crimson highlights.', '索拉瑞斯神殿的象牙白、日鑄黃金與帝國緋紅點綴。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#b91c1c', '#f59e0b', [255,251,235,255], { beam: ['Red',false], icon: [0,'Red','Star'], soundId: 6, vol: 300, minContrast: 7 }),
      s: tp('s', 44, '#fef08a', '#fbbf24', [58,22,10,252], { beam: ['Yellow',false], icon: [0,'Yellow','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#fed7aa', '#fb923c', [44,20,8,245], { beam: ['Orange',false], icon: [1,'Orange','Circle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#fde68a', '#d97706', [32,22,10,235], { beam: ['Yellow',true], icon: [1,'Yellow','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#e7e5e4', '#78716c', [26,22,18,222], { icon: [2,'Brown','Circle'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#bdb6ac', '#44403c', [20,18,15,195]),
      build_upgrade: tp('build_upgrade', 41, '#93c5fd', '#3b82f6', [12,24,48,248], { beam: ['Blue',false], icon: [0,'Blue','Hexagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#ffffff', '#f59e0b', [48,28,8,248], { beam: ['White',false], icon: [0,'White','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#fef3c7', '#b45309', [32,22,12,230], { beam: ['Yellow',true], icon: [1,'Yellow','Square'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#86efac', '#22c55e', [14,32,20,235], { beam: ['Green',true], icon: [1,'Green','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#fde047', '#eab308', [36,28,8,230], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'] }),
      gold_low: tp('gold_low', 24, '#d6cfc2', '#44403c', [20,18,14,175]),
    },
  },
  vaal_blood: {
    id: 'vaal_blood',
    name: L('Vaal Sacrificial Blood', '瓦爾獻祭之血'),
    description: L('Corrupted Atziri crimson, sacrificial jade, and gilded Vaal stone.', '腐化的阿茲里緋紅、獻祭翠玉與鍍金瓦爾石。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#7f1d1d', '#dc2626', [255,240,240,255], { beam: ['Red',false], icon: [0,'Red','Star'], soundId: 6, vol: 300, minContrast: 7 }),
      s: tp('s', 44, '#fca5a5', '#ef4444', [52,8,12,252], { beam: ['Red',false], icon: [0,'Red','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#fde047', '#dc2626', [40,12,12,246], { beam: ['Orange',false], icon: [1,'Orange','Circle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#fdba74', '#b91c1c', [32,14,14,236], { beam: ['Red',true], icon: [1,'Red','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#e5d5d5', '#7f1d1d', [24,14,14,222], { icon: [2,'Brown','Circle'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#b8a8a8', '#451a1a', [18,12,12,195]),
      build_upgrade: tp('build_upgrade', 41, '#6ee7b7', '#10b981', [10,36,26,248], { beam: ['Green',false], icon: [0,'Green','Hexagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#fecdd3', '#f43f5e', [46,10,20,248], { beam: ['Pink',false], icon: [0,'Pink','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#fda4af', '#be123c', [30,12,18,232], { beam: ['Red',true], icon: [1,'Red','Square'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#bbf7d0', '#16a34a', [12,30,18,235], { beam: ['Green',true], icon: [1,'Green','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#fde047', '#ca8a04', [34,24,8,230], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'] }),
      gold_low: tp('gold_low', 24, '#c9baba', '#3f2222', [18,14,14,175]),
    },
  },
  cyberpunk_neon: {
    id: 'cyberpunk_neon',
    name: L('Cyberpunk Synthwave Neon', '賽博龐克霓虹'),
    description: L('Hot magenta, laser cyan, and electric lime over pitch-black stealth plates.', '熱力洋紅、雷射青與電光萊姆綠，襯在純黑隱匿名牌上。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#090a10', '#ff007f', [0,245,255,255], { beam: ['Pink',false], icon: [0,'Pink','Star'], soundId: 6, vol: 300, minContrast: 7 }),
      s: tp('s', 44, '#ff66c4', '#00f5ff', [10,8,22,252], { beam: ['Pink',false], icon: [0,'Cyan','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#00f5ff', '#ff007f', [8,14,26,248], { beam: ['Cyan',false], icon: [1,'Cyan','Circle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#b8ff66', '#39ff14', [8,18,14,238], { beam: ['Green',true], icon: [1,'Green','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#cbd5e1', '#6366f1', [10,12,22,225], { icon: [2,'Purple','Circle'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#94a3b8', '#334155', [8,10,18,200]),
      build_upgrade: tp('build_upgrade', 41, '#facc15', '#00f5ff', [12,16,28,250], { beam: ['Yellow',false], icon: [0,'Yellow','Hexagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#e879f9', '#d946ef', [22,8,32,248], { beam: ['Purple',false], icon: [0,'Purple','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#c084fc', '#9333ea', [16,10,26,232], { beam: ['Purple',true], icon: [1,'Purple','Square'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#67e8f9', '#06b6d4', [8,22,28,235], { beam: ['Cyan',true], icon: [1,'Cyan','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#fde047', '#facc15', [20,18,8,232], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'] }),
      gold_low: tp('gold_low', 24, '#94a3b8', '#1e293b', [8,10,16,180]),
    },
  },
  darkmode_obsidian: {
    id: 'darkmode_obsidian',
    name: L('Darkmode Obsidian', '暗色黑曜石'),
    description: L('Zero-glare opaque charcoal nameplates (no white backgrounds) with pastel borders.', '零眩光的不透明炭黑名牌（沒有白底），搭配柔和粉彩邊框。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#ff4d6d', '#ffd166', [16,14,22,255], { beam: ['Red',false], icon: [0,'Red','Star'], soundId: 6, vol: 300, minContrast: 5.5 }),
      s: tp('s', 44, '#ffd166', '#ff9f1c', [18,16,20,252], { beam: ['Orange',false], icon: [0,'Orange','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#72efdd', '#4ea8de', [14,18,24,248], { beam: ['Cyan',false], icon: [1,'Cyan','Circle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#a8dadc', '#457b9d', [14,18,22,240], { beam: ['Blue',true], icon: [1,'Blue','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#d8dee9', '#4c566a', [14,16,20,228], { icon: [2,'Grey','Circle'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#aeb6c4', '#2e3440', [12,14,18,205]),
      build_upgrade: tp('build_upgrade', 41, '#80ed99', '#38b000', [12,22,16,248], { beam: ['Green',false], icon: [0,'Green','Hexagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#f8f9fa', '#adb5bd', [18,20,24,250], { beam: ['White',false], icon: [0,'White','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#dee2e6', '#6c757d', [16,18,22,235], { beam: ['Grey',true], icon: [1,'White','Square'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#9ef01a', '#70e000', [14,22,12,238], { beam: ['Green',true], icon: [1,'Green','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#ffe169', '#dbb42c', [22,20,12,235], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'] }),
      gold_low: tp('gold_low', 24, '#adb5bd', '#343a40', [12,14,16,180]),
    },
  },
  cobalt_arcane: {
    id: 'cobalt_arcane',
    name: L('Cobalt Arcane', '鈷藍奧術'),
    description: L('Chronomancer & Stormweaver glacial sapphire, astral silver, and lightning violet.', '時空術士與風暴編織者的冰川藍寶石、星界銀與閃電紫。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#0f172a', '#2563eb', [236,254,255,255], { beam: ['Cyan',false], icon: [0,'Cyan','Star'], soundId: 6, vol: 300, minContrast: 7 }),
      s: tp('s', 44, '#7dd3fc', '#38bdf8', [10,22,48,252], { beam: ['Blue',false], icon: [0,'Blue','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#c4b5fd', '#8b5cf6', [18,16,42,246], { beam: ['Purple',false], icon: [1,'Purple','Circle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#bae6fd', '#0284c7', [12,22,38,238], { beam: ['Cyan',true], icon: [1,'Cyan','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#e2e8f0', '#475569', [14,20,32,225], { icon: [2,'Blue','Circle'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#94a3b8', '#334155', [12,16,26,200]),
      build_upgrade: tp('build_upgrade', 41, '#5eead4', '#14b8a6', [10,32,34,248], { beam: ['Green',false], icon: [0,'Green','Hexagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#f0f9ff', '#38bdf8', [14,28,52,248], { beam: ['White',false], icon: [0,'White','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#cbd5e1', '#64748b', [14,22,36,232], { beam: ['Blue',true], icon: [1,'Blue','Square'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#6ee7b7', '#10b981', [10,28,26,235], { beam: ['Green',true], icon: [1,'Green','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#fde68a', '#eab308', [28,24,12,230], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'] }),
      gold_low: tp('gold_low', 24, '#94a3b8', '#1e293b', [12,16,24,175]),
    },
  },
  zen_minimal: {
    id: 'zen_minimal',
    name: L('Zen Minimalist', '禪意極簡'),
    description: L('Compact typography, translucent routine plates, and distraction-free mapping.', '精簡字體、半透明的一般名牌，刷圖不分心。'),
    tiers: {
      s_plus: tp('s_plus', 42, '#18181b', '#f43f5e', [250,250,249,250], { beam: ['Red',false], icon: [0,'Red','Star'], soundId: 6, vol: 280, minContrast: 7 }),
      s: tp('s', 40, '#fde68a', '#f59e0b', [24,22,20,235], { beam: ['Yellow',true], icon: [1,'Yellow','Diamond'], soundId: 1, vol: 250 }),
      a: tp('a', 36, '#a7f3d0', '#34d399', [18,24,22,215], { beam: ['Green',true], icon: [1,'Green','Circle'], soundId: 2, vol: 210 }),
      b: tp('b', 32, '#e4e4e7', '#71717a', [18,18,22,190], { icon: [2,'White','Circle'], soundId: 12, vol: 150 }),
      c: tp('c', 28, '#d4d4d8', '#3f3f46', [16,16,18,165], { vol: 0 }),
      d: tp('d', 22, '#a1a1aa', '#27272a', [14,14,16,140], { vol: 0 }),
      build_upgrade: tp('build_upgrade', 38, '#67e8f9', '#22d3ee', [14,26,30,225], { beam: ['Cyan',true], icon: [1,'Cyan','Hexagon'], soundId: 5, vol: 230 }),
      waystone_high: tp('waystone_high', 38, '#fef3c7', '#d97706', [26,22,16,225], { beam: ['Orange',true], icon: [1,'Orange','Square'], soundId: 4, vol: 230 }),
      waystone_prog: tp('waystone_prog', 32, '#e5e7eb', '#6b7280', [18,18,20,190], { icon: [2,'White','Square'], soundId: 4, vol: 160 }),
      chancing: tp('chancing', 34, '#bbf7d0', '#22c55e', [16,24,18,200], { icon: [2,'Green','Kite'], soundId: 7, vol: 180 }),
      gold_high: tp('gold_high', 30, '#fde68a', '#a16207', [22,20,12,180]),
      gold_low: tp('gold_low', 20, '#a1a1aa', '#27272a', [14,14,16,120]),
    },
  },
  colorblind_safe: {
    id: 'colorblind_safe',
    name: L('Okabe-Ito Colorblind Safe', 'Okabe-Ito 色盲友善'),
    description: L('Deuteranopia/protanopia/tritanopia-safe luminance + distinct minimap geometry.', '對綠色盲／紅色盲／藍黃色盲安全的亮度設計，搭配不重複的小地圖圖示形狀。'),
    tiers: {
      s_plus: tp('s_plus', 45, '#000000', '#0072b2', [240,228,66,255], { beam: ['Yellow',false], icon: [0,'Yellow','Star'], soundId: 6, vol: 300, minContrast: 7 }),
      s: tp('s', 44, '#ffb703', '#fb8500', [10,24,56,252], { beam: ['Orange',false], icon: [0,'Orange','Diamond'], soundId: 1, vol: 300, minContrast: 7 }),
      a: tp('a', 41, '#56b4e9', '#00b4d8', [8,18,30,248], { beam: ['Cyan',false], icon: [1,'Cyan','Triangle'], soundId: 2, vol: 300 }),
      b: tp('b', 37, '#f5d0fe', '#a855f7', [48,16,96,246], { beam: ['Pink',true], icon: [1,'Pink','Circle'], soundId: 3, vol: 240 }),
      c: tp('c', 33, '#e2e8f0', '#64748b', [16,18,22,225], { icon: [2,'Grey','Hexagon'], soundId: 12, vol: 170 }),
      d: tp('d', 28, '#94a3b8', '#334155', [10,12,16,195]),
      build_upgrade: tp('build_upgrade', 41, '#7dd3fc', '#38bdf8', [6,48,108,252], { beam: ['Blue',false], icon: [0,'Blue','Pentagon'], soundId: 5, vol: 300 }),
      waystone_high: tp('waystone_high', 42, '#ffffff', '#ffffff', [34,44,64,250], { beam: ['White',false], icon: [0,'White','Square'], soundId: 4, vol: 300 }),
      waystone_prog: tp('waystone_prog', 36, '#fed7aa', '#d97706', [36,20,10,234], { beam: ['Orange',true], icon: [1,'Orange','Moon'], soundId: 4, vol: 220 }),
      chancing: tp('chancing', 38, '#fef08a', '#c084fc', [36,12,68,240], { beam: ['Pink',true], icon: [1,'Pink','Kite'], soundId: 7, vol: 250 }),
      gold_high: tp('gold_high', 36, '#fde047', '#a16207', [46,38,6,234], { beam: ['Yellow',true], icon: [1,'Yellow','Cross'] }),
      gold_low: tp('gold_low', 24, '#cbd5e1', '#334155', [14,16,20,175]),
    },
  },
};

export const NAMED_SWATCHES: Readonly<Record<string, string>> = {
  pink: '#ff4da6',
  'hot pink': '#ff007f',
  magenta: '#ff0099',
  cyan: '#00f5ff',
  teal: '#14b8a6',
  emerald: '#34d399',
  green: '#4ade80',
  lime: '#a3e635',
  gold: '#fbbf24',
  yellow: '#fde047',
  amber: '#f59e0b',
  orange: '#fb923c',
  crimson: '#ef4444',
  red: '#f87171',
  purple: '#c084fc',
  violet: '#a78bfa',
  blue: '#60a5fa',
  sapphire: '#38bdf8',
  silver: '#e2e8f0',
  white: '#f8fafc',
  ivory: '#fffbeb',
  'pitch black': '#06070b',
  obsidian: '#0e1017',
  粉红: '#ff4da6',
  粉紅: '#ff4da6',
  品红: '#ff0099',
  品紅: '#ff0099',
  洋红: '#ff0099',
  洋紅: '#ff0099',
  青色: '#00f5ff',
  电青: '#00f5ff',
  電青: '#00f5ff',
  蓝绿: '#14b8a6',
  藍綠: '#14b8a6',
  翠绿: '#34d399',
  翠綠: '#34d399',
  翡翠: '#34d399',
  荧光绿: '#a3e635',
  螢光綠: '#a3e635',
  金色: '#fbbf24',
  明黄: '#fde047',
  明黃: '#fde047',
  琥珀: '#f59e0b',
  橙色: '#fb923c',
  猩红: '#ef4444',
  猩紅: '#ef4444',
  紫色: '#c084fc',
  紫罗兰: '#a78bfa',
  紫羅蘭: '#a78bfa',
  冰蓝: '#38bdf8',
  冰藍: '#38bdf8',
  宝石蓝: '#38bdf8',
  寶石藍: '#38bdf8',
  银白: '#e2e8f0',
  銀白: '#e2e8f0',
  纯黑: '#06070b',
  純黑: '#06070b',
  黑曜石: '#0e1017',
};

export const CVD_PROMPT_KEYWORDS: readonly string[] = [
  'colorblind', 'colourblind', 'deuteranopia', 'protanopia', 'tritanopia', 'red-green', 'red green', 'cvd', 'okabe', 'accessible',
  '红绿色盲', '紅綠色盲', '绿色盲', '綠色盲', '红色盲', '紅色盲', '蓝黄色盲', '藍黃色盲', '色盲', '色弱', '无障碍', '無障礙',
];

export const PROMPT_PRESET_KEYWORDS: ReadonlyArray<readonly [readonly string[], string]> = [
  [CVD_PROMPT_KEYWORDS, 'colorblind_safe'],
  [['synthwave', 'cyberpunk', 'neon', 'vaporwave', 'laser', '赛博', '賽博', '霓虹', '蒸汽波', '激光', '雷射'], 'cyberpunk_neon'],
  [['zen', 'minimal', 'calm', 'subtle', 'clean', 'low clutter', '极简', '極簡', '禅意', '禪意', '清爽', '克制', '低调', '低調'], 'zen_minimal'],
  [['vaal', 'blood', 'crimson', 'atziri', 'sacrifice', '瓦尔', '瓦爾', '猩红', '猩紅', '血红', '血紅', '鲜血', '鮮血', '祭祀'], 'vaal_blood'],
  [['solaris', 'royal', 'ivory', 'sun', 'golden', '太阳神', '太陽神', '圣金', '聖金', '皇家金', '耀金', '象牙白'], 'solaris_gold'],
  [['cobalt', 'ice', 'frost', 'glacial', 'sapphire', 'storm', '钴蓝', '鈷藍', '奥术', '奧術', '冰蓝', '冰藍', '寒霜', '星界'], 'cobalt_arcane'],
  [['darkmode', 'dark mode', 'obsidian', 'matte', 'no white', '暗黑', '黑曜石', '护眼暗黑', '護眼暗黑', '哑光黑', '霧面黑', '不要白底', '去白底'], 'darkmode_obsidian'],
];

export const TIER_ALIASES: Readonly<Record<string, string>> = {
  divine: 's_plus',
  divines: 's_plus',
  mirror: 's_plus',
  jackpot: 's_plus',
  神圣: 's_plus',
  神聖: 's_plus',
  镜子: 's_plus',
  鏡子: 's_plus',
  魔鏡: 's_plus',
  大奖: 's_plus',
  大獎: 's_plus',
  's+': 's_plus',
  's-plus': 's_plus',
  s_plus: 's_plus',
  's-tier': 's',
  's tier': 's',
  'a-tier': 'a',
  'a tier': 'a',
  'b-tier': 'b',
  'b tier': 'b',
  'c-tier': 'c',
  'c tier': 'c',
  'd-tier': 'd',
  'd tier': 'd',
  build: 'build_upgrade',
  pob: 'build_upgrade',
  流派: 'build_upgrade',
  构筑: 'build_upgrade',
  構築: 'build_upgrade',
  waystone: 'waystone_high',
  waystones: 'waystone_high',
  引路石: 'waystone_high',
  換界石: 'waystone_high',
  异界地图: 'waystone_high',
  異界地圖: 'waystone_high',
};

export const LOOK_CVD_KEYWORDS: ReadonlyArray<readonly [readonly string[], string | true]> = [
  [['deuteranopia', 'deutan', 'red-green', 'red green', '红绿色盲', '紅綠色盲', '绿色盲', '綠色盲'], 'deuteranopia'],
  [['protanopia', 'protan', '红色盲', '紅色盲'], 'protanopia'],
  [['tritanopia', 'tritan', 'blue-yellow', 'blue yellow', '蓝黄色盲', '藍黃色盲'], 'tritanopia'],
  [['colorblind', 'colourblind', 'color-blind', 'cvd', '色盲', '色弱'], true],
];

export const LOOK_WARM_NIGHT_KEYWORDS: readonly string[] = [
  '2am', '2 am', 'late night', 'late-night', 'warm night', 'warm-night', 'tinnitus', 'soft audio', 'no harsh highs', 'ear safe', 'ear-safe',
  '护耳', '護耳', '凌晨', '深夜', '半夜', '不刺耳', '防耳鸣', '防耳鳴', '柔和音效', '低频', '低頻',
];

export const LOOK_SOUND_STYLE_KEYWORDS: ReadonlyArray<readonly [readonly string[], string]> = [
  [['voice', 'callout', 'spoken', 'tts', '语音', '語音', '播报', '播報', '人声', '人聲', '好运来', '好運來', '大货播报', '大貨播報'], 'voice_callout'],
  [['gong', 'ritual gong', 'bronze bell', '铜锣', '銅鑼', '古锣', '古鑼', '祭坛', '祭壇'], 'ritual_gong'],
  [['synthwave', 'cyber synth', 'cyber_synth', 'synth audio', '电子音效', '電子音效', '电音', '電音', '合成器', '赛博音效', '賽博音效'], 'cyber_synth'],
  [['arcade', 'chiptune', '8-bit', '8bit', 'retro audio', '像素', '街机', '街機'], 'arcade_retro'],
  [['zen minimal', 'zen_minimal', 'rhodes', 'piano', 'soft chime', '钢琴', '鋼琴', '电钢', '電鋼', '轻柔', '輕柔'], 'zen_minimal'],
  [['chime', 'celestial', 'bell', '风铃', '風鈴', '清脆', '星铃', '星鈴', '水晶'], 'celestial_chime'],
];

export const LOOK_ZH_VOICE_KEYWORDS: readonly string[] = [
  '中文语音', '中文語音', '中文播报', '中文播報', '国语', '國語', '汉语', '漢語', '华语', '華語', '好运来', '好運來', '大货播报', '大貨播報',
];
