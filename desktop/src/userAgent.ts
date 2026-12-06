// User-Agent for requests to Grinding Gear Games (official trade site). GGG asks third-party tools
// to identify themselves with a way to contact the developer. Other sites get the plain name.
import { app } from 'electron';

export const CONTACT = 'yoyo821210@yahoo.com.tw';

export function gggUserAgent(): string {
  return `Poe2Auto/${app.getVersion()} (contact: ${CONTACT})`;
}
