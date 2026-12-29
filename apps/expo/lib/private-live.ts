// Live updates for direct messages and notifications. The database only signals that something
// changed, on a channel whose random name the server gives to its owner; the content is then
// fetched through lib/private-api.ts. Without a working channel the app checks every 30 seconds.
import { AppState } from 'react-native';
import { supabase } from '@/lib/supabase';
import { callPrivate, onPrivateIdentity, privateWallet } from '@/lib/private-api';

export type PrivateChange =
  | { type: 'message'; conversationId: string | null }
  | { type: 'notification' }
  /** Something may have been missed (app came back, no live channel): check everything. */
  | { type: 'check' };

const CHECK_EVERY_MS = 30_000;

const listeners = new Set<(change: PrivateChange) => void>();
let channel: ReturnType<typeof supabase.channel> | null = null;
let live = false;
let generation = 0;
let opening = false;
let stopAll: (() => void) | null = null;

const emit = (change: PrivateChange) => [...listeners].forEach((fn) => fn(change));

function close(): void {
  generation++;
  live = false;
  opening = false;
  if (channel) void supabase.removeChannel(channel);
  channel = null;
}

async function open(): Promise<void> {
  if (channel || opening || !privateWallet()) return;
  opening = true;
  const mine = generation;
  try {
    const { topic } = await callPrivate<{ topic: string | null }>('channel');
    if (mine !== generation || !topic) return;
    channel = supabase
      .channel(topic)
      .on('broadcast', { event: 'message' }, (msg: any) =>
        emit({ type: 'message', conversationId: msg?.payload?.conversation_id ?? null }))
      .on('broadcast', { event: 'notification' }, () => emit({ type: 'notification' }))
      .subscribe((status) => {
        if (mine !== generation) return;
        const was = live;
        live = status === 'SUBSCRIBED';
        // Whatever arrived before the channel was up.
        if (live && !was) emit({ type: 'check' });
      });
  } catch {
    // No session yet or offline: the next check tries again.
  } finally {
    if (mine === generation) opening = false;
  }
}

function start(): () => void {
  void open();
  const timer = setInterval(() => {
    if (live || AppState.currentState !== 'active' || !privateWallet()) return;
    void open();
    emit({ type: 'check' });
  }, CHECK_EVERY_MS);
  const app = AppState.addEventListener('change', (state) => {
    if (state !== 'active' || !privateWallet()) return;
    void open();
    emit({ type: 'check' });
  });
  const stopIdentity = onPrivateIdentity(() => {
    close();
    void open();
  });
  return () => {
    clearInterval(timer);
    app.remove();
    stopIdentity();
    close();
  };
}

export function subscribePrivateChanges(fn: (change: PrivateChange) => void): () => void {
  listeners.add(fn);
  if (!stopAll) stopAll = start();
  return () => {
    listeners.delete(fn);
    if (listeners.size > 0) return;
    stopAll?.();
    stopAll = null;
  };
}
