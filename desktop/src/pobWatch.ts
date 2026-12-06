// Watches the Path of Building save folders (read-only) and reports which *.xml files changed.
// PoB writes a save in a few steps, so events are collected for a short while before reporting.
import fs from 'node:fs';
import path from 'node:path';

const SETTLE_MS = 700;

export function watchPobFolders(folders: () => string[], onChange: (files: string[]) => void) {
  let watchers: fs.FSWatcher[] = [];
  let pending = new Set<string>();
  let timer: NodeJS.Timeout | undefined;

  const flush = () => {
    timer = undefined;
    const files = [...pending];
    pending = new Set();
    if (files.length) onChange(files);
  };

  const start = () => {
    for (const dir of folders()) {
      try {
        // Recursive watching is supported on Windows and macOS; elsewhere only the top folder is watched.
        const w = fs.watch(dir, { recursive: process.platform !== 'linux' }, (_event, name) => {
          if (!name || !/\.xml$/i.test(String(name))) return;
          pending.add(path.join(dir, String(name)));
          if (timer) clearTimeout(timer);
          timer = setTimeout(flush, SETTLE_MS);
        });
        w.on('error', () => { /* folder removed or unreadable: ignore until the next refresh */ });
        watchers.push(w);
      } catch { /* cannot watch this folder */ }
    }
  };

  const close = () => {
    for (const w of watchers) w.close();
    watchers = [];
    if (timer) clearTimeout(timer);
    timer = undefined;
    pending.clear();
  };

  start();
  return { refresh: () => { close(); start(); }, close };
}
