/**
 * "The assistant has something new": true while any agent thread has an answer the person has not
 * seen (finished after they left the page, a routine, an event request). Drives the dot on the
 * Suche section.
 *
 * Lives outside ChatProvider, because the bar is drawn on every section. It only uses a chat
 * session that is already stored, so it never asks the wallet for a signature.
 */
import { useEffect, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useActiveAccount } from 'thirdweb/react';
import { loadThreadsIfSession } from './recent';

/** Safety net for answers that arrive without a push (push permission off). */
const POLL_MS = 5 * 60_000;
/** Coalesces "answer done" + "marked read" into one request. */
const DEBOUNCE_MS = 900;

let unread = false;
let currentWallet: string | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function set(next: boolean): void {
  if (unread === next) return;
  unread = next;
  listeners.forEach((l) => l());
}

async function load(): Promise<void> {
  const wallet = currentWallet;
  if (!wallet) return;
  const mine = ++seq;
  const threads = await loadThreadsIfSession(wallet);
  // A newer request or another account wins; a failed request keeps the last known state.
  if (mine !== seq || wallet !== currentWallet || !threads) return;
  set(threads.some((t) => t.unread));
}

/** Re-checks soon. Called when an answer finishes and when a thread is marked read. */
export function refreshAssistantUnread(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    void load();
  }, DEBOUNCE_MS);
}

/** Points the check at the signed-in wallet; another wallet starts without a dot. */
export function setAssistantUnreadWallet(wallet: string | null): void {
  if (wallet === currentWallet) return;
  currentWallet = wallet;
  seq++;
  set(false);
  if (wallet) refreshAssistantUnread();
}

export function getAssistantUnread(): boolean {
  return unread;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useAssistantUnread(): boolean {
  return useSyncExternalStore(subscribe, getAssistantUnread, getAssistantUnread);
}

/** Mounted once, by the tab group. */
export function useAssistantUnreadWatcher(): void {
  const wallet = useActiveAccount()?.address.toLowerCase() ?? null;

  useEffect(() => {
    setAssistantUnreadWallet(wallet);
  }, [wallet]);

  useEffect(() => {
    if (!wallet) return;
    const appState = AppState.addEventListener('change', (s) => {
      if (s === 'active') refreshAssistantUnread();
    });
    const poll = setInterval(() => {
      if (AppState.currentState === 'active') refreshAssistantUnread();
    }, POLL_MS);
    const push =
      Platform.OS === 'web'
        ? null
        : Notifications.addNotificationReceivedListener((n) => {
            if (n.request.content.data?.type === 'chat_thread') refreshAssistantUnread();
          });
    return () => {
      appState.remove();
      clearInterval(poll);
      push?.remove();
    };
  }, [wallet]);
}
