import { type NostrEvent, buildEvent, getPublicKeyHex } from '@ortis-protocol/nostr';
import { PAGE_SIZE, deleteAppEntry, loadAppEntries, mergeEntries } from '../nostr/app-keys/entries';

const T = 1_798_543_621;
const keys = (n: number) => {
  const secretKey = new Uint8Array(32).fill(n);
  return { secretKey, publicKey: getPublicKeyHex(secretKey) };
};
const member = keys(1);
const app = keys(2);
const other = keys(3);

const wrote = (kind: number, content: string, at = T, tags: string[][] = [], by = app, forMember = member.publicKey) =>
  buildEvent(by.secretKey, kind, content, { createdAt: at, tags: [['onbehalf', forMember], ...tags] });

function relayWith(events: NostrEvent[]) {
  const store = [...events];
  return {
    publish: async (e: NostrEvent) => {
      store.push(e);
      return { ok: true, message: '' };
    },
    query: async (filters: Record<string, unknown>[]) => {
      const f = filters[0] as { ids?: string[]; kinds?: number[]; authors?: string[]; until?: number; limit: number; '#e'?: string[] };
      return store
        .filter((e) =>
          (!f.ids || f.ids.includes(e.id)) && (!f.kinds || f.kinds.includes(e.kind)) &&
          (!f.authors || f.authors.includes(e.pubkey)) && e.created_at <= (f.until ?? Infinity) &&
          (!f['#e'] || e.tags.some((t) => t[0] === 'e' && f['#e']!.includes(t[1]))))
        .sort((a, b) => b.created_at - a.created_at)
        .slice(0, f.limit);
    },
  };
}
const load = (relay: ReturnType<typeof relayWith>, until?: number) => loadAppEntries(member.publicKey, app.publicKey, relay, until);

it('lists only what this app wrote for this member, newest first', async () => {
  const relay = relayWith([
    wrote(1, 'alt', T),
    wrote(1, 'neu', T + 5),
    wrote(1, 'für jemand anderen', T + 6, [], app, other.publicKey),
    wrote(1, 'andere App', T + 7, [], other),
  ]);
  const { entries, older } = await load(relay);
  expect(entries.map((e) => [e.label, e.text])).toEqual([['Beitrag', 'neu'], ['Beitrag', 'alt']]);
  expect(older).toBeNull();
});

it('names answers and reactions with the post they belong to', async () => {
  const post = buildEvent(other.secretKey, 1, 'Wir sehen uns\nam Hafen', { createdAt: T - 50 });
  const root = buildEvent(other.secretKey, 1, 'Anfang', { createdAt: T - 60 });
  const relay = relayWith([
    post, root,
    wrote(7, '+', T, [['e', post.id]]),
    wrote(1, 'Bin dabei', T + 1, [['e', post.id, '', 'reply'], ['e', root.id, '', 'root']]),
    wrote(7, '🎉', T - 1, [['e', 'f'.repeat(64)]]),
  ]);
  const { entries } = await load(relay);
  expect(entries.map((e) => [e.label, e.text, e.target])).toEqual([
    ['Antwort', 'Bin dabei', 'Wir sehen uns am Hafen'],
    ['Gefällt mir', '', 'Wir sehen uns am Hafen'],
    ['Reaktion 🎉', '', null],
  ]);
});

it('never asks the relay for a malformed id', async () => {
  const relay = relayWith([wrote(7, '+', T, [['e', 'kaputt']])]);
  const query = jest.spyOn(relay, 'query');
  expect((await load(relay)).entries[0]).toMatchObject({ label: 'Gefällt mir', target: null });
  expect(query.mock.calls.some(([f]) => 'ids' in f[0])).toBe(false);
});

it('drops an entry at once after deleting it and keeps the rest', async () => {
  const gone = wrote(1, 'weg', T);
  const relay = relayWith([gone, wrote(1, 'bleibt', T + 1)]);
  await deleteAppEntry(member.secretKey, gone.id, relay);
  expect((await load(relay)).entries.map((e) => e.text)).toEqual(['bleibt']);
});

it('ignores a deletion that somebody else signed', async () => {
  const post = wrote(1, 'bleibt', T);
  const relay = relayWith([post]);
  await deleteAppEntry(other.secretKey, post.id, relay);
  expect((await load(relay)).entries).toHaveLength(1);
});

it('reads older pages without losing or repeating entries', async () => {
  // Two per second, so a page ends in the middle of a second.
  const all = Array.from({ length: PAGE_SIZE * 2 + 5 }, (_, i) => wrote(1, `n${i}`, T - Math.floor((i + 1) / 2)));
  const relay = relayWith(all);
  let page = await load(relay);
  let shown = page.entries;
  for (let i = 0; page.older !== null && i < 10; i++) {
    page = await load(relay, page.older);
    shown = mergeEntries(shown, page.entries);
  }
  expect(page.older).toBeNull();
  expect(new Set(shown.map((e) => e.id)).size).toBe(all.length);
  expect(shown).toHaveLength(all.length);
});
