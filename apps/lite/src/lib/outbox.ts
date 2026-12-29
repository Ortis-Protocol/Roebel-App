import type { RecordPost } from "@ortis-protocol/record-client";

/**
 * What this browser published in the last minutes, and what it deleted. The index
 * reads the relay every two minutes; until then the writer sees their own change
 * from here. Kept for this tab only, and only briefly, so it can never disagree
 * with the record for long.
 */
const STORE = "ortis-lite:outbox";
const KEEP_MS = 15 * 60_000;

type Outbox = { posts: RecordPost[]; deleted: { id: string; at: number }[] };

function read(): Outbox {
  try {
    const raw = JSON.parse(sessionStorage.getItem(STORE) ?? "{}") as Partial<Outbox>;
    const since = Date.now() - KEEP_MS;
    return {
      posts: (raw.posts ?? []).filter((p) => Date.parse(p.created_at) > since),
      deleted: (raw.deleted ?? []).filter((d) => d.at > since),
    };
  } catch {
    return { posts: [], deleted: [] };
  }
}

let state = read();
const listeners = new Set<() => void>();
function update(next: Outbox) {
  state = next;
  try {
    sessionStorage.setItem(STORE, JSON.stringify(next));
  } catch {
    // Private mode: the change still shows until reload.
  }
  listeners.forEach((fn) => fn());
}

export const outbox = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: () => state,
  addPost: (post: RecordPost) => update({ ...state, posts: [post, ...state.posts] }),
  markDeleted: (id: string) =>
    update({ posts: state.posts.filter((p) => p.event_id !== id), deleted: [...state.deleted, { id, at: Date.now() }] }),
  clear: () => update({ posts: [], deleted: [] }),
};
