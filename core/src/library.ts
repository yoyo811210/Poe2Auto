// Archetype library bookkeeping: game-data fingerprints, what changed between two PoB versions,
// and which stored results have to be recomputed. A result records what it depends on (the gems
// it uses, whether it uses unique items); a new PoB version only reruns the results it touches.

/** Hashes of each part of PoB's game data (engine `fingerprints` command). */
export interface Fingerprints {
  pobVersion: string;
  /** Calculation code (Calc*.lua, ModParser, ModCache). */
  engine: string;
  tree: string;
  uniques: string;
  bases: string;
  /** Character / monster constants. */
  global: string;
  /** Per gem name. */
  gems: Record<string, string>;
}

export interface FingerprintDiff {
  engine: boolean;
  tree: boolean;
  uniques: boolean;
  bases: boolean;
  global: boolean;
  /** Gems added, removed or changed. */
  gems: string[];
  /** Nothing at all changed. */
  same: boolean;
}

/** What a stored result was computed from. */
export interface ResultDeps {
  gems: string[];
  /** Uses unique items. */
  uniques?: boolean;
  /** Uses generated rare gear (depends on item bases). */
  bases?: boolean;
}

export function diffFingerprints(prev: Fingerprints | null | undefined, next: Fingerprints): FingerprintDiff {
  if (!prev) {
    return { engine: true, tree: true, uniques: true, bases: true, global: true, gems: Object.keys(next.gems).sort(), same: false };
  }
  const gems = new Set<string>();
  for (const [name, h] of Object.entries(next.gems)) if (prev.gems[name] !== h) gems.add(name);
  for (const name of Object.keys(prev.gems)) if (!(name in next.gems)) gems.add(name);
  const d = {
    engine: prev.engine !== next.engine,
    tree: prev.tree !== next.tree,
    uniques: prev.uniques !== next.uniques,
    bases: prev.bases !== next.bases,
    global: prev.global !== next.global,
    gems: [...gems].sort(),
  };
  return { ...d, same: !d.engine && !d.tree && !d.uniques && !d.bases && !d.global && d.gems.length === 0 };
}

export interface AffectOptions {
  /**
   * The calculation code changed and the reference builds no longer give the same numbers.
   * When the engine changed but the reference builds still match, only data changes count.
   */
  engineDrift?: boolean;
}

/** Why a result must be recomputed, or null when it is still valid. */
export function affectedReason(deps: ResultDeps, diff: FingerprintDiff, opts: AffectOptions = {}): string | null {
  if (opts.engineDrift) return 'engine';
  if (diff.global) return 'global';
  // Every build spends passive points, so any tree change can move the optimum.
  if (diff.tree) return 'tree';
  if (deps.uniques && diff.uniques) return 'uniques';
  if (deps.bases && diff.bases) return 'bases';
  const changed = new Set(diff.gems);
  const gem = deps.gems.find(g => changed.has(g));
  return gem ? `gem:${gem}` : null;
}

/** Split stored results into those to rerun (with the reason) and those still valid. */
export function planRerun<T extends { id: string; deps: ResultDeps }>(
  results: T[],
  diff: FingerprintDiff,
  opts: AffectOptions = {},
): { rerun: Array<{ id: string; reason: string }>; keep: string[] } {
  const rerun: Array<{ id: string; reason: string }> = [];
  const keep: string[] = [];
  for (const r of results) {
    const reason = affectedReason(r.deps, diff, opts);
    if (reason) rerun.push({ id: r.id, reason });
    else keep.push(r.id);
  }
  return { rerun, keep };
}

/**
 * Hash of exactly the game data a result depends on (calculation code excluded: that is handled
 * by the reference check). A stored result is still valid while this hash is unchanged.
 */
export function depHash(fp: Fingerprints, deps: ResultDeps): string {
  const parts = [`tree:${fp.tree}`, `global:${fp.global}`];
  if (deps.bases) parts.push(`bases:${fp.bases}`);
  if (deps.uniques) parts.push(`uniques:${fp.uniques}`);
  for (const g of [...deps.gems].sort()) parts.push(`${g}:${fp.gems[g] ?? '-'}`);
  const s = parts.join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

/**
 * Reference-build check: the engine's numbers for fixed builds, before and after an update.
 * Drift above `tolerancePct` on any build means the calculation itself changed.
 */
export function referenceDrift(
  prev: Record<string, Record<string, number>>,
  next: Record<string, Record<string, number>>,
  tolerancePct = 0.5,
): Array<{ build: string; key: string; before: number; after: number; pct: number }> {
  const out: Array<{ build: string; key: string; before: number; after: number; pct: number }> = [];
  for (const [build, stats] of Object.entries(prev)) {
    const now = next[build];
    if (!now) continue;
    for (const [key, before] of Object.entries(stats)) {
      const after = now[key];
      if (typeof after !== 'number') continue;
      const pct = before === 0 ? (after === 0 ? 0 : 100) : ((after - before) / Math.abs(before)) * 100;
      if (Math.abs(pct) > tolerancePct) out.push({ build, key, before, after, pct });
    }
  }
  return out;
}
