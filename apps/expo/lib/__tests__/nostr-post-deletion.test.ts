import { type NostrEvent, buildAppKeyGrantEvent, buildEvent, getPublicKeyHex } from '@ortis-protocol/nostr';
import { type DeletionTask, addDeletion, flushDeletions } from '../nostr/post-deletion';

const T = 1_798_543_621;
const keys = (n: number) => {
  const secretKey = new Uint8Array(32).fill(n);
  return { secretKey, publicKey: getPublicKeyHex(secretKey) };
};
const member = keys(1);
const app = keys(2);
const other = keys(3);
const WALLET = '0xabc';

const grant = buildAppKeyGrantEvent(member.secretKey, { appKey: app.publicKey, kinds: [1], from: T - 100, until: T + 9999, name: 'Lite' }, { createdAt: T - 90 });
const appPost = (content: string, at = T, forMember = member.publicKey) =>
  buildEvent(app.secretKey, 1, content, { createdAt: at, tags: [['onbehalf', forMember]] });

function world(events: NostrEvent[], opts: { down?: boolean; ok?: boolean } = {}) {
  let tasks: DeletionTask[] = [];
  const sent: NostrEvent[] = [];
  const state = { down: opts.down ?? false };
  return {
    sent,
    state,
    tasks: () => tasks,
    store: { load: async () => tasks, save: async (t: DeletionTask[]) => { tasks = t; } },
    relay: {
      publish: async (e: NostrEvent) => {
        if (state.down) throw new Error('down');
        sent.push(e);
        return { ok: opts.ok ?? true, message: '' };
      },
      query: async (filters: Record<string, unknown>[]) => {
        if (state.down) throw new Error('down');
        const f = filters[0] as { kinds: number[]; authors: string[]; since?: number; until?: number };
        return events.filter((e) => f.kinds.includes(e.kind) && f.authors.includes(e.pubkey) &&
          e.created_at >= (f.since ?? 0) && e.created_at <= (f.until ?? Infinity));
      },
    },
  };
}
const flush = (w: ReturnType<typeof world>, identity: typeof member | null = member) =>
  flushDeletions('0xABC', { store: w.store, relay: w.relay, identity: async () => identity as never, now: () => T + 50 });
const appTask = (content: string) => ({ postId: 'p1', wallet: WALLET, copy: { type: 'app-post' as const, createdAtSec: T, content } });
const targets = (e: NostrEvent) => e.tags.filter((t) => t[0] === 'e').map((t) => t[1]);

it('deletes the post a connected app signed, with the member key', async () => {
  const post = appPost('test post');
  const w = world([grant, post, appPost('anderer Beitrag', T + 5), appPost('test post', T, other.publicKey)]);
  await addDeletion(w.store, appTask('test post'));
  await flush(w);
  expect(w.sent).toHaveLength(1);
  expect(w.sent[0]).toMatchObject({ kind: 5, pubkey: member.publicKey });
  expect(targets(w.sent[0])).toEqual([post.id]);
  expect(w.tasks()).toEqual([]);
});

it('finds a post whose text was cut in the feed or whose date was moved', async () => {
  const long = appPost('x'.repeat(700), T + 30);
  const w = world([grant, long]);
  await addDeletion(w.store, appTask(`${'x'.repeat(499)}…`));
  await flush(w);
  expect(targets(w.sent[0])).toEqual([long.id]);
});

it('leaves a different post alone when the wanted one is already gone', async () => {
  const w = world([grant, appPost('ok, bis morgen', T + 40)]);
  await addDeletion(w.store, appTask('ok'));
  await flush(w);
  expect(w.sent).toEqual([]);
});

it('never guesses between two equal posts, and gives up after five tries', async () => {
  const w = world([grant, appPost('gleich', T + 1), appPost('gleich', T + 2)]);
  await addDeletion(w.store, appTask('gleich'));
  for (let i = 0; i < 5; i++) await flush(w);
  expect(w.sent).toEqual([]);
  expect(w.tasks()).toEqual([]);
});

it('deletes an own post, but not one another key signed', async () => {
  const w = world([]);
  await addDeletion(w.store, { postId: 'a', wallet: WALLET, copy: { type: 'event', eventId: 'e'.repeat(64), pubkey: member.publicKey } });
  await addDeletion(w.store, { postId: 'b', wallet: WALLET, copy: { type: 'event', eventId: 'f'.repeat(64), pubkey: other.publicKey } });
  await flush(w);
  expect(w.sent.map(targets)).toEqual([['e'.repeat(64)]]);
  expect(w.tasks()).toEqual([]);
});

it('keeps the request while the node is down, without the key, and for another account', async () => {
  const w = world([], { down: true });
  await addDeletion(w.store, { postId: 'a', wallet: WALLET, copy: { type: 'event', eventId: 'e'.repeat(64), pubkey: member.publicKey } });
  for (let i = 0; i < 9; i++) await flush(w);
  expect(w.tasks()).toHaveLength(1);
  w.state.down = false;
  await flush(w, null);
  await flushDeletions('0xother', { store: w.store, relay: w.relay, identity: async () => other as never });
  expect(w.tasks()).toHaveLength(1);
  await flush(w);
  expect(w.sent).toHaveLength(1);
  expect(w.tasks()).toEqual([]);
});
