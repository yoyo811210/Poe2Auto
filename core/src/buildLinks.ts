// Build share links that Path of Building itself imports (PoB Modules/BuildSiteTools.lua): a
// link to a public paste service is turned into the URL of its raw build code. Only these public
// paste services (and poe2db's PoB share links, which PoB itself imports) are fetched; poe.ninja is
// left out on purpose (its terms forbid third-party use), so there the user copies the PoB code.

export interface BuildLink { site: string; rawUrl: string }

const SITES: Array<{ site: string; re: RegExp; raw: (id: string) => string }> = [
  { site: 'pobb.in', re: /^https?:\/\/pobb\.in\/([\w-]+)\/?$/i, raw: id => `https://pobb.in/pob/${id}` },
  { site: 'Maxroll', re: /^https?:\/\/maxroll\.gg\/poe2\/pob\/([\w-]+)\/?$/i, raw: id => `https://maxroll.gg/poe2/api/pob/${id}` },
  { site: 'Pastebin', re: /^https?:\/\/pastebin\.com\/(?:raw\/)?(\w+)\/?$/i, raw: id => `https://pastebin.com/raw/${id}` },
  { site: 'poe2db', re: /^https?:\/\/poe2db\.tw\/(?:[a-z]{2}\/)?pob\/([\w-]+)(?:\/raw)?\/?$/i, raw: id => `https://poe2db.tw/pob/${id}/raw` },
  { site: 'Rentry', re: /^https?:\/\/rentry\.co\/(\w+)\/?$/i, raw: id => `https://rentry.co/paste/${id}/raw` },
];

/** Hosts the app may download a build code from. */
export const BUILD_LINK_HOSTS = ['pobb.in', 'maxroll.gg', 'pastebin.com', 'rentry.co', 'poe2db.tw'];

export function looksLikeUrl(text: string): boolean {
  return /^\s*https?:\/\//i.test(text);
}

/** The raw-code URL for a supported share link, or undefined. */
export function parseBuildLink(text: string): BuildLink | undefined {
  const url = text.trim();
  for (const s of SITES) {
    const m = s.re.exec(url);
    if (m) return { site: s.site, rawUrl: s.raw(m[1]) };
  }
  return undefined;
}

/** Sites PoB knows but this app does not download from, with what to do instead. */
export function unsupportedBuildLink(text: string): string | undefined {
  if (/^https?:\/\/(www\.)?poe2?\.ninja\//i.test(text)) return 'poe.ninja';
  // A poe2db page that is not a PoB share link (e.g. a character page): copy its PoB code instead.
  if (/^https?:\/\/(www\.)?poe2?db\.tw\//i.test(text) && !parseBuildLink(text)) return 'poe2db';
  return undefined;
}
