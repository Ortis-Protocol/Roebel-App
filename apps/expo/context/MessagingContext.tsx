import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { subscribePrivateChanges } from '@/lib/private-live';
import { useAccount } from '@/context/AccountContext';
import { useXmtp } from '@/context/XmtpContext';
import {
  fetchConversations as fetchConvos,
  getUnreadCount as fetchUnread,
  markConversationRead as markRead,
  fetchPersonalAccountIdByWallet,
  findOrCreateConversation,
  type ConversationWithLastMessage,
} from '@/lib/supabase-messages';
import { loadCachedInbox, saveCachedInbox } from '@/lib/inbox-cache';
import {
  countXmtpUnread,
  listXmtpInbox,
  mapXmtpMessage,
  type XmtpInboxEntry,
} from '@/lib/xmtp/transport';
import { maybeNotifyInboundXmtp } from '@/lib/xmtp/inboundNotify';
import type { XmtpClientHandle } from '@/lib/xmtp/client';

interface MessagingContextValue {
  conversations: ConversationWithLastMessage[];
  unreadCount: number;
  isLoading: boolean;
  refreshConversations: () => Promise<void>;
  markConversationRead: (conversationId: string) => void;
}

const MessagingContext = createContext<MessagingContextValue>({
  conversations: [],
  unreadCount: 0,
  isLoading: false,
  refreshConversations: async () => {},
  markConversationRead: () => {},
});

export function useMessaging() {
  return useContext(MessagingContext);
}

/**
 * Dual-rail inbox: every registry row is listed with its Supabase preview;
 * when this device has an XMTP client, the XMTP DM for the same peer
 * overlays a newer preview and adds its unread count. Inbound XMTP DMs
 * without a registry row get one created (Röbel peers only — unknown
 * external wallets are ignored).
 */
async function mergeXmtpInbox(
  handle: XmtpClientHandle,
  myAccountId: string,
  rows: ConversationWithLastMessage[],
  adoptedWallets: Set<string>,
  allowAdoption: boolean
): Promise<{ rows: ConversationWithLastMessage[]; xmtpUnread: number; adopted: boolean }> {
  let entries: XmtpInboxEntry[] = [];
  try {
    entries = await listXmtpInbox(handle);
  } catch (err) {
    console.warn('[xmtp] inbox list failed', err);
    return { rows, xmtpUnread: 0, adopted: false };
  }

  let xmtpUnread = 0;
  let adopted = false;
  const merged = rows.map((r) => ({ ...r }));

  for (const entry of entries) {
    // Some legacy pairs have MORE THAN ONE registry row. Attach the XMTP
    // thread to the OLDEST row — the one findOrCreateConversation returns —
    // so navigation and the inbox agree.
    const candidates = merged.filter((r) => r.peerOwnerWallet === entry.peerWallet);
    const row =
      candidates.length > 1
        ? candidates.reduce((a, b) =>
            Date.parse(a.created_at) <= Date.parse(b.created_at) ? a : b
          )
        : candidates[0];

    if (!row) {
      // Inbound XMTP DM with no registry row (peer started the chat, possibly
      // from another XMTP app). Adopt it once per wallet per session — but
      // only for wallets that belong to a Röbel personal account.
      if (allowAdoption && !adoptedWallets.has(entry.peerWallet)) {
        adoptedWallets.add(entry.peerWallet);
        try {
          const peerAccountId = await fetchPersonalAccountIdByWallet(entry.peerWallet);
          if (peerAccountId && peerAccountId !== myAccountId) {
            await findOrCreateConversation(myAccountId, peerAccountId);
            adopted = true;
          }
        } catch (err) {
          console.warn('[xmtp] adoption failed', err);
        }
      }
      continue;
    }

    // Preview: whichever rail carried the newest message.
    if (entry.lastMessage) {
      const mapped = mapXmtpMessage(
        entry.lastMessage,
        { conversationId: row.id, myAccountId, peerAccountId: row.peerAccountId },
        handle
      );
      if (
        mapped &&
        (!row.lastMessage || Date.parse(mapped.created_at) > Date.parse(row.lastMessage.created_at))
      ) {
        if (mapped.payment) mapped.content = '💰 Röbel Münzen';
        row.lastMessage = mapped;
      }
    }

    // Unread: Supabase side is already in row.hasUnread; add the XMTP side.
    // Skip the local-db count when the newest XMTP message can't be unread.
    const last = entry.lastMessage;
    const lastFromPeer = last && last.senderInboxId !== handle.inboxId;
    const lastIsNew =
      !!last &&
      (!row.lastReadAt || last.sentNs / 1e6 > Date.parse(row.lastReadAt));
    if (lastFromPeer && lastIsNew) {
      const unread = await countXmtpUnread(handle, entry.dm, row.lastReadAt);
      if (unread > 0) {
        xmtpUnread += unread;
        row.hasUnread = true;
      }
    }
  }

  return { rows: merged, xmtpUnread, adopted };
}

/**
 * Duplicate registry rows for the same peer: keep every row that carries a
 * message (Supabase messages are per row, hiding one would hide them) and
 * drop empty duplicates; a peer with only empty rows keeps the oldest.
 */
function collapseDuplicateRows(rows: ConversationWithLastMessage[]): ConversationWithLastMessage[] {
  const byPeer = new Map<string, ConversationWithLastMessage[]>();
  for (const r of rows) {
    const list = byPeer.get(r.peerAccountId) ?? [];
    list.push(r);
    byPeer.set(r.peerAccountId, list);
  }
  const visible: ConversationWithLastMessage[] = [];
  for (const list of byPeer.values()) {
    const withMessages = list.filter((r) => r.lastMessage);
    if (withMessages.length > 0) {
      visible.push(...withMessages);
    } else {
      visible.push(
        list.reduce((a, b) => (Date.parse(a.created_at) <= Date.parse(b.created_at) ? a : b))
      );
    }
  }
  visible.sort((a, b) => {
    const ta = a.lastMessage?.created_at ?? a.created_at;
    const tb = b.lastMessage?.created_at ?? b.created_at;
    return Date.parse(tb) - Date.parse(ta);
  });
  return visible;
}

export function MessagingProvider({ children }: { children: React.ReactNode }) {
  const { activeAccount } = useAccount();
  const activeAccountId = activeAccount?.id ?? null;
  const activeAccountType = (activeAccount as any)?.account_type as string | undefined;

  const { handle: xmtp, ready: xmtpReady, subscribeMessages } = useXmtp();

  const [conversations, setConversations] = useState<ConversationWithLastMessage[]>([]);
  const [baseUnread, setBaseUnread] = useState(0);
  const [xmtpUnread, setXmtpUnread] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const accountIdRef = useRef<string | null>(null);
  const accountTypeRef = useRef<string | undefined>(undefined);
  const xmtpRef = useRef<XmtpClientHandle | null>(null);
  const adoptedWalletsRef = useRef<Set<string>>(new Set());
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const supabaseReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  accountTypeRef.current = activeAccountType;
  xmtpRef.current = xmtp;

  const loadConversations = useCallback(async (accountId: string, interactive = false) => {
    setIsLoading(true);
    try {
      // Not reachable right now: go on with the last known list instead of an empty one.
      let convos = await fetchConvos(accountId, { interactive }).catch(async (err) => {
        console.warn('Inbox not loaded:', err);
        return (await loadCachedInbox(accountId)) ?? [];
      });

      const handle = xmtpRef.current;
      if (handle && accountTypeRef.current === 'personal') {
        let result = await mergeXmtpInbox(
          handle,
          accountId,
          convos,
          adoptedWalletsRef.current,
          true
        );
        if (result.adopted) {
          // A registry row was created for an inbound XMTP DM — refetch once
          // so the new conversation appears with full peer hydration.
          const refreshed = await fetchConvos(accountId);
          result = await mergeXmtpInbox(
            handle,
            accountId,
            refreshed,
            adoptedWalletsRef.current,
            false
          );
        }
        convos = result.rows;
        if (accountIdRef.current === accountId) setXmtpUnread(result.xmtpUnread);
      } else if (accountIdRef.current === accountId) {
        // No XMTP client on this device (not activated, chain-locked, old
        // build): the Supabase rail alone is the inbox.
        setXmtpUnread(0);
      }
      convos = collapseDuplicateRows(convos);

      // Guard against stale loads after an account switch.
      if (accountIdRef.current === accountId) {
        setConversations(convos);
        void saveCachedInbox(accountId, convos);
      }
    } catch (err) {
      console.error('Failed to load conversations:', err);
    } finally {
      if (accountIdRef.current === accountId) {
        setIsLoading(false);
      }
    }
  }, []);

  const loadUnreadCount = useCallback(async (accountId: string) => {
    // Supabase-rail unread; the XMTP side is added in loadConversations.
    try {
      const count = await fetchUnread(accountId);
      if (accountIdRef.current === accountId) {
        setBaseUnread(count);
      }
    } catch (err) {
      console.error('Failed to load unread count:', err);
    }
  }, []);

  const refreshConversations = useCallback(async () => {
    const id = accountIdRef.current;
    if (!id) return;
    await loadConversations(id, true);
    await loadUnreadCount(id);
  }, [loadConversations, loadUnreadCount]);

  const handleMarkRead = useCallback((conversationId: string) => {
    const id = accountIdRef.current;
    if (!id) return;
    markRead(conversationId, id);
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId ? { ...c, hasUnread: false, lastReadAt: new Date().toISOString() } : c
      )
    );
    setBaseUnread((prev) => Math.max(0, prev - 1));
  }, []);

  // Load whenever the active account changes (incl. switching between
  // personal and an owned org). Strict scoping: switching the account
  // swaps the inbox entirely.
  useEffect(() => {
    if (!activeAccountId) {
      accountIdRef.current = null;
      setConversations([]);
      setBaseUnread(0);
      setXmtpUnread(0);
      return;
    }
    accountIdRef.current = activeAccountId;
    // Cold-start hydration: show the last-known inbox instantly while the
    // real load (network + XMTP merge) runs. Never overwrites fresher data.
    void loadCachedInbox(activeAccountId).then((cached) => {
      if (!cached || accountIdRef.current !== activeAccountId) return;
      setConversations((prev) => (prev.length > 0 ? prev : cached));
    });
    loadConversations(activeAccountId);
    loadUnreadCount(activeAccountId);
  }, [activeAccountId, loadConversations, loadUnreadCount]);

  // When the XMTP client becomes ready after the first load, merge it in.
  useEffect(() => {
    if (!xmtpReady || !xmtp) return;
    const id = accountIdRef.current;
    if (id) loadConversations(id);
  }, [xmtpReady, xmtp, loadConversations]);

  // Live updates (Supabase rail): a new message reloads the active account's inbox. A burst
  // triggers ONE reload, at most 400 ms after its first message.
  useEffect(() => {
    if (!activeAccountId) return;
    const unsubscribe = subscribePrivateChanges((change) => {
      if (change.type === 'notification' || supabaseReloadTimerRef.current) return;
      supabaseReloadTimerRef.current = setTimeout(() => {
        supabaseReloadTimerRef.current = null;
        const id = accountIdRef.current;
        if (id) {
          loadConversations(id);
          loadUnreadCount(id);
        }
      }, 400);
    });
    return () => {
      unsubscribe();
      if (supabaseReloadTimerRef.current) {
        clearTimeout(supabaseReloadTimerRef.current);
        supabaseReloadTimerRef.current = null;
      }
    };
  }, [activeAccountId, loadConversations, loadUnreadCount]);

  // Realtime (XMTP rail): stream events debounce into an inbox refresh, and
  // inbound messages from external wallets (which have no sender-triggered
  // remote push) fire a local notification.
  useEffect(() => {
    if (!xmtp) return;
    const unsubscribe = subscribeMessages((message) => {
      void maybeNotifyInboundXmtp(xmtp, message);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        const current = accountIdRef.current;
        if (current) loadConversations(current);
      }, 500);
    });
    return () => {
      unsubscribe();
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    };
  }, [xmtp, subscribeMessages, loadConversations]);

  const value = useMemo<MessagingContextValue>(
    () => ({
      conversations,
      unreadCount: baseUnread + xmtpUnread,
      isLoading,
      refreshConversations,
      markConversationRead: handleMarkRead,
    }),
    [conversations, baseUnread, xmtpUnread, isLoading, refreshConversations, handleMarkRead]
  );

  return (
    <MessagingContext.Provider value={value}>
      {children}
    </MessagingContext.Provider>
  );
}
