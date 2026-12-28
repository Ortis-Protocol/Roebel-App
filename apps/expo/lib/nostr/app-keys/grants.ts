import {
  KIND_APP_KEY_GRANT,
  type AppKeyGrant,
  type NostrEvent,
  appKeyGrantAddress,
  buildAppKeyGrantEvent,
  buildAppKeyGrantRemovalEvent,
  grantEnd,
  parseAppKeyGrant,
  verifyEvent,
} from '@ortis-protocol/nostr';
import type { RelayPort } from './session';

/**
 * The member's own view of the keys they gave to apps (OSP-16): list them,
 * stop one (old posts stay), remove one (everything it wrote is deleted).
 */

export interface GrantRow extends AppKeyGrant {
  /** First moment the grant no longer covers. */
  end: number;
  running: boolean;
}

export async function loadGrants(member: string, relay: RelayPort, now: number): Promise<GrantRow[]> {
  const pk = member.toLowerCase();
  const [grantEvents, deletions] = await Promise.all([
    relay.query([{ kinds: [KIND_APP_KEY_GRANT], authors: [pk], limit: 200 }]),
    relay.query([{ kinds: [5], authors: [pk], limit: 500 }]),
  ]);

  const removed = new Set<string>();
  for (const event of deletions) {
    if (event.pubkey !== pk || !verifyEvent(event)) continue;
    for (const tag of event.tags) if (tag[0] === 'a' && typeof tag[1] === 'string') removed.add(tag[1]);
  }

  // Newest version per app key decides.
  const newest = new Map<string, NostrEvent>();
  for (const event of grantEvents) {
    if (event.pubkey !== pk) continue;
    const d = event.tags.find((t) => t[0] === 'd')?.[1] ?? '';
    const held = newest.get(d);
    if (!held || event.created_at > held.created_at || (event.created_at === held.created_at && event.id < held.id)) {
      newest.set(d, event);
    }
  }

  const rows: GrantRow[] = [];
  for (const event of newest.values()) {
    const parsed = parseAppKeyGrant(event);
    if (!parsed.valid) continue;
    if (removed.has(appKeyGrantAddress(pk, parsed.grant.appKey))) continue;
    const end = grantEnd(parsed.grant);
    rows.push({ ...parsed.grant, end, running: now >= parsed.grant.from && now < end });
  }
  // Running first, then by what ends soonest.
  return rows.sort((a, b) => Number(b.running) - Number(a.running) || a.end - b.end);
}

/** "Stop": the app can write nothing new; what it wrote before stays. */
export async function stopGrant(
  secretKey: Uint8Array,
  grant: AppKeyGrant,
  relay: RelayPort,
  now: number,
): Promise<{ ok: boolean; message: string }> {
  const event = buildAppKeyGrantEvent(
    secretKey,
    { appKey: grant.appKey, kinds: grant.kinds, from: grant.from, until: grant.until, ended: now, name: grant.name, url: grant.url },
    // Must be newer than the version it replaces, also when the clock is behind.
    { createdAt: Math.max(now, grant.createdAt + 1) },
  );
  return relay.publish(event);
}

/** "Remove": the grant is deleted, and with it everything the app key wrote for this member. */
export async function removeGrant(
  secretKey: Uint8Array,
  appKey: string,
  relay: RelayPort,
  now: number,
): Promise<{ ok: boolean; message: string }> {
  return relay.publish(buildAppKeyGrantRemovalEvent(secretKey, appKey, { createdAt: now }));
}

const KIND_LABELS: Record<number, string> = {
  1: 'Beiträge schreiben',
  6: 'Beiträge teilen',
  7: 'Auf Beiträge reagieren',
  11: 'Themen im Forum eröffnen',
  16: 'Beiträge teilen',
  1111: 'Im Forum antworten und kommentieren',
};

/** What a granted kind means, in words a member can judge. Unknown kinds say so plainly. */
export function kindLabels(kinds: number[]): string[] {
  const out: string[] = [];
  for (const kind of kinds) {
    const label = KIND_LABELS[kind] ?? `Einträge der Art ${kind} schreiben (unbekannte Art)`;
    if (!out.includes(label)) out.push(label);
  }
  return out;
}

export function formatDay(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`;
}
