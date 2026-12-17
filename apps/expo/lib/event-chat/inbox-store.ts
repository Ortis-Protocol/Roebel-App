// Event chats for the inbox and the unread dot: one shared list, refreshed when a screen asks.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useActiveAccount } from 'thirdweb/react';
import type { SigningAccount } from '@/lib/signed-request';
import { fetchInbox } from './api';
import type { EventChatInboxRow } from './types';

const EMPTY: EventChatInboxRow[] = [];
let wallet: string | null = null;
let rows: EventChatInboxRow[] = EMPTY;
const listeners = new Set<() => void>();

function set(next: EventChatInboxRow[]) {
  rows = next;
  listeners.forEach((l) => l());
}
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => rows;

async function refreshFor(account: SigningAccount) {
  const owner = account.address.toLowerCase();
  try {
    const next = await fetchInbox(account);
    if (wallet === owner) set(next);
  } catch {
    // Offline, not signed in to the chat yet, or switched off: keep what is there.
  }
}

/** Reading a chat clears its unread mark at once, without waiting for the next refresh. */
export function markEventChatRead(eventId: string) {
  if (rows.some((r) => r.event_id === eventId && r.unread > 0)) {
    set(rows.map((r) => (r.event_id === eventId ? { ...r, unread: 0 } : r)));
  }
}

export function dropEventChat(eventId: string) {
  set(rows.filter((r) => r.event_id !== eventId));
}

export function useEventChatInbox() {
  const account = useActiveAccount();
  const chats = useSyncExternalStore(subscribe, snapshot, snapshot);
  const address = account?.address.toLowerCase() ?? null;

  const refresh = useCallback(async () => {
    if (account) await refreshFor(account as SigningAccount);
  }, [account]);

  useEffect(() => {
    if (wallet === address) return;
    // Another person on this phone never sees the previous list.
    wallet = address;
    set(EMPTY);
    void refresh();
  }, [address, refresh]);

  return { chats, refresh, hasUnread: chats.some((c) => c.unread > 0 && !c.muted) };
}
