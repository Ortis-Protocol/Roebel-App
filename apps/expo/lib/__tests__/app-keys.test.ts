import {
  KIND_APP_KEY_GRANT,
  type NostrEvent,
  appKeyGrantAddress,
  buildAppKeyGrantEvent,
  buildEvent,
  getConversationKey,
  getPublicKeyHex,
  nip44Decrypt,
  nip44Encrypt,
  parseAppKeyGrant,
  unsignedAppKeyGrant,
  verifyEvent,
} from '@ortis-protocol/nostr';
import { hostOf, parseConnectUri } from '../nostr/app-keys/connect';
import { kindLabels, loadGrants, removeGrant, stopGrant } from '../nostr/app-keys/grants';
import { MAX_GRANT_SECONDS, type RelayPort, runGrantSession } from '../nostr/app-keys/session';

const NOW = 1_800_000_000;
const DAY = 86_400;

function key(fill: number): { secretKey: Uint8Array; publicKey: string } {
  const secretKey = new Uint8Array(32).fill(fill);
  return { secretKey, publicKey: getPublicKeyHex(secretKey) };
}
const member = key(1);
const app = key(2);
const other = key(3);

/** A relay that keeps what it gets and answers the three filter fields the code uses. */
function fakeRelay(): RelayPort & { events: NostrEvent[] } {
  const events: NostrEvent[] = [];
  return {
    events,
    publish: async (event) => {
      events.push(event);
      return { ok: true, message: '' };
    },
    query: async (filters) =>
      events.filter((e) =>
        filters.some((f) => {
          const kinds = f.kinds as number[] | undefined;
          const authors = f.authors as string[] | undefined;
          const p = f['#p'] as string[] | undefined;
          return (
            (!kinds || kinds.includes(e.kind)) &&
            (!authors || authors.includes(e.pubkey)) &&
            (!p || e.tags.some((t) => t[0] === 'p' && p.includes(t[1])))
          );
        }),
      ),
  };
}

const sealKey = getConversationKey(app.secretKey, member.publicKey);

/** What the app sends: a sealed remote-signing request addressed to the member. */
function appRequest(method: string, params: string[], id = 'r1', from = app): NostrEvent {
  const seal = getConversationKey(from.secretKey, member.publicKey);
  return buildEvent(from.secretKey, 24133, nip44Encrypt(JSON.stringify({ id, method, params }), seal), {
    createdAt: NOW,
    tags: [['p', member.publicKey]],
  });
}

function grantTemplate(overrides: Partial<Parameters<typeof unsignedAppKeyGrant>[1]> = {}): string {
  return JSON.stringify(
    unsignedAppKeyGrant(
      member.publicKey,
      { appKey: app.publicKey, kinds: [1, 7], from: NOW, until: NOW + 90 * DAY, name: 'Stadtgespräch', url: 'https://stadt.example', ...overrides },
      NOW - 5000,
    ),
  );
}

/** A request no honest library builds: the rights swapped for ones that may not be granted. */
function withKinds(kinds: number[]): string {
  const template = JSON.parse(grantTemplate());
  template.tags = [...template.tags.filter((t: string[]) => t[0] !== 'k'), ...kinds.map((k) => ['k', String(k)])];
  return JSON.stringify(template);
}

/** The member's answers, as the app would read them. */
function answers(relay: { events: NostrEvent[] }): { id: string; result?: string; error?: string }[] {
  return relay.events
    .filter((e) => e.kind === 24133 && e.pubkey === member.publicKey)
    .map((e) => JSON.parse(nip44Decrypt(e.content, sealKey)));
}

const request = { appKey: app.publicKey, relays: ['wss://relay.example'], secret: 's3cret' };
const session = (relay: RelayPort, approve: () => Promise<boolean>, extra = {}) =>
  runGrantSession({ request, identity: member, relay, approve, now: () => NOW, sleep: async () => undefined, timeoutMs: 200, pollMs: 1, ...extra });

describe('parseConnectUri', () => {
  const base = `nostrconnect://${app.publicKey}`;

  it('reads key, relays, secret, name and website', () => {
    expect(
      parseConnectUri(`${base}?relay=wss%3A%2F%2Fa.example&relay=wss://b.example&secret=abc&name=Stadt+Gespr%C3%A4ch&url=https%3A%2F%2Fstadt.example%2Fx`),
    ).toEqual({ appKey: app.publicKey, relays: ['wss://a.example', 'wss://b.example'], secret: 'abc', name: 'Stadt Gespräch', url: 'https://stadt.example/x' });
  });

  it('refuses links without a relay, without a secret, or with a bad key', () => {
    expect(parseConnectUri(`${base}?secret=abc`)).toBeNull();
    expect(parseConnectUri(`${base}?relay=wss://a.example`)).toBeNull();
    expect(parseConnectUri(`nostrconnect://abc?relay=wss://a.example&secret=abc`)).toBeNull();
    expect(parseConnectUri(`https://stadt.example`)).toBeNull();
    expect(parseConnectUri(`${base}?relay=wss://a.example&secret=%E0%A4%A`)).toBeNull();
  });

  it('drops unencrypted relays and non-https websites', () => {
    expect(parseConnectUri(`${base}?relay=ws://a.example&secret=abc`)).toBeNull();
    expect(parseConnectUri(`${base}?relay=wss://a.example&secret=abc&url=javascript:alert(1)`)?.url).toBeUndefined();
  });

  it('hostOf shows only the host', () => {
    expect(hostOf('https://Stadt.Example/pfad?x=1')).toBe('stadt.example');
    expect(hostOf('http://stadt.example')).toBeNull();
    expect(hostOf(undefined)).toBeNull();
  });
});

describe('runGrantSession', () => {
  it('signs the grant after an explicit yes and returns it to the app', async () => {
    const relay = fakeRelay();
    relay.events.push(appRequest('sign_event', [grantTemplate()]));
    const approve = jest.fn(async () => true);

    const result = await session(relay, approve);

    expect(result.status).toBe('granted');
    if (result.status !== 'granted') return;
    expect(result.grant.kind).toBe(KIND_APP_KEY_GRANT);
    expect(result.grant.pubkey).toBe(member.publicKey);
    expect(verifyEvent(result.grant)).toBe(true);
    // Dated by the phone, not by the app.
    expect(result.grant.created_at).toBe(NOW);
    const parsed = parseAppKeyGrant(result.grant);
    expect(parsed.valid && parsed.grant.kinds).toEqual([1, 7]);
    expect(approve).toHaveBeenCalledWith(
      expect.objectContaining({ appKey: app.publicKey, kinds: [1, 7], until: NOW + 90 * DAY, name: 'Stadtgespräch', url: 'https://stadt.example' }),
    );
    const sent = answers(relay);
    expect(sent[0].result).toBe('s3cret');
    expect(JSON.parse(sent[sent.length - 1].result as string).id).toBe(result.grant.id);
  });

  it('signs nothing the app can use when the member says no', async () => {
    const relay = fakeRelay();
    relay.events.push(appRequest('sign_event', [grantTemplate()]));
    const result = await session(relay, async () => false);
    expect(result).toEqual({ status: 'declined' });
    const sent = answers(relay);
    expect(sent[sent.length - 1]).toEqual({ id: 'r1', error: 'declined' });
    expect(sent.some((a) => a.result?.includes('"sig"'))).toBe(false);
  });

  it.each([
    ['a grant for a different key', () => grantTemplate({ appKey: other.publicKey }), 'other-key'],
    ['a grant over a year long', () => grantTemplate({ until: NOW + MAX_GRANT_SECONDS + 1 }), 'too-long'],
    ['a grant that is already over', () => grantTemplate({ from: NOW - 2 * DAY, until: NOW - DAY }), 'already-over'],
    ['a grant that starts later', () => grantTemplate({ from: NOW + DAY }), 'starts-later'],
    ['the right to change the profile', () => withKinds([0]), 'kind-not-grantable'],
    ['the right to delete', () => withKinds([5]), 'kind-not-grantable'],
    ['an ordinary post instead of a grant', () => JSON.stringify({ kind: 1, tags: [], content: 'Hallo' }), 'not-a-grant'],
    ['a grant in someone else\'s name', () => JSON.stringify({ ...JSON.parse(grantTemplate()), pubkey: other.publicKey }), 'wrong-member'],
    ['something that is not an event', () => 'kaputt', 'not-an-event'],
  ])('refuses %s without asking the member', async (_label, template, reason) => {
    const relay = fakeRelay();
    relay.events.push(appRequest('sign_event', [template()]));
    const approve = jest.fn(async () => true);
    const result = await session(relay, approve);
    expect(result).toEqual({ status: 'invalid', reason });
    expect(approve).not.toHaveBeenCalled();
    expect(answers(relay).some((a) => a.result?.includes('"sig"'))).toBe(false);
  });

  it('answers the handshake, refuses other methods, and gives up after the timeout', async () => {
    const relay = fakeRelay();
    relay.events.push(appRequest('get_public_key', [], 'a'), appRequest('ping', [], 'b'), appRequest('nip44_decrypt', [other.publicKey, 'x'], 'c'));
    const approve = jest.fn(async () => true);
    const result = await session(relay, approve, { timeoutMs: 30 });
    expect(result).toEqual({ status: 'timeout' });
    expect(approve).not.toHaveBeenCalled();
    const sent = answers(relay);
    expect(sent).toEqual(expect.arrayContaining([{ id: 'a', result: member.publicKey }, { id: 'b', result: 'pong' }, { id: 'c', error: 'not supported' }]));
  });

  it('ignores requests that are not from the app in the link', async () => {
    const relay = fakeRelay();
    // A stranger's request, which a sloppy relay hands out anyway.
    const stranger = appRequest('sign_event', [grantTemplate()], 'x', other);
    const loose: RelayPort = { publish: relay.publish, query: async () => [stranger] };
    const approve = jest.fn(async () => true);
    expect(await session(loose, approve, { timeoutMs: 30 })).toEqual({ status: 'timeout' });
    expect(approve).not.toHaveBeenCalled();
  });

  it('stops when cancelled and when the relay refuses the first message', async () => {
    expect(await session(fakeRelay(), async () => true, { signal: { cancelled: true } })).toEqual({ status: 'cancelled' });
    const refusing: RelayPort = { publish: async () => ({ ok: false, message: 'blocked' }), query: async () => [] };
    expect(await session(refusing, async () => true)).toEqual({ status: 'relay-error', message: 'blocked' });
  });

  it('does not hand out the grant when cancelled while the question is open', async () => {
    const relay = fakeRelay();
    relay.events.push(appRequest('sign_event', [grantTemplate()]));
    const signal = { cancelled: false };
    const result = await session(relay, async () => { signal.cancelled = true; return true; }, { signal });
    expect(result).toEqual({ status: 'cancelled' });
    expect(answers(relay).some((a) => a.result?.includes('"sig"'))).toBe(false);
  });
});

describe('grants', () => {
  const input = { appKey: app.publicKey, kinds: [1], from: NOW - DAY, until: NOW + 30 * DAY, name: 'Stadtgespräch' };

  it('lists the newest version per app, running ones first', async () => {
    const relay = fakeRelay();
    await relay.publish(buildAppKeyGrantEvent(member.secretKey, input, { createdAt: NOW - 100 }));
    await relay.publish(buildAppKeyGrantEvent(member.secretKey, { ...input, kinds: [1, 7] }, { createdAt: NOW - 50 }));
    await relay.publish(buildAppKeyGrantEvent(member.secretKey, { ...input, appKey: other.publicKey, until: NOW - 10, name: 'Alt' }, { createdAt: NOW - 80 }));
    // Someone else's grant must never show up in this member's list.
    await relay.publish(buildAppKeyGrantEvent(other.secretKey, { ...input, appKey: key(4).publicKey }, { createdAt: NOW - 10 }));

    const rows = await loadGrants(member.publicKey, relay, NOW);
    expect(rows.map((r) => [r.name, r.running, r.kinds])).toEqual([['Stadtgespräch', true, [1, 7]], ['Alt', false, [1]]]);
  });

  it('stopGrant keeps the grant listed as ended and the window otherwise unchanged', async () => {
    const relay = fakeRelay();
    await relay.publish(buildAppKeyGrantEvent(member.secretKey, input, { createdAt: NOW + 5 }));
    const [row] = await loadGrants(member.publicKey, relay, NOW);
    await stopGrant(member.secretKey, row, relay, NOW);

    const [after] = await loadGrants(member.publicKey, relay, NOW + 1);
    expect(after.running).toBe(false);
    expect(after.end).toBe(NOW);
    expect(after.until).toBe(input.until);
    // Newer than the version it replaces, although the clock said otherwise.
    expect(after.createdAt).toBe(NOW + 6);
  });

  it('removeGrant deletes by address and takes the app off the list', async () => {
    const relay = fakeRelay();
    await relay.publish(buildAppKeyGrantEvent(member.secretKey, input, { createdAt: NOW - 100 }));
    await removeGrant(member.secretKey, app.publicKey, relay, NOW);
    const removal = relay.events[relay.events.length - 1];
    expect(removal.kind).toBe(5);
    expect(removal.tags).toContainEqual(['a', appKeyGrantAddress(member.publicKey, app.publicKey)]);
    expect(await loadGrants(member.publicKey, relay, NOW)).toEqual([]);
  });

  it('a removal signed by someone else changes nothing', async () => {
    const relay = fakeRelay();
    await relay.publish(buildAppKeyGrantEvent(member.secretKey, input, { createdAt: NOW - 100 }));
    const forged = buildEvent(other.secretKey, 5, '', { createdAt: NOW, tags: [['a', appKeyGrantAddress(member.publicKey, app.publicKey)]] });
    const loose: RelayPort = { publish: relay.publish, query: async (f) => [...(await relay.query(f)), forged] };
    expect(await loadGrants(member.publicKey, loose, NOW)).toHaveLength(1);
  });

  it('names rights in plain words and says when a kind is unknown', () => {
    expect(kindLabels([1, 6, 16, 30023])).toEqual(['Beiträge schreiben', 'Beiträge teilen', 'Einträge der Art 30023 schreiben (unbekannte Art)']);
  });
});

describe('nostrconnect links', () => {
  // Required here so the app's router file loads only for this block.
  const { redirectSystemPath } = require('../../app/+native-intent') as typeof import('../../app/+native-intent');

  it('open the connected-apps screen with the whole link as one parameter', () => {
    const link = `nostrconnect://${app.publicKey}?relay=wss%3A%2F%2Fa.example&secret=abc&name=Demo`;
    const path = redirectSystemPath({ path: link, initial: true });
    expect(path.startsWith('/settings/apps?connect=')).toBe(true);
    const carried = decodeURIComponent(path.slice('/settings/apps?connect='.length));
    expect(parseConnectUri(carried)).toEqual({ appKey: app.publicKey, relays: ['wss://a.example'], secret: 'abc', name: 'Demo' });
  });

  it('leave other links alone', () => {
    expect(redirectSystemPath({ path: 'https://roebel.app/events/1', initial: true })).toBe('/event/1');
  });
});
