// Offline game database ported from poe2brain (GPL-3.0-only).
// Based on poe2brain by lifan-builds (https://github.com/lifan-builds/poe2brain)
// The SQLite file and JSON data live in data/brain (see data/brain/LICENSE.*).
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

// Default for scripts and tests (ESM); the bundled app (CJS, no import.meta.url) calls setBrainDataDir.
let dataDir: string | undefined;
function defaultDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'data', 'brain');
}
let db: DatabaseSync | undefined;

/** The packaged app moves data/brain next to resources; call this before first use. */
export function setBrainDataDir(dir: string): void {
  dataDir = dir;
  db?.close();
  db = undefined;
}

export function brainDataDir(): string {
  if (!dataDir) dataDir = defaultDir();
  return dataDir;
}

/** Read-only handle on poe2_0.5.5.sqlite. */
export function brainDb(): DatabaseSync {
  if (!db) db = new DatabaseSync(path.join(brainDataDir(), 'poe2_0.5.5.sqlite'), { readOnly: true });
  return db;
}

/** All rows of a query, typed by the caller. */
export function rows<T>(sql: string, ...params: Array<string | number | null>): T[] {
  return brainDb().prepare(sql).all(...params) as T[];
}

export function row<T>(sql: string, ...params: Array<string | number | null>): T | undefined {
  return brainDb().prepare(sql).get(...params) as T | undefined;
}

/** Parse a *_json column; bad or empty text gives the fallback. */
export function json<T>(text: unknown, fallback: T): T {
  if (typeof text !== 'string' || !text) return fallback;
  try { return JSON.parse(text) as T; } catch { return fallback; }
}

const fileCache = new Map<string, unknown>();

/** A JSON (or .json.gz) file under data/brain, cached. */
export function dataFile<T>(rel: string): T {
  const key = path.join(brainDataDir(), rel);
  if (!fileCache.has(key)) {
    let buf = fs.readFileSync(key);
    if (rel.endsWith('.gz')) buf = zlib.gunzipSync(buf);
    fileCache.set(key, JSON.parse(buf.toString('utf8')));
  }
  return fileCache.get(key) as T;
}

/** Newline-delimited JSON file under data/brain. */
export function ndjson<T>(rel: string): T[] {
  return fs.readFileSync(path.join(brainDataDir(), rel), 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as T);
}
