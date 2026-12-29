import { type NostrEvent, buildDeletionEvent } from '@ortis-protocol/nostr';
import type { NostrIdentity } from './identity';
import { loadGrants } from './app-keys/grants';
import type { RelayPort } from './app-keys/session';

/**
 * "Löschen" also removes a post's public copy from the node.
 *
 * The feed row goes first and at once; the node may be unreachable or this
 * device may not hold the member's key yet, so the request waits in a small
 * list on the device and is retried by the regular publication sweep.
 * Everything here works on ports, so it is tested without a socket.
 */

export type PublicCopy =
  /** Published by Ortis with the member's own key; the ledger knows the event. */
  | { type: 'event'; eventId: string; pubkey: string }
  /** Written by a connected app (OSP-16). The event id is not public, so the member's device finds it. */
  | { type: 'app-post'; createdAtSec: number; content: string };

export interface DeletionTask {
  postId: string;
  wallet: string;
  copy: PublicCopy;
  /** Answers that led nowhere. An unreachable node does not count. */
  attempts: number;
}

export interface TaskStore {
  load: () => Promise<DeletionTask[]>;
  save: (tasks: DeletionTask[]) => Promise<void>;
}

const MAX_ATTEMPTS = 5;
const MAX_TASKS = 100;
/** The node accepts app events up to ten minutes off, and the feed never dates a post in the future. */
const CLOCK_SLACK = 600;

const start = (text: string) => text.replace(/…$/, '').trim().slice(0, 80);

/** Find the event a connected app signed for this member. Null when it is not there (any more). */
export async function findAppPost(
  member: string,
  copy: { createdAtSec: number; content: string },
  relay: RelayPort,
  now: number,
): Promise<string | null> {
  const apps = (await loadGrants(member, relay, now)).map((g) => g.appKey);
  if (apps.length === 0) return null;
  const events = await relay.query([
    { kinds: [1], authors: apps, since: copy.createdAtSec, until: copy.createdAtSec + CLOCK_SLACK, limit: 200 },
  ]);
  const own = events.filter((e: NostrEvent) => e.tags.some((t) => t[0] === 'onbehalf' && t[1] === member));
  // Deleting the wrong post cannot be undone: the exact second identifies it, and otherwise
  // (the feed dated it earlier, see CLOCK_SLACK) only the same beginning does.
  const sameStart = (e: NostrEvent) => start(copy.content) !== '' && start(e.content) === start(copy.content);
  const exact = own.filter((e) => e.created_at === copy.createdAtSec);
  const best = exact.length === 1 ? exact : (exact.length > 1 ? exact : own).filter(sameStart);
  return best.length === 1 ? best[0].id : null;
}

type Outcome = 'done' | 'retry' | 'no-answer';

async function run(task: DeletionTask, identity: NostrIdentity, relay: RelayPort, now: number): Promise<Outcome> {
  try {
    let eventId: string | null;
    if (task.copy.type === 'event') {
      // Signed by someone else, e.g. the node for an organisation: not ours to delete.
      if (task.copy.pubkey !== identity.publicKey) return 'done';
      eventId = task.copy.eventId;
    } else {
      eventId = await findAppPost(identity.publicKey, task.copy, relay, now);
    }
    if (!eventId) return 'retry';
    const result = await relay.publish(
      buildDeletionEvent(identity.secretKey, [eventId], { reason: 'Beitrag gelöscht' }),
    );
    return result.ok ? 'done' : 'retry';
  } catch {
    return 'no-answer';
  }
}

export interface DeletionDeps {
  store: TaskStore;
  relay: RelayPort;
  identity: () => Promise<NostrIdentity | null>;
  now?: () => number;
}

// One at a time: two runs over the same list would overwrite each other's result.
let queue: Promise<unknown> = Promise.resolve();
function exclusive<T>(job: () => Promise<T>): Promise<T> {
  const next = queue.then(job, job);
  queue = next.catch(() => undefined);
  return next;
}

export function addDeletion(store: TaskStore, task: Omit<DeletionTask, 'attempts'>): Promise<void> {
  return exclusive(async () => {
    const tasks = (await store.load()).filter((t) => t.postId !== task.postId);
    await store.save([...tasks, { ...task, attempts: 0 }].slice(-MAX_TASKS));
  });
}

/** Work through this wallet's waiting deletions. Never throws. */
export function flushDeletions(wallet: string, deps: DeletionDeps): Promise<void> {
  return exclusive(async () => {
    const tasks = await deps.store.load();
    const mine = (t: DeletionTask) => t.wallet === wallet.toLowerCase();
    if (!tasks.some(mine)) return;
    const identity = await deps.identity();
    if (!identity) return;
    const now = deps.now?.() ?? Math.floor(Date.now() / 1000);
    const left: DeletionTask[] = [];
    let reachable = true;
    for (const task of tasks) {
      if (!mine(task) || !reachable) {
        left.push(task);
        continue;
      }
      const outcome = await run(task, identity, deps.relay, now);
      if (outcome === 'no-answer') {
        reachable = false;
        left.push(task);
      } else if (outcome === 'retry' && task.attempts + 1 < MAX_ATTEMPTS) {
        left.push({ ...task, attempts: task.attempts + 1 });
      }
    }
    await deps.store.save(left);
  }).catch(() => undefined);
}
