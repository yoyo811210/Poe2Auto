// Spawns engine/worker.lua (Path of Building headless) and talks NDJSON to it.
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: Error) => void;
  timer?: NodeJS.Timeout;
}

export interface PobWorkerOptions {
  /**
   * Folder containing worker.lua, bin/ (luajit.exe + PoB's lua51.dll, see engine/setup.ps1)
   * and PathOfBuilding-PoE2/. In development that's <repo>/engine; in the packaged app
   * it's <resources>/engine.
   */
  engineDir: string;
  /**
   * PoB src folder to run (default <engineDir>/PathOfBuilding-PoE2/src). The auto-updater points
   * this at a newer copy; the LuaJIT runtime always comes from engineDir.
   */
  srcDir?: string;
  onLog?: (line: string) => void;
  /** Per-call timeout; the worker is killed if exceeded. */
  timeoutMs?: number;
  /** Start-up timeout (default 120 s): a worker that never says "ready" is killed. */
  bootTimeoutMs?: number;
}

export class PobWorker {
  readonly ready: Promise<{ bootSeconds: number }>;
  private proc: ChildProcessWithoutNullStreams;
  private pending = new Map<string | number, Pending>();
  private nextId = 1;
  private timeoutMs: number;
  private exitHandlers: Array<(code: number | null) => void> = [];
  exited = false;

  constructor(opts: PobWorkerOptions) {
    this.timeoutMs = opts.timeoutMs ?? 60_000;
    const POB = path.join(opts.engineDir, 'PathOfBuilding-PoE2');
    const RUNTIME = path.join(POB, 'runtime');
    this.proc = spawn(path.join(opts.engineDir, 'bin', 'luajit.exe'), [path.join(opts.engineDir, 'worker.lua')], {
      cwd: opts.srcDir ?? path.join(POB, 'src'),
      env: {
        ...process.env,
        LUA_PATH: `${RUNTIME}\\lua\\?.lua;${RUNTIME}\\lua\\?\\init.lua;;`,
        LUA_CPATH: `${RUNTIME}\\?.dll;;`,
        PATH: `${RUNTIME};${process.env.PATH ?? ''}`,
      },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    this.ready = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete('ready');
        reject(new Error('PoB worker did not start in time'));
        this.kill();
      }, opts.bootTimeoutMs ?? 120_000);
      this.pending.set('ready', { resolve: resolve as (v: unknown) => void, reject, timer });
    });

    readline.createInterface({ input: this.proc.stdout }).on('line', line => {
      let msg: { id?: string | number; ok: boolean; result?: unknown; error?: string };
      try {
        msg = JSON.parse(line);
      } catch {
        opts.onLog?.(`[stdout] ${line}`);
        return;
      }
      const p = msg.id !== undefined ? this.pending.get(msg.id) : undefined;
      if (!p) return;
      this.pending.delete(msg.id!);
      if (p.timer) clearTimeout(p.timer);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error ?? 'unknown worker error'));
    });
    readline.createInterface({ input: this.proc.stderr }).on('line', l => opts.onLog?.(l));

    this.proc.on('error', err => this.failAll(err));
    // A write after the engine died (killed on a timeout, or crashed) must fail the call, not the app.
    this.proc.stdin.on('error', err => { this.exited = true; this.failAll(err); });
    this.proc.on('exit', code => {
      this.exited = true;
      this.failAll(new Error(`PoB worker exited (code ${code})`));
      for (const h of this.exitHandlers) h(code);
    });
  }

  get busy(): number {
    return this.pending.size;
  }

  onExit(handler: (code: number | null) => void): void {
    this.exitHandlers.push(handler);
  }

  /** `opts.timeoutMs` overrides the worker's per-call timeout (long searches). */
  call<T = unknown>(cmd: string, args: Record<string, unknown> = {}, opts: { timeoutMs?: number } = {}): Promise<T> {
    if (this.exited) return Promise.reject(new Error('PoB worker is not running'));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`PoB worker timed out on "${cmd}"`));
        this.kill();
      }, opts.timeoutMs ?? this.timeoutMs);
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject, timer });
      this.proc.stdin.write(JSON.stringify({ id, cmd, ...args }) + '\n');
    });
  }

  kill(): void {
    if (this.exited) return;
    this.exited = true; // no more writes to a process that is going away
    this.proc.kill();
    this.failAll(new Error('PoB worker was stopped'));
  }

  async close(): Promise<void> {
    if (this.exited) return;
    await this.call('quit').catch(() => {});
    this.proc.stdin.end();
  }

  private failAll(err: Error): void {
    for (const p of this.pending.values()) {
      if (p.timer) clearTimeout(p.timer);
      p.reject(err);
    }
    this.pending.clear();
  }
}
