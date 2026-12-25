import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { randomUUID } from 'expo-crypto';
import { useActiveAccount } from 'thirdweb/react';
import { supabase } from '@/lib/supabase';
import type { SigningAccount } from '@/lib/signed-request';
import * as api from '@/lib/event-chat/api';
import { appendOlder, mergeNewest, toggleReaction, withPending } from '@/lib/event-chat/logic';
import { dropEventChat, markEventChatRead } from '@/lib/event-chat/inbox-store';
import type { EventChatMessage, EventChatState } from '@/lib/event-chat/types';

/** Fallback when the realtime ping does not arrive. */
const POLL_MS = 25_000;
const PING_DEBOUNCE_MS = 350;

type Draft = { body: string; picked: api.PickedPhoto[]; replyToId?: string; uploaded?: api.SentPhoto[] };

/** Quiet resend delays (ms) before a message counts as not sent. */
const SEND_RETRIES = [1500, 4000, 10000];

// Last known state per chat for this app start: reopening a chat shows it at once and refreshes
// behind it. Memory only, so no messages are written to the device.
const lastState = new Map<string, EventChatState>();

/**
 * One event chat. `status`: 'loading' → 'ready' (member) | 'join' (not a member, or not signed in to
 * the chat yet) | 'error'. Messages are newest first, unsent ones included.
 */
export function useEventChat(eventId: string) {
  const account = useActiveAccount() as SigningAccount | undefined;
  const cached = lastState.get(eventId) ?? null;
  const [state, setState] = useState<EventChatState | null>(cached);
  const [loaded, setStatus] = useState<'loading' | 'ready' | 'join' | 'error'>(cached ? (cached.member ? 'ready' : 'join') : 'loading');
  const status = account ? loaded : 'join';
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<EventChatMessage[]>([]);
  const drafts = useRef(new Map<string, Draft>());
  const loadingOlder = useRef(false);

  const apply = useCallback((next: EventChatState) => {
    setState(next);
    setStatus(next.member ? 'ready' : 'join');
    if (next.member) markEventChatRead(next.event.id);
  }, []);

  const load = useCallback(async () => {
    if (!account) return;
    try {
      apply(await api.openChat(account, eventId));
    } catch (err) {
      // A passkey person who never opened a chat: joining asks for the fingerprint once.
      if (err instanceof api.EventChatError && err.code === 'NOT_SIGNED_IN') setStatus('join');
      else if (lastState.has(eventId)) {
        // Offline with a known chat: keep showing it; the next ping or poll tries again.
      } else {
        setError(api.eventChatErrorText(err));
        setStatus('error');
      }
    }
  }, [account, eventId, apply]);

  useEffect(() => {
    void load();
  }, [load]);

  const refreshing = useRef<Promise<void> | null>(null);
  const refresh = useCallback(async () => {
    if (!account) return;
    // A refresh that started before our change may miss it: wait, then fetch again.
    await refreshing.current;
    const run = (async () => {
      try {
        const page = await api.fetchMessages(account, eventId);
        setState((s) => s && { ...s, messages: mergeNewest(s.messages, page.messages, page.has_more), has_more: s.has_more && page.has_more });
        setPending((p) => p.filter((m) => !page.messages.some((x) => x.id === m.id)));
        markEventChatRead(eventId);
      } catch (err) {
        if (err instanceof api.EventChatError && err.code === 'NOT_A_MEMBER') void load();
      }
    })();
    refreshing.current = run;
    await run;
    if (refreshing.current === run) refreshing.current = null;
  }, [account, eventId, load]);

  // Live while the screen is in front: content-free ping → refetch; polling as the safety net.
  const ready = status === 'ready';
  useFocusEffect(
    useCallback(() => {
      if (!ready) return;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const soon = () => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          if (AppState.currentState === 'active') void refresh();
        }, PING_DEBOUNCE_MS);
      };
      const channel = supabase.channel(`event-chat:${eventId}`).on('broadcast', { event: 'changed' }, soon).subscribe();
      const poll = setInterval(soon, POLL_MS);
      const appState = AppState.addEventListener('change', (s) => {
        if (s === 'active') soon();
      });
      return () => {
        if (timer) clearTimeout(timer);
        clearInterval(poll);
        appState.remove();
        void supabase.removeChannel(channel);
      };
    }, [ready, eventId, refresh]),
  );

  const join = useCallback(async () => {
    if (!account) return;
    apply(await api.joinChat(account, eventId));
  }, [account, eventId, apply]);

  const leave = useCallback(async () => {
    if (!account) return;
    await api.leaveChat(account, eventId);
    lastState.delete(eventId);
    dropEventChat(eventId);
  }, [account, eventId]);

  const loadOlder = useCallback(async () => {
    if (!account || !state?.has_more || loadingOlder.current || state.messages.length === 0) return;
    loadingOlder.current = true;
    try {
      const page = await api.fetchMessages(account, eventId, state.messages[state.messages.length - 1].created_at);
      setState((s) => s && { ...s, messages: appendOlder(s.messages, page.messages), has_more: page.has_more });
    } catch {
      // Scrolling again retries.
    } finally {
      loadingOlder.current = false;
    }
  }, [account, eventId, state]);

  const deliver = useCallback(async (id: string) => {
    const draft = drafts.current.get(id);
    if (!account || !draft) return;
    const mark = (delivery: 'sending' | 'failed') => setPending((p) => p.map((m) => (m.id === id ? { ...m, delivery } : m)));
    mark('sending');
    // The message is already on screen like a sent one; delivery happens out of sight. Short
    // hiccups (network, server) are retried quietly; only a lasting failure shows "Nicht gesendet".
    // The server ignores a repeated id, so a retry after a lost answer never doubles the message.
    for (let attempt = 0; ; attempt++) {
      try {
        // A retry keeps the photos that are already uploaded.
        draft.uploaded ??= await api.uploadPhotos(account, eventId, draft.picked);
        await api.sendMessage(account, eventId, { id, body: draft.body, photos: draft.uploaded, replyToId: draft.replyToId });
        drafts.current.delete(id);
        break;
      } catch (err) {
        const lasting = err instanceof api.EventChatError && !['NETWORK', 'INTERNAL'].includes(err.code) && !err.code.startsWith('HTTP_5');
        if (lasting || attempt >= SEND_RETRIES.length) {
          mark('failed');
          throw err;
        }
        await new Promise((r) => setTimeout(r, SEND_RETRIES[attempt]));
      }
    }
    await refresh();
  }, [account, eventId, refresh]);

  const send = useCallback((body: string, picked: api.PickedPhoto[], replyTo: EventChatMessage | null) => {
    const id = randomUUID();
    drafts.current.set(id, { body, picked, replyToId: replyTo?.id });
    setPending((p) => [{
      id, member_id: 'me', name: '', username: null, avatar_url: null, organiser: false, own: true, body,
      photos: picked.map((x) => ({ path: x.uri, url: x.uri, w: x.width, h: x.height })),
      reply_to: replyTo ? { id: replyTo.id, name: replyTo.name, text: replyTo.body || '📷 Foto' } : null,
      reactions: [], created_at: new Date().toISOString(), deleted: false, delivery: 'sending',
    }, ...p]);
    return deliver(id);
  }, [deliver]);

  const discard = useCallback((id: string) => {
    drafts.current.delete(id);
    setPending((p) => p.filter((m) => m.id !== id));
  }, []);

  const react = useCallback(async (messageId: string, emoji: string, on: boolean) => {
    if (!account) return;
    const set = (value: boolean) => setState((s) => s && {
      ...s, messages: s.messages.map((m) => (m.id === messageId ? toggleReaction(m, emoji, value) : m)),
    });
    set(on);
    try {
      await api.reactToMessage(account, eventId, messageId, emoji, on);
    } catch (err) {
      set(!on);
      throw err;
    }
  }, [account, eventId]);

  const remove = useCallback(async (messageId: string) => {
    if (!account) return;
    let before: EventChatMessage | undefined;
    setState((s) => s && {
      ...s, messages: s.messages.map((m) => {
        if (m.id !== messageId) return m;
        before = m;
        return { ...m, deleted: true, body: '', photos: [], reactions: [] };
      }),
    });
    try {
      await api.deleteMessage(account, eventId, messageId);
    } catch (err) {
      if (before) { const back = before; setState((s) => s && { ...s, messages: s.messages.map((m) => (m.id === messageId ? back : m)) }); }
      throw err;
    }
    void refresh();
  }, [account, eventId, refresh]);

  const report = useCallback(async (messageId: string) => {
    if (account) await api.reportMessage(account, eventId, messageId);
  }, [account, eventId]);

  const mute = useCallback(async (on: boolean) => {
    if (!account) return;
    setState((s) => s && { ...s, muted: on });
    try {
      await api.setMuted(account, eventId, on);
    } catch (err) {
      setState((s) => s && { ...s, muted: !on });
      throw err;
    }
  }, [account, eventId]);

  useEffect(() => {
    if (state) lastState.set(eventId, state);
  }, [eventId, state]);

  const messages = useMemo(() => withPending(pending, state?.messages ?? []), [pending, state?.messages]);

  const retryLoad = useCallback(() => {
    setStatus('loading');
    void load();
  }, [load]);

  return { status, error, state, messages, signedIn: !!account, reload: retryLoad, join, leave, loadOlder, send, retry: deliver, discard, react, remove, report, mute };
}
