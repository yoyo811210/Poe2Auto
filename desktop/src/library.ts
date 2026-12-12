// Archetype library in the app: the copy shipped with the app (computed overnight on the dev
// machine) and the user's copy, which "update" brings up to date with the PoB version in use by
// recomputing only the results a PoB update changed.
import fs from 'node:fs';
import path from 'node:path';
import { depHash, loadMigration, readLibrary, runLibrary, type ArchetypeTemplate, type Fingerprints, type LibraryFile, PobPool } from '../../core/src/index.ts';
import type { LibraryCheck, LibraryEntryView, LibraryProgress, LibraryRunResult, LibraryView } from '../../shared/types.ts';

export interface LibraryPaths {
  /** library.json shipped with the app. */
  bundled: string;
  /** archetypes.json (templates). */
  templates: string;
  /** day0.json (Day-0 ascendancy probe), optional. */
  day0?: string;
  /** The user's library.json (userData). */
  user: string;
  engineDir: string;
}

function exists(file: string): boolean {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

export class LibraryService {
  private running: LibraryProgress | null = null;
  private abort?: AbortController;

  constructor(private paths: LibraryPaths, private pool: () => PobPool | undefined, private srcDir: () => string | undefined,
    private broadcast: (p: LibraryProgress) => void) {}

  /** The newer of the user's and the shipped library. */
  private current(): { lib: LibraryFile; source: LibraryView['source'] } {
    const user = exists(this.paths.user) ? readLibrary(this.paths.user) : null;
    const bundled = exists(this.paths.bundled) ? readLibrary(this.paths.bundled) : null;
    if (user && (!bundled || user.updatedAt >= bundled.updatedAt)) return { lib: user, source: 'user' };
    if (bundled) return { lib: bundled, source: 'bundled' };
    return { lib: readLibrary(this.paths.user), source: 'none' };
  }

  view(): LibraryView {
    const { lib, source } = this.current();
    const entries: LibraryEntryView[] = Object.values(lib.entries).map(e => ({
      id: e.id, kind: e.kind, name: e.name, keywords: e.keywords, template: e.template, code: e.code, scenarios: e.scenarios, stats: e.stats,
      supports: e.supports, gearFixes: e.gearFixes, uniques: e.uniques, buffs: e.buffs, checks: e.checks as LibraryEntryView['checks'],
      jewels: e.jewels as LibraryEntryView['jewels'], damageSources: e.damageSources as LibraryEntryView['damageSources'], pets: e.pets as LibraryEntryView['pets'], warnings: e.warnings, pobVersion: e.pobVersion, computedAt: e.computedAt, error: e.error,
    }));
    return { source, pobVersion: lib.pobVersion, updatedAt: lib.updatedAt, entries, running: this.running };
  }

  private templates(): ArchetypeTemplate[] {
    return (JSON.parse(fs.readFileSync(this.paths.templates, 'utf8')) as { templates: ArchetypeTemplate[] }).templates;
  }

  /** How much an update would recompute (fast: one fingerprint call, no building). */
  async check(): Promise<LibraryCheck> {
    const pool = this.pool();
    if (!pool) throw new Error('engine not ready');
    const fp = await pool.call<Fingerprints>('fingerprints');
    const { lib } = this.current();
    const ids = new Set(this.templates().map(t => t.id));
    let pending = 0;
    for (const id of ids) {
      const e = lib.entries[id];
      if (!e || (e.error && !e.dataHash) || e.dataHash !== depHash(fp, e.deps)) pending++;
    }
    for (const e of Object.values(lib.entries)) {
      // A build that failed on this same data fails again: it is not "to compute" until something changes.
      if ((e.kind === 'skill' || e.kind === 'auto') && ((e.error && !e.dataHash) || e.dataHash !== depHash(fp, e.deps))) pending++;
    }
    return {
      pobVersion: fp.pobVersion,
      libraryVersion: lib.pobVersion,
      pending,
      engineChanged: !!lib.fingerprints && lib.fingerprints.engine !== fp.engine,
      total: Object.keys(lib.entries).length || ids.size,
    };
  }

  async update(): Promise<LibraryRunResult> {
    if (this.running) throw new Error('already running');
    // Start from whichever copy is newer, so an app update with a newer library is not lost.
    const { lib, source } = this.current();
    if (source === 'bundled') {
      fs.mkdirSync(path.dirname(this.paths.user), { recursive: true });
      fs.writeFileSync(this.paths.user, JSON.stringify(lib));
    }
    this.abort = new AbortController();
    this.running = { phase: 'start', done: 0, total: 0 };
    this.broadcast(this.running);
    try {
      const s = await runLibrary({
        engineDir: this.paths.engineDir,
        srcDir: this.srcDir(),
        file: this.paths.user,
        templates: this.templates(),
        migration: loadMigration(path.join(path.dirname(this.paths.templates), 'migration-1.0.json')),
        day0File: this.paths.day0,
        skills: true,
        autos: true,
        // Leave the computer usable: the app's own workers keep running too.
        workers: 2,
        signal: this.abort.signal,
        onProgress: p => { this.running = p; this.broadcast(p); },
      });
      return {
        composed: s.composed.length, failed: s.failed.length, kept: s.kept, engineDrift: s.engineDrift,
        minutes: +(s.seconds / 60).toFixed(1), cancelled: this.abort.signal.aborted,
      };
    } finally {
      this.running = null;
      this.abort = undefined;
      this.broadcast({ phase: 'done', done: 0, total: 0 });
    }
  }

  cancel(): boolean {
    if (!this.abort) return false;
    this.abort.abort();
    return true;
  }
}
