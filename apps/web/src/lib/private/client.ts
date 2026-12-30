// Browser side of /api/me: signs once (silent with the in-app wallet), then the session token carries
// every request. It is kept for the browser tab only.
import { hashPayload } from "@/lib/org-membership/message";
import { supabase } from "@/lib/supabase";

export interface SigningAccount {
  address: string;
  signMessage: (args: { message: string }) => Promise<string>;
}

export interface PrivateChange {
  type: "message" | "notification" | "check";
  conversationId?: string | null;
}

const CHECK_EVERY_MS = 30_000;
let account: SigningAccount | null = null;
const signingIn = new Map<string, Promise<string>>();

/** Called by MessagingProvider with the connected account. */
export function bindPrivateAccount(next: SigningAccount | null): void {
  const changed = next?.address.toLowerCase() !== account?.address.toLowerCase();
  account = next;
  if (changed) closeChannel();
}

const storageKey = (wallet: string) => `private_session_v1_${wallet}`;

function storedToken(wallet: string): string | null {
  try {
    const s = JSON.parse(sessionStorage.getItem(storageKey(wallet)) ?? "null") as { token?: string; until?: number } | null;
    return s?.token && (s.until ?? 0) > Date.now() + 60_000 ? s.token : null;
  } catch {
    return null;
  }
}

/** Same text as buildChatMessage("session", …) in lib/chat/session.ts, which is server code. */
export function sessionMessage(wallet: string, timestampSec: number): string {
  return `roebel-chat-v1:session:${wallet.toLowerCase()}:${timestampSec}:${hashPayload({})}`;
}

function signIn(who: SigningAccount): Promise<string> {
  const wallet = who.address.toLowerCase();
  const running = signingIn.get(wallet);
  if (running) return running;
  const run = (async () => {
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = await who.signMessage({ message: sessionMessage(wallet, timestamp) });
    const res = await fetch("/api/chat/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ wallet, timestamp, signature }),
    });
    const json = (await res.json().catch(() => null)) as { token?: string; expiresAt?: string; error?: { message?: string } } | null;
    if (!res.ok || !json?.token) throw new Error(json?.error?.message ?? "Anmeldung fehlgeschlagen");
    try {
      sessionStorage.setItem(storageKey(wallet), JSON.stringify({ token: json.token, until: Date.parse(json.expiresAt ?? "") || 0 }));
    } catch {
      // Storage blocked: the next request signs again.
    }
    return json.token;
  })().finally(() => signingIn.delete(wallet));
  signingIn.set(wallet, run);
  return run;
}

/** Session token of the connected account, or null when nobody is connected. */
export async function privateToken(): Promise<string | null> {
  return account ? (storedToken(account.address.toLowerCase()) ?? signIn(account)) : null;
}

/** Runs one action of /api/me; throws when it did not succeed. */
export async function callPrivate<T = null>(action: string, payload: Record<string, unknown> = {}): Promise<T> {
  const who = account;
  if (!who) throw new Error("Bitte melde dich zuerst an.");
  const post = async (token: string) => {
    const res = await fetch("/api/me", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...payload, action }),
      cache: "no-store",
    });
    return { status: res.status, json: (await res.json().catch(() => null)) as { ok?: boolean; data?: T; message?: string } | null };
  };
  let res = await post(storedToken(who.address.toLowerCase()) ?? (await signIn(who)));
  if (res.status === 401) res = await post(await signIn(who));
  if (!res.json?.ok) throw new Error(res.json?.message ?? "Da ist etwas schiefgelaufen.");
  return res.json.data as T;
}

// ── Live updates: a signal without content on a channel only its owner knows ──

const listeners = new Set<(change: PrivateChange) => void>();
let channel: ReturnType<typeof supabase.channel> | null = null;
let live = false;
let opening = false;
let generation = 0;
let timer: number | null = null;

const emit = (change: PrivateChange) => [...listeners].forEach((fn) => fn(change));

function closeChannel(): void {
  generation++;
  live = false;
  opening = false;
  if (channel) void supabase.removeChannel(channel);
  channel = null;
}

async function openChannel(): Promise<void> {
  if (channel || opening || !account) return;
  opening = true;
  const mine = generation;
  try {
    const { topic } = await callPrivate<{ topic: string | null }>("channel");
    if (mine !== generation || !topic) return;
    channel = supabase
      .channel(topic)
      .on("broadcast", { event: "message" }, (msg) =>
        emit({ type: "message", conversationId: (msg.payload as { conversation_id?: string } | undefined)?.conversation_id ?? null }))
      .on("broadcast", { event: "notification" }, () => emit({ type: "notification" }))
      .subscribe((status) => {
        if (mine !== generation) return;
        const was = live;
        live = status === "SUBSCRIBED";
        if (live && !was) emit({ type: "check" });
      });
  } catch {
    // The next check tries again.
  } finally {
    if (mine === generation) opening = false;
  }
}

/** Without a working channel the page checks every 30 seconds while it is visible. */
export function subscribePrivateChanges(fn: (change: PrivateChange) => void): () => void {
  listeners.add(fn);
  void openChannel();
  timer ??= window.setInterval(() => {
    if (live || document.hidden || !account) return;
    void openChannel();
    emit({ type: "check" });
  }, CHECK_EVERY_MS);
  return () => {
    listeners.delete(fn);
    if (listeners.size > 0) return;
    if (timer !== null) window.clearInterval(timer);
    timer = null;
    closeChannel();
  };
}
