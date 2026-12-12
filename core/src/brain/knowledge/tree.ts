// Ported from poe2brain (GPL-3.0-only). Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// Passive tree loading and per-ascendancy node views from poe2brain knowledge/tree.py
// (PassiveTree.from_raw_dict + _build_ascendancy_info). Reads PoB2 TreeData/<ver>/tree.json, or
// tree.lua when there is no tree.json (PoE2 1.0's TreeData/1_0 ships only tree.lua; see luaTable.ts).
// Not ported: the tree-edit helpers. The path helpers (all_shortest_paths, connected_small_nodes, the legal ascendancy path
// enumerator) live in ../day0/paths.ts; this file keeps the graph data they need.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLuaTable } from './luaTable.ts';

// Lazy: the bundled app (CJS, no import.meta.url) calls setTreeDataDir before first use.
let treeDataDir: string | undefined;
const defaultTreeDir = (): string => path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'engine', 'PathOfBuilding-PoE2', 'src', 'TreeData');

/** PoB2 src/TreeData directory (the packaged app may keep the engine elsewhere). */
export function setTreeDataDir(dir: string): void {
  treeDataDir = dir;
  treeCache.clear();
}

export function getTreeDataDir(): string {
  treeDataDir ??= defaultTreeDir();
  return treeDataDir;
}

export interface TreeNode {
  node_id: number;
  name: string;
  is_notable: boolean;
  is_keystone: boolean;
  is_ascendancy_start: boolean;
  is_multiple_choice: boolean;
  is_multiple_choice_option: boolean;
  is_jewel_socket: boolean;
  is_only_image: boolean;
  is_mastery: boolean;
  /** Ascendancy node (has an ascendancyName or is an ascendancy start). */
  is_ascendancy: boolean;
  classes_start: string[];
  ascendancy_name: string | null;
  stats: string[];
  flavour_text: string[];
  options: Record<string, Record<string, unknown>>;
  /** 1.0 inline choice option: the choice notable it belongs to. */
  variant_of?: number;
}

/** variant_of: PoE2 1.0 inline choice (node_id is the option's effectId, picked on the parent node via a VariantOverride). */
export interface AscendancyChoiceView { node_id: number; name: string; stats: string[]; variant_of?: number }

export interface AscendancyNodeView {
  node_id: number;
  effective_id: number;
  name: string;
  stats: string[];
  flavour_text: string[];
  is_start: boolean;
  is_notable: boolean;
  is_multiple_choice: boolean;
  is_free_entry: boolean;
  choice_options: AscendancyChoiceView[];
  entry_small_choices: string[];
  exclusive_entry_for: string | null;
  prereq_notables: string[];
  min_points: number | null;
}

export interface TreeAscendancyInfo {
  name: string;
  class_name: string;
  class_index: number;
  class_internal_id: number;
  ascendancy_id: number;
  internal_id: string | null;
  replaces: string | null;
  replaced_by: string | null;
  start_node_id: number | null;
  free_entry_node_ids: Set<number>;
  nodes: Map<number, AscendancyNodeView>;
  /** Connections between this ascendancy's (non choice-option) nodes. */
  adjacency: Map<number, Set<number>>;
  choice_options_by_notable: Map<string, AscendancyChoiceView[]>;
}

export interface TreeClassInfo {
  class_index: number;
  class_id: number;
  name: string;
  base_str: number;
  base_dex: number;
  base_int: number;
  ascendancies: TreeAscendancyInfo[];
}

export interface PassiveTree {
  tree_version: string;
  source_path: string;
  classes: Map<string, TreeClassInfo>;
  ascendancies: Map<string, TreeAscendancyInfo>;
  nodes: Map<number, TreeNode>;
  adjacency: Map<number, Set<number>>;
  /** Class name -> its start node (first node listing it in classesStart). */
  class_start_by_name: Map<string, number>;
}

const versionKey = (v: string): number[] => (v.match(/\d+/g) ?? ['0']).map(Number);
const cmpVersion = (a: string, b: string): number => {
  const x = versionKey(a), y = versionKey(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d; }
  return 0;
};

/** TreeData versions present on disk (e.g. ['0_1', ..., '0_5']), oldest first. */
export function listTreeVersions(): string[] {
  const treeDataDir = getTreeDataDir();
  if (!fs.existsSync(treeDataDir)) return [];
  return fs.readdirSync(treeDataDir, { withFileTypes: true })
    .filter(d => d.isDirectory() && /^\d/.test(d.name) && treeFileIn(path.join(treeDataDir, d.name)) !== null)
    .map(d => d.name)
    .sort(cmpVersion);
}

/** tree.json if present, else tree.lua, else null. */
function treeFileIn(dir: string): string | null {
  for (const f of ['tree.json', 'tree.lua']) { const p = path.join(dir, f); if (fs.existsSync(p)) return p; }
  return null;
}

/** Resolve a version ('0.4', '0_4') or a tree.json / tree.lua / version directory path. */
export function resolveTreeSource(versionOrPath?: string): [string, string] {
  const treeDataDir = getTreeDataDir();
  if (versionOrPath && (/\.(json|lua)$/.test(versionOrPath) || /[\\/]/.test(versionOrPath))) {
    const p = /\.(json|lua)$/.test(versionOrPath) ? versionOrPath : treeFileIn(versionOrPath) ?? path.join(versionOrPath, 'tree.json');
    if (!fs.existsSync(p)) throw new Error(`PoB2 tree file does not exist: ${p}`);
    return [path.basename(path.dirname(p)), p];
  }
  const versions = listTreeVersions();
  if (!versions.length) throw new Error(`No PoB2 TreeData versions found under ${treeDataDir}`);
  const ver = versionOrPath ? versionOrPath.trim().replace(/\./g, '_') : versions[versions.length - 1]!;
  const p = treeFileIn(path.join(treeDataDir, ver));
  if (!p) throw new Error(`No PoB2 tree.json/tree.lua for version '${versionOrPath}' (have: ${versions.join(', ')})`);
  return [ver, p];
}

type Raw = Record<string, unknown>;
const isObj = (v: unknown): v is Raw => !!v && typeof v === 'object' && !Array.isArray(v);
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String).filter(s => s.trim()) : []);
const numSort = (a: number, b: number): number => a - b;

function buildAscendancyInfo(args: {
  aname: string; cname: string; classIndex: number; classInternalId: number; ascendancyId: number;
  internalId: string | null; replaces: string | null; replacedBy: string | null;
  nodesByAsc: Map<string, TreeNode[]>; adjacencyAll: Map<number, Set<number>>; mcOptionsForParent: Map<number, Map<number, TreeNode>>;
}): TreeAscendancyInfo {
  const { aname, replaces } = args;
  let raw = [...(args.nodesByAsc.get(aname) ?? [])];
  const useOverrideFrom = !raw.length && replaces ? replaces : null;
  if (useOverrideFrom) raw = [...(args.nodesByAsc.get(useOverrideFrom) ?? [])];

  const nonOpt = new Map<number, TreeNode>();
  for (const n of raw) if (!n.is_multiple_choice_option) nonOpt.set(n.node_id, n);
  const adj = new Map<number, Set<number>>();
  for (const nid of nonOpt.keys()) adj.set(nid, new Set());
  const effName = new Map<number, string>();
  const effId = new Map<number, number>();
  const effStats = new Map<number, string[]>();
  const starts: number[] = [];

  for (const [nid, b] of nonOpt) {
    const ovRaw = useOverrideFrom ? b.options[aname] : undefined;
    const ov: Raw = isObj(ovRaw) ? ovRaw : {};
    effId.set(nid, Math.trunc(Number(ov['id'] || b.node_id)));
    effName.set(nid, String(ov['name'] || b.name || '').trim());
    effStats.set(nid, 'stats' in ov ? strList(ov['stats']) : b.stats);
    if (b.is_ascendancy_start) starts.push(nid);
    for (const nbr of args.adjacencyAll.get(nid) ?? []) {
      if (nonOpt.has(nbr)) { adj.get(nid)!.add(nbr); adj.get(nbr)!.add(nid); }
    }
  }

  // 1. 0-point free entry notables (e.g. Blood Mage's Sanguimancy)
  const freeEntry = new Set<number>();
  const dist = new Map<number, number>();
  const parent = new Map<number, number | null>();
  const queue: number[] = [];
  for (const st of [...starts].sort(numSort)) {
    dist.set(st, 0);
    parent.set(st, null);
    const nb = adj.get(st)!;
    if (nb.size === 1) {
      const sole = [...nb][0]!;
      if (nonOpt.get(sole)!.is_notable) {
        freeEntry.add(sole);
        dist.set(sole, 0);
        parent.set(sole, st);
        queue.push(sole);
        continue;
      }
    }
    queue.push(st);
  }
  for (let qi = 0; qi < queue.length; qi++) {
    const u = queue[qi]!;
    for (const v of [...adj.get(u)!].sort(numSort)) {
      if (!dist.has(v)) { dist.set(v, dist.get(u)! + 1); parent.set(v, u); queue.push(v); }
    }
  }

  // 2. mutually exclusive parallel small-passive bridges into a notable (pick 1 of N)
  const entryChoicesByNotable = new Map<number, string[]>();
  const exclusiveEntryBySmall = new Map<number, string>();
  for (const [nid, b] of nonOpt) {
    if (!b.is_notable || !dist.has(nid)) continue;
    const target = dist.get(nid)!;
    const smallPreds = [...adj.get(nid)!].sort(numSort).filter(p => dist.get(p) === target - 1 && !nonOpt.get(p)!.is_notable && !nonOpt.get(p)!.is_ascendancy_start);
    if (smallPreds.length < 2) continue;
    const sigs = new Set(smallPreds.map(p => JSON.stringify(effStats.get(p)!.map(s => s.trim()).filter(Boolean))));
    if (sigs.size < 2) continue;
    const nLabel = effName.get(nid) ?? '';
    const labels: string[] = [];
    for (const p of smallPreds) {
      const ps = effStats.get(p)!.map(s => s.trim()).filter(Boolean);
      const pn = effName.get(p) ?? '';
      labels.push(ps.length ? `${pn} (${ps.join('; ')})` : pn);
      if (nLabel) exclusiveEntryBySmall.set(p, nLabel);
    }
    entryChoicesByNotable.set(nid, labels.sort());
  }

  const views = new Map<number, AscendancyNodeView>();
  const choiceByNotable = new Map<string, AscendancyChoiceView[]>();
  for (const [nid, b] of nonOpt) {
    let stats = effStats.get(nid)!;
    let choice: AscendancyChoiceView[] = [];
    let prereqs: string[] = [];
    if (b.is_notable) {
      const opts = [...(args.mcOptionsForParent.get(nid)?.values() ?? [])].sort((x, y) => (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
      choice = opts.map(o => ({ node_id: o.node_id, name: o.name, stats: o.stats, ...(o.variant_of !== undefined ? { variant_of: o.variant_of } : {}) }));
      if (!stats.length && choice.length) stats = [`Choose one: ${choice.map(o => o.name).join(', ')}`];
      const list: string[] = [];
      let cur = parent.get(nid);
      while (cur !== null && cur !== undefined) {
        const pn = nonOpt.get(cur);
        if (pn?.is_notable) { const nm = effName.get(cur) ?? ''; if (nm) list.push(nm); }
        cur = parent.get(cur);
      }
      prereqs = list.reverse();
      const nm = effName.get(nid)!;
      if (nm && choice.length) choiceByNotable.set(nm, choice);
    }
    views.set(nid, {
      node_id: nid,
      effective_id: effId.get(nid)!,
      name: effName.get(nid)!,
      stats,
      flavour_text: b.flavour_text,
      is_start: b.is_ascendancy_start,
      is_notable: b.is_notable,
      is_multiple_choice: b.is_multiple_choice || choice.length > 0,
      is_free_entry: freeEntry.has(nid),
      choice_options: choice,
      entry_small_choices: entryChoicesByNotable.get(nid) ?? [],
      exclusive_entry_for: exclusiveEntryBySmall.get(nid) ?? null,
      prereq_notables: prereqs,
      min_points: dist.has(nid) ? dist.get(nid)! : null,
    });
  }

  return {
    name: aname,
    class_name: args.cname,
    class_index: args.classIndex,
    class_internal_id: args.classInternalId,
    ascendancy_id: args.ascendancyId,
    internal_id: args.internalId,
    replaces,
    replaced_by: args.replacedBy,
    start_node_id: starts.length ? starts[0]! : null,
    free_entry_node_ids: freeEntry,
    nodes: views,
    adjacency: adj,
    choice_options_by_notable: choiceByNotable,
  };
}

export function passiveTreeFromRaw(raw: Raw, treeVersion: string, sourcePath: string): PassiveTree {
  let rawNodes: Raw = {};
  if (Array.isArray(raw['nodes'])) (raw['nodes'] as unknown[]).forEach((v, i) => { rawNodes[String(i + 1)] = v; });
  else if (isObj(raw['nodes'])) rawNodes = raw['nodes'];

  const nodes = new Map<number, TreeNode>();
  const keyToNid = new Map<string, number>();
  const adj = new Map<number, Set<number>>();
  const nodesByAsc = new Map<string, TreeNode[]>();
  const parsed: Array<[string, number, Raw]> = [];
  const classStart = new Map<string, number>();

  for (const [k, v] of Object.entries(rawNodes)) {
    if (!isObj(v)) continue;
    const nid = v['skill'] !== undefined && v['skill'] !== null ? Number(v['skill']) : Number(k);
    if (!Number.isInteger(nid)) continue;
    keyToNid.set(k, nid);
    parsed.push([k, nid, v]);
  }
  for (const [, nid, v] of parsed) {
    const ascRaw = v['ascendancyName'];
    const asc = ascRaw ? String(ascRaw).trim() : null;
    const isAscStart = Boolean(v['isAscendancyStart']);
    const opts: Record<string, Record<string, unknown>> = {};
    if (isObj(v['options'])) for (const [ok, ov] of Object.entries(v['options'])) if (isObj(ov)) opts[ok] = ov;
    const node: TreeNode = {
      node_id: nid,
      name: String(v['name'] ?? '').trim(),
      is_notable: Boolean(v['isNotable']),
      is_keystone: Boolean(v['isKeystone']),
      is_ascendancy_start: isAscStart,
      is_multiple_choice: Boolean(v['isMultipleChoice']),
      is_multiple_choice_option: Boolean(v['isMultipleChoiceOption']),
      is_jewel_socket: Boolean(v['isJewelSocket']),
      is_only_image: Boolean(v['isOnlyImage']),
      is_mastery: Boolean(v['isMastery']),
      is_ascendancy: Boolean(asc || isAscStart),
      classes_start: strList(v['classesStart']),
      ascendancy_name: asc,
      stats: strList(v['stats']),
      flavour_text: strList(v['flavourText']),
      options: opts,
    };
    nodes.set(nid, node);
    for (const cs of node.classes_start) if (!classStart.has(cs)) classStart.set(cs, nid);
    if (!adj.has(nid)) adj.set(nid, new Set());
    if (asc) { let l = nodesByAsc.get(asc); if (!l) { l = []; nodesByAsc.set(asc, l); } l.push(node); }
  }
  for (const [, nid, v] of parsed) {
    for (const key of ['connections', 'out', 'in']) {
      const list = v[key];
      if (!Array.isArray(list)) continue;
      for (const e of list) {
        const rawCid = isObj(e) && 'id' in e ? e['id'] : e;
        let cid = keyToNid.get(String(rawCid));
        if (cid === undefined) { const n = Number(rawCid); if (!Number.isInteger(n)) continue; cid = n; }
        if (cid === nid) continue;
        if (!adj.has(nid)) adj.set(nid, new Set());
        if (!adj.has(cid)) adj.set(cid, new Set());
        adj.get(nid)!.add(cid);
        adj.get(cid)!.add(nid);
      }
    }
  }

  const mcOptionsForParent = new Map<number, Map<number, TreeNode>>();
  // PoE2 1.0 trees: a choice notable carries its options inline (isMultipleChoiceVariant + an options
  // list of { effectId, name, stats }) instead of separate option nodes linked to it. The options are
  // kept off the node map (an effectId may equal a real node id) and only listed as choices.
  for (const [, nid, v] of parsed) {
    if (!v['isMultipleChoiceVariant'] || !Array.isArray(v['options'])) continue;
    const parentNode = nodes.get(nid);
    if (!parentNode) continue;
    parentNode.is_multiple_choice = true;
    let m = mcOptionsForParent.get(nid);
    if (!m) { m = new Map(); mcOptionsForParent.set(nid, m); }
    (v['options'] as unknown[]).forEach((o, i) => {
      if (!isObj(o)) return;
      const id = Number(o['effectId'] ?? o['id'] ?? -(nid * 100 + i + 1));
      m.set(id, {
        ...parentNode, node_id: id, name: String(o['name'] ?? '').trim(), stats: strList(o['stats']),
        is_notable: false, is_multiple_choice: false, is_multiple_choice_option: true, options: {}, variant_of: nid,
      });
    });
  }
  for (const [nid, n] of nodes) {
    if (!n.is_multiple_choice_option) continue;
    for (const nbr of adj.get(nid) ?? []) {
      const p = nodes.get(nbr);
      if (p && !p.is_multiple_choice_option) {
        let m = mcOptionsForParent.get(nbr);
        if (!m) { m = new Map(); mcOptionsForParent.set(nbr, m); }
        m.set(nid, n);
      }
    }
  }

  const classes = new Map<string, TreeClassInfo>();
  const ascendancies = new Map<string, TreeAscendancyInfo>();
  const rawClasses = Array.isArray(raw['classes']) ? (raw['classes'] as unknown[]) : [];
  rawClasses.forEach((c, idx) => {
    if (!isObj(c)) return;
    const cname = String(c['name'] ?? '').trim();
    if (!cname) return;
    const cid = c['integerId'] !== undefined ? Number(c['integerId']) : idx;
    const ascList: TreeAscendancyInfo[] = [];
    const rawAsc = Array.isArray(c['ascendancies']) ? (c['ascendancies'] as unknown[]) : [];
    rawAsc.forEach((a, i) => {
      if (!isObj(a)) return;
      const aname = String(a['name'] ?? '').trim();
      if (!aname) return;
      const info = buildAscendancyInfo({
        aname, cname, classIndex: idx, classInternalId: cid, ascendancyId: i + 1,
        internalId: String(a['internalId'] || a['id'] || '') || null,
        replaces: a['replace'] ? String(a['replace']) : null,
        replacedBy: a['replaceBy'] ? String(a['replaceBy']) : null,
        nodesByAsc, adjacencyAll: adj, mcOptionsForParent,
      });
      ascList.push(info);
      ascendancies.set(aname, info);
    });
    classes.set(cname, {
      class_index: idx,
      class_id: cid,
      name: cname,
      base_str: c['base_str'] !== undefined ? Number(c['base_str']) : 7,
      base_dex: c['base_dex'] !== undefined ? Number(c['base_dex']) : 7,
      base_int: c['base_int'] !== undefined ? Number(c['base_int']) : 7,
      ascendancies: ascList,
    });
  });

  return { tree_version: treeVersion, source_path: sourcePath, classes, ascendancies, nodes, adjacency: adj, class_start_by_name: classStart };
}

const treeCache = new Map<string, PassiveTree>();

/** Load (cached) a PoB2 passive tree by version ('0_5', '0.4') or path; default = newest. */
export function loadPassiveTree(versionOrPath?: string): PassiveTree {
  const [ver, file] = resolveTreeSource(versionOrPath);
  const stat = fs.statSync(file);
  const key = `${file}|${stat.mtimeMs}|${stat.size}`;
  let t = treeCache.get(key);
  if (!t) {
    const text = fs.readFileSync(file, 'utf8');
    const raw = (file.endsWith('.lua') ? parseLuaTable(text) : JSON.parse(text)) as Raw;
    t = passiveTreeFromRaw(raw, ver, file);
    treeCache.set(key, t);
  }
  return t;
}
