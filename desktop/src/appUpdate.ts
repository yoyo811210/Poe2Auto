// Updates Poe2Auto itself from GitHub Releases (github.com/yoyo811210/Poe2Auto). The newest
// release's installer (Poe2Auto-Setup-x.y.z.exe) is downloaded only when the user asks, checked
// against the SHA-256 GitHub records for the asset (or a .sha256 file next to it), then run
// silently; it replaces the installed app and starts it again.
// A copy that was not installed (the unpacked folder) only gets a link to the release page.
import { app, shell } from 'electron';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { compareVersions } from '../../core/src/pobUpdate.ts';
import type { AppUpdateStatus } from '../../shared/types.ts';

export const RELEASE_REPO = 'yoyo811210/Poe2Auto';
const API = `https://api.github.com/repos/${RELEASE_REPO}/releases/latest`;
const ALLOWED_HOSTS = /^(github\.com|api\.github\.com|objects\.githubusercontent\.com|release-assets\.githubusercontent\.com|[a-z0-9-]+\.githubusercontent\.com)$/i;
const CHECK_EVERY = 6 * 60 * 60_000;

interface ReleaseAsset { name: string; size: number; browser_download_url: string; digest?: string | null }
interface Release { tag_name: string; name?: string; body?: string; html_url: string; draft?: boolean; prerelease?: boolean; assets: ReleaseAsset[] }

type FetchFn = typeof fetch;

export interface AppUpdaterOptions {
  broadcast: (s: AppUpdateStatus) => void;
  /** Smoke tests: never contact GitHub. */
  offline?: boolean;
  fetchFn?: FetchFn;
  /** Test hooks. */
  version?: string;
  installed?: boolean;
  tempDir?: string;
}

const ua = () => `Poe2Auto/${app.getVersion()}`;

function checkHost(url: string): void {
  const host = new URL(url).hostname;
  if (!ALLOWED_HOSTS.test(host)) throw new Error(`unexpected download host ${host}`);
}

/** Installed by the NSIS installer (an uninstaller sits next to the exe)? */
export function isInstalledCopy(exePath = process.execPath): boolean {
  const dir = path.dirname(exePath);
  try { return fs.readdirSync(dir).some(f => /^Uninstall .*\.exe$/i.test(f)); } catch { return false; }
}

export class AppSelfUpdater {
  private status: AppUpdateStatus;
  private release?: Release;
  private asset?: ReleaseAsset;
  private file?: string;
  private timer?: NodeJS.Timeout;
  private fetchFn: FetchFn;

  private opts: AppUpdaterOptions;

  constructor(opts: AppUpdaterOptions) {
    this.opts = opts;
    this.fetchFn = opts.fetchFn ?? fetch;
    this.status = {
      current: opts.version ?? app.getVersion(),
      state: 'idle',
      installed: opts.installed ?? (app.isPackaged && isInstalledCopy()),
      repo: RELEASE_REPO,
    };
  }

  get(): AppUpdateStatus { return this.status; }

  private set(patch: Partial<AppUpdateStatus>): void {
    this.status = { ...this.status, ...patch };
    this.opts.broadcast(this.status);
  }

  schedule(): void {
    if (this.opts.offline || !app.isPackaged) return;
    setTimeout(() => void this.check().catch(() => {}), 15_000);
    this.timer = setInterval(() => void this.check().catch(() => {}), CHECK_EVERY);
  }

  stop(): void { if (this.timer) clearInterval(this.timer); }

  async check(): Promise<AppUpdateStatus> {
    if (this.opts.offline) return this.status;
    if (['downloading', 'ready', 'installing'].includes(this.status.state)) return this.status;
    this.set({ state: 'checking', error: undefined });
    try {
      const res = await this.fetchFn(API, { headers: { 'User-Agent': ua(), Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(20_000) });
      if (res.status === 404) { this.set({ state: 'latest', checkedAt: Date.now(), latest: undefined }); return this.status; }
      if (!res.ok) throw new Error(`GitHub ${res.status}`);
      const rel = await res.json() as Release;
      const latest = rel.tag_name.replace(/^v/i, '');
      const asset = rel.assets.find(a => /^Poe2Auto-Setup-.*\.exe$/i.test(a.name));
      this.release = rel;
      this.asset = asset;
      const newer = !rel.draft && !rel.prerelease && compareVersions(latest, this.status.current) > 0;
      this.set({
        state: newer ? 'available' : 'latest',
        latest, notes: rel.body?.slice(0, 4000), pageUrl: rel.html_url, size: asset?.size, checkedAt: Date.now(),
      });
    } catch (err) {
      this.set({ state: 'error', error: (err as Error).message, checkedAt: Date.now() });
    }
    return this.status;
  }

  private async expectedSha256(asset: ReleaseAsset): Promise<string> {
    const fromDigest = asset.digest?.match(/^sha256:([0-9a-f]{64})$/i)?.[1];
    if (fromDigest) return fromDigest.toLowerCase();
    const side = this.release?.assets.find(a => a.name === `${asset.name}.sha256`);
    if (side) {
      checkHost(side.browser_download_url);
      const res = await this.fetchFn(side.browser_download_url, { headers: { 'User-Agent': ua() }, signal: AbortSignal.timeout(20_000) });
      const hex = (await res.text()).match(/[0-9a-f]{64}/i)?.[0];
      if (hex) return hex.toLowerCase();
    }
    throw new Error('the release has no checksum for the installer');
  }

  /** Downloads and verifies the installer (installed copies only). */
  async download(): Promise<AppUpdateStatus> {
    if (this.status.state !== 'available' && this.status.state !== 'error') return this.status;
    const asset = this.asset;
    if (!asset) throw new Error('no installer in the release');
    if (!this.status.installed) { await this.openPage(); return this.status; }
    this.set({ state: 'downloading', progress: { done: 0, total: asset.size }, error: undefined });
    try {
      const expected = await this.expectedSha256(asset);
      checkHost(asset.browser_download_url);
      const res = await this.fetchFn(asset.browser_download_url, { headers: { 'User-Agent': ua(), Accept: 'application/octet-stream' }, signal: AbortSignal.timeout(30 * 60_000) });
      if (!res.ok || !res.body) throw new Error(`download failed (${res.status})`);
      if (res.url) checkHost(res.url);
      const dir = this.opts.tempDir ?? path.join(os.tmpdir(), 'poe2auto-update');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, path.basename(asset.name));
      const part = `${file}.part`;
      const out = fs.createWriteStream(part);
      const hash = createHash('sha256');
      let done = 0;
      let last = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { value, done: end } = await reader.read();
        if (end) break;
        hash.update(value);
        done += value.length;
        if (!out.write(value)) await new Promise<void>(r => out.once('drain', () => r()));
        if (Date.now() - last > 250) { last = Date.now(); this.set({ progress: { done, total: asset.size } }); }
      }
      await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
      const got = hash.digest('hex');
      if (got !== expected) { fs.rmSync(part, { force: true }); throw new Error('the downloaded installer does not match its checksum'); }
      fs.renameSync(part, file);
      this.file = file;
      this.set({ state: 'ready', progress: { done, total: asset.size } });
    } catch (err) {
      this.set({ state: 'error', error: (err as Error).message });
    }
    return this.status;
  }

  /** Runs the verified installer silently and quits; the installer starts the new version. */
  install(quit: () => void): void {
    if (this.status.state !== 'ready' || !this.file) throw new Error('nothing to install');
    this.set({ state: 'installing' });
    const child = spawn(this.file, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore', windowsHide: false });
    child.unref();
    setTimeout(quit, 300);
  }

  async openPage(): Promise<void> {
    await shell.openExternal(this.status.pageUrl ?? `https://github.com/${RELEASE_REPO}/releases/latest`);
  }
}
