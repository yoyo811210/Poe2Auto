// Keeps the PoB-PoE2 engine data current without reinstalling the app.
//
// PoB publishes a manifest (version + sha1 of every file) with each release on its `master`
// branch. When a newer release appears we build a slim copy of its src/ folder in the user's
// data folder: unchanged files are copied from the copy we already have, changed ones are
// downloaded from raw.githubusercontent.com and checked against the manifest's sha1.
// Images (*.png, *.dds.zst, …) are skipped: the headless engine never draws anything.
// The copy only becomes active after it passes a self-test (see selfTestEngine); a release that
// fails is remembered and skipped, and the bundled engine is always there to fall back to.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PobWorker } from './worker.ts';

export interface ManifestFile { name: string; part: string; sha1: string }
export interface PobManifest {
  version: string;
  sources: Record<string, string>;
  files: ManifestFile[];
  /** sha1 of the manifest text: identifies a release even when the version number is reused. */
  id: string;
}

function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of tag.matchAll(/(\w+)="([^"]*)"/g)) out[m[1]] = m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  return out;
}

export function parseManifest(xml: string): PobManifest {
  const version = attrs(/<Version\b[^>]*>/.exec(xml)?.[0] ?? '').number;
  if (!version) throw new Error('manifest has no version');
  const sources: Record<string, string> = {};
  for (const m of xml.matchAll(/<Source\b[^>]*>/g)) {
    const a = attrs(m[0]);
    if (a.part && a.url && (!a.platform || a.platform === 'win32')) sources[a.part] = a.url;
  }
  const files: ManifestFile[] = [];
  for (const m of xml.matchAll(/<File\b[^>]*>/g)) {
    const a = attrs(m[0]);
    if (a.name && a.part && /^[0-9a-f]{40}$/i.test(a.sha1 ?? '')) files.push({ name: a.name, part: a.part, sha1: a.sha1.toLowerCase() });
  }
  if (files.length < 100) throw new Error('manifest lists too few files');
  return { version, sources, files, id: sha1(xml) };
}

/** Numeric dotted compare: 1 if a > b, -1 if a < b, 0 if equal. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

const sha1 = (data: string | Buffer) => createHash('sha1').update(data).digest('hex');
/**
 * PoB generates its manifest on Windows (CRLF) while GitHub serves LF files, so a file matches
 * if its bytes or its CRLF/LF-normalised text hash to the manifest value (as PoB's own updater does).
 */
function matchesSha(buf: Buffer, want: string): boolean {
  if (sha1(buf) === want) return true;
  const lf = buf.toString('latin1').replace(/\r\n/g, '\n');
  return sha1(Buffer.from(lf.replace(/\n/g, '\r\n'), 'latin1')) === want || sha1(Buffer.from(lf, 'latin1')) === want;
}

const IMAGE = /\.(png|jpe?g|webp|gif|bmp|dds|zst)$/i;

/** Files the headless engine needs: program + tree data, without images. Paths are relative to src/. */
export function engineFiles(m: PobManifest): ManifestFile[] {
  return m.files.filter(f => (f.part === 'program' || f.part === 'tree') && !IMAGE.test(f.name) && safeRelative(f.name));
}

/** Engine files under `root` (relative, '/'-separated), skipping images and PoB's dev-only folders. */
function walk(root: string, rel = ''): string[] {
  const out: string[] = [];
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) {
      if (!rel && (e.name === 'Export' || e.name === 'Builds')) continue;
      out.push(...walk(root, r));
    } else if (e.isFile() && !IMAGE.test(e.name) && e.name !== 'Settings.xml') {
      out.push(r);
    }
  }
  return out;
}

function safeRelative(name: string): boolean {
  return !name.startsWith('/') && !name.includes('\\') && !name.split('/').some(s => s === '..' || s === '' || s === '.');
}

export interface InstalledPob { version: string; id: string; dir: string; at: number }

export interface UpdaterState {
  /** The update in use (undefined = the bundled engine). */
  active?: InstalledPob;
  /** Manifest ids that failed the self-test; never tried again. */
  bad: string[];
  lastCheck?: number;
}

export interface UpdaterOptions {
  /** Bundled PoB folder (contains src/ and manifest.xml). */
  bundledPob: string;
  /** Where updates are kept (in the user's data folder). */
  updatesDir: string;
  userAgent: string;
  branch?: string;
  fetchFn?: typeof fetch;
  log?: (msg: string) => void;
}

export interface UpdateCheck {
  current: string;
  latest: string;
  available: boolean;
  manifest: PobManifest;
  xml: string;
}

export interface StageProgress { done: number; total: number; downloaded: number }

export class PobUpdater {
  private opts: Required<Omit<UpdaterOptions, 'log'>> & { log: (msg: string) => void };
  private stateFile: string;

  constructor(opts: UpdaterOptions) {
    this.opts = { branch: 'master', fetchFn: fetch, log: () => {}, ...opts };
    this.stateFile = path.join(opts.updatesDir, 'state.json');
  }

  state(): UpdaterState {
    try {
      const s = JSON.parse(fs.readFileSync(this.stateFile, 'utf8')) as UpdaterState;
      return { ...s, bad: Array.isArray(s.bad) ? s.bad : [] };
    } catch {
      return { bad: [] };
    }
  }

  private save(patch: Partial<UpdaterState>): UpdaterState {
    const next = { ...this.state(), ...patch };
    fs.mkdirSync(this.opts.updatesDir, { recursive: true });
    const tmp = `${this.stateFile}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2));
    fs.renameSync(tmp, this.stateFile);
    return next;
  }

  bundledVersion(): string {
    try {
      return parseManifest(fs.readFileSync(path.join(this.opts.bundledPob, 'manifest.xml'), 'utf8')).version;
    } catch {
      return '0';
    }
  }

  /** src folder of the active update, or undefined for the bundled engine. */
  activeSrc(): string | undefined {
    const a = this.state().active;
    const src = a && path.join(a.dir, 'src');
    return src && fs.existsSync(path.join(src, 'HeadlessWrapper.lua')) ? src : undefined;
  }

  activeVersion(): string {
    return this.activeSrc() ? this.state().active!.version : this.bundledVersion();
  }

  private async get(url: string): Promise<Buffer> {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.opts.fetchFn(url, { headers: { 'User-Agent': this.opts.userAgent }, signal: AbortSignal.timeout(60_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
        return Buffer.from(await res.arrayBuffer());
      } catch (err) {
        lastErr = err;
        await new Promise(r => setTimeout(r, 500 * (attempt + 1)));
      }
    }
    throw lastErr;
  }

  private sourceUrl(m: PobManifest, part: string): string {
    const src = m.sources[part];
    if (!src || !/^https:\/\/raw\.githubusercontent\.com\//.test(src)) throw new Error(`manifest has no usable source for "${part}"`);
    return src.replace('{branch}', this.opts.branch);
  }

  async check(): Promise<UpdateCheck> {
    const url = `https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/${this.opts.branch}/manifest.xml`;
    const xml = (await this.get(url)).toString('utf8');
    const manifest = parseManifest(xml);
    const state = this.save({ lastCheck: Date.now() });
    const current = this.activeVersion();
    const cmp = compareVersions(manifest.version, current);
    // Same version number but a different manifest = a re-release; only take it over an update we installed.
    const available = !state.bad.includes(manifest.id)
      && (cmp > 0 || (cmp === 0 && !!this.activeSrc() && state.active!.id !== manifest.id));
    return { current, latest: manifest.version, available, manifest, xml };
  }

  /** Builds the new src/ folder next to the active one. Returns the installed copy (not yet active). */
  async stage(check: UpdateCheck, onProgress?: (p: StageProgress) => void): Promise<InstalledPob> {
    const m = check.manifest;
    const files = engineFiles(m);
    const dir = path.join(this.opts.updatesDir, `pob-${m.version}-${m.id.slice(0, 8)}`);
    const staging = `${dir}.staging`;
    fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5 });
    fs.mkdirSync(staging, { recursive: true });
    // Look for unchanged files in what we already have: the active update, then the bundled engine.
    const bases = [this.activeSrc(), path.join(this.opts.bundledPob, 'src')].filter((d): d is string => !!d);
    const progress: StageProgress = { done: 0, total: files.length, downloaded: 0 };
    const queue = [...files];
    const worker = async () => {
      for (let f = queue.shift(); f; f = queue.shift()) {
        const dest = path.join(staging, 'src', ...f.name.split('/'));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        let data: Buffer | undefined;
        for (const base of bases) {
          const local = path.join(base, ...f.name.split('/'));
          if (fs.existsSync(local)) {
            const buf = fs.readFileSync(local);
            if (matchesSha(buf, f.sha1)) { data = buf; break; }
          }
        }
        if (!data) {
          const url = this.sourceUrl(m, f.part) + f.name.split('/').map(encodeURIComponent).join('/');
          data = await this.get(url);
          if (!matchesSha(data, f.sha1)) throw new Error(`checksum mismatch for ${f.name}`);
          progress.downloaded++;
        }
        fs.writeFileSync(dest, data);
        progress.done++;
        onProgress?.({ ...progress });
      }
    };
    try {
      await Promise.all(Array.from({ length: 8 }, worker));
      // Release manifests leave out files the headless engine needs (HeadlessWrapper.lua, …) and,
      // for a dev checkout, files newer than the last release: carry those over unchanged.
      const listed = new Set(m.files.map(f => f.name));
      for (const base of bases) {
        for (const rel of walk(base)) {
          const dest = path.join(staging, 'src', ...rel.split('/'));
          if (listed.has(rel) || fs.existsSync(dest)) continue;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(path.join(base, ...rel.split('/')), dest);
        }
      }
      fs.writeFileSync(path.join(staging, 'manifest.xml'), check.xml);
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
      fs.renameSync(staging, dir);
    } catch (err) {
      queue.length = 0;
      fs.rmSync(staging, { recursive: true, force: true, maxRetries: 5 });
      throw err;
    }
    this.opts.log(`PoB ${m.version}: ${progress.downloaded} of ${files.length} files downloaded`);
    return { version: m.version, id: m.id, dir, at: Date.now() };
  }

  /** Makes `installed` the engine used from now on and removes older copies. */
  activate(installed: InstalledPob): void {
    const prev = this.state().active;
    this.save({ active: installed });
    this.prune([installed.dir, prev?.dir]);
  }

  /** Marks a release as broken and goes back to the bundled engine if it was active. */
  reject(id: string): void {
    const s = this.state();
    const bad = s.bad.includes(id) ? s.bad : [...s.bad, id].slice(-20);
    const active = s.active?.id === id ? undefined : s.active;
    this.save({ bad, active });
    this.prune([active?.dir]);
  }

  /** Back to the bundled engine (keeps the update on disk until the next one). */
  useBundled(): void {
    this.save({ active: undefined });
  }

  private prune(keep: Array<string | undefined>): void {
    let entries: string[] = [];
    try { entries = fs.readdirSync(this.opts.updatesDir); } catch { return; }
    const keepSet = new Set(keep.filter(Boolean).map(d => path.resolve(d!)));
    for (const e of entries) {
      const full = path.resolve(this.opts.updatesDir, e);
      if (e.startsWith('pob-') && !keepSet.has(full)) {
        try { fs.rmSync(full, { recursive: true, force: true, maxRetries: 3 }); } catch { /* in use; next time */ }
      }
    }
  }
}

export interface SelfTestResult { ok: boolean; error?: string; dps?: number; seconds: number }

/**
 * Boots an engine on `srcDir` and runs the sample build through the main commands.
 * A new PoB release must pass this before the app switches to it.
 */
export async function selfTestEngine(engineDir: string, srcDir: string | undefined, sampleCode: string): Promise<SelfTestResult> {
  const t0 = Date.now();
  const errors: string[] = [];
  const w = new PobWorker({ engineDir, srcDir, timeoutMs: 120_000, onLog: l => { if (/traceback|error/i.test(l)) errors.push(l); } });
  try {
    await w.ready;
    const r = await w.call<{ overview: Record<string, unknown>; items: unknown[]; info: { skills: unknown[] } }>('analyze', { code: sampleCode });
    const dps = Number(r.overview.CombinedDPS);
    if (!(dps > 0)) throw new Error('sample build deals no damage');
    if (!(Number(r.overview.Life) > 0)) throw new Error('sample build has no life');
    if (!r.items.length || !r.info.skills.length) throw new Error('sample build lost its items or skills');
    await w.call('guide', {});
    await w.call('export_plan', { meta: {} });
    await w.call('upgrades', { maxDistance: 4, limit: 5 });
    const tq = await w.call<{ filterCount: number }>('trade_query', { slot: 'Helmet' });
    if (!(tq.filterCount > 0)) throw new Error('trade search found no mods');
    return { ok: true, dps, seconds: (Date.now() - t0) / 1000 };
  } catch (err) {
    const msg = (err as Error).message + (errors.length ? ` (${errors.slice(-2).join(' | ')})` : '');
    return { ok: false, error: msg.slice(0, 500), seconds: (Date.now() - t0) / 1000 };
  } finally {
    await w.close().catch(() => {});
    w.kill();
  }
}
