// Local error log (userData/logs/poe2auto.log, kept under ~1 MB with one old copy) and the
// "problem report" the user can save and send themselves. Nothing here is uploaded anywhere.
import { app, BrowserWindow, dialog } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const MAX = 1024 * 1024;
let file: string | undefined;

export function logDir(): string {
  return path.join(app.getPath('userData'), 'logs');
}

function write(level: string, parts: unknown[]): void {
  if (!file) return;
  try {
    const text = parts.map(p => (p instanceof Error ? `${p.message}\n${p.stack ?? ''}` : typeof p === 'string' ? p : safeJson(p))).join(' ');
    const st = fs.existsSync(file) ? fs.statSync(file) : undefined;
    if (st && st.size > MAX) fs.renameSync(file, file + '.1');
    fs.appendFileSync(file, `${new Date().toISOString()} ${level} ${text}\n`);
  } catch { /* logging must never throw */ }
}

function safeJson(v: unknown): string {
  try { return JSON.stringify(v); } catch { return String(v); }
}

/** Mirrors console.error / console.warn into the log file and records crashes. */
export function initLog(): void {
  try {
    fs.mkdirSync(logDir(), { recursive: true });
    file = path.join(logDir(), 'poe2auto.log');
  } catch { return; }
  const origError = console.error.bind(console);
  const origWarn = console.warn.bind(console);
  console.error = (...a: unknown[]) => { write('ERROR', a); origError(...a); };
  console.warn = (...a: unknown[]) => { write('WARN', a); origWarn(...a); };
  write('INFO', [`start Poe2Auto ${app.getVersion()} electron ${process.versions.electron} ${os.platform()} ${os.release()}`]);
  process.on('uncaughtException', err => write('CRASH', ['uncaughtException', err]));
  process.on('unhandledRejection', err => write('CRASH', ['unhandledRejection', err]));
  app.on('render-process-gone', (_e, _wc, details) => write('CRASH', ['render-process-gone', details]));
  app.on('child-process-gone', (_e, details) => write('CRASH', ['child-process-gone', details]));
}

/** Writes a line from the renderer (its own errors, e.g. a React render crash). */
export function logFromRenderer(message: unknown): void {
  if (typeof message === 'string') write('RENDERER', [message.slice(0, 4000)]);
}

function tail(f: string, lines: number): string {
  try { return fs.readFileSync(f, 'utf8').split('\n').slice(-lines).join('\n'); } catch { return ''; }
}

/**
 * Saves a plain-text report (version, system, engine status, recent log lines) where the user
 * chooses. No build codes are included. Returns the saved path, or null if cancelled.
 */
export async function exportReport(win: BrowserWindow | undefined, extra: Record<string, unknown>, lang: 'zh' | 'en'): Promise<string | null> {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const opts = {
    title: lang === 'en' ? 'Save problem report' : '儲存問題報告',
    defaultPath: path.join(app.getPath('desktop'), `Poe2Auto-report-${stamp}.txt`),
    filters: [{ name: 'Text', extensions: ['txt'] }],
  };
  const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
  if (res.canceled || !res.filePath) return null;
  const old = file ? tail(file + '.1', 100) : '';
  const body = [
    `Poe2Auto ${app.getVersion()} (${app.isPackaged ? 'installed' : 'development'})`,
    `Electron ${process.versions.electron} · Node ${process.versions.node} · ${os.platform()} ${os.release()} ${os.arch()}`,
    `Memory ${Math.round(os.totalmem() / 2 ** 30)} GB · CPUs ${os.cpus().length} · Language ${lang}`,
    '',
    ...Object.entries(extra).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : safeJson(v)}`),
    '',
    '--- recent log ---',
    old,
    file ? tail(file, 400) : '(no log)',
  ].join('\n');
  fs.writeFileSync(res.filePath, body, 'utf8');
  return res.filePath;
}
