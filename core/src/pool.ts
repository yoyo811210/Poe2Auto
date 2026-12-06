// A small pool of PoB workers. Each worker handles one request at a time in order,
// so a single `analyze` call (load + calc + collect) is atomic per worker.
import { PobWorker } from './worker.ts';

export interface PobPoolOptions {
  engineDir: string;
  /** See PobWorkerOptions.srcDir. */
  srcDir?: string;
  size: number;
  onLog?: (line: string) => void;
}

export class PobPool {
  private workers: PobWorker[] = [];
  private closed = false;
  /** Workers being replaced: not respawned when they exit. */
  private retired = new WeakSet<PobWorker>();
  private opts: PobPoolOptions;

  constructor(opts: PobPoolOptions) {
    this.opts = opts;
    for (let i = 0; i < opts.size; i++) this.workers.push(this.spawn());
  }

  /** Resolves once every worker has booted. */
  async ready(): Promise<void> {
    await Promise.all(this.workers.map(w => w.ready));
  }

  /** Merged into every call (e.g. { lang }). */
  defaults: Record<string, unknown> = {};

  call<T>(cmd: string, args: Record<string, unknown> = {}, opts: { timeoutMs?: number } = {}): Promise<T> {
    args = { ...this.defaults, ...args };
    if (this.closed) return Promise.reject(new Error('pool closed'));
    const live = this.workers.filter(w => !w.exited);
    if (live.length === 0) return Promise.reject(new Error('no PoB workers available'));
    const w = live.reduce((a, b) => (b.busy < a.busy ? b : a));
    return w.ready.then(() => w.call<T>(cmd, args, opts));
  }

/** The PoB src folder the workers run (undefined = the bundled one). */
  get srcDir(): string | undefined { return this.opts.srcDir; }

  /**
   * Restart the workers on another PoB src folder. New workers must boot before they replace
   * the old ones; old workers finish their queued calls before quitting. Throws (and keeps the
   * current workers) if the new ones fail to start.
   */
  async switchSrc(srcDir: string | undefined): Promise<void> {
    if (this.closed) throw new Error('pool closed');
    const prev = this.opts;
    this.opts = { ...prev, srcDir };
    const fresh: PobWorker[] = [];
    for (let i = 0; i < prev.size; i++) fresh.push(this.spawn());
    try {
      await Promise.all(fresh.map(w => w.ready));
    } catch (err) {
      this.opts = prev;
      for (const w of fresh) { this.retired.add(w); w.kill(); }
      throw err;
    }
    const old = this.workers;
    this.workers = fresh;
    for (const w of old) this.retired.add(w);
    await Promise.all(old.map(w => w.close()));
  }

  async close(): Promise<void> {
    this.closed = true;
    await Promise.all(this.workers.map(w => w.close()));
  }

  /** Stops every worker now (used when quitting must not wait for a running calculation). */
  kill(): void {
    this.closed = true;
    for (const w of this.workers) w.kill();
  }

  /** Crashes in a row; respawning backs off and stops after too many (e.g. a broken engine). */
  private crashes: number[] = [];
  /** True when workers kept crashing and are no longer restarted. */
  gaveUp = false;

  private spawn(): PobWorker {
    const w = new PobWorker({ engineDir: this.opts.engineDir, srcDir: this.opts.srcDir, onLog: this.opts.onLog });
    w.ready.catch(() => {});
    w.onExit(() => {
      if (this.closed || this.retired.has(w)) return;
      // Replace crashed/killed workers so the pool keeps its size; back off when they keep crashing.
      const now = Date.now();
      this.crashes = this.crashes.filter(t => now - t < 120_000);
      this.crashes.push(now);
      if (this.crashes.length > 8) { this.gaveUp = true; return; }
      const delay = this.crashes.length <= 2 ? 0 : Math.min(30_000, 1000 * 2 ** (this.crashes.length - 2));
      setTimeout(() => {
        if (this.closed) return;
        const i = this.workers.indexOf(w);
        if (i >= 0) this.workers[i] = this.spawn();
      }, delay);
    });
    return w;
  }
}
