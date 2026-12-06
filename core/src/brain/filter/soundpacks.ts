// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Synthesised tier alert tones as 44.1 kHz 16-bit stereo WAV (poe2brain filters/soundpacks.py).
// Everything is in memory: the pack comes back as files to write. Spoken callouts are optional and
// come from an injected TTS function (default: tones only). MP3 export (ffmpeg) is not ported.

import { L, hasCjk, pyRound, pyRoundTo } from './types.ts';
import type { Localized, SoundPackStyle } from './types.ts';

export const SAMPLE_RATE = 44100;
export const WARM_NIGHT_DEFAULT_LOWPASS_HZ = 2100.0;
const BUTTERWORTH_Q_CASCADE = [0.54119610, 1.30656296] as const;

const CALLOUT_TIER_ALIASES: Readonly<Record<string, string>> = {
  's+': 's_plus', 's-plus': 's_plus', divine: 's_plus', divines: 's_plus', mirror: 's_plus', jackpot: 's_plus',
  build: 'build_upgrade', upgrade: 'build_upgrade', pob: 'build_upgrade',
  waystone: 'waystone_high', waystones: 'waystone_high', t16: 'waystone_high', t15: 'waystone_high', chance: 'chancing',
};

export const NOTE_SEMITONES: Readonly<Record<string, number>> = {
  C: 0, 'C#': 1, DB: 1, D: 2, 'D#': 3, EB: 3, E: 4, F: 5, 'F#': 6, GB: 6, G: 7, 'G#': 8, AB: 8, A: 9, 'A#': 10, BB: 10, B: 11,
};
export const MUSICAL_KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export type SynthScale = 'lydian' | 'major' | 'minor' | 'pentatonic' | 'phrygian' | 'dorian';
export const SCALE_INTERVALS: Readonly<Record<SynthScale, readonly number[]>> = {
  lydian: [0, 2, 4, 6, 7, 9, 11, 12, 14, 16],
  major: [0, 2, 4, 5, 7, 9, 11, 12, 14, 16],
  minor: [0, 2, 3, 5, 7, 8, 10, 12, 14, 15],
  pentatonic: [0, 2, 4, 7, 9, 12, 14, 16, 19, 21],
  phrygian: [0, 1, 3, 5, 7, 8, 10, 12, 13, 15],
  dorian: [0, 2, 3, 5, 7, 9, 10, 12, 14, 15],
};

export const DEFAULT_TIER_CALLOUTS: Readonly<Record<string, string>> = {
  s_plus: 'Divine Tier!',
  s: 'High Value Drop!',
  a: 'Notable Drop',
  b: 'Good Currency',
  build_upgrade: 'Build Upgrade Base!',
  waystone_high: 'High Tier Waystone',
  chancing: 'Chance Base',
};

/** Taiwan-wording Chinese callouts (game terms follow the TW client: 神聖石, 換界石, 機會石). */
export const DEFAULT_TIER_CALLOUTS_ZH: Readonly<Record<string, string>> = {
  s_plus: '神聖石，出大貨！',
  s: '高價值掉落！',
  a: '優質通貨',
  b: '實用通貨',
  build_upgrade: '核心裝備基底！',
  waystone_high: '高階換界石',
  chancing: '機會石基底',
};

export const SOUND_PACK_TIERS = ['s_plus', 's', 'a', 'b', 'c', 'build_upgrade', 'waystone_high', 'chancing'] as const;

export const SOUND_STYLE_INFO: Readonly<Record<SoundPackStyle, { name: Localized; description: Localized }>> = {
  celestial_chime: { name: L('Celestial chime', '星界鐘鳴'), description: L('5-voice stereo-panned FM crystalline bell arpeggio with detuned shimmer.', '五聲部立體聲 FM 水晶鐘琶音，帶有微失諧的閃爍感。') },
  ritual_gong: { name: L('Ritual gong', '祭儀銅鑼'), description: L('Inharmonic bronze gong partials with sub-bass transient punch and stereo beating.', '非諧和的青銅鑼泛音，加上超低音衝擊與立體聲拍頻。') },
  cyber_synth: { name: L('Cyber synth', '賽博合成器'), description: L('Detuned band-limited sawtooth synthwave lead with octave sub-bass.', '微失諧的限頻鋸齒波合成器主音，搭配低八度超低音。') },
  arcade_retro: { name: L('Arcade retro', '復古街機'), description: L('25%/50% duty-cycle chiptune pulse arpeggio with triangle sub-bass.', '25%／50% 工作週期的晶片音樂脈衝琶音，搭配三角波低音。') },
  zen_minimal: { name: L('Zen minimal', '禪意極簡'), description: L('Low-fatigue Rhodes-style electric piano tine ticks for marathon mapping.', '低疲勞的 Rhodes 電鋼琴音色短音，適合長時間刷圖。') },
  voice_callout: { name: L('Voice callout', '語音播報'), description: L('Instant 140ms FM chime attack mixed with auto-ducked spoken tier callouts.', '140 毫秒即時 FM 鐘聲起音，混入自動壓低背景的語音分級播報。') },
};

export type SoundSynthesisParams = {
  musicalKey: string;
  scale: SynthScale;
  brightness: number;
  punch: number;
  reverbTail: number;
  tempoScale: number;
  warmNightMode: boolean;
  lowpassHz: number | null;
  peakCeiling: number;
  voiceName: string | null;
  voiceLanguage: 'en' | 'zh';
  customCallouts: Record<string, string>;
};

export function defaultSynthParams(over: Partial<SoundSynthesisParams> = {}): SoundSynthesisParams {
  const p: SoundSynthesisParams = {
    musicalKey: 'D', scale: 'lydian', brightness: 1.0, punch: 1.0, reverbTail: 1.0, tempoScale: 1.0, warmNightMode: false,
    lowpassHz: null, peakCeiling: 0.89, voiceName: null, voiceLanguage: 'en', customCallouts: {}, ...over,
  };
  const range = (name: string, v: number, lo: number, hi: number) => {
    if (!(v >= lo && v <= hi)) throw new Error(`${name} must be in [${lo}, ${hi}], got ${v}`);
  };
  range('brightness', p.brightness, 0.25, 2.5);
  range('punch', p.punch, 0.25, 2.5);
  range('reverbTail', p.reverbTail, 0.25, 2.5);
  range('tempoScale', p.tempoScale, 0.4, 2.5);
  range('peakCeiling', p.peakCeiling, 0.15, 0.98);
  if (p.lowpassHz !== null) range('lowpassHz', p.lowpassHz, 400, 18000);
  if (!(p.scale in SCALE_INTERVALS)) throw new Error(`Unsupported scale '${p.scale}' (expected one of: ${Object.keys(SCALE_INTERVALS).join(', ')}).`);
  return p;
}

export type GeneratedSoundClip = {
  tier: string;
  filenameWav: string;
  relativeFilterPath: string;
  durationSeconds: number;
  bytesWav: number;
  sampleRate: number;
  channels: number;
  bits: number;
  backendUsed: string;
  calloutText: string | null;
  lowpassHzApplied: number | null;
  hfEnergyRatioAbove2500hz: number | null;
};

/** JSON-serialisable pack description (also written as manifest.json). */
export type SoundPackManifest = {
  packId: string;
  style: SoundPackStyle;
  params: SoundSynthesisParams;
  clips: Record<string, GeneratedSoundClip>;
};

export type FileToWrite = { name: string; contents: string | Uint8Array };

export type SoundPack = {
  manifest: SoundPackManifest;
  /** WAV bytes per tier (same data as in `files`). */
  wavs: Record<string, Uint8Array>;
  /** `<packId>/<tier>.wav` + `<packId>/manifest.json`, relative to the PoE2 filter folder. */
  files: FileToWrite[];
};

/** Mono or stereo float PCM in [-1, 1]. */
export type TtsAudio = { left: ArrayLike<number>; right?: ArrayLike<number>; sampleRate: number; backend: string };
export type TtsRequest = { text: string; language: 'en' | 'zh'; voiceName: string | null };
/**
 * Optional speech hook (poe2brain used a local OpenAI-compatible endpoint or macOS `say`). Return
 * null to fall back. Chinese text uses Taiwan wording; pick a zh-TW voice when language is 'zh'.
 */
export type TtsFunction = (req: TtsRequest) => Promise<TtsAudio | null>;

type Stereo = [Float64Array, Float64Array];

function midiToHz(m: number): number {
  return 440 * 2 ** ((m - 69) / 12);
}

export function scaleFrequencies(key: string, scale: string, degrees: readonly number[], octave = 5): number[] {
  const semi = NOTE_SEMITONES[key.trim().toUpperCase()] ?? 2;
  const iv = SCALE_INTERVALS[scale as SynthScale] ?? SCALE_INTERVALS.lydian;
  const base = 12 * (octave + 1) + semi;
  return degrees.map(d => midiToHz(base + iv[Math.min(d, iv.length - 1)]!));
}

function normalizeCalloutMap(raw: Readonly<Record<string, string>> | null | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw ?? {})) {
    const clean = k.trim().toLowerCase().replace(/ /g, '_');
    const canon = CALLOUT_TIER_ALIASES[clean] ?? CALLOUT_TIER_ALIASES[k.trim().toLowerCase()] ?? clean;
    if (typeof v === 'string' && v.trim()) out[canon] = v.trim();
  }
  return out;
}

function effectiveLowpass(p: SoundSynthesisParams): number | null {
  if (p.lowpassHz !== null) return p.lowpassHz;
  return p.warmNightMode ? WARM_NIGHT_DEFAULT_LOWPASS_HZ : null;
}

function biquad(x: ArrayLike<number>, b0: number, b1: number, b2: number, a1: number, a2: number): Float64Array {
  const out = new Float64Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i]!;
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    out[i] = y0;
    x2 = x1; x1 = x0; y2 = y1; y1 = y0;
  }
  return out;
}

/** 4th-order Butterworth IIR low-pass (-24 dB/oct). */
export function applyLowpassFilter(left: ArrayLike<number>, right: ArrayLike<number>, cutoffHz: number, sampleRate = SAMPLE_RATE): Stereo {
  const fc = Math.max(250, Math.min(cutoffHz, sampleRate * 0.45));
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cos = Math.cos(w0), sin = Math.sin(w0);
  let l: ArrayLike<number> = left, r: ArrayLike<number> = right;
  for (const q of BUTTERWORTH_Q_CASCADE) {
    const alpha = sin / (2 * q);
    const inv = 1 / (1 + alpha);
    const b1 = (1 - cos) * inv;
    const b0 = 0.5 * b1;
    const a1 = -2 * cos * inv;
    const a2 = (1 - alpha) * inv;
    l = biquad(l, b0, b1, b0, a1, a2);
    r = biquad(r, b0, b1, b0, a1, a2);
  }
  return [Float64Array.from(l), Float64Array.from(r)];
}

/** Fraction [0, 1] of signal energy above `cutoffHz` (4th-order high-pass). */
export function measureHighFrequencyEnergyRatio(samples: ArrayLike<number>, cutoffHz = 2500, sampleRate = SAMPLE_RATE): number {
  if (!samples.length) return 0;
  let total = 0;
  for (let i = 0; i < samples.length; i++) total += samples[i]! * samples[i]!;
  if (total <= 1e-12) return 0;
  const fc = Math.max(250, Math.min(cutoffHz, sampleRate * 0.45));
  const w0 = (2 * Math.PI * fc) / sampleRate;
  const cos = Math.cos(w0), sin = Math.sin(w0);
  let hp: ArrayLike<number> = samples;
  for (const q of BUTTERWORTH_Q_CASCADE) {
    const alpha = sin / (2 * q);
    const inv = 1 / (1 + alpha);
    const b0 = 0.5 * (1 + cos) * inv;
    const b1 = -(1 + cos) * inv;
    hp = biquad(hp, b0, b1, b0, -2 * cos * inv, (1 - alpha) * inv);
  }
  let hf = 0;
  for (let i = 0; i < hp.length; i++) hf += hp[i]! * hp[i]!;
  return pyRoundTo(Math.min(1, Math.max(0, hf / total)), 6);
}

/** Note-onset peak timestamps (seconds) with prominence gating. */
export function detectRhythmicPulses(samples: ArrayLike<number>, sampleRate = SAMPLE_RATE, minSeparationSeconds = 0.045): number[] {
  const n = samples.length;
  if (!n) return [];
  const win = Math.max(1, Math.trunc(0.016 * sampleRate));
  const pass1 = new Float64Array(n);
  let run = 0;
  for (let i = 0; i < n; i++) {
    run += Math.abs(samples[i]!);
    if (i >= win) run -= Math.abs(samples[i - win]!);
    pass1[i] = run / Math.min(i + 1, win);
  }
  const env = new Float64Array(n);
  run = 0;
  for (let i = 0; i < n; i++) {
    run += pass1[i]!;
    if (i >= win) run -= pass1[i - win]!;
    env[i] = run / Math.min(i + 1, win);
  }
  let peakEnv = 0;
  for (let i = 0; i < n; i++) if (env[i]! > peakEnv) peakEnv = env[i]!;
  if (peakEnv <= 1e-6) return [];
  const thresh = peakEnv * 0.22;
  const minProm = peakEnv * 0.08;
  const minSep = Math.max(1, Math.trunc(minSeparationSeconds * sampleRate));
  const peaks: number[] = [];
  let valley = 0;
  for (let i = 1; i < n - 1; i++) {
    valley = Math.min(valley, env[i]!);
    if (env[i]! >= thresh && env[i]! >= env[i - 1]! && env[i]! > env[i + 1]!) {
      if (!peaks.length) {
        peaks.push(i);
        valley = env[i]!;
      } else if (i - peaks[peaks.length - 1]! >= minSep && env[i]! - valley >= minProm) {
        peaks.push(i);
        valley = env[i]!;
      } else if (i - peaks[peaks.length - 1]! < minSep && env[i]! > env[peaks[peaks.length - 1]!]!) {
        peaks[peaks.length - 1] = i;
        valley = env[i]!;
      }
    }
  }
  return peaks.map(i => pyRoundTo(i / sampleRate, 4));
}

function applyStereoEcho(left: Float64Array, right: Float64Array, tailScale = 1.0): Stereo {
  if (tailScale <= 0.35) return [left, right];
  const g = Math.min(1.6, tailScale);
  const taps: Array<[number, number, boolean]> = [
    [Math.trunc(0.067 * SAMPLE_RATE), 0.22 * g, true],
    [Math.trunc(0.113 * SAMPLE_RATE), 0.14 * g, false],
    [Math.trunc(0.179 * SAMPLE_RATE), 0.09 * g, true],
  ];
  const extra = Math.trunc(0.22 * Math.min(2.0, tailScale) * SAMPLE_RATE);
  const total = left.length + extra;
  const outL = new Float64Array(total);
  const outR = new Float64Array(total);
  outL.set(left);
  outR.set(right);
  for (const [delay, gain, cross] of taps) {
    for (let i = 0; i < left.length; i++) {
      if (i + delay < total) {
        if (cross) {
          outL[i + delay]! += right[i]! * gain;
          outR[i + delay]! += left[i]! * gain;
        } else {
          outL[i + delay]! += left[i]! * gain;
          outR[i + delay]! += right[i]! * gain;
        }
      }
    }
  }
  const fadeN = Math.min(total, Math.trunc(0.015 * SAMPLE_RATE));
  for (let k = 0; k < fadeN; k++) {
    const f = k / Math.max(1, fadeN);
    outL[total - 1 - k]! *= f;
    outR[total - 1 - k]! *= f;
  }
  return [outL, outR];
}

/** Soft-clip + normalise to 16-bit PCM pairs (poe2brain write_stereo_wav sample path). */
function toPcm16(left: ArrayLike<number>, right: ArrayLike<number>, peakTarget: number): Int16Array {
  const n = Math.min(left.length, right.length);
  let peak = 1e-9;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(left[i]!), b = Math.abs(right[i]!);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  const gain = peakTarget / peak;
  const denom = Math.tanh(1.08);
  const out = new Int16Array(n * 2);
  for (let i = 0; i < n; i++) {
    const lv = (Math.tanh(left[i]! * gain * 1.08) / denom) * peakTarget;
    const rv = (Math.tanh(right[i]! * gain * 1.08) / denom) * peakTarget;
    out[i * 2] = Math.max(-32767, Math.min(32767, pyRound(lv * 32767)));
    out[i * 2 + 1] = Math.max(-32767, Math.min(32767, pyRound(rv * 32767)));
  }
  return out;
}

/** Encode stereo float PCM as a 44.1 kHz 16-bit stereo RIFF/WAVE file. */
export function encodeStereoWav(left: ArrayLike<number>, right: ArrayLike<number>, peakTarget = 0.89): { bytes: Uint8Array; durationSeconds: number } {
  const pcm = toPcm16(left, right, peakTarget);
  const dataLen = pcm.length * 2;
  const buf = new Uint8Array(44 + dataLen);
  const dv = new DataView(buf.buffer);
  const ascii = (off: number, s: string) => { for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i); };
  ascii(0, 'RIFF');
  dv.setUint32(4, 36 + dataLen, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 2, true);
  dv.setUint32(24, SAMPLE_RATE, true);
  dv.setUint32(28, SAMPLE_RATE * 4, true);
  dv.setUint16(32, 4, true);
  dv.setUint16(34, 16, true);
  ascii(36, 'data');
  dv.setUint32(40, dataLen, true);
  for (let i = 0; i < pcm.length; i++) dv.setInt16(44 + i * 2, pcm[i]!, true);
  return { bytes: buf, durationSeconds: pyRoundTo(pcm.length / 2 / SAMPLE_RATE, 3) };
}

/** Decode a 16-bit PCM WAV (mono or stereo) to floats in [-1, 1). */
export function decodeWav(bytes: Uint8Array): { left: Float64Array; right: Float64Array; sampleRate: number; channels: number } {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (off: number) => String.fromCharCode(bytes[off]!, bytes[off + 1]!, bytes[off + 2]!, bytes[off + 3]!);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('Not a RIFF/WAVE file');
  let off = 12;
  let channels = 2, sampleRate = SAMPLE_RATE, bits = 16;
  while (off + 8 <= bytes.length) {
    const id = tag(off);
    const len = dv.getUint32(off + 4, true);
    if (id === 'fmt ') {
      channels = dv.getUint16(off + 10, true);
      sampleRate = dv.getUint32(off + 12, true);
      bits = dv.getUint16(off + 22, true);
    } else if (id === 'data') {
      if (bits !== 16) throw new Error(`Only 16-bit PCM WAV is supported (got ${bits})`);
      const frames = Math.floor(len / (2 * channels));
      const left = new Float64Array(frames), right = new Float64Array(frames);
      for (let i = 0; i < frames; i++) {
        const base = off + 8 + i * 2 * channels;
        left[i] = dv.getInt16(base, true) / 32768;
        right[i] = channels >= 2 ? dv.getInt16(base + 2, true) / 32768 : left[i]!;
      }
      return { left, right, sampleRate, channels };
    }
    off += 8 + len + (len % 2);
  }
  throw new Error('WAV has no data chunk');
}

function noteAttack(t: number, baseAttack: number, warm: boolean): number {
  const att = warm ? Math.max(0.010, baseAttack) : baseAttack;
  if (t >= att) return 1;
  if (warm) return 0.5 * (1 - Math.cos(Math.PI * (t / att)));
  return Math.min(1, t / Math.max(0.0015, att));
}

const TWO_PI = 2 * Math.PI;

function synthFmBell(freqs: number[], duration: number, p: SoundSynthesisParams, stagger = 0.045, offsets: number[] | null = null): Stereo {
  const effStagger = stagger / p.tempoScale;
  const lastOnset = offsets ? offsets[offsets.length - 1]! / p.tempoScale : (freqs.length - 1) * effStagger;
  const effDur = Math.max(0.18, duration * (0.65 + 0.35 * p.reverbTail), lastOnset + 0.28);
  const n = Math.trunc(SAMPLE_RATE * effDur);
  const left = new Float64Array(n), right = new Float64Array(n);
  const decay = (p.warmNightMode ? 18.0 : 3.8) / Math.max(0.4, p.reverbTail);
  const modIdx = (p.warmNightMode ? 0.85 : 2.5) * p.brightness;
  freqs.forEach((f0, vi) => {
    const onset = offsets && vi < offsets.length ? offsets[vi]! / p.tempoScale : vi * effStagger;
    const start = Math.min(n - 1, Math.trunc(onset * SAMPLE_RATE));
    const pan = 0.30 + 0.40 * (vi / Math.max(1, freqs.length - 1));
    const gl = Math.cos(pan * Math.PI * 0.5), gr = Math.sin(pan * Math.PI * 0.5);
    const fl = f0 * 0.9991, fr = f0 * 1.0009;
    const baseAtt = 0.004 / p.punch;
    for (let i = start; i < n; i++) {
      const t = (i - start) / SAMPLE_RATE;
      const env = noteAttack(t, baseAtt, p.warmNightMode) * Math.exp(-decay * t);
      const transient = p.warmNightMode ? 0 : 0.25 * p.punch * Math.sin(TWO_PI * f0 * 5 * t) * Math.exp(-42 * t);
      const m = modIdx * Math.exp(-decay * 1.8 * t) * Math.sin(TWO_PI * f0 * 2 * t);
      left[i]! += env * (Math.sin(TWO_PI * fl * t + m) + transient) * gl;
      right[i]! += env * (Math.sin(TWO_PI * fr * t + m) + transient) * gr;
    }
  });
  return applyStereoEcho(left, right, p.warmNightMode ? 0.25 : p.reverbTail);
}

function synthRitualGong(freqs: number[], duration: number, p: SoundSynthesisParams, offsets: number[] | null = null): Stereo {
  const strikes = (p.warmNightMode ? freqs : freqs.slice(0, 1)).map(f => f * 0.5);
  const lastOnset = offsets && strikes.length > 1 ? offsets[Math.min(strikes.length - 1, offsets.length - 1)]! / p.tempoScale : 0;
  const effDur = Math.max(0.25, duration * (0.7 + 0.3 * p.reverbTail), lastOnset + 0.34);
  const n = Math.trunc(SAMPLE_RATE * effDur);
  const bright = p.brightness * (p.warmNightMode ? 0.45 : 1.0);
  const partials: Array<[number, number, number]> = [
    [1.0, 1.0, 2.2], [1.414, 0.62 * bright, 2.9], [1.732, 0.48 * bright, 3.5], [2.38, 0.38 * bright, 4.3], [3.11, 0.26 * bright, 5.4],
  ];
  const left = new Float64Array(n), right = new Float64Array(n);
  const strikeDecay = strikes.length > 1 ? 2.1 : 1.0;
  strikes.forEach((f0, vi) => {
    const onset = offsets && vi < offsets.length ? offsets[vi]! / p.tempoScale : 0;
    const start = Math.min(n - 1, Math.trunc(onset * SAMPLE_RATE));
    for (let i = start; i < n; i++) {
      const t = (i - start) / SAMPLE_RATE;
      const att = noteAttack(t, 0.004, p.warmNightMode);
      const subF = f0 * 0.5 * (1 + 0.65 * p.punch * Math.exp(-34 * t));
      const sub = 0.85 * p.punch * Math.sin(TWO_PI * subF * t) * Math.exp(-7.5 * t);
      let sl = sub, sr = sub;
      for (const [ratio, amp, dec] of partials) {
        const e = amp * Math.exp(-((dec * strikeDecay) / Math.max(0.45, p.reverbTail)) * t);
        sl += e * Math.sin(TWO_PI * (f0 * ratio - 0.55) * t);
        sr += e * Math.sin(TWO_PI * (f0 * ratio + 0.55) * t + 0.35);
      }
      left[i]! += att * sl;
      right[i]! += att * sr;
    }
  });
  return applyStereoEcho(left, right, p.warmNightMode ? 0.25 : p.reverbTail);
}

function synthCyberLead(freqs: number[], duration: number, p: SoundSynthesisParams): Stereo {
  const step = freqs.length > 1 ? (p.warmNightMode ? 0.095 : 0.065) / p.tempoScale : duration;
  const effDur = Math.max(duration, freqs.length * step + 0.22);
  const n = Math.trunc(SAMPLE_RATE * effDur);
  const left = new Float64Array(n), right = new Float64Array(n);
  const maxH = p.warmNightMode ? 3 : Math.max(3, Math.min(11, Math.trunc(pyRound(6 * p.brightness))));
  const last = freqs.length - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const idx = Math.min(last, Math.trunc(t / Math.max(0.02, step)));
    const f0 = freqs[idx]!;
    const localT = t - idx * step;
    const tailT = Math.max(0, t - last * step);
    const gate = p.warmNightMode
      ? noteAttack(localT, 0.008, true) * Math.exp(-7.5 * localT)
      : Math.min(1, t / 0.003) * (idx === last ? Math.exp(-4.2 * tailT) : 0.9);
    let sl = 0, sr = 0;
    for (let k = 1; k <= maxH; k++) {
      const amp = (1 / k) * Math.exp((-0.22 * k) / p.brightness);
      sl += amp * Math.sin(TWO_PI * k * (f0 * 0.996) * t);
      sr += amp * Math.sin(TWO_PI * k * (f0 * 1.004) * t);
    }
    const sub = 0.45 * p.punch * Math.sin(TWO_PI * (f0 * 0.5) * t);
    left[i] = gate * (sl + sub);
    right[i] = gate * (sr + sub);
  }
  return applyStereoEcho(left, right, p.warmNightMode ? 0.25 : p.reverbTail);
}

function synthArcadeRetro(freqs: number[], p: SoundSynthesisParams): Stereo {
  const step = (p.warmNightMode ? 0.088 : 0.052) / p.tempoScale;
  const n = Math.trunc(SAMPLE_RATE * (freqs.length * step + 0.22));
  const left = new Float64Array(n), right = new Float64Array(n);
  const harmCap = p.warmNightMode ? 4 : 8;
  const last = freqs.length - 1;
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const idx = Math.min(last, Math.trunc(t / step));
    const f = freqs[idx]!;
    const localT = t - idx * step;
    const tailT = Math.max(0, t - last * step);
    const env = p.warmNightMode
      ? noteAttack(localT, 0.008, true) * Math.exp(-9 * localT)
      : Math.min(1, localT / 0.002) * (idx === last ? Math.exp(-5 * tailT) : 0.86);
    const duty = p.warmNightMode ? 0.5 : idx % 2 === 0 ? 0.25 : 0.5;
    let pl = 0, pr = 0;
    for (let k = 1; k < harmCap; k++) {
      const c = (2 / (k * Math.PI)) * Math.sin(k * Math.PI * duty);
      pl += c * Math.cos(TWO_PI * k * f * t);
      pr += c * Math.cos(TWO_PI * k * (f * 1.0015) * t);
    }
    const tri = 0.35 * p.punch * Math.sin(TWO_PI * (f * 0.5) * t);
    left[i] = env * (pl + tri);
    right[i] = env * (pr + tri);
  }
  return applyStereoEcho(left, right, p.reverbTail * (p.warmNightMode ? 0.35 : 0.6));
}

function synthZenTick(freqs: number[], duration: number, p: SoundSynthesisParams, offsets: number[] | null = null): Stereo {
  const lastOnset = offsets ? offsets[offsets.length - 1]! / p.tempoScale : ((freqs.length - 1) * 0.075) / p.tempoScale;
  const n = Math.trunc(SAMPLE_RATE * Math.max(duration, lastOnset + 0.24));
  const left = new Float64Array(n), right = new Float64Array(n);
  freqs.forEach((f0, vi) => {
    const onset = offsets && vi < offsets.length ? offsets[vi]! / p.tempoScale : (vi * 0.075) / p.tempoScale;
    const start = Math.min(n - 1, Math.trunc(onset * SAMPLE_RATE));
    for (let i = start; i < n; i++) {
      const t = (i - start) / SAMPLE_RATE;
      const env = noteAttack(t, 0.002, p.warmNightMode) * Math.exp((-13 * t) / Math.max(0.5, p.reverbTail));
      const tine = p.warmNightMode ? 0 : 0.30 * p.brightness * Math.sin(TWO_PI * f0 * 4 * t) * Math.exp(-42 * t);
      const body = Math.sin(TWO_PI * f0 * t) + 0.4 * Math.sin(TWO_PI * f0 * 1.5 * t) * Math.exp(-18 * t);
      left[i]! += env * (body + tine);
      right[i]! += env * (body * 0.96 + tine * 1.04);
    }
  });
  return [left, right];
}

const TIER_DEGREE_AND_RHYTHM: Readonly<Record<string, readonly [number[], number, number, number[]]>> = {
  s_plus: [[0, 2, 4, 6, 7, 9], 5, 1.05, [0.0, 0.095, 0.190, 0.285, 0.380, 0.505]],
  s: [[0, 2, 4, 7], 5, 0.88, [0.0, 0.105, 0.210, 0.340]],
  a: [[0, 4, 7], 5, 0.62, [0.0, 0.115, 0.240]],
  b: [[0, 4], 5, 0.40, [0.0, 0.130]],
  c: [[0], 5, 0.24, [0.0]],
  d: [[0], 4, 0.20, [0.0]],
  build_upgrade: [[0, 3, 4, 7], 5, 0.78, [0.0, 0.072, 0.144, 0.305]],
  waystone_high: [[0, 4, 6, 7], 4, 0.75, [0.0, 0.135, 0.270, 0.405]],
  waystone_prog: [[0, 4], 4, 0.42, [0.0, 0.145]],
  chancing: [[2, 4, 7], 5, 0.52, [0.0, 0.068, 0.205]],
  gold_high: [[0, 4, 7], 5, 0.45, [0.0, 0.080, 0.160]],
};

/** Synthesize one tier's tone as stereo float PCM (low-pass applied when configured). */
export function synthesizeTierWaveform(style: SoundPackStyle, tier: string, params: SoundSynthesisParams): Stereo {
  const [degrees, octave, dur, offsets] = TIER_DEGREE_AND_RHYTHM[tier] ?? [[0, 4], 5, 0.40, [0.0, 0.125]];
  const effOctave = params.warmNightMode && octave >= 5 ? Math.max(3, octave - 1) : octave;
  const freqs = scaleFrequencies(params.musicalKey, params.scale, degrees, effOctave);
  const rhythm = params.warmNightMode ? [...offsets] : null;
  let lr: Stereo;
  if (style === 'ritual_gong') lr = synthRitualGong(freqs, dur * 1.15, params, rhythm);
  else if (style === 'cyber_synth') lr = synthCyberLead(freqs, dur, params);
  else if (style === 'arcade_retro') lr = synthArcadeRetro(freqs, params);
  else if (style === 'zen_minimal') {
    const zf = params.warmNightMode ? freqs : freqs.slice(0, Math.max(1, Math.min(freqs.length, 4)));
    lr = synthZenTick(zf, Math.min(0.85, Math.max(0.24, dur * 0.85)), params, offsets.slice(0, zf.length));
  } else lr = synthFmBell(freqs, dur, params, 0.045, rhythm);
  const lp = effectiveLowpass(params);
  return lp !== null ? applyLowpassFilter(lr[0], lr[1], lp) : lr;
}

function resample(x: ArrayLike<number>, from: number, to: number): Float64Array {
  if (from === to) return Float64Array.from(x);
  const n = Math.max(1, Math.round((x.length * to) / from));
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const pos = (i * from) / to;
    const j = Math.floor(pos);
    const f = pos - j;
    const a = x[Math.min(j, x.length - 1)] ?? 0;
    const b = x[Math.min(j + 1, x.length - 1)] ?? 0;
    out[i] = a + (b - a) * f;
  }
  return out;
}

function mixStingerWithVoice(stinger: Stereo, voice: Stereo, offsetSeconds = 0.14): Stereo {
  const [cl, cr] = stinger;
  let [vl, vr] = voice;
  const th = 0.012;
  let s = 0;
  for (let i = 0; i < vl.length; i++) if (Math.abs(vl[i]!) > th || Math.abs(vr[i]!) > th) { s = i; break; }
  let e = vl.length - 1;
  for (let i = vl.length - 1; i >= 0; i--) if (Math.abs(vl[i]!) > th || Math.abs(vr[i]!) > th) { e = i; break; }
  vl = vl.slice(Math.max(0, s - 350), Math.min(vl.length, e + 1100));
  vr = vr.slice(Math.max(0, s - 350), Math.min(vr.length, e + 1100));
  const offset = Math.trunc(offsetSeconds * SAMPLE_RATE);
  const total = Math.max(cl.length, offset + vl.length);
  const outL = new Float64Array(total), outR = new Float64Array(total);
  for (let i = 0; i < cl.length; i++) {
    const duck = i >= offset && i < offset + vl.length ? 0.38 : 1.0;
    outL[i]! += cl[i]! * duck;
    outR[i]! += cr[i]! * duck;
  }
  for (let j = 0; j < vl.length; j++) {
    outL[offset + j]! += vl[j]! * 1.18;
    outR[offset + j]! += vr[j]! * 1.18;
  }
  return [outL, outR];
}

/** Pure-math syllable/formant "voice" (poe2brain's last-resort fallback; not real speech). */
export function synthProsodicCallout(phrase: string): Stereo {
  const words = phrase.match(/[A-Za-z0-9]+/g) ?? [];
  const syl = Math.max(2, Math.min(10, words.reduce((acc, w) => acc + Math.max(1, (w.match(/[aeiouyAEIOUY]+/g) ?? []).length), 0)));
  const sylDur = 0.115;
  const total = Math.trunc(SAMPLE_RATE * (syl * sylDur + 0.10));
  const left = new Float64Array(total), right = new Float64Array(total);
  const formants: Array<[number, number]> = [[480, 1380], [620, 1720], [420, 1180], [550, 1560]];
  const plen = [...phrase].length;
  for (let si = 0; si < syl; si++) {
    const start = Math.trunc(si * sylDur * SAMPLE_RATE);
    const end = Math.min(total, start + Math.trunc(0.095 * SAMPLE_RATE));
    const f0 = 155 + 14 * ((si + plen) % 4);
    const [f1, f2] = formants[si % formants.length]!;
    for (let i = start; i < end; i++) {
      const t = (i - start) / SAMPLE_RATE;
      const env = Math.sin(Math.PI * (t / 0.095)) ** 0.75;
      const g = 0.55 * Math.sin(TWO_PI * f0 * t) + 0.28 * Math.sin(TWO_PI * f1 * t) + 0.17 * Math.sin(TWO_PI * f2 * t);
      left[i]! += env * g * 0.9;
      right[i]! += env * g * 0.9;
    }
  }
  // poe2brain round-trips this through a 16-bit WAV at peak 0.75
  const pcm = toPcm16(left, right, 0.75);
  const l = new Float64Array(pcm.length / 2), r = new Float64Array(pcm.length / 2);
  for (let i = 0; i < l.length; i++) { l[i] = pcm[i * 2]! / 32768; r[i] = pcm[i * 2 + 1]! / 32768; }
  return [l, r];
}

export type GenerateSoundPackOptions = {
  style?: SoundPackStyle;
  /** Folder name; "poe2auto_" is prefixed when missing. Default `poe2auto_<style>`. */
  packId?: string | null;
  params?: Partial<SoundSynthesisParams>;
  customCallouts?: Readonly<Record<string, string>> | null;
  warmNightMode?: boolean | null;
  lowpassHz?: number | null;
  tiers?: readonly string[];
  /** Optional speech engine for voice callouts. Without it packs are tones only. */
  tts?: TtsFunction | null;
  /** When TTS is missing/fails, mix poe2brain's formant "voice" instead of tones only. Default false. */
  prosodicFallback?: boolean;
};

/** Generate a sound pack in memory (WAV files + manifest.json under `<packId>/`). */
export async function generateSoundPack(opts: GenerateSoundPackOptions = {}): Promise<SoundPack> {
  const style = opts.style ?? 'celestial_chime';
  if (!(style in SOUND_STYLE_INFO)) throw new Error(`Unsupported sound style '${style}'.`);
  const cfg = defaultSynthParams({ ...(opts.params ?? {}) });
  const explicit = normalizeCalloutMap(cfg.customCallouts);
  Object.assign(explicit, normalizeCalloutMap(opts.customCallouts));
  cfg.customCallouts = explicit;
  if (opts.warmNightMode != null) cfg.warmNightMode = opts.warmNightMode;
  if (opts.lowpassHz != null) cfg.lowpassHz = opts.lowpassHz;
  const checked = defaultSynthParams(cfg);

  let packId = opts.packId || `poe2auto_${style}`;
  if (!packId.startsWith('poe2auto_')) packId = `poe2auto_${packId}`;

  const defaults = checked.voiceLanguage === 'zh' || Object.values(explicit).some(hasCjk) ? DEFAULT_TIER_CALLOUTS_ZH : DEFAULT_TIER_CALLOUTS;
  const callouts: Record<string, string> = style === 'voice_callout' ? { ...defaults, ...explicit } : { ...explicit };
  const tiers = [...(opts.tiers ?? SOUND_PACK_TIERS)];
  if (!opts.tiers && Object.keys(explicit).length) for (const t of Object.keys(explicit)) if (!tiers.includes(t)) tiers.push(t);

  const lp = effectiveLowpass(checked);
  const peak = checked.warmNightMode ? Math.min(checked.peakCeiling, 0.74) : checked.peakCeiling;
  const clips: Record<string, GeneratedSoundClip> = {};
  const wavs: Record<string, Uint8Array> = {};
  const files: FileToWrite[] = [];
  const synthStyle: SoundPackStyle = style === 'voice_callout' ? 'celestial_chime' : style;

  for (const tier of tiers) {
    let lr = synthesizeTierWaveform(synthStyle, tier, checked);
    let backend = `synth:${synthStyle}`;
    let spoken: string | null = null;
    const shouldSpeak = style === 'voice_callout' || tier in explicit;
    const phrase = (callouts[tier] ?? '').trim();
    if (shouldSpeak && phrase) {
      let voice: Stereo | null = null;
      let ttsBackend: string | null = null;
      if (opts.tts) {
        try {
          const a = await opts.tts({ text: phrase, language: checked.voiceLanguage === 'zh' || hasCjk(phrase) ? 'zh' : 'en', voiceName: checked.voiceName });
          if (a && a.left.length) {
            voice = [resample(a.left, a.sampleRate, SAMPLE_RATE), resample(a.right ?? a.left, a.sampleRate, SAMPLE_RATE)];
            ttsBackend = a.backend || 'tts';
          }
        } catch {
          voice = null;
        }
      }
      if (!voice && opts.prosodicFallback) {
        voice = synthProsodicCallout(phrase);
        ttsBackend = 'prosodic_formant';
      }
      if (voice) {
        lr = mixStingerWithVoice(lr, voice);
        if (lp !== null) lr = applyLowpassFilter(lr[0], lr[1], lp);
        backend = `${ttsBackend}+chime`;
        spoken = phrase;
      }
    }
    const hf = measureHighFrequencyEnergyRatio(lr[0], 2500);
    const { bytes, durationSeconds } = encodeStereoWav(lr[0], lr[1], peak);
    const wavName = `${tier}.wav`;
    wavs[tier] = bytes;
    files.push({ name: `${packId}/${wavName}`, contents: bytes });
    clips[tier] = {
      tier, filenameWav: wavName, relativeFilterPath: `${packId}/${wavName}`, durationSeconds, bytesWav: bytes.length,
      sampleRate: SAMPLE_RATE, channels: 2, bits: 16, backendUsed: backend, calloutText: spoken, lowpassHzApplied: lp, hfEnergyRatioAbove2500hz: hf,
    };
  }
  const manifest: SoundPackManifest = { packId, style, params: checked, clips };
  files.push({ name: `${packId}/manifest.json`, contents: JSON.stringify(manifest, null, 2) + '\n' });
  return { manifest, wavs, files };
}
