// Keeps the app's game data current: PoB-PoE2 releases (calculations, passive tree, gems, items,
// trade mods) from GitHub, and the item art map from RePoE2. Everything is checked before use:
// a new PoB release is downloaded next to the current one, self-tested on the sample build and
// only then swapped in (workers restart in the background); if it later fails to boot, the app
// falls back to the bundled engine. Requests go to public GitHub / RePoE2 files only.
import { app, net } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { PobUpdater, artMapLooksValid, buildArtMap, buildZhNames, selfTestEngine, zhNamesLookValid, type PobPool } from '../../core/src/index.ts';
import type { EngineStatus } from '../../shared/types.ts';

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;
const ART_EVERY_MS = 24 * 60 * 60 * 1000;

export interface AppUpdaterOptions {
  engineDir: string;
  bundledPob: string;
  sampleCode: () => string;
  pool: () => PobPool | undefined;
  broadcast: (s: EngineStatus) => void;
  /** No automatic network activity (smoke tests). */
  offline?: boolean;
}

export class AppUpdater {
  readonly pob: PobUpdater;
  private status: EngineStatus;
  private running?: Promise<EngineStatus>;
  private timer?: NodeJS.Timeout;
  private settingsFile = path.join(app.getPath('userData'), 'update-settings.json');
  private artFile = path.join(app.getPath('userData'), 'art-map.json');
  private zhFile = path.join(app.getPath('userData'), 'zh-names.json');
  private cache = new Map<string, { at: number; value: unknown }>();
  private fetchFn = ((input: string, init?: RequestInit) => net.fetch(input, init)) as unknown as typeof fetch;

  constructor(private opts: AppUpdaterOptions) {
    this.pob = new PobUpdater({
      bundledPob: opts.bundledPob,
      updatesDir: path.join(app.getPath('userData'), 'pob-updates'),
      userAgent: `Poe2Auto/${app.getVersion()}`,
      fetchFn: this.fetchFn,
      log: msg => console.log('[update]', msg),
    });
    this.status = {
      ...this.versions(),
      state: 'idle',
      auto: this.loadSettings().auto,
      lastCheck: this.pob.state().lastCheck,
      art: this.artInfo(),
    };
  }

  /** PoB src folder to start the engine on (undefined = bundled). */
  activeSrc(): string | undefined {
    return this.pob.activeSrc();
  }

  get(): EngineStatus {
    return { ...this.status };
  }

  private set(patch: Partial<EngineStatus>): EngineStatus {
    this.status = { ...this.status, ...patch };
    this.opts.broadcast(this.get());
    return this.get();
  }

  private versions() {
    return { version: this.pob.activeVersion(), bundledVersion: this.pob.bundledVersion(), usingUpdate: !!this.pob.activeSrc() };
  }

  private loadSettings(): { auto: boolean } {
    try {
      return { auto: JSON.parse(fs.readFileSync(this.settingsFile, 'utf8')).auto !== false };
    } catch {
      return { auto: true };
    }
  }

  setAuto(auto: boolean): EngineStatus {
    try { fs.writeFileSync(this.settingsFile, JSON.stringify({ auto })); } catch (err) { console.warn('update settings not saved', err); }
    this.schedule();
    return this.set({ auto });
  }

  /**
   * Called once the pool has been created on activeSrc(). If an installed update fails to boot,
   * it is marked broken and the engine restarts on the bundled copy.
   */
  async verifyStartup(): Promise<void> {
    const pool = this.opts.pool();
    if (!pool) return;
    try {
      await pool.ready();
    } catch (err) {
      const active = this.pob.state().active;
      if (!active || !pool.srcDir) throw err;
      console.error(`PoB ${active.version} failed to start; going back to the bundled engine`, err);
      this.pob.reject(active.id);
      await pool.switchSrc(undefined);
      this.set({ ...this.versions(), state: 'failed', error: `PoB ${active.version}: ${(err as Error).message}` });
    }
  }

  /** Starts the automatic checks (first one shortly after launch). */
  schedule(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = undefined;
    if (this.opts.offline || !this.status.auto) return;
    const last = this.pob.state().lastCheck ?? 0;
    const wait = Math.max(15_000, last + CHECK_EVERY_MS - Date.now());
    this.timer = setTimeout(() => {
      void this.check().finally(() => this.schedule());
    }, wait);
    this.timer.unref?.();
  }

  /** Checks GitHub and installs a newer PoB release if there is one; refreshes the art map daily. */
  check(force = false): Promise<EngineStatus> {
    this.running ??= this.run(force).finally(() => { this.running = undefined; });
    return this.running;
  }

  private async run(force: boolean): Promise<EngineStatus> {
    void this.refreshArt(force);
    this.set({ state: 'checking', error: undefined, progress: undefined });
    try {
      const check = await this.pob.check();
      this.set({ latest: check.latest, lastCheck: Date.now() });
      if (!check.available) return this.set({ state: 'latest' });

      this.set({ state: 'downloading', progress: { done: 0, total: 1, downloaded: 0 } });
      let lastSent = 0;
      const installed = await this.pob.stage(check, p => {
        if (Date.now() - lastSent > 200 || p.done === p.total) { lastSent = Date.now(); this.set({ progress: p }); }
      });

      this.set({ state: 'testing', progress: undefined });
      const test = await selfTestEngine(this.opts.engineDir, path.join(installed.dir, 'src'), this.opts.sampleCode());
      if (!test.ok) {
        this.pob.reject(check.manifest.id);
        return this.set({ ...this.versions(), state: 'failed', error: `PoB ${check.latest}: ${test.error}` });
      }

      this.pob.activate(installed);
      await this.opts.pool()?.switchSrc(path.join(installed.dir, 'src'));
      return this.set({ ...this.versions(), state: 'updated' });
    } catch (err) {
      console.warn('[update] failed:', err);
      return this.set({ state: 'failed', error: (err as Error).message.slice(0, 300) });
    }
  }

  /** Back to the engine that shipped with the app. */
  async useBundled(): Promise<EngineStatus> {
    await this.running;
    this.pob.useBundled();
    await this.opts.pool()?.switchSrc(undefined);
    return this.set({ ...this.versions(), state: 'idle', error: undefined });
  }

  // ---- item art map ---------------------------------------------------------------------

  private artInfo(): EngineStatus['art'] {
    try {
      const stat = fs.statSync(this.artFile);
      const generated = JSON.parse(fs.readFileSync(this.artFile, 'utf8')).generated;
      return { generated: String(generated), at: stat.mtimeMs };
    } catch {
      return undefined;
    }
  }

  /** The refreshed art map, or null to use the one bundled with the UI. */
  artMap(): unknown {
    return this.readCached(this.artFile);
  }

  /** The refreshed Chinese name map, or null to use the bundled one. */
  zhNames(): unknown {
    return this.readCached(this.zhFile);
  }

  private readCached(file: string): unknown {
    try {
      const at = fs.statSync(file).mtimeMs;
      const hit = this.cache.get(file);
      if (hit && hit.at === at) return hit.value;
      const value = JSON.parse(fs.readFileSync(file, 'utf8'));
      this.cache.set(file, { at, value });
      return value;
    } catch {
      return null;
    }
  }

  private async refreshArt(force: boolean): Promise<void> {
    const art = this.artInfo();
    if (!force && art && Date.now() - art.at < ART_EVERY_MS) return;
    try {
      const map = await buildArtMap(this.fetchFn, `Poe2Auto/${app.getVersion()}`);
      if (!artMapLooksValid(map)) throw new Error('art map looks incomplete');
      const tmp = `${this.artFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(map));
      fs.renameSync(tmp, this.artFile);
      this.set({ art: this.artInfo() });
    } catch (err) {
      console.warn('[update] art map refresh failed:', err);
    }
    try {
      const zh = await buildZhNames(this.fetchFn, `Poe2Auto/${app.getVersion()}`);
      if (!zhNamesLookValid(zh)) throw new Error('zh names look incomplete');
      const tmp = `${this.zhFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(zh));
      fs.renameSync(tmp, this.zhFile);
    } catch (err) {
      console.warn('[update] zh names refresh failed:', err);
    }
  }
}
