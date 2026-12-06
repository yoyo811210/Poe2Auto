// Path of Building (PoE2) save files: list the builds PoB saved on this computer and turn one
// into a build code, so players can analyse a build without copying codes around.
// Read-only: nothing is ever written to PoB's folders. Only *.xml files inside the known build
// folders can be read.
import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

import type { PobBuildEntry, PobBuildList } from '../../shared/types.ts';

const MAX_FILES = 1000;
const MAX_DEPTH = 4;
const MAX_BYTES = 8 * 1024 * 1024;

/** Folders PoB (PoE2) may save to: the default one, PoB's own setting, and folders the user added. */
export function pobFolders(documents: string, userFolders: string[]): PobBuildList['folders'] {
  const out: PobBuildList['folders'] = [];
  const add = (p: string, source: PobBuildList['folders'][number]['source']) => {
    const abs = path.resolve(p);
    if (!out.some(f => f.path.toLowerCase() === abs.toLowerCase())) out.push({ path: abs, exists: isDir(abs), source });
  };
  const userPath = path.join(documents, 'Path of Building (PoE2)');
  add(path.join(userPath, 'Builds'), 'default');
  // PoB stores a custom save path in Settings.xml: <Misc buildPath="..."/>
  try {
    const settings = fs.readFileSync(path.join(userPath, 'Settings.xml'), 'utf8');
    const m = /<Misc\b[^>]*\bbuildPath="([^"]+)"/.exec(settings);
    if (m) add(unescapeXml(m[1]), 'pob-settings');
  } catch { /* no settings */ }
  for (const f of userFolders) add(f, 'user');
  return out;
}

function isDir(p: string): boolean {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

const unescapeXml = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** Reads the <Build ...> attributes near the top of a save file. */
function readHeader(file: string): Pick<PobBuildEntry, 'level' | 'className' | 'ascendancy'> | undefined {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(8192);
    const n = fs.readSync(fd, buf, 0, buf.length, 0);
    const head = buf.subarray(0, n).toString('utf8');
    if (!/<PathOfBuilding2\b/.test(head)) return undefined; // PoE1 PoB or not a build
    const tag = /<Build\b([^>]*)>/.exec(head)?.[1] ?? '';
    const attr = (k: string) => { const m = new RegExp(`\\b${k}="([^"]*)"`).exec(tag); return m ? unescapeXml(m[1]) : undefined; };
    const level = Number(attr('level'));
    const asc = attr('ascendClassName');
    return { level: Number.isFinite(level) ? level : undefined, className: attr('className'), ascendancy: asc && asc !== 'None' ? asc : undefined };
  } finally {
    fs.closeSync(fd);
  }
}

export function listPobBuilds(folders: PobBuildList['folders']): PobBuildEntry[] {
  const builds: PobBuildEntry[] = [];
  const walk = (root: string, dir: string, depth: number) => {
    if (depth > MAX_DEPTH || builds.length >= MAX_FILES) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (builds.length >= MAX_FILES) return;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walk(root, full, depth + 1); continue; }
      if (!e.isFile() || !/\.xml$/i.test(e.name)) continue;
      try {
        const st = fs.statSync(full);
        if (st.size > MAX_BYTES) continue;
        const head = readHeader(full);
        if (!head) continue;
        builds.push({
          file: full, root, name: e.name.replace(/\.xml$/i, ''),
          folder: path.relative(root, dir).split(path.sep).join('/'),
          modified: st.mtime.toISOString(), ...head,
        });
      } catch { /* unreadable file: skip */ }
    }
  };
  for (const f of folders) if (f.exists) walk(f.path, f.path, 0);
  return builds.sort((a, b) => b.modified.localeCompare(a.modified));
}

/** Build code (url-safe base64 of zlib-compressed XML) for a save file inside a known folder. */
export function readPobBuild(file: string, folders: PobBuildList['folders']): string {
  const abs = path.resolve(file);
  const inside = folders.some(f => {
    const rel = path.relative(f.path, abs);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  });
  if (!inside || !/\.xml$/i.test(abs)) throw new Error('Not a build file in a Path of Building folder.');
  const st = fs.statSync(abs);
  if (st.size > MAX_BYTES) throw new Error('The build file is too large.');
  const xml = fs.readFileSync(abs);
  if (!/<PathOfBuilding2\b/.test(xml.subarray(0, 8192).toString('utf8'))) throw new Error('Not a Path of Building (PoE2) build.');
  return deflateSync(xml).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}
