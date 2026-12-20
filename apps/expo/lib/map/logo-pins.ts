/**
 * Logos as map pins: a place with a logo shows it instead of the category
 * illustration. The web app draws the round pin (/api/map-pin); the admin's
 * own picks from Karten-Icons (map_marker_icons) always win.
 */
import type { Account, BusinessRecord, RestaurantRecord } from '@/lib/types';
import type { OrgIndex } from './org-lookup';
import type { MapMarkerIcons } from './markers';

const LOAD_TIMEOUT_MS = 15_000;

function apiBase(): string {
  return (process.env.EXPO_PUBLIC_API_BASE_URL || 'https://www.roebel.app').replace(/\/+$/, '');
}

export function logoPinUrl(logoUrl: string): string {
  return `${apiBase()}/api/map-pin?src=${encodeURIComponent(logoUrl)}`;
}

/**
 * Pin fid → round logo picture. Only real logo fields count, never the cover
 * photo: the place's own logo first, then the avatar of the org behind it.
 */
export function collectLogoPins(
  restaurants: RestaurantRecord[],
  businesses: BusinessRecord[],
  orgs: Account[],
  orgIndex: OrgIndex
): Map<string, string> {
  const pins = new Map<string, string>();
  const add = (fid: string, ownLogo: string | null | undefined) => {
    const accountId = orgIndex.byPin.get(fid);
    const logo = ownLogo || (accountId ? orgIndex.byId.get(accountId)?.avatar_url : null);
    if (logo) pins.set(fid, logoPinUrl(logo));
  };
  for (const r of restaurants) if (r.latitude != null) add(`restaurant-${r.id}`, r.logo_url);
  for (const b of businesses) if (b.latitude != null) add(`business-${b.id}`, b.logo_url);
  for (const o of orgs) if (o.latitude != null) add(`org-${o.id}`, o.avatar_url);
  return pins;
}

/**
 * Admin icons plus the logos that are known to load. Anything an admin set for
 * a pin, picture or emoji, stays as it is.
 */
export function withLogoPins(
  icons: MapMarkerIcons | undefined,
  logoPins: Map<string, string>,
  loaded: ReadonlySet<string>
): MapMarkerIcons {
  const merged: MapMarkerIcons = new Map(icons ?? []);
  logoPins.forEach((url, fid) => {
    const own = merged.get(fid);
    if (own?.image_url || own?.emoji || !loaded.has(url)) return;
    merged.set(fid, { emoji: null, image_url: url });
  });
  return merged;
}

/** True when the server really returns a picture; a pin without one would be invisible. */
export async function canLoadPin(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return res.ok && (res.headers.get('content-type') ?? '').startsWith('image/');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
