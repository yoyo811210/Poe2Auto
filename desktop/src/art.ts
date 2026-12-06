// poe2art:// — item and gem icons for the UI.
// URL: poe2art://img/2DItems/<game art path>.webp. Each icon is downloaded once from poe2db's
// image CDN (art extracted from the game files) and kept in <userData>/art-cache, so it works
// offline afterwards. Only the art path is sent; nothing about the user or their build.
import { app, net, protocol } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export const ART_SCHEME = 'poe2art';
const CDN = 'https://cdn.poe2db.tw/image/Art/';
// Item / gem art and passive tree icons.
const VALID = /^\/(2DItems|2DArt\/SkillIcons)\/[A-Za-z0-9_\-/]+\.webp$/;

/** Must run before app is ready. */
export function registerArtScheme(): void {
  protocol.registerSchemesAsPrivileged([
    { scheme: ART_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true } },
  ]);
}

const inflight = new Map<string, Promise<Buffer | null>>();
// Paths the CDN doesn't have; not retried until the app restarts.
const missing = new Set<string>();

async function download(rel: string, file: string): Promise<Buffer | null> {
  const res = await net.fetch(CDN + rel.slice(1), { headers: { 'User-Agent': `Poe2Auto/${app.getVersion()}` } });
  if (!res.ok || !/^image\//.test(res.headers.get('content-type') ?? '')) {
    if (res.status === 404) missing.add(rel);
    return null;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, file);
  return buf;
}

export function handleArtScheme(): void {
  const cacheDir = path.join(app.getPath('userData'), 'art-cache');
  protocol.handle(ART_SCHEME, async req => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    if (!VALID.test(rel) || rel.includes('..')) return new Response(null, { status: 400 });
    const file = path.join(cacheDir, rel);
    const headers = { 'Content-Type': 'image/webp', 'Cache-Control': 'max-age=31536000' };
    if (fs.existsSync(file)) return new Response(new Uint8Array(fs.readFileSync(file)), { headers });
    if (missing.has(rel)) return new Response(null, { status: 404 });
    let job = inflight.get(rel);
    if (!job) {
      job = download(rel, file).catch(err => { console.warn('[art]', rel, String(err)); return null; });
      inflight.set(rel, job);
      job.finally(() => inflight.delete(rel));
    }
    const buf = await job;
    return buf ? new Response(new Uint8Array(buf), { headers }) : new Response(null, { status: 404 });
  });
}
