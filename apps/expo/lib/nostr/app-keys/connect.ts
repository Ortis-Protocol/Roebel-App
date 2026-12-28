/**
 * The link an app shows to ask for its own key (OSP-16 §7).
 *
 * It is a Nostr remote-signing link (NIP-46):
 *   nostrconnect://<app key>?relay=wss://…&secret=…&name=…&url=…
 * The app key in it is the key the app wants permission for.
 *
 * Parsed by hand on purpose: `URL` and `URLSearchParams` are only partly
 * implemented in React Native, and custom schemes are where they differ most.
 */

export interface ConnectRequest {
  /** The app's key, 64 lowercase hex. */
  appKey: string;
  /** Relays the app listens on. At least one, wss:// only. */
  relays: string[];
  /** Echoed back to the app so it knows the answer belongs to this link. */
  secret: string;
  name?: string;
  url?: string;
}

const SCHEME = 'nostrconnect://';

function decode(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, ' '));
  } catch {
    return '';
  }
}

export function parseConnectUri(raw: string): ConnectRequest | null {
  const text = raw.trim();
  if (text.slice(0, SCHEME.length).toLowerCase() !== SCHEME) return null;
  const rest = text.slice(SCHEME.length);
  const mark = rest.indexOf('?');
  if (mark < 0) return null;
  const appKey = rest.slice(0, mark).replace(/\/+$/, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(appKey)) return null;

  const relays: string[] = [];
  let secret = '';
  let name: string | undefined;
  let url: string | undefined;
  for (const pair of rest.slice(mark + 1).split('&')) {
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    const key = pair.slice(0, eq);
    const value = decode(pair.slice(eq + 1)).trim();
    if (!value) continue;
    if (key === 'relay') {
      // Encrypted in transit or not at all: the messages are sealed, but who
      // talks to whom would be readable on a plain ws:// connection.
      if (/^wss:\/\/[^\s]+$/i.test(value) && !relays.includes(value)) relays.push(value);
    } else if (key === 'secret') secret = value;
    else if (key === 'name') name = value.slice(0, 80);
    else if (key === 'url') url = /^https:\/\/[^\s]+$/i.test(value) ? value.slice(0, 200) : undefined;
  }
  if (relays.length === 0 || !secret) return null;
  return { appKey, relays, secret, ...(name ? { name } : {}), ...(url ? { url } : {}) };
}

/** "stadtgespraech.example" from "https://stadtgespraech.example/path". */
export function hostOf(url: string | undefined): string | null {
  if (!url) return null;
  const match = /^https:\/\/([^/?#\s]+)/i.exec(url);
  return match ? match[1].toLowerCase() : null;
}
