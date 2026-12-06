// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Ascendancy path helpers from poe2brain knowledge/tree.py (PassiveTree.all_shortest_paths,
// enumerate_legal_ascendancy_paths, connected_small_nodes, parallel_entry_bridges), working on the
// PassiveTree loaded by ../knowledge/tree.ts.
import type { PassiveTree } from '../knowledge/tree.ts';

export interface LegalAscendancyPath {
  notableNames: string[];
  nodeIds: number[];
  pointsSpent: number;
  score: number;
}

const numSort = (a: number, b: number): number => a - b;
const cmpStr = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
function cmpSeq<T extends string | number>(a: T[], b: T[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    if (a[i]! < b[i]!) return -1;
    if (a[i]! > b[i]!) return 1;
  }
  return a.length - b.length;
}
const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;

/** Every shortest path (start -> notable, node ids including the start) to each notable, at most `maxPaths` each. */
export function allShortestPaths(tree: PassiveTree, ascendancyName: string, maxPaths = 6): Map<string, number[][]> {
  const asc = tree.ascendancies.get(ascendancyName);
  const out = new Map<string, number[][]>();
  if (!asc || asc.start_node_id === null) return out;
  const start = asc.start_node_id;
  const dist = new Map<number, number>([[start, 0]]);
  const parents = new Map<number, number[]>([[start, []]]);
  const queue = [start];
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi]!;
    for (const v of [...(asc.adjacency.get(u) ?? [])].sort(numSort)) {
      if (!dist.has(v)) { dist.set(v, dist.get(u)! + 1); parents.set(v, [u]); queue.push(v); }
      else if (dist.get(v) === dist.get(u)! + 1) parents.get(v)!.push(u);
    }
  }
  const chains = (nid: number): number[][] => {
    if (nid === start) return [[start]];
    const res: number[][] = [];
    for (const p of parents.get(nid) ?? []) {
      for (const prefix of chains(p)) {
        res.push([...prefix, nid]);
        if (res.length >= maxPaths) return res;
      }
    }
    return res;
  };
  for (const [nid, view] of asc.nodes) if (view.is_notable && dist.has(nid)) out.set(view.name, chains(nid));
  return out;
}

/** `count` connected generic tree nodes breadth-first from the class start (no ascendancy, keystone, socket, mastery nodes). */
export function connectedSmallNodes(tree: PassiveTree, className: string, count = 25): number[] {
  const start = tree.class_start_by_name.get(className);
  if (start === undefined) return [];
  const visited: number[] = [];
  const seen = new Set([start]);
  const queue = [start];
  for (let qi = 0; qi < queue.length && visited.length < count; qi++) {
    const u = queue[qi]!;
    visited.push(u);
    for (const v of [...(tree.adjacency.get(u) ?? [])].sort(numSort)) {
      if (seen.has(v)) continue;
      const n = tree.nodes.get(v);
      if (!n || n.is_ascendancy || n.is_keystone || n.is_jewel_socket || n.is_only_image || n.is_mastery) continue;
      seen.add(v);
      queue.push(v);
    }
  }
  return visited;
}

/** `[entryChoicesByNotableId, exclusiveEntryNotableBySmallId]`: mutually exclusive small-passive bridges. */
export function parallelEntryBridges(tree: PassiveTree, ascendancyName: string): [Map<number, string[]>, Map<number, string>] {
  const asc = tree.ascendancies.get(ascendancyName);
  const byNotable = new Map<number, string[]>();
  const bySmall = new Map<number, string>();
  if (!asc) return [byNotable, bySmall];
  for (const [nid, v] of asc.nodes) {
    if (v.entry_small_choices.length) byNotable.set(nid, [...v.entry_small_choices]);
    if (v.exclusive_entry_for) bySmall.set(nid, v.exclusive_entry_for);
  }
  return [byNotable, bySmall];
}

const popcount = (x: number): number => {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
};
const bitIndex = (b: number): number => 31 - Math.clz32(b);

export interface EnumerateOptions {
  maxPoints?: number;
  exactPoints?: boolean;
  notableScores?: Map<string, number> | Record<string, number> | null;
  topK?: number | null;
  requireMaximal?: boolean;
}

/**
 * Exact branch-and-bound enumeration of legal connected `<= maxPoints` ascendancy allocations:
 * connected to the ascendancy start; the start and free entry notables cost 0; no wasted small
 * passive (every paid small passive must be an articulation point, which also rejects two parallel
 * entry bridges into one notable); optionally only maximal allocations (no further notable reachable
 * with the points left); with `notableScores` + `topK` an admissible bound prunes to the best `topK`.
 */
export function enumerateLegalAscendancyPaths(tree: PassiveTree, ascendancyName: string, opts: EnumerateOptions = {}): LegalAscendancyPath[] {
  const maxPoints = opts.maxPoints ?? 8;
  const exactPoints = opts.exactPoints ?? false;
  const requireMaximal = opts.requireMaximal ?? true;
  const topK = opts.topK ?? null;
  const scoreMap = opts.notableScores == null ? null : opts.notableScores instanceof Map ? opts.notableScores : new Map(Object.entries(opts.notableScores));
  const asc = tree.ascendancies.get(ascendancyName);
  if (!asc || asc.start_node_id === null || maxPoints < 0) return [];

  const nodeIds = [...asc.nodes.keys()].sort(numSort);
  const n = nodeIds.length;
  // 31 bits: plain int bit masks (the largest ascendancy has 24 nodes).
  if (n > 31) throw new Error(`Ascendancy ${ascendancyName} has ${n} nodes; the path enumerator supports at most 31`);
  const idxOf = new Map(nodeIds.map((nid, i) => [nid, i]));
  const startIdx = idxOf.get(asc.start_node_id)!;
  const adjMask = nodeIds.map(nid => {
    let m = 0;
    for (const nbr of asc.adjacency.get(nid) ?? []) { const j = idxOf.get(nbr); if (j !== undefined) m |= 1 << j; }
    return m;
  });
  let freeMask = 1 << startIdx;
  for (const f of asc.free_entry_node_ids) { const j = idxOf.get(f); if (j !== undefined) freeMask |= 1 << j; }
  const isNotable = nodeIds.map(nid => asc.nodes.get(nid)!.is_notable);
  let notableAll = 0;
  for (let i = 0; i < n; i++) if (isNotable[i]) notableAll |= 1 << i;
  const cost = nodeIds.map((_, i) => ((freeMask >>> i) & 1 ? 0 : 1));
  const scores = nodeIds.map((nid, i) => (scoreMap && isNotable[i] ? Number(scoreMap.get(asc.nodes.get(nid)!.name) ?? 0) : 0));
  const posScored = scores.map((s, i) => [s, i] as [number, number]).filter(([s, i]) => isNotable[i] && s > 0).sort((a, b) => b[0] - a[0] || a[1] - b[1]);

  const noRedundantSmall = (mask: number): boolean => {
    const paidSmalls = mask & ~(freeMask | notableAll);
    if (!paidSmalls) return true;
    const target = popcount(mask) - 1;
    let rem = paidSmalls;
    while (rem) {
      const sb = rem & -rem;
      rem ^= sb;
      const sub = mask ^ sb;
      let seen = 1 << startIdx;
      let q = seen;
      while (q) {
        const cur = q & -q;
        q ^= cur;
        const nb = adjMask[bitIndex(cur)]! & sub & ~seen;
        seen |= nb;
        q |= nb;
      }
      if (popcount(seen) === target) return false; // still connected without it: wasted
    }
    return true;
  };

  let initFrontier = 0;
  let initScore = 0;
  for (let t = freeMask; t;) {
    const b = t & -t;
    t ^= b;
    initFrontier |= adjMask[bitIndex(b)]!;
    initScore += scores[bitIndex(b)]!;
  }
  initFrontier &= ~freeMask;

  const isMaximal = (mask: number, paid: number): boolean => {
    const rem = maxPoints - paid;
    if (rem <= 0) return true;
    const unpicked = notableAll & ~mask;
    if (!unpicked) return true;
    let reached = mask;
    let wave = mask;
    for (let s = 0; s < rem; s++) {
      let nxt = 0;
      for (let w = wave; w;) { const b = w & -w; w ^= b; nxt |= adjMask[bitIndex(b)]!; }
      nxt &= ~reached;
      if (!nxt) return true;
      if (nxt & unpicked) return false;
      reached |= nxt;
      wave = nxt;
    }
    return true;
  };

  const valid = new Map<number, [number, number]>();
  const useBnb = scoreMap !== null && topK !== null && topK > 0;
  let best: number[] = [];

  const record = (mask: number, paid: number, sc: number): void => {
    if (exactPoints && paid !== maxPoints) return;
    if (!noRedundantSmall(mask)) return;
    if (requireMaximal && !exactPoints && !isMaximal(mask, paid)) return;
    valid.set(mask, [paid, sc]);
    if (useBnb) {
      best.push(sc);
      if (best.length > topK!) { best.sort((a, b) => b - a); best = best.slice(0, topK!); }
    }
  };

  const upperBound = (included: number, excluded: number, remPts: number, cur: number): number => {
    if (remPts <= 0 || !posScored.length) return cur;
    let bound = cur;
    let taken = 0;
    const blocked = included | excluded;
    for (const [s, i] of posScored) {
      if (!((blocked >>> i) & 1)) {
        bound += s;
        if (++taken >= remPts) break;
      }
    }
    return bound;
  };

  const dfs = (included: number, excluded: number, frontier: number, paid: number, cur: number): void => {
    if (useBnb && best.length >= topK!) {
      // poe2brain compares with the last kept score (only sorted when it trims): same here.
      if (upperBound(included, excluded, maxPoints - paid, cur) < best[best.length - 1]! - 1e-12) return;
    }
    record(included, paid, cur);
    if (paid >= maxPoints || !frontier) return;
    let f = frontier;
    let ex = excluded;
    while (f) {
      const vb = f & -f;
      f ^= vb;
      const vi = bitIndex(vb);
      const np = paid + cost[vi]!;
      if (np <= maxPoints) {
        const inc = included | vb;
        dfs(inc, ex, f | (adjMask[vi]! & ~(inc | ex)), np, cur + scores[vi]!);
      }
      ex |= vb;
    }
  };
  dfs(freeMask, 0, initFrontier, 0, initScore);

  const results: LegalAscendancyPath[] = [];
  for (const [mask, [paid, sc]] of valid) {
    const ids: number[] = [];
    const names: string[] = [];
    for (let i = 0; i < n; i++) {
      if ((mask >>> i) & 1) {
        ids.push(nodeIds[i]!);
        if (isNotable[i]) names.push(asc.nodes.get(nodeIds[i]!)!.name);
      }
    }
    names.sort(cmpStr);
    results.push({ notableNames: names, nodeIds: ids, pointsSpent: paid, score: round6(sc) });
  }
  if (scoreMap) results.sort((a, b) => b.score - a.score || b.notableNames.length - a.notableNames.length || a.pointsSpent - b.pointsSpent || cmpSeq(a.notableNames, b.notableNames));
  else results.sort((a, b) => b.notableNames.length - a.notableNames.length || b.pointsSpent - a.pointsSpent || cmpSeq(a.notableNames, b.notableNames) || cmpSeq(a.nodeIds, b.nodeIds));
  return topK !== null && topK > 0 ? results.slice(0, topK) : results;
}
