// Official trade site links (no API calls): the query is packed into the URL, the same way
// the site encodes shared searches and PoB builds its "Find best" links.
import { gzipSync } from 'node:zlib';
import type { TradeServer } from '../../shared/types.ts';

export const TRADE_HOSTS: Record<TradeServer, string> = {
  intl: 'https://www.pathofexile.com',
  tw: 'https://pathofexile.tw',
};

/** https://<host>/trade2/search/poe2/<league>/<base64url(gzip(query json))> */
export function tradeUrl(server: TradeServer, league: string, query: unknown): string {
  // Same encoding as PoB (tradeHelpers.B64GzipEncode): URL-safe alphabet, padding kept.
  const packed = gzipSync(Buffer.from(JSON.stringify(query), 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
  return `${TRADE_HOSTS[server]}/trade2/search/poe2/${encodeURIComponent(league)}/${packed}`;
}
